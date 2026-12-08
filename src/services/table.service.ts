import { randomUUID } from 'crypto';
import {
  Table, Participant, Item, TableSummary, ParticipantSummary,
  ConsumedItemDetail, CreateTableRequest, AddItemRequest,
} from '../models/table.models.js';
import { generateUniqueCode } from '../utils/code-generator.js';

/** Armazenamento em memória: code => Table */
const tables = new Map<string, Table>();

function existingCodes(): Set<string> {
  return new Set(tables.keys());
}

// ─── CRUD ─────────────────────────────────────────────────────────────────────

export function createTable(req: CreateTableRequest): Table {
  const code = generateUniqueCode(existingCodes());

  const host: Participant = {
    id: randomUUID(),
    name: req.creatorName.trim(),
    claimed: true,
    isHost: true,
    hasPaid: false,
    color: COLOR_PALETTE[0],
  };

  const friends: Participant[] = (req.friends ?? [])
    .map(name => name.trim())
    .filter(Boolean)
    .map((name, i) => ({ id: randomUUID(), name, claimed: false, isHost: false, hasPaid: false, color: COLOR_PALETTE[(i + 1) % COLOR_PALETTE.length] }));

  const table: Table = {
    id: randomUUID(),
    code,
    venueName: req.venueName.trim(),
    serviceFeeEnabled: false,
    serviceFeePercent: 10,
    participants: [host, ...friends],
    items: [],
    createdAt: new Date(),
    isClosed: false,
    isSessionEnded: false,
  };

  tables.set(code, table);
  return table;
}

export function getTable(code: string): Table | undefined {
  return tables.get(code.toUpperCase());
}

export function addParticipant(code: string, name: string, claimed = true, color?: string): Participant | null {
  const table = tables.get(code.toUpperCase());
  if (!table || table.isClosed || table.isSessionEnded) return null;

  const resolvedColor = resolveColor(table, color);
  const participant: Participant = { id: randomUUID(), name: name.trim(), claimed, isHost: false, hasPaid: false, color: resolvedColor };
  table.participants.push(participant);
  return participant;
}

export function claimSeat(code: string, participantId: string, color?: string): Participant | null {
  const table = tables.get(code.toUpperCase());
  if (!table || table.isSessionEnded) return null;

  const participant = table.participants.find(p => p.id === participantId);
  if (!participant || participant.claimed) return null;

  participant.claimed = true;
  if (color) {
    participant.color = resolveColor(table, color, participantId);
  }
  return participant;
}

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

function resolveColor(table: Table, requestedColor?: string, excludeId?: string): string {
  const usedColors = new Set(
    table.participants.filter(p => p.id !== excludeId).map(p => p.color)
  );
  if (requestedColor && !usedColors.has(requestedColor)) return requestedColor;
  return getNextAvailableColor(usedColors);
}

export function unclaimSeat(code: string, participantId: string): Participant | null {
  const table = tables.get(code.toUpperCase());
  if (!table) return null;

  const participant = table.participants.find(p => p.id === participantId);
  if (!participant) return null;

  participant.claimed = false;
  return participant;
}

export function removeParticipant(code: string, participantId: string): boolean {
  const table = tables.get(code.toUpperCase());
  if (!table) return false;

  const participant = table.participants.find(p => p.id === participantId);
  if (!participant || participant.isHost) return false;

  // Remove o participante da lista
  table.participants = table.participants.filter(p => p.id !== participantId);

  // Remove o participante de todos os itens
  table.items.forEach(item => {
    item.consumedByIds = item.consumedByIds.filter(id => id !== participantId);
  });

  return true;
}

export function addItem(code: string, req: AddItemRequest): Item | null {
  const table = tables.get(code.toUpperCase());
  if (!table) return null;

  const validIds = new Set(table.participants.map(p => p.id));
  if (!req.consumedByIds.every(id => validIds.has(id))) return null;

  const item: Item = {
    id: randomUUID(),
    name: req.name.trim(),
    priceCents: req.priceCents,
    quantity: req.quantity,
    consumedByIds: req.consumedByIds,
  };

  table.items.push(item);
  return item;
}

export function removeItem(code: string, itemId: string): boolean {
  const table = tables.get(code.toUpperCase());
  if (!table) return false;

  const index = table.items.findIndex(i => i.id === itemId);
  if (index === -1) return false;

  table.items.splice(index, 1);
  return true;
}

