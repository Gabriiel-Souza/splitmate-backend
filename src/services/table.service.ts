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
  };

  const friends: Participant[] = (req.friends ?? [])
    .map(name => name.trim())
    .filter(Boolean)
    .map(name => ({ id: randomUUID(), name, claimed: false }));

  const table: Table = {
    id: randomUUID(),
    code,
    venueName: req.venueName.trim(),
    serviceFeeEnabled: false,
    serviceFeePercent: 10,
    participants: [host, ...friends],
    items: [],
    createdAt: new Date(),
  };

  tables.set(code, table);
  return table;
}

export function getTable(code: string): Table | undefined {
  return tables.get(code.toUpperCase());
}

export function addParticipant(code: string, name: string, claimed = true): Participant | null {
  const table = tables.get(code.toUpperCase());
  if (!table) return null;

  const participant: Participant = { id: randomUUID(), name: name.trim(), claimed };
  table.participants.push(participant);
  return participant;
}

export function claimSeat(code: string, participantId: string): Participant | null {
  const table = tables.get(code.toUpperCase());
  if (!table) return null;

  const participant = table.participants.find(p => p.id === participantId);
  if (!participant || participant.claimed) return null;

  participant.claimed = true;
  return participant;
}

export function unclaimSeat(code: string, participantId: string): Participant | null {
  const table = tables.get(code.toUpperCase());
  if (!table) return null;

  const participant = table.participants.find(p => p.id === participantId);
  if (!participant) return null;

  participant.claimed = false;
  return participant;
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

export function updateServiceFee(code: string, enabled: boolean): Table | null {
  const table = tables.get(code.toUpperCase());
  if (!table) return null;

  table.serviceFeeEnabled = enabled;
  return table;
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
