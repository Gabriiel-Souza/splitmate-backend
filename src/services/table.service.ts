import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'crypto';
import {
  Table, Participant, Item, TableSummary, ParticipantSummary,
  ConsumedItemDetail, CreateTableRequest, AddItemRequest, AddParticipantRequest,
} from '../models/table.models.js';

const prisma = new PrismaClient({
  log: ['error', 'warn'],
});

// ─── Paleta de cores ──────────────────────────────────────────────────────────

const COLOR_PALETTE = [
  '#817CF7','#52D56A','#c92d28','#EBE260','#60B4EB','#EB8C60',
  '#F472B6','#34D399','#F59E0B','#6366F1','#EC4899','#10B981',
  '#8B5CF6','#EF4444','#3B82F6','#F97316','#A78BFA','#22D3EE',
  '#84CC16','#E879F9',
];

function getNextAvailableColor(usedColors: Set<string>): string {
  for (const color of COLOR_PALETTE) {
    if (!usedColors.has(color)) return color;
  }
  return COLOR_PALETTE[usedColors.size % COLOR_PALETTE.length];
}

function resolveColor(usedColors: Set<string>, requestedColor?: string): string {
  if (requestedColor && !usedColors.has(requestedColor)) return requestedColor;
  return getNextAvailableColor(usedColors);
}

// ─── Mapeadores ───────────────────────────────────────────────────────────────

type PrismaParticipant = {
  id: string; name: string; claimed: boolean;
  isHost: boolean; hasPaid: boolean; color: string;
};

type PrismaItem = {
  id: string; name: string; priceCents: number; quantity: number;
  consumers: { participantId: string }[];
};

type PrismaTable = {
  id: string; code: string; venueName: string;
  serviceFeeEnabled: boolean; isClosed: boolean; isSessionEnded: boolean;
  closedAt: Date | null; createdAt: Date;
  participants: PrismaParticipant[];
  items: PrismaItem[];
};

function mapParticipant(p: PrismaParticipant): Participant {
  return { id: p.id, name: p.name, claimed: p.claimed, isHost: p.isHost, hasPaid: p.hasPaid, color: p.color };
}

function mapItem(i: PrismaItem): Item {
  return { id: i.id, name: i.name, priceCents: i.priceCents, quantity: i.quantity, consumedByIds: i.consumers.map(c => c.participantId) };
}

function mapTable(t: PrismaTable): Table {
  return {
    id: t.id,
    code: t.code,
    venueName: t.venueName,
    serviceFeeEnabled: t.serviceFeeEnabled,
    serviceFeePercent: 10,
    isClosed: t.isClosed,
    isSessionEnded: t.isSessionEnded,
    closedAt: t.closedAt ?? undefined,
    createdAt: t.createdAt,
    participants: t.participants.map(mapParticipant),
    items: t.items.map(mapItem),
  };
}

const tableInclude = {
  participants: true,
  items: { include: { consumers: { select: { participantId: true } } } },
} as const;

// ─── Helpers ──────────────────────────────────────────────────────────────────

export async function getTable(code: string): Promise<Table | null> {
  const row = await prisma.table.findUnique({
    where: { code: code.toUpperCase() },
    include: tableInclude,
  });
  return row ? mapTable(row as PrismaTable) : null;
}

// ─── CRUD ─────────────────────────────────────────────────────────────────────

export async function createTable(req: CreateTableRequest): Promise<Table> {
  const code = await generateUniqueCode();

  const friends = (req.friends ?? []).map(n => n.trim()).filter(Boolean);
  const usedColors = new Set<string>();

  const hostColor = resolveColor(usedColors);
  usedColors.add(hostColor);

  const friendData = friends.map(name => {
    const color = resolveColor(usedColors);
    usedColors.add(color);
    return { id: randomUUID(), name, claimed: false, isHost: false, hasPaid: false, color };
  });

  const row = await prisma.table.create({
    data: {
      code,
      venueName: req.venueName.trim(),
      participants: {
        create: [
          { id: randomUUID(), name: req.creatorName.trim(), claimed: true, isHost: true, hasPaid: false, color: hostColor },
          ...friendData,
        ],
      },
    },
    include: tableInclude,
  });

  return mapTable(row as PrismaTable);
}

async function generateUniqueCode(): Promise<string> {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    const existing = await prisma.table.findUnique({ where: { code } });
    if (!existing) return code;
  }
  throw new Error('Could not generate unique code');
}