export function updateItem(
  code: string,
  itemId: string,
  updates: Partial<{ name: string; priceCents: number; quantity: number; consumedByIds: string[] }>
): Item | null {
  const table = tables.get(code.toUpperCase());
  if (!table) return null;

  const item = table.items.find(i => i.id === itemId);
  if (!item) return null;

  if (updates.name        !== undefined) item.name          = updates.name.trim();
  if (updates.priceCents  !== undefined) item.priceCents    = updates.priceCents;
  if (updates.quantity    !== undefined) item.quantity      = updates.quantity;
  if (updates.consumedByIds !== undefined) item.consumedByIds = updates.consumedByIds;

  return item;
}

export function updateServiceFee(code: string, enabled: boolean): Table | null {
  const table = tables.get(code.toUpperCase());
  if (!table) return null;

  table.serviceFeeEnabled = enabled;
  return table;
}

/** Encerra a sessão da mesa permanentemente */
export function endTableSession(code: string): Table | null {
  const table = tables.get(code.toUpperCase());
  if (!table) return null;
  table.isSessionEnded = true;
  if (!table.isClosed) {
    table.isClosed = true;
    table.closedAt = new Date();
  }
  return table;
}

/** Fecha a mesa para todos — emite tableClosed no servidor */
export function closeTable(code: string): Table | null {
  const table = tables.get(code.toUpperCase());
  if (!table || table.isClosed) return null;
  table.isClosed = true;
  table.closedAt = new Date();
  return table;
}

/** Reabre a mesa (host desfaz o fechamento) */
export function reopenTable(code: string): Table | null {
  const table = tables.get(code.toUpperCase());
  if (!table || !table.isClosed) return null;

  table.isClosed = false;
  table.closedAt = undefined;

  // Remove o status de pago do host ao reabrir
  const host = table.participants.find(p => p.isHost);
  if (host) host.hasPaid = false;

  return table;
}

/** Transfere o papel de host para outro participante */
export function transferHost(code: string, newHostId: string): Table | null {
  const table = tables.get(code.toUpperCase());
  if (!table) return null;

  const newHost = table.participants.find(p => p.id === newHostId);
  if (!newHost || !newHost.claimed) return null;

  table.participants.forEach(p => { p.isHost = false; });
  newHost.isHost = true;
  return table;
}

/** Marca o participante como pago */
export function payParticipant(code: string, participantId: string): Participant | null {
  const table = tables.get(code.toUpperCase());
  if (!table) return null;
  const participant = table.participants.find(p => p.id === participantId);
  if (!participant) return null;
  participant.hasPaid = true;
  return participant;
}

export function unpayParticipant(code: string, participantId: string): Participant | null {
  const table = tables.get(code.toUpperCase());
  if (!table) return null;
  const participant = table.participants.find(p => p.id === participantId);
  if (!participant) return null;
  participant.hasPaid = false;
  return participant;
}

// ─── Cálculos ─────────────────────────────────────────────────────────────────

/**
 * Gera o TableSummary completo para o payload do socket.
 * Contém totais globais e detalhamento individual de cada participante.
 */
export function buildSummary(table: Table): TableSummary {
  const subtotalCents = table.items.reduce(
    (sum, item) => sum + item.priceCents * item.quantity,
    0
  );

  const serviceFeeCents = table.serviceFeeEnabled
    ? Math.round((subtotalCents * table.serviceFeePercent) / 100)
    : 0;

  const couvertTotal = table.couvertCents
    ? table.couvertCents * table.participants.filter(p => p.claimed).length
    : 0;

  const grandTotalCents = subtotalCents + serviceFeeCents + couvertTotal;

  const claimedCount = Math.max(1, table.participants.filter(p => p.claimed).length);
  const feePerPerson = table.serviceFeeEnabled
    ? Math.round(serviceFeeCents / claimedCount)
    : 0;
  const couvertPerPerson = table.couvertCents ?? 0;

  const participants: ParticipantSummary[] = table.participants.map(participant => {
    const consumedItems: ConsumedItemDetail[] = [];
    let subtotal = 0;

    for (const item of table.items) {
      if (!item.consumedByIds.includes(participant.id)) continue;

      const shareCount = Math.max(1, item.consumedByIds.length);
      const shareCents = Math.round((item.priceCents * item.quantity) / shareCount);

      consumedItems.push({
        itemId: item.id,
        name: item.name,
        quantity: item.quantity,
        shareCents,
      });

      subtotal += shareCents;
    }

    const totalCents = subtotal + (participant.claimed ? feePerPerson + couvertPerPerson : 0);

    return {
      participantId: participant.id,
      name: participant.name,
      subtotalCents: subtotal,
      serviceFeeCents: participant.claimed ? feePerPerson : 0,
      totalCents,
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
