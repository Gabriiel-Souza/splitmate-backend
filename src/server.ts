import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import swaggerUi from 'swagger-ui-express';
import { PrismaClient } from '@prisma/client';
import * as tableService from './services/table.service.js';
import {
  CreateTableRequest, AddParticipantRequest,
  AddItemRequest, UpdateServiceFeeRequest,
} from './models/table.models.js';
import { swaggerSpec } from './swagger.js';

const prisma = new PrismaClient();

const app = express();
const httpServer = createServer(app);

const io = new SocketIOServer(httpServer, {
  cors: { origin: '*', methods: ['GET', 'POST', 'PATCH', 'DELETE'] },
});

app.use(cors());
app.use(express.json());

app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
  customSiteTitle: 'SplitMate API Docs',
  customCss: '.swagger-ui .topbar { background-color: #5852F2; }',
}));

app.get('/api', (_req, res) => res.redirect('/api/docs'));

const v1 = express.Router();

// ─── Broadcast helper (async) ─────────────────────────────────────────────────
async function broadcast(code: string): Promise<void> {
  const upper = code.toUpperCase();
  const table = await tableService.getTable(upper);
  if (!table) return;
  const summary = tableService.buildSummary(table);
  io.to(upper).emit('tableUpdated', { table, summary });
}

// ─── Health ───────────────────────────────────────────────────────────────────
v1.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ─── Tables ───────────────────────────────────────────────────────────────────

v1.post('/tables', async (req, res) => {
  try {
    const body = req.body as CreateTableRequest;
    if (!body.venueName?.trim()) { res.status(400).json({ error: 'INVALID_VENUE', message: 'Nome do local é obrigatório' }); return; }
    if (!body.creatorName?.trim()) { res.status(400).json({ error: 'INVALID_CREATOR', message: 'Nome do criador é obrigatório' }); return; }
    const table = await tableService.createTable(body);
    res.status(201).json(table);
  } catch (err) {
    console.error('POST /tables error:', err);
    res.status(500).json({ error: 'SERVER_ERROR', message: String(err) });
  }
});

