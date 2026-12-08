import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import swaggerUi from 'swagger-ui-express';
import * as tableService from './services/table.service.js';
import {
  CreateTableRequest, AddParticipantRequest,
  AddItemRequest, UpdateServiceFeeRequest,
} from './models/table.models.js';
import { swaggerSpec } from './swagger.js';

const app = express();
const httpServer = createServer(app);

const io = new SocketIOServer(httpServer, {
  cors: { origin: '*', methods: ['GET', 'POST', 'PATCH', 'DELETE'] },
});

app.use(cors());
app.use(express.json());

// ─── Swagger UI ───────────────────────────────────────────────────────────────
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
  customSiteTitle: 'SplitMate API Docs',
  customCss: '.swagger-ui .topbar { background-color: #5852F2; }',
}));

// Redireciona /api para /api/docs por conveniência
app.get('/api', (_req, res) => res.redirect('/api/docs'));

// ─── Router v1 ────────────────────────────────────────────────────────────────
const v1 = express.Router();

// ─── Helper: broadcast após cada mutação ─────────────────────────────────────
function broadcast(code: string): void {
  const upper = code.toUpperCase();
  const table = tableService.getTable(upper);
  if (!table) return;

  const summary = tableService.buildSummary(table);
  io.to(upper).emit('tableUpdated', { table, summary });
}

// ── Health ────────────────────────────────────────────────────────────────────
v1.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ── Tables ────────────────────────────────────────────────────────────────────

// POST /tables — cria mesa
v1.post('/tables', (req, res) => {
  const body = req.body as CreateTableRequest;

  if (!body.venueName?.trim()) {
    res.status(400).json({ error: 'INVALID_VENUE_NAME', message: 'Nome do estabelecimento é obrigatório' });
    return;
  }
  if (!body.creatorName?.trim()) {
    res.status(400).json({ error: 'INVALID_CREATOR_NAME', message: 'Seu nome é obrigatório' });
    return;
  }

  const table = tableService.createTable(body);
  res.status(201).json(table);
});

