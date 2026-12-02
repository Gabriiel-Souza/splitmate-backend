/**
 * OpenAPI 3.0 spec — SplitMate API v1
 * Acessível em: http://localhost:3000/api/docs
 */
export const swaggerSpec = {
  openapi: '3.0.3',

  info: {
    title: 'SplitMate API',
    version: '1.0.0',
    description: `
API para divisão colaborativa de comandas em bares e restaurantes em tempo real.

**Fluxo principal:**
1. Anfitrião cria a mesa (\`POST /tables\`)
2. Compartilha o código de 4 caracteres (ex: \`B4K9\`)
3. Convidados entram pelo código e reivindicam seus assentos (\`/claim\`)
4. Itens são adicionados à comanda (\`POST /tables/:code/items\`)
5. Todos acompanham em tempo real via **Socket.IO**

**Regra central:** todos os valores monetários são inteiros em **centavos**.
Ex: \`priceCents: 1990\` = R$ 19,90

---

### Eventos Socket.IO

| Evento | Direção | Payload | Descrição |
|--------|---------|---------|-----------|
| \`joinTable\` | Client → Server | \`string\` (code) | Entra na sala da mesa |
| \`leaveTable\` | Client → Server | \`string\` (code) | Sai da sala |
| \`tableUpdated\` | Server → Client | \`TableUpdatePayload\` | Broadcast após qualquer mutação |
    `,
    contact: {
      name: 'Gabriel Souza',
      url: 'https://github.com/Gabriiel-Souza',
    },
  },

  servers: [
    { url: 'http://localhost:3000/api/v1', description: 'Desenvolvimento local' },
  ],

  tags: [
    { name: 'Health',       description: 'Status da API' },
    { name: 'Tables',       description: 'Gestão de mesas' },
    { name: 'Participants', description: 'Participantes da mesa' },
    { name: 'Items',        description: 'Itens da comanda' },
  ],

  paths: {

    // ── Health ──────────────────────────────────────────────────────────────
    '/health': {
      get: {
        tags: ['Health'],
        summary: 'Verifica status da API',
        responses: {
          200: {
            description: 'API operacional',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    status:    { type: 'string', example: 'ok' },
                    timestamp: { type: 'string', format: 'date-time' },
                  },
                },
              },
            },
          },
        },
      },
    },

    // ── Tables ──────────────────────────────────────────────────────────────
    '/tables': {
      post: {
        tags: ['Tables'],
        summary: 'Cria uma nova mesa',
        description: 'Cria a mesa com código único de 4 caracteres. O anfitrião entra automaticamente com `claimed: true`. Os convidados pré-adicionados entram com `claimed: false`.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/CreateTableRequest' },
              example: {
                venueName:   'Bar do Zé',
                creatorName: 'Gabriel',
                friends:     ['Douglas', 'Vinicius', 'Isabella'],
              },
            },
          },
        },
        responses: {
          201: {
            description: 'Mesa criada com sucesso',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Table' } } },
          },
          400: { $ref: '#/components/responses/BadRequest' },
        },
      },
    },

    '/tables/{code}': {
      get: {
        tags: ['Tables'],
        summary: 'Busca mesa pelo código',
        description: 'Usado no preview de entrada e ao restaurar sessão após F5.',
        parameters: [{ $ref: '#/components/parameters/TableCode' }],
        responses: {
          200: {
            description: 'Mesa encontrada',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Table' } } },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    // ── Participants ─────────────────────────────────────────────────────────
    '/tables/{code}/participants': {
      post: {
        tags: ['Participants'],
        summary: 'Adiciona participante à mesa',
        description: 'Use `claimed: true` quando o participante entra diretamente. Use `claimed: false` para pré-adicionar sem que a pessoa tenha entrado ainda.',
        parameters: [{ $ref: '#/components/parameters/TableCode' }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/AddParticipantRequest' },
              examples: {
                direto:        { summary: 'Entra direto', value: { name: 'Beatriz', claimed: true } },
                preAdicionado: { summary: 'Pré-adicionado', value: { name: 'Carlos', claimed: false } },
              },
            },
          },
        },
        responses: {
          201: {
            description: 'Mesa atualizada com o novo participante',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Table' } } },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    '/tables/{code}/participants/{participantId}/claim': {
      post: {
        tags: ['Participants'],
        summary: 'Reivindica assento pré-adicionado',
        description: 'Converte um participante de `claimed: false` para `claimed: true`, vinculando a sessão do usuário à mesa.',
        parameters: [
          { $ref: '#/components/parameters/TableCode' },
          {
            name: 'participantId',
            in: 'path',
            required: true,
            schema: { type: 'string', format: 'uuid' },
            description: 'ID do participante a reivindicar',
          },
        ],
        responses: {
          200: {
            description: 'Mesa atualizada com assento reivindicado',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Table' } } },
          },
          404: { $ref: '#/components/responses/NotFound' },
          409: {
            description: 'Assento já reivindicado',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ApiError' },
                example: { error: 'ALREADY_CLAIMED', message: 'Este assento já foi reivindicado' },
              },
            },
          },
        },
      },
    },

    // ── Items ────────────────────────────────────────────────────────────────
    '/tables/{code}/items': {
      post: {
        tags: ['Items'],
        summary: 'Adiciona item à comanda',
        description: 'O campo `consumedByIds` define quem dividiu o item. A divisão é proporcional: se 3 pessoas dividiram, cada uma paga 1/3.',
        parameters: [{ $ref: '#/components/parameters/TableCode' }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/AddItemRequest' },
              example: {
                name:          'Dadinho de tapioca',
                priceCents:    8970,
                quantity:      3,
                consumedByIds: ['uuid-gabriel', 'uuid-douglas', 'uuid-vinicius'],
              },
            },
          },
        },
        responses: {
          201: {
            description: 'Mesa atualizada com o novo item',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Table' } } },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    '/tables/{code}/items/{itemId}': {
      delete: {
        tags: ['Items'],
        summary: 'Remove item da comanda',
        parameters: [
          { $ref: '#/components/parameters/TableCode' },
          {
            name: 'itemId',
            in: 'path',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
        responses: {
          204: { description: 'Item removido' },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    '/tables/{code}/service-fee': {
      patch: {
        tags: ['Tables'],
        summary: 'Ativa ou desativa taxa de serviço (10%)',
        parameters: [{ $ref: '#/components/parameters/TableCode' }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/UpdateServiceFeeRequest' },
              example: { enabled: true },
            },
          },
        },
        responses: {
          200: {
            description: 'Mesa atualizada',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Table' } } },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },
  },

  components: {

    parameters: {
      TableCode: {
        name: 'code',
        in: 'path',
        required: true,
        schema: { type: 'string', minLength: 4, maxLength: 4, example: 'B4K9' },
        description: 'Código da mesa (4 caracteres alfanuméricos)',
      },
    },

    responses: {
      BadRequest: {
        description: 'Dados inválidos',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ApiError' },
            example: { error: 'INVALID_NAME', message: 'Nome é obrigatório' },
          },
        },
      },
      NotFound: {
        description: 'Recurso não encontrado',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ApiError' },
            example: { error: 'TABLE_NOT_FOUND', message: 'Mesa não encontrada' },
          },
        },
      },
    },

    schemas: {

      // ── Core models ────────────────────────────────────────────────────────
      Participant: {
        type: 'object',
        required: ['id', 'name', 'claimed'],
        properties: {
          id:      { type: 'string', format: 'uuid' },
          name:    { type: 'string', example: 'Gabriel' },
          claimed: {
            type: 'boolean',
            description: '`true` = entrou na mesa | `false` = aguardando entrar',
          },
        },
      },

      Item: {
        type: 'object',
        required: ['id', 'name', 'priceCents', 'quantity', 'consumedByIds'],
        properties: {
          id:             { type: 'string', format: 'uuid' },
          name:           { type: 'string', example: 'Dadinho de tapioca' },
          priceCents:     { type: 'integer', description: 'Valor total em centavos', example: 8970 },
          quantity:       { type: 'integer', minimum: 1, example: 3 },
          consumedByIds:  {
            type: 'array',
            items: { type: 'string', format: 'uuid' },
            description: 'IDs dos participantes que dividiram o item',
          },
        },
      },

      Table: {
        type: 'object',
        required: ['id', 'code', 'venueName', 'serviceFeeEnabled', 'serviceFeePercent', 'participants', 'items', 'createdAt'],
        properties: {
          id:                 { type: 'string', format: 'uuid' },
          code:               { type: 'string', example: 'B4K9', description: '4 caracteres alfanuméricos' },
          venueName:          { type: 'string', example: 'Bar do Zé' },
          venuePhoto:         { type: 'string', format: 'uri', nullable: true },
          serviceFeeEnabled:  { type: 'boolean' },
          serviceFeePercent:  { type: 'integer', example: 10 },
          couvertCents:       { type: 'integer', nullable: true, description: 'Couvert por pessoa em centavos' },
          participants:       { type: 'array', items: { $ref: '#/components/schemas/Participant' } },
          items:              { type: 'array', items: { $ref: '#/components/schemas/Item' } },
          createdAt:          { type: 'string', format: 'date-time' },
        },
      },

      // ── Summary (payload do Socket.IO tableUpdated) ────────────────────────
      ConsumedItemDetail: {
        type: 'object',
        properties: {
          itemId:     { type: 'string', format: 'uuid' },
          name:       { type: 'string', example: 'Dadinho de tapioca' },
          quantity:   { type: 'integer' },
          shareCents: { type: 'integer', description: 'Cota do participante em centavos', example: 2990 },
        },
      },

      ParticipantSummary: {
        type: 'object',
        properties: {
          participantId:  { type: 'string', format: 'uuid' },
          name:           { type: 'string' },
          subtotalCents:  { type: 'integer' },
          serviceFeeCents:{ type: 'integer' },
          totalCents:     { type: 'integer' },
          consumedItems:  { type: 'array', items: { $ref: '#/components/schemas/ConsumedItemDetail' } },
        },
      },

      TableSummary: {
        type: 'object',
        properties: {
          code:              { type: 'string', example: 'B4K9' },
          venueName:         { type: 'string' },
          serviceFeeEnabled: { type: 'boolean' },
          subtotalCents:     { type: 'integer' },
          serviceFeeCents:   { type: 'integer' },
          grandTotalCents:   { type: 'integer' },
          participants:      { type: 'array', items: { $ref: '#/components/schemas/ParticipantSummary' } },
        },
      },

      TableUpdatePayload: {
        type: 'object',
        description: 'Payload emitido pelo Socket.IO no evento `tableUpdated`',
        properties: {
          table:   { $ref: '#/components/schemas/Table' },
          summary: { $ref: '#/components/schemas/TableSummary' },
        },
      },

      // ── Requests ───────────────────────────────────────────────────────────
      CreateTableRequest: {
        type: 'object',
        required: ['venueName', 'creatorName'],
        properties: {
          venueName:   { type: 'string', maxLength: 100, example: 'Bar do Zé' },
          creatorName: { type: 'string', maxLength: 50,  example: 'Gabriel' },
          friends: {
            type: 'array',
            items: { type: 'string' },
            description: 'Nomes dos convidados pré-adicionados (entram com `claimed: false`)',
            example: ['Douglas', 'Vinicius'],
          },
        },
      },

      AddParticipantRequest: {
        type: 'object',
        required: ['name'],
        properties: {
          name:    { type: 'string', maxLength: 50, example: 'Beatriz' },
          claimed: { type: 'boolean', default: true },
        },
      },

      AddItemRequest: {
        type: 'object',
        required: ['name', 'priceCents', 'quantity', 'consumedByIds'],
        properties: {
          name:          { type: 'string', example: 'Batata Frita Porção' },
          priceCents:    { type: 'integer', minimum: 1, example: 2900, description: 'Valor unitário em centavos' },
          quantity:      { type: 'integer', minimum: 1, example: 1 },
          consumedByIds: {
            type: 'array',
            items: { type: 'string', format: 'uuid' },
            minItems: 1,
          },
        },
      },

      UpdateServiceFeeRequest: {
        type: 'object',
        required: ['enabled'],
        properties: {
          enabled: { type: 'boolean' },
        },
      },

      ApiError: {
        type: 'object',
        properties: {
          error:   { type: 'string', description: 'Código do erro', example: 'TABLE_NOT_FOUND' },
          message: { type: 'string', description: 'Mensagem em PT-BR', example: 'Mesa não encontrada' },
        },
      },
    },
  },
};
