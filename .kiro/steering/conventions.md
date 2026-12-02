# Convenções de Código — SplitMate Backend

Regras obrigatórias para o backend Node.js + Express + TypeScript + Socket.IO.

---

## 1. Idioma

### Código: Inglês

```typescript
// ✅ Correto
const tableCode = 'B4K9';
interface Table { venueName: string; }
function calculateTotal(): number { }

// ❌ Errado
const codigoMesa = 'B4K9';
interface Mesa { nomeEstabelecimento: string; }
```

### Mensagens de Erro: Português

```typescript
// ✅ Correto
res.status(404).json({ 
  error: 'TABLE_NOT_FOUND',
  message: 'Mesa não encontrada' 
});
```

---

## 2. Valores Monetários

### Regra Fundamental

**Todos os valores monetários são inteiros em centavos.**

```typescript
// ✅ Correto
interface Item {
  priceCents: number;  // 1990 = R$ 19,90
}

// ❌ Errado — NUNCA usar float
interface Item {
  price: number;  // 19.90
}
```

### Nomenclatura

Sempre usar sufixo `Cents`:
- `priceCents`
- `totalCents`
- `serviceFeeCents`
- `couvertCents`

---

## 3. Modelos de Dados

```typescript
// src/models/table.models.ts

export interface Participant {
  id: string;
  name: string;
  claimed: boolean;  // OBRIGATÓRIO, nunca opcional
}

export interface Item {
  id: string;
  name: string;
  priceCents: number;
  quantity: number;
  consumedByIds: string[];
}

export interface Table {
  id: string;
  code: string;           // 4 caracteres alfanuméricos
  venueName: string;
  venuePhoto?: string;
  serviceFeeEnabled: boolean;
  serviceFeePercent: number;  // Padrão: 10
  couvertCents?: number;
  participants: Participant[];
  items: Item[];
  createdAt: Date;
}
```

### Regras de Negócio

1. **`claimed: boolean` é obrigatório** — nunca opcional
2. **Anfitrião sempre `claimed: true`** ao criar mesa
3. **Convidados pré-adicionados `claimed: false`** até reivindicarem
4. **Código da sala: 4 caracteres** (A-Z, 0-9)

---

## 4. Estrutura de Pastas

```
src/
├── controllers/           # Handlers das rotas
│   └── table.controller.ts
├── services/              # Lógica de negócio
│   └── table.service.ts
├── models/                # Interfaces e tipos
│   └── table.models.ts
├── middleware/            # Express middlewares
│   └── error-handler.ts
├── utils/                 # Funções utilitárias
│   └── code-generator.ts
├── socket/                # Lógica do Socket.IO
│   └── table.socket.ts
└── server.ts              # Entry point
```

---

## 5. API REST

### Endpoints

| Método | Rota | Descrição |
|--------|------|-----------|
| `POST` | `/api/tables` | Criar mesa |
| `GET` | `/api/tables/:code` | Buscar mesa |
| `POST` | `/api/tables/:code/participants` | Adicionar participante |
| `POST` | `/api/tables/:code/participants/:id/claim` | Reivindicar assento |
| `POST` | `/api/tables/:code/items` | Adicionar item |
| `DELETE` | `/api/tables/:code/items/:itemId` | Remover item |
| `PATCH` | `/api/tables/:code/service-fee` | Toggle taxa de serviço |
| `GET` | `/api/tables/:code/totals` | Totais calculados |
| `GET` | `/api/tables/:code/participants/:id/total` | Total individual |

### Request Bodies

```typescript
// POST /api/tables
interface CreateTableRequest {
  venueName: string;
  hostName: string;
  friends?: string[];
}

// POST /api/tables/:code/items
interface AddItemRequest {
  name: string;
  priceCents: number;
  quantity: number;
  consumedByIds: string[];
}

// PATCH /api/tables/:code/service-fee
interface UpdateServiceFeeRequest {
  enabled: boolean;
}
```

### Respostas

**Sucesso:**
```typescript
res.status(200).json(table);     // GET, PATCH
res.status(201).json(item);      // POST
res.status(204).send();          // DELETE
```

**Erro:**
```typescript
interface ApiError {
  error: string;    // Código: TABLE_NOT_FOUND, INVALID_CODE, etc.
  message: string;  // Mensagem PT-BR para o usuário
}

res.status(404).json({
  error: 'TABLE_NOT_FOUND',
  message: 'Mesa não encontrada'
});
```

### Códigos de Status

| Código | Uso |
|--------|-----|
| `200` | OK (GET, PATCH) |
| `201` | Created (POST) |
| `204` | No Content (DELETE) |
| `400` | Bad Request (validação) |
| `404` | Not Found |
| `409` | Conflict (ex: assento já reivindicado) |

---