// GET /tables/:code — busca mesa
v1.get('/tables/:code', (req, res) => {
  const { code } = req.params;

  if (code.length !== 4) {
    res.status(400).json({ error: 'INVALID_CODE', message: 'Código deve ter 4 caracteres' });
    return;
  }

  const table = tableService.getTable(code);
  if (!table) {
    res.status(404).json({ error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' });
    return;
  }

  res.json(table);
});

// ── Participants ──────────────────────────────────────────────────────────────

// POST /tables/:code/participants — adiciona participante
v1.post('/tables/:code/participants', (req, res) => {
  const { code } = req.params;
  const body = req.body as AddParticipantRequest;

  if (!body.name?.trim()) {
    res.status(400).json({ error: 'INVALID_NAME', message: 'Nome é obrigatório' });
    return;
  }
  if (!tableService.getTable(code)) {
    res.status(404).json({ error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' });
    return;
  }

  const participant = tableService.addParticipant(code, body.name, body.claimed ?? true, body.color);
  if (!participant) {
    res.status(500).json({ error: 'ADD_PARTICIPANT_FAILED', message: 'Erro ao adicionar participante' });
    return;
  }

  broadcast(code);
  res.status(201).json(tableService.getTable(code));
});

// POST /tables/:code/participants/:participantId/claim — reivindica assento
v1.post('/tables/:code/participants/:participantId/claim', (req, res) => {
  const { code, participantId } = req.params;

  const table = tableService.getTable(code);
  if (!table) {
    res.status(404).json({ error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' });
    return;
  }

  const participant = table.participants.find(p => p.id === participantId);
  if (!participant) {
    res.status(404).json({ error: 'PARTICIPANT_NOT_FOUND', message: 'Participante não encontrado' });
    return;
  }
  if (participant.claimed) {
    res.status(409).json({ error: 'ALREADY_CLAIMED', message: 'Este assento já foi reivindicado' });
    return;
  }

  tableService.claimSeat(code, participantId, req.body?.color);
  broadcast(code);
  res.json(tableService.getTable(code));
});

// POST /tables/:code/participants/:participantId/unclaim — desfaz reivindicação
v1.post('/tables/:code/participants/:participantId/unclaim', (req, res) => {
  const { code, participantId } = req.params;

  const table = tableService.getTable(code);
  if (!table) {
    res.status(404).json({ error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' });
    return;
  }

  const participant = table.participants.find(p => p.id === participantId);
  if (!participant) {
    res.status(404).json({ error: 'PARTICIPANT_NOT_FOUND', message: 'Participante não encontrado' });
    return;
  }

  tableService.unclaimSeat(code, participantId);
  broadcast(code);
  res.json(tableService.getTable(code));
});

// DELETE /tables/:code/participants/:participantId — remove participante da mesa
v1.delete('/tables/:code/participants/:participantId', (req, res) => {
  const { code, participantId } = req.params;

  const table = tableService.getTable(code);
  if (!table) {
    res.status(404).json({ error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' });
    return;
  }

  const participant = table.participants.find(p => p.id === participantId);
  if (!participant) {
    res.status(404).json({ error: 'PARTICIPANT_NOT_FOUND', message: 'Participante não encontrado' });
    return;
  }

  if (participant.isHost) {
    res.status(400).json({ error: 'CANNOT_REMOVE_HOST', message: 'O anfitrião não pode ser removido' });
    return;
  }

  tableService.removeParticipant(code, participantId);
  io.to(code.toUpperCase()).emit('participantRemoved', { participantId });
  broadcast(code);
  res.json(tableService.getTable(code));
});

// ── Items ─────────────────────────────────────────────────────────────────────

// POST /tables/:code/items — adiciona item
v1.post('/tables/:code/items', (req, res) => {
  const { code } = req.params;
  const body = req.body as AddItemRequest;

  if (!body.name?.trim()) {
    res.status(400).json({ error: 'INVALID_ITEM_NAME', message: 'Nome do item é obrigatório' });
    return;
  }
  if (typeof body.priceCents !== 'number' || body.priceCents <= 0) {
    res.status(400).json({ error: 'INVALID_PRICE', message: 'Valor deve ser maior que zero' });
    return;
  }
  if (typeof body.quantity !== 'number' || body.quantity < 1) {
    res.status(400).json({ error: 'INVALID_QUANTITY', message: 'Quantidade deve ser pelo menos 1' });
    return;
  }
  if (!Array.isArray(body.consumedByIds) || body.consumedByIds.length === 0) {
    res.status(400).json({ error: 'INVALID_CONSUMERS', message: 'Selecione pelo menos uma pessoa' });
    return;
  }
  if (!tableService.getTable(code)) {
    res.status(404).json({ error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' });
    return;
  }

  const item = tableService.addItem(code, body);
  if (!item) {
    res.status(400).json({ error: 'ADD_ITEM_FAILED', message: 'Participantes inválidos' });
    return;
  }

  broadcast(code);
  res.status(201).json(tableService.getTable(code));
});

// PATCH /tables/:code/items/:itemId — edita item
v1.patch('/tables/:code/items/:itemId', (req, res) => {
  const { code, itemId } = req.params;
  const { name, priceCents, quantity, consumedByIds } = req.body;

  if (priceCents !== undefined && (typeof priceCents !== 'number' || priceCents <= 0)) {
    res.status(400).json({ error: 'INVALID_PRICE', message: 'Valor deve ser maior que zero' });
    return;
  }
  if (quantity !== undefined && (typeof quantity !== 'number' || quantity < 1)) {
    res.status(400).json({ error: 'INVALID_QUANTITY', message: 'Quantidade deve ser pelo menos 1' });
    return;
  }

  if (!tableService.getTable(code)) {
    res.status(404).json({ error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' });
    return;
  }

  const item = tableService.updateItem(code, itemId, { name, priceCents, quantity, consumedByIds });
  if (!item) {
    res.status(404).json({ error: 'ITEM_NOT_FOUND', message: 'Item não encontrado' });
    return;
  }

  broadcast(code);
  res.json(item);
});

// DELETE /tables/:code/items/:itemId — remove item
v1.delete('/tables/:code/items/:itemId', (req, res) => {
  const { code, itemId } = req.params;

  if (!tableService.getTable(code)) {
    res.status(404).json({ error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' });
    return;
  }

  const removed = tableService.removeItem(code, itemId);
  if (!removed) {
    res.status(404).json({ error: 'ITEM_NOT_FOUND', message: 'Item não encontrado' });
    return;
  }

  broadcast(code);
  res.status(204).send();
});

// ── Service Fee ───────────────────────────────────────────────────────────────

// PATCH /tables/:code/service-fee — toggle taxa de serviço
v1.patch('/tables/:code/service-fee', (req, res) => {
  const { code } = req.params;
  const body = req.body as UpdateServiceFeeRequest;

  if (typeof body.enabled !== 'boolean') {
    res.status(400).json({ error: 'INVALID_VALUE', message: 'Campo "enabled" deve ser boolean' });
    return;
  }

  const table = tableService.updateServiceFee(code, body.enabled);
  if (!table) {
    res.status(404).json({ error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' });
    return;
  }

  broadcast(code);
  res.json(table);
});

// POST /tables/:code/end-session — host encerra a sessão permanentemente
v1.post('/tables/:code/end-session', (req, res) => {
  const { code } = req.params;

  const table = tableService.getTable(code);
  if (!table) {
    res.status(404).json({ error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' });
    return;
  }

  const ended = tableService.endTableSession(code);
  if (!ended) {
    res.status(500).json({ error: 'END_SESSION_FAILED', message: 'Erro ao encerrar sessão' });
    return;
  }

  broadcast(code); // tableUpdated com isSessionEnded: true para todos os clientes
  res.json(ended);
});

// POST /tables/:code/close — host fecha a mesa para todos
v1.post('/tables/:code/close', (req, res) => {
  const { code } = req.params;

  const table = tableService.getTable(code);
  if (!table) {
    res.status(404).json({ error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' });
    return;
  }
  if (table.isClosed) {
    res.status(409).json({ error: 'TABLE_ALREADY_CLOSED', message: 'Mesa já foi encerrada' });
    return;
  }

  const closed = tableService.closeTable(code);
  if (!closed) {
    res.status(500).json({ error: 'CLOSE_FAILED', message: 'Erro ao encerrar a mesa' });
    return;
  }

  // Notifica todos os clientes para ir ao resumo
  const summary = tableService.buildSummary(closed);
  io.to(code.toUpperCase()).emit('tableClosed', { table: closed, summary });
  res.json(closed);
});

// POST /tables/:code/reopen — host reabre a mesa
v1.post('/tables/:code/reopen', (req, res) => {
  const { code } = req.params;

  const table = tableService.getTable(code);
  if (!table) {
    res.status(404).json({ error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' });
    return;
  }
  if (!table.isClosed) {
    res.status(409).json({ error: 'TABLE_NOT_CLOSED', message: 'Mesa não está fechada' });
    return;
  }

  const reopened = tableService.reopenTable(code);
  if (!reopened) {
    res.status(500).json({ error: 'REOPEN_FAILED', message: 'Erro ao reabrir a mesa' });
    return;
  }

  const summary = tableService.buildSummary(reopened);
  io.to(code.toUpperCase()).emit('tableReopened', { table: reopened, summary });
  res.json(reopened);
});

// POST /tables/:code/participants/:participantId/pay — marca participante como pago
v1.post('/tables/:code/participants/:participantId/pay', (req, res) => {
  const { code, participantId } = req.params;

  const table = tableService.getTable(code);
  if (!table) {
    res.status(404).json({ error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' });
    return;
  }

  const participant = tableService.payParticipant(code, participantId);
  if (!participant) {
    res.status(404).json({ error: 'PARTICIPANT_NOT_FOUND', message: 'Participante não encontrado' });
    return;
  }

  broadcast(code);
  res.json(participant);
});

// DELETE /tables/:code/participants/:participantId/pay — desfaz pagamento
v1.delete('/tables/:code/participants/:participantId/pay', (req, res) => {
  const { code, participantId } = req.params;

  const table = tableService.getTable(code);
  if (!table) {
    res.status(404).json({ error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' });
    return;
  }

  const participant = tableService.unpayParticipant(code, participantId);
  if (!participant) {
    res.status(404).json({ error: 'PARTICIPANT_NOT_FOUND', message: 'Participante não encontrado' });
    return;
  }

  broadcast(code);
  res.json(participant);
});
v1.patch('/tables/:code/host', (req, res) => {
  const { code } = req.params;
  const { newHostId } = req.body as { newHostId: string };

  if (!newHostId) {
    res.status(400).json({ error: 'INVALID_HOST', message: 'ID do novo anfitrião é obrigatório' });
    return;
  }

  const table = tableService.getTable(code);
  if (!table) {
    res.status(404).json({ error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' });
    return;
  }

  const updated = tableService.transferHost(code, newHostId);
  if (!updated) {
    res.status(400).json({ error: 'TRANSFER_FAILED', message: 'Participante inválido ou não está na mesa' });
    return;
  }

  broadcast(code);
  res.json(updated);
});

// ─── Monta router v1 ─────────────────────────────────────────────────────────
app.use('/api/v1', v1);

// ─── Socket.IO ───────────────────────────────────────────────────────────────
io.on('connection', socket => {
  console.log(`[socket] conectado: ${socket.id}`);

  socket.on('joinTable', (code: string) => {
    const upper = code.toUpperCase();
    socket.join(upper);

    const table = tableService.getTable(upper);
    if (table) {
      const summary = tableService.buildSummary(table);
      socket.emit('tableUpdated', { table, summary });
    }
  });

  socket.on('leaveTable', (code: string) => {
    socket.leave(code.toUpperCase());
  });

  socket.on('disconnect', () => {
    console.log(`[socket] desconectado: ${socket.id}`);
  });
});

// ─── Start ───────────────────────────────────────────────────────────────────
const PORT = process.env['PORT'] ?? 3000;
httpServer.listen(PORT, () => {
  console.log(`🚀 SplitMate API  →  http://localhost:${PORT}`);
  console.log(`📚 Swagger Docs   →  http://localhost:${PORT}/api/docs`);
});
