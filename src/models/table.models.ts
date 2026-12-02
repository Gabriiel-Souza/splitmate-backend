/**
 * Modelos de dados do SplitMate.
 * Regra central: todos os valores monetários são inteiros em CENTAVOS.
 */

export interface Participant {
  id: string;
  name: string;
  claimed: boolean; // true = entrou na mesa | false = aguardando
}

export interface Item {
  id: string;
  name: string;
  priceCents: number; // centavos: 1990 = R$ 19,90
  quantity: number;
  consumedByIds: string[];
}

export interface Table {
  id: string;
  code: string;             // 4 chars alfanuméricos: "B4K9"
  venueName: string;
  venuePhoto?: string;
  serviceFeeEnabled: boolean;
  serviceFeePercent: number; // padrão: 10
  couvertCents?: number;     // valor por pessoa em centavos
  participants: Participant[];
  items: Item[];
  createdAt: Date;
}

// ─── Payload do socket tableUpdated ──────────────────────────────────────────

export interface ConsumedItemDetail {
  itemId: string;
  name: string;
  quantity: number;
  shareCents: number;
}

export interface ParticipantSummary {
  participantId: string;
  name: string;
  subtotalCents: number;
  serviceFeeCents: number;
  totalCents: number;
  consumedItems: ConsumedItemDetail[];
}

export interface TableSummary {
  code: string;
  venueName: string;
  serviceFeeEnabled: boolean;
  subtotalCents: number;
  serviceFeeCents: number;
  grandTotalCents: number;
  participants: ParticipantSummary[];
}

export interface TableUpdatePayload {
  table: Table;
  summary: TableSummary;
}

// ─── Request bodies ───────────────────────────────────────────────────────────

export interface CreateTableRequest {
  venueName: string;
  creatorName: string;      // nome do anfitrião
  friends?: string[];       // nomes dos convidados pré-adicionados
}

export interface AddParticipantRequest {
  name: string;
  claimed?: boolean;        // padrão: true
}

export interface AddItemRequest {
  name: string;
  priceCents: number;
  quantity: number;
  consumedByIds: string[];
}

export interface UpdateServiceFeeRequest {
  enabled: boolean;
}

// ─── Error response ───────────────────────────────────────────────────────────

export interface ApiError {
  error: string;   // código: TABLE_NOT_FOUND, INVALID_CODE…
  message: string; // mensagem PT-BR para o usuário
}