export async function addParticipant(code: string, name: string, claimed = true, color?: string): Promise<Participant | null> {
  const table = await prisma.table.findUnique({
    where: { code: code.toUpperCase() },
    include: { participants: { select: { color: true } } },
  });
  if (!table || table.isClosed || table.isSessionEnded) return null;

  const usedColors = new Set(table.participants.map((p: any) => p.color));
  const resolvedColor = resolveColor(usedColors, color);

  const p = await prisma.participant.create({
    data: { id: randomUUID(), tableCode: code.toUpperCase(), name: name.trim(), claimed, isHost: false, hasPaid: false, color: resolvedColor },
  });
  return mapParticipant(p);
}

export async function claimSeat(code: string, participantId: string, color?: string): Promise<Participant | null> {
  const table = await prisma.table.findUnique({
    where: { code: code.toUpperCase() },
    include: { participants: { select: { id: true, claimed: true, color: true } } },
  });
  if (!table || table.isSessionEnded) return null;

  const existing = (table.participants as any[]).find(p => p.id === participantId);
  if (!existing || existing.claimed) return null;

  const usedColors = new Set((table.participants as any[]).filter(p => p.id !== participantId).map((p: any) => p.color));
  const resolvedColor = color ? resolveColor(usedColors, color) : existing.color;

  const p = await prisma.participant.update({
    where: { id: participantId },
    data: { claimed: true, color: resolvedColor },
  });
  return mapParticipant(p);
}

export async function unclaimSeat(code: string, participantId: string): Promise<Participant | null> {
  const exists = await prisma.participant.findFirst({
    where: { id: participantId, tableCode: code.toUpperCase() },
  });
  if (!exists) return null;
  const p = await prisma.participant.update({ where: { id: participantId }, data: { claimed: false } });
  return mapParticipant(p);
}

export async function removeParticipant(code: string, participantId: string): Promise<boolean> {
  const normalizedCode = code.toUpperCase();
  const p = await prisma.participant.findFirst({ where: { id: participantId, tableCode: normalizedCode } });
  if (!p || p.isHost) return false;

  // Encontra itens que só têm esse participante como consumidor e os remove
  const orphanItems = await prisma.item.findMany({
    where: {
      tableCode: normalizedCode,
      consumers: {
        every: { participantId },
      },
    },
    select: { id: true },
  });

  if (orphanItems.length > 0) {
    await prisma.item.deleteMany({
      where: { id: { in: orphanItems.map(i => i.id) } },
    });
  }

  // Remove os consumers do participante que está saindo
  await prisma.itemConsumer.deleteMany({ where: { participantId } });

  // Deleta o participante
  await prisma.participant.delete({ where: { id: participantId } });
  return true;
}

export async function addItem(code: string, req: AddItemRequest): Promise<Item | null> {
  const table = await prisma.table.findUnique({
    where: { code: code.toUpperCase() },
    include: { participants: { select: { id: true } } },
  });
  if (!table) return null;

  const validIds = new Set((table.participants as any[]).map((p: any) => p.id));
  if (!req.consumedByIds.every(id => validIds.has(id))) return null;

  const item = await prisma.item.create({
    data: {
      id: randomUUID(),
      tableCode: code.toUpperCase(),
      name: req.name.trim(),
      priceCents: req.priceCents,
      quantity: req.quantity,
      consumers: { create: req.consumedByIds.map(pid => ({ participantId: pid })) },
    },
    include: { consumers: { select: { participantId: true } } },
  });
  return mapItem(item as any);
}

export async function removeItem(code: string, itemId: string): Promise<boolean> {
  const item = await prisma.item.findFirst({ where: { id: itemId, tableCode: code.toUpperCase() } });
  if (!item) return false;
  await prisma.item.delete({ where: { id: itemId } });
  return true;
}

export async function updateItem(code: string, itemId: string, updates: Partial<{ name: string; priceCents: number; quantity: number; consumedByIds: string[] }>): Promise<Item | null> {
  const existing = await prisma.item.findFirst({ where: { id: itemId, tableCode: code.toUpperCase() } });
  if (!existing) return null;

  const data: any = {};
  if (updates.name !== undefined) data.name = updates.name.trim();
  if (updates.priceCents !== undefined) data.priceCents = updates.priceCents;
  if (updates.quantity !== undefined) data.quantity = updates.quantity;

  if (updates.consumedByIds !== undefined) {
    await prisma.itemConsumer.deleteMany({ where: { itemId } });
    data.consumers = { create: updates.consumedByIds.map(pid => ({ participantId: pid })) };
  }

  const item = await prisma.item.update({
    where: { id: itemId },
    data,
    include: { consumers: { select: { participantId: true } } },
  });
  return mapItem(item as any);
}