## 6. Socket.IO

### Eventos

| Evento | Direção | Payload | Descrição |
|--------|---------|---------|-----------|
| `joinTable` | Client → Server | `{ code: string }` | Cliente entra na sala |
| `leaveTable` | Client → Server | `{ code: string }` | Cliente sai da sala |
| `tableUpdated` | Server → Client | `Table` | Broadcast de atualização |

### Rooms

```typescript
// Cliente entra na room
socket.join(tableCode);

// Broadcast para todos na mesa
io.to(tableCode).emit('tableUpdated', table);
```

### Padrão de Broadcast

**Sempre emitir `tableUpdated` após qualquer mutação:**

```typescript
// No controller, após mutação bem-sucedida
broadcastTableUpdate(code);

// Função de broadcast
function broadcastTableUpdate(code: string): void {
  const table = tableService.getTableByCode(code);
  if (table) {
    io.to(code.toUpperCase()).emit('tableUpdated', table);
  }
}
```

---

## 7. Geração de Código

### Formato

4 caracteres alfanuméricos (A-Z, 0-9): `B4K9`, `AXZW`, `7YHQ`

### Implementação

```typescript
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function generateTableCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CHARS.charAt(Math.floor(Math.random() * CHARS.length));
  }
  return code;
}

function generateUniqueCode(existingCodes: Set<string>): string {
  let code = generateTableCode();
  while (existingCodes.has(code)) {
    code = generateTableCode();
  }
  return code;
}
```

---

## 8. Validação

### Regras

| Campo | Regra |
|-------|-------|
| `venueName` | String não vazia, max 100 chars |
| `hostName` | String não vazia, max 50 chars |
| `priceCents` | Inteiro > 0 |
| `quantity` | Inteiro >= 1 |
| `consumedByIds` | Array não vazio de IDs válidos |
| `code` | Exatamente 4 caracteres |

### Padrão de Validação

```typescript
// No controller
if (!body.name || !body.name.trim()) {
  res.status(400).json({
    error: 'INVALID_NAME',
    message: 'Nome é obrigatório'
  });
  return;
}
```

---

## 9. IDs

Usar UUIDs para todos os IDs:

```typescript
import { randomUUID } from 'crypto';

const participant: Participant = {
  id: randomUUID(),
  name: 'Gabriel',
  claimed: true
};
```

---

## 10. TypeScript Config

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "rootDir": "src",
    "outDir": "dist",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true
  },
  "include": ["src/**/*"]
}
```

**Importante:** Usar extensão `.js` nos imports:

```typescript
// ✅ Correto
import { Table } from './models/table.models.js';

// ❌ Errado
import { Table } from './models/table.models';
```

---

## 11. Cálculos

### Total da Mesa

```typescript
function calculateTableTotals(table: Table) {
  // Subtotal de itens
  const subtotalCents = table.items.reduce((sum, item) => {
    return sum + (item.priceCents * item.quantity);
  }, 0);

  // Taxa de serviço
  const serviceFeeCents = table.serviceFeeEnabled
    ? Math.round((subtotalCents * table.serviceFeePercent) / 100)
    : 0;

  // Couvert (por pessoa que entrou)
  const claimedCount = table.participants.filter(p => p.claimed).length;
  const couvertTotalCents = table.couvertCents
    ? table.couvertCents * claimedCount
    : 0;

  return {
    subtotalCents,
    serviceFeeCents,
    couvertTotalCents,
    grandTotalCents: subtotalCents + serviceFeeCents + couvertTotalCents
  };
}
```

### Total Individual

```typescript
function calculateParticipantTotal(table: Table, participantId: string) {
  // Soma itens consumidos (proporcional)
  const itemsCents = table.items.reduce((sum, item) => {
    if (!item.consumedByIds.includes(participantId)) return sum;
    
    const shareCount = item.consumedByIds.length;
    const itemTotal = item.priceCents * item.quantity;
    return sum + Math.round(itemTotal / shareCount);
  }, 0);

  // Taxa proporcional
  const tableTotals = calculateTableTotals(table);
  const claimedCount = table.participants.filter(p => p.claimed).length;
  const serviceFeeCents = table.serviceFeeEnabled && claimedCount > 0
    ? Math.round(tableTotals.serviceFeeCents / claimedCount)
    : 0;

  // Couvert individual
  const couvertCents = table.couvertCents || 0;

  return {
    itemsCents,
    serviceFeeCents,
    couvertCents,
    totalCents: itemsCents + serviceFeeCents + couvertCents
  };
}
```

---

## 12. Git Commits

Mensagens em português:

```
feat: adiciona endpoint de criar mesa
fix: corrige cálculo da taxa de serviço
refactor: extrai lógica de broadcast para service
chore: atualiza dependências
```
