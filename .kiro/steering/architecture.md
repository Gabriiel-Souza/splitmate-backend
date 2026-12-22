# SplitMate Backend — Arquitetura

## Visão Geral

API REST + Socket.IO para gerenciar mesas e divisão de contas em tempo real.

## Stack

- **Runtime**: Node.js + Express
- **Realtime**: Socket.IO
- **ORM**: Prisma
- **Banco**: PostgreSQL (Neon)
- **Deploy**: Render

## Estrutura de Pastas

```
src/
├── server.ts              # Express + Socket.IO + rotas
├── services/
│   └── table.service.ts   # Lógica de negócio + Prisma
├── models/
│   └── table.models.ts    # Interfaces + request bodies
└── swagger.ts             # Documentação OpenAPI
```

## Esquema do Banco (Prisma)

```prisma
model Table {
  id                String        @id @default(uuid())
  code              String        @unique    // Código 4 chars (ex: "A1B2")
  venueName         String
  serviceFeeEnabled Boolean       @default(false)
  isClosed          Boolean       @default(false)
  isSessionEnded    Boolean       @default(false)
  closedAt          DateTime?
  createdAt         DateTime      @default(now())
  participants      Participant[]
  items             Item[]
}

model Participant {
  id        String         @id @default(uuid())
  tableCode String
  table     Table          @relation(fields: [tableCode], references: [code], onDelete: Cascade)
  name      String
  claimed   Boolean        @default(false)
  isHost    Boolean        @default(false)
  hasPaid   Boolean        @default(false)
  color     String         @default("#817CF7")
  consumers ItemConsumer[]
}

model Item {
  id         String         @id @default(uuid())
  tableCode  String
  table      Table          @relation(fields: [tableCode], references: [code], onDelete: Cascade)
  name       String
  priceCents Int            // Centavos: 1990 = R$ 19,90
  quantity   Int            @default(1)
  consumers  ItemConsumer[]
}

model ItemConsumer {
  itemId        String
  participantId String
  item          Item        @relation(fields: [itemId], references: [id], onDelete: Cascade)
  participant   Participant @relation(fields: [participantId], references: [id], onDelete: Cascade)
  @@id([itemId, participantId])
}
```

## Rotas da API

Base: `/api/v1`

### Tables
| Método | Rota | Descrição |
|--------|------|-----------|
| POST | `/tables` | Criar mesa |
| GET | `/tables/:code` | Buscar mesa |
| DELETE | `/tables/:code` | Deletar mesa |

### Participants
| Método | Rota | Descrição |
|--------|------|-----------|
| POST | `/tables/:code/participants` | Adicionar participante |
| POST | `/tables/:code/participants/:id/claim` | Ocupar lugar |
| POST | `/tables/:code/participants/:id/unclaim` | Liberar lugar |
| DELETE | `/tables/:code/participants/:id` | Remover participante |
| POST | `/tables/:code/participants/:id/pay` | Marcar como pago |
| DELETE | `/tables/:code/participants/:id/pay` | Desmarcar pagamento |

### Items
| Método | Rota | Descrição |
|--------|------|-----------|
| POST | `/tables/:code/items` | Adicionar item |
| PATCH | `/tables/:code/items/:id` | Editar item |
| DELETE | `/tables/:code/items/:id` | Remover item |

### Table Actions
| Método | Rota | Descrição |
|--------|------|-----------|
| PATCH | `/tables/:code/service-fee` | Toggle taxa de serviço |
| POST | `/tables/:code/close` | Fechar conta |
| POST | `/tables/:code/reopen` | Reabrir conta |
| POST | `/tables/:code/end-session` | Encerrar sessão permanentemente |
| PATCH | `/tables/:code/host` | Transferir host |

## Eventos Socket.IO

### Client → Server
| Evento | Payload | Descrição |
|--------|---------|-----------|
| `joinTable` | `code: string` | Entrar na sala |
| `leaveTable` | `code: string` | Sair da sala |

### Server → Client
| Evento | Payload | Descrição |
|--------|---------|-----------|
| `tableUpdated` | `{ table, summary }` | Dados atualizados |
| `tableClosed` | `{ table, summary }` | Conta fechada |
| `tableReopened` | `{ table, summary }` | Conta reaberta |
| `participantRemoved` | `{ participantId }` | Participante removido |
| `participantUnclaimed` | `{ participantId }` | Lugar liberado |
| `tableDeleted` | `{}` | Mesa deletada |

## Cálculo da Divisão (`buildSummary`)

```typescript
// 1. Subtotal do item
fullItemCents = item.priceCents * item.quantity

// 2. Share por pessoa
share = Math.round(fullItemCents / consumedByIds.length)

// 3. Taxa de serviço (10% proporcional ao consumo)
participantFee = Math.round(participantSubtotal * 0.1)

// 4. Total individual
total = subtotal + participantFee
```

## Paleta de Cores (Avatares)

Cores atribuídas automaticamente aos participantes:
```typescript
const COLOR_PALETTE = [
  '#817CF7','#52D56A','#c92d28','#EBE260','#60B4EB','#EB8C60',
  '#F472B6','#34D399','#F59E0B','#6366F1','#EC4899','#10B981',
  '#8B5CF6','#EF4444','#3B82F6','#F97316','#A78BFA','#22D3EE',
  '#84CC16','#E879F9',
];
```

## Verificação

Antes de apresentar mudanças, rodar:
```bash
tsc --noEmit
```

## Branches

- `develop`: Branch de trabalho diário. Todas as mudanças vão aqui primeiro.
- `main`: Produção. Só recebe merge de develop quando pronto para deploy.

**Fluxo:**
1. Trabalhar sempre na `develop`
2. Commitar e fazer push para `develop`
3. Quando finalizar uma feature ou conjunto de fixes, fazer merge para `main`
4. Push na `main` dispara deploy automático (Render)