v1.get('/tables/:code', async (req, res) => {
  const table = await tableService.getTable(req.params.code);
  if (!table) { res.status(404).json({ error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' }); return; }
  res.json(table);
});

v1.get('/tables/:code/summary', async (req, res) => {
  const table = await tableService.getTable(req.params.code);
  if (!table) { res.status(404).json({ error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' }); return; }
  const summary = tableService.buildSummary(table);
  res.json(summary);
});

// ─── Participants ─────────────────────────────────────────────────────────────

v1.post('/tables/:code/participants', async (req, res) => {
  const { code } = req.params;
  const body = req.body as AddParticipantRequest;
  if (!body.name?.trim()) { res.status(400).json({ error: 'INVALID_NAME', message: 'Nome é obrigatório' }); return; }

  const participant = await tableService.addParticipant(code, body.name, body.claimed ?? true, body.color);
  if (!participant) { res.status(400).json({ error: 'ADD_PARTICIPANT_FAILED', message: 'Erro ao adicionar participante' }); return; }

  await broadcast(code);
  res.status(201).json(await tableService.getTable(code));
});

v1.post('/tables/:code/participants/:participantId/claim', async (req, res) => {
  const { code, participantId } = req.params;
  const table = await tableService.getTable(code);
  if (!table) { res.status(404).json({ error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' }); return; }

  const existing = table.participants.find(p => p.id === participantId);
  if (!existing) { res.status(404).json({ error: 'PARTICIPANT_NOT_FOUND' }); return; }
  if (existing.claimed) { res.status(409).json({ error: 'ALREADY_CLAIMED' }); return; }

  await tableService.claimSeat(code, participantId, req.body?.color);
  await broadcast(code);
  res.json(await tableService.getTable(code));
});

v1.post('/tables/:code/participants/:participantId/unclaim', async (req, res) => {
  const { code, participantId } = req.params;
  const result = await tableService.unclaimSeat(code, participantId);
  if (!result) { res.status(404).json({ error: 'NOT_FOUND' }); return; }
  io.to(code.toUpperCase()).emit('participantUnclaimed', { participantId });
  await broadcast(code);
  res.json(await tableService.getTable(code));
});

v1.delete('/tables/:code/participants/:participantId', async (req, res) => {
  const { code, participantId } = req.params;
  const success = await tableService.removeParticipant(code, participantId);
  if (!success) { res.status(400).json({ error: 'CANNOT_REMOVE' }); return; }
  io.to(code.toUpperCase()).emit('participantRemoved', { participantId });
  await broadcast(code);
  res.json(await tableService.getTable(code));
});

v1.post('/tables/:code/participants/:participantId/pay', async (req, res) => {
  const { code, participantId } = req.params;
  const p = await tableService.payParticipant(code, participantId);
  if (!p) { res.status(404).json({ error: 'NOT_FOUND' }); return; }
  await broadcast(code);
  res.json(p);
});

v1.delete('/tables/:code/participants/:participantId/pay', async (req, res) => {
  const { code, participantId } = req.params;
  const p = await tableService.unpayParticipant(code, participantId);
  if (!p) { res.status(404).json({ error: 'NOT_FOUND' }); return; }
  await broadcast(code);
  res.json(p);
});

// ─── Items ────────────────────────────────────────────────────────────────────

v1.post('/tables/:code/items', async (req, res) => {
  const { code } = req.params;
  const body = req.body as AddItemRequest;
  if (!body.name?.trim()) { res.status(400).json({ error: 'INVALID_ITEM_NAME' }); return; }
  if (typeof body.priceCents !== 'number' || body.priceCents <= 0) { res.status(400).json({ error: 'INVALID_PRICE' }); return; }
  if (typeof body.quantity !== 'number' || body.quantity < 1) { res.status(400).json({ error: 'INVALID_QUANTITY' }); return; }
  if (!Array.isArray(body.consumedByIds) || body.consumedByIds.length === 0) { res.status(400).json({ error: 'INVALID_CONSUMERS' }); return; }

  const item = await tableService.addItem(code, body);
  if (!item) { res.status(400).json({ error: 'ADD_ITEM_FAILED' }); return; }

  await broadcast(code);
  res.status(201).json(await tableService.getTable(code));
});

v1.patch('/tables/:code/items/:itemId', async (req, res) => {
  const { code, itemId } = req.params;
  const item = await tableService.updateItem(code, itemId, req.body);
  if (!item) { res.status(404).json({ error: 'NOT_FOUND' }); return; }
  await broadcast(code);
  res.json(item);
});

v1.delete('/tables/:code/items/:itemId', async (req, res) => {
  const { code, itemId } = req.params;
  const success = await tableService.removeItem(code, itemId);
  if (!success) { res.status(404).json({ error: 'NOT_FOUND' }); return; }
  await broadcast(code);
  res.json(await tableService.getTable(code));
});

// ─── Table Actions ────────────────────────────────────────────────────────────

v1.patch('/tables/:code/service-fee', async (req, res) => {
  const { code } = req.params;
  const { enabled } = req.body as UpdateServiceFeeRequest;
  const table = await tableService.toggleServiceFee(code, enabled);
  if (!table) { res.status(404).json({ error: 'NOT_FOUND' }); return; }
  await broadcast(code);
  res.json(table);
});

v1.post('/tables/:code/close', async (req, res) => {
  const { code } = req.params;
  const closed = await tableService.closeTable(code);
  if (!closed) { res.status(404).json({ error: 'NOT_FOUND' }); return; }
  const summary = tableService.buildSummary(closed);
  io.to(code.toUpperCase()).emit('tableClosed', { table: closed, summary });
  res.json(closed);
});

v1.post('/tables/:code/reopen', async (req, res) => {
  const { code } = req.params;
  const reopened = await tableService.reopenTable(code);
  if (!reopened) { res.status(404).json({ error: 'NOT_FOUND' }); return; }
  const summary = tableService.buildSummary(reopened);
  io.to(code.toUpperCase()).emit('tableReopened', { table: reopened, summary });
  res.json(reopened);
});

v1.post('/tables/:code/end-session', async (req, res) => {
  const { code } = req.params;
  const table = await tableService.endTableSession(code);
  if (!table) { res.status(404).json({ error: 'NOT_FOUND' }); return; }
  await broadcast(code);
  res.json(table);
});

v1.delete('/tables/:code', async (req, res) => {
  const { code } = req.params;
  const deleted = await tableService.deleteTable(code);
  if (!deleted) { res.status(404).json({ error: 'NOT_FOUND' }); return; }
  io.to(code.toUpperCase()).emit('tableDeleted', {});
  res.json({ success: true });
});

v1.patch('/tables/:code/host', async (req, res) => {
  const { code } = req.params;
  const { newHostId } = req.body;
  const table = await tableService.transferHost(code, newHostId);
  if (!table) { res.status(400).json({ error: 'TRANSFER_FAILED' }); return; }
  await broadcast(code);
  res.json(table);
});

// ─── Mount v1 ─────────────────────────────────────────────────────────────────
app.use('/api/v1', v1);

// ─── Socket.IO ────────────────────────────────────────────────────────────────
io.on('connection', socket => {
  socket.on('joinTable', async (code: string) => {
    socket.join(code.toUpperCase());
    const table = await tableService.getTable(code);
    if (table) {
      const summary = tableService.buildSummary(table);
      socket.emit('tableUpdated', { table, summary });
    }
  });

  socket.on('leaveTable', (code: string) => {
    socket.leave(code.toUpperCase());
  });
});

// ─── Start ────────────────────────────────────────────────────────────────────
const PORT = process.env['PORT'] ?? 3000;
httpServer.listen(PORT, async () => {
  try {
    await prisma.$connect();
    console.log('✅ Prisma conectado ao banco de dados');
  } catch (err) {
    console.error('❌ Erro ao conectar ao banco:', err);
  }
  console.log(`🚀 SplitMate API  →  http://localhost:${PORT}`);
  console.log(`📚 Swagger Docs   →  http://localhost:${PORT}/api/docs`);
});