export async function toggleServiceFee(code: string, enabled: boolean): Promise<Table | null> {
  const updated = await prisma.table.update({
    where: { code: code.toUpperCase() },
    data: { serviceFeeEnabled: enabled },
    include: tableInclude,
  });
  return mapTable(updated as PrismaTable);
}

export async function closeTable(code: string): Promise<Table | null> {
  const normalizedCode = code.toUpperCase();
  
  // Marca todos os participantes como pagos
  await prisma.participant.updateMany({
    where: { tableCode: normalizedCode },
    data: { hasPaid: true },
  });

  const updated = await prisma.table.update({
    where: { code: normalizedCode },
    data: { isClosed: true, closedAt: new Date() },
    include: tableInclude,
  });
  return mapTable(updated as PrismaTable);
}

export async function reopenTable(code: string): Promise<Table | null> {
  const updated = await prisma.table.update({
    where: { code: code.toUpperCase() },
    data: { isClosed: false, closedAt: null },
    include: tableInclude,
  });
  return mapTable(updated as PrismaTable);
}

export async function endTableSession(code: string): Promise<Table | null> {
  const updated = await prisma.table.update({
    where: { code: code.toUpperCase() },
    data: { isSessionEnded: true },
    include: tableInclude,
  });
  return mapTable(updated as PrismaTable);
}

export async function deleteTable(code: string): Promise<boolean> {
  const table = await prisma.table.findUnique({ where: { code: code.toUpperCase() } });
  if (!table) return false;
  await prisma.table.delete({ where: { code: code.toUpperCase() } });
  return true;
}

export async function payParticipant(code: string, participantId: string): Promise<Participant | null> {
  const p = await prisma.participant.findFirst({ where: { id: participantId, tableCode: code.toUpperCase() } });
  if (!p) return null;
  const updated = await prisma.participant.update({ where: { id: participantId }, data: { hasPaid: true } });
  return mapParticipant(updated);
}

export async function unpayParticipant(code: string, participantId: string): Promise<Participant | null> {
  const p = await prisma.participant.findFirst({ where: { id: participantId, tableCode: code.toUpperCase() } });
  if (!p) return null;
  const updated = await prisma.participant.update({ where: { id: participantId }, data: { hasPaid: false } });
  return mapParticipant(updated);
}

export async function transferHost(code: string, newHostId: string): Promise<Table | null> {
  const table = await prisma.table.findUnique({
    where: { code: code.toUpperCase() },
    include: { participants: { select: { id: true, claimed: true } } },
  });
  if (!table) return null;

  const newHost = (table.participants as any[]).find(p => p.id === newHostId);
  if (!newHost?.claimed) return null;

  await prisma.participant.updateMany({ where: { tableCode: code.toUpperCase() }, data: { isHost: false } });
  await prisma.participant.update({ where: { id: newHostId }, data: { isHost: true } });

  return getTable(code);
}

// ─── Summary ──────────────────────────────────────────────────────────────────

export function buildSummary(table: Table): TableSummary {
  const subtotalCents = table.items.reduce((s, i) => s + i.priceCents * i.quantity, 0);
  const serviceFeeCents = table.serviceFeeEnabled ? Math.round(subtotalCents * 0.1) : 0;
  const grandTotalCents = subtotalCents + serviceFeeCents;

  const participants: ParticipantSummary[] = table.participants.map(participant => {
    const consumedItems: ConsumedItemDetail[] = [];
    let subtotal = 0;

    for (const item of table.items) {
      if (!item.consumedByIds.includes(participant.id)) continue;
      const fullItemCents = item.priceCents * item.quantity;
      const share = Math.round(fullItemCents / Math.max(1, item.consumedByIds.length));
      subtotal += share;
      consumedItems.push({ itemId: item.id, name: item.name, quantity: item.quantity, shareCents: share });
    }

    // Taxa de serviço proporcional ao consumo do participante
    const participantFee = table.serviceFeeEnabled ? Math.round(subtotal * 0.1) : 0;
    return {
      participantId: participant.id,
      name: participant.name,
      subtotalCents: subtotal,
      serviceFeeCents: participantFee,
      totalCents: subtotal + participantFee,
      consumedItems,
      hasPaid: participant.hasPaid,
    };
  });

  return {
    code: table.code,
    venueName: table.venueName,
    serviceFeeEnabled: table.serviceFeeEnabled,
    subtotalCents,
    serviceFeeCents,
    grandTotalCents,
    participants,
  };
}
