# 04 — Adicionando um novo MCP App

Tempo-alvo: ≤ 30 min para alguém que já fez `bun install` e tem `.env` válido.
Pressupõe leitura de [`01-overview.md`](./01-overview.md),
[`02-mcp-router.md`](./02-mcp-router.md) e [`03-mcp-app.md`](./03-mcp-app.md).

## Exemplo canônico: `mcp-prescriptions`

> **Nota:** Os arquivos abaixo são **exemplos didáticos** para você copiar. O
> app `mcp-prescriptions` **não existe no repositório** — é um exemplo
> ilustrativo do padrão. Adapte para o seu domínio (nome do app, tools,
> tipos, fixtures).

Server-only MCP que lista prescrições ativas de um paciente. Uma única tool
exposta ao LLM como `prescriptions__list_active` (o prefixo vem do namespace
registrado em `MCP_ENDPOINTS` — ver [`02-mcp-router.md`](./02-mcp-router.md)).

- **Inputs:** `{ patient_id: string, include_expired?: boolean, limit?: number }`
- **Outputs:** `{ items: Prescription[], count: number, has_more: boolean, next_offset?: number }`
- **Annotations:** server-only, somente leitura — ver Passo 4.

Exercita **paginação** (`limit`, `has_more`, `next_offset`), boa prática do
`mcp-builder` para qualquer tool que liste coleções.

## Passo 1: Scaffold

```bash
mkdir -p apps/mcp-prescriptions/src/{domain,mcp/tools}
mkdir -p apps/mcp-prescriptions/tests
```

## Passo 2: `package.json`, `tsconfig.json`, `config.ts`

**`apps/mcp-prescriptions/package.json`** — atenção ao nome do workspace
`@mcp-forms/mcp-runtime` (com prefixo `mcp-`):

```json
{
  "name": "@mcp-forms/mcp-prescriptions",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "bun --watch src/index.ts",
    "test": "bun test",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@mcp-forms/mcp-runtime": "workspace:*",
    "@modelcontextprotocol/sdk": "*",
    "elysia": "*",
    "zod": "*"
  }
}
```

**`apps/mcp-prescriptions/src/config.ts`:**

```typescript
function optional(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

export const config = {
  port: Number(optional('PORT', '3003')),
  auditLogPath: optional('AUDIT_LOG_PATH', './audit-logs/prescriptions.ndjson'),
};
```

**`apps/mcp-prescriptions/tsconfig.json`** — equivalente a
`apps/mcp-consultations/tsconfig.json`, copie sem mudanças:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "rootDir": ".",
    "outDir": "./dist"
  },
  "include": ["src/**/*", "tests/**/*"]
}
```

Portas reservadas: `chat=3000`, `mcp-forms=3001`, `mcp-consultations=3002`.
O exemplo `mcp-prescriptions` usa `3003`.

## Passo 3: Domain layer + teste

`domain/` é lógica pura — sem `McpServer`, Elysia ou `audit`. Testes unit
exercitam o domínio diretamente.

**`apps/mcp-prescriptions/src/domain/types.ts`:**

```typescript
export interface Prescription {
  id: string; patient_id: string; drug: string; dose: string; expires_at: string;
}
export interface ListActiveArgs {
  patient_id: string; include_expired?: boolean; limit?: number;
}
export interface ListActiveResult {
  items: Prescription[]; count: number; has_more: boolean; next_offset?: number;
}
```

**`apps/mcp-prescriptions/src/domain/list-active.ts`:**

```typescript
import type { Prescription, ListActiveArgs, ListActiveResult } from './types.js';

export function listActive(
  all: Prescription[],
  args: ListActiveArgs,
  now: Date = new Date(),
): ListActiveResult {
  const limit = args.limit ?? 20;
  const filtered = all.filter(
    (p) =>
      p.patient_id === args.patient_id &&
      (args.include_expired || new Date(p.expires_at) > now),
  );
  const items = filtered.slice(0, limit);
  return {
    items,
    count: items.length,
    has_more: filtered.length > limit,
    next_offset: filtered.length > limit ? limit : undefined,
  };
}
```

**`apps/mcp-prescriptions/tests/list-active.test.ts`** — um caso bom basta
para o tutorial. Em produção, cubra também `include_expired`, `limit`, e
paginação:

```typescript
import { test, expect } from 'bun:test';
import { listActive } from '../src/domain/list-active.js';

test('filtra expiradas por padrão e respeita limit', () => {
  const now = new Date('2026-01-01');
  const all = [
    { id: '1', patient_id: 'p1', drug: 'A', dose: '10mg', expires_at: '2025-12-01' },
    { id: '2', patient_id: 'p1', drug: 'B', dose: '20mg', expires_at: '2026-12-01' },
    { id: '3', patient_id: 'p2', drug: 'C', dose: '30mg', expires_at: '2026-12-01' },
  ];
  const r = listActive(all, { patient_id: 'p1' }, now);
  expect(r.count).toBe(1);
  expect(r.items[0]!.id).toBe('2');
  expect(r.has_more).toBe(false);
});
```

## Passo 4: Tool MCP com Zod e audit

> **Verificação obrigatória antes de copiar:** abra
> `apps/mcp-consultations/src/mcp/tools/list-patient-consultations.ts` e
> confirme a **assinatura exata de `server.tool()`** (ordem dos argumentos,
> formato do schema — raw shape vs `Schema.shape`, posição/ausência de
> annotations). Se a assinatura abaixo divergir, **adapte para casar com o
> repo, não o contrário** — o repo é a fonte da verdade.

**Assinatura canônica hoje** (`list-patient-consultations.ts:24` e
`get-consultation-details.ts:15`): `server.tool(name, description,
inputSchemaShape, handler)` — quatro argumentos, **sem** objeto de annotations.
O `inputSchemaShape` é um objeto literal `{ campo: ZodType }` (a raw shape, não
`Schema.shape` nem `z.object(...)` completo).

**`apps/mcp-prescriptions/src/mcp/tools/list-active.ts`:**

```typescript
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { AuditLogger } from '@mcp-forms/mcp-runtime';
import type { Prescription } from '../../domain/types.js';
import { listActive } from '../../domain/list-active.js';

const inputSchema = {
  patient_id: z.string().min(1).describe('Identificador do paciente.'),
  include_expired: z.boolean().optional()
    .describe('Se true, inclui prescrições expiradas. Default: false.'),
  limit: z.number().int().positive().max(100).optional()
    .describe('Máximo de itens por página (default 20, teto 100).'),
} as const;

export function registerListActive(
  server: McpServer,
  store: Prescription[],
  audit: AuditLogger,
): void {
  server.tool(
    'list_active',
    'Lista prescrições ativas (não expiradas) de um paciente. Aceita ' +
      'include_expired e limit para paginação. Retorna { items, count, ' +
      'has_more, next_offset }.',
    inputSchema,
    async (raw) => {
      const args = raw as { patient_id: string; include_expired?: boolean; limit?: number };
      const result = listActive(store, args);
      await audit.write({
        kind: 'tool_call', tool: 'list_active', inputs: args,
        status: 'ok', count: result.count,
      });
      return {
        content: [{ type: 'text',
          text: `${result.count} prescrição(ões) ativa(s) para ${args.patient_id}.` }],
        structuredContent: {
          items: result.items,
          count: result.count,
          has_more: result.has_more,
          next_offset: result.next_offset,
        },
      };
    },
  );
}
```

**Notas didáticas:**

- **Annotations (`readOnlyHint`, `openWorldHint`):** o SDK aceita um quinto
  argumento, mas o repo hoje **não** usa esse arg no caminho `server.tool` — a
  convenção é declarar a intenção na *description*. Para emitir annotations
  (ex.: tools destrutivas), use `registerAppTool` do
  `@modelcontextprotocol/ext-apps/server` (é o que `apps/mcp-forms` faz para
  UI tools — `ckd-epi.ts:25-36`).
- **Description em PT:** o LLM lê isso para decidir quando invocar — seja
  específico sobre o que a tool faz, inputs e shape do retorno.
- **Audit em todo handler:** sempre escreva uma entrada NDJSON, inclusive em
  erro (use `status: 'invalid_input' | 'not_found' | 'ok'`).

## Passo 5: `index.ts`

```typescript
import { createMcpApp, createAuditLogger } from '@mcp-forms/mcp-runtime';
import { config } from './config.js';
import type { Prescription } from './domain/types.js';
import { registerListActive } from './mcp/tools/list-active.js';

const store: Prescription[] = [
  // TODO: substituir por repo real (fixtures lidas de JSON, ou DB)
];

const audit = createAuditLogger({ filePath: config.auditLogPath });

const app = await createMcpApp({
  name: 'mcp-prescriptions',
  version: '0.1.0',
  audit,
  corsOrigins: ['http://localhost:5174', 'http://localhost:3000'],
  registerTools: (server) => {
    registerListActive(server, store, audit);
  },
});

app.listen(config.port, ({ port }) => {
  console.log(`mcp-prescriptions listening on :${port}`);
});
```

Idêntico ao `apps/mcp-consultations/src/index.ts:15-30` — muda `name`, lista
de tools, e a fonte do `store`.

## Passo 6: Registrar no `apps/chat/.env`

Edite `apps/chat/.env` (e `.env.example` para o template). Adicione o namespace
`prescriptions` ao `MCP_ENDPOINTS`:

```
MCP_ENDPOINTS=forms=http://localhost:3001/mcp,consultations=http://localhost:3002/mcp,prescriptions=http://localhost:3003/mcp
```

O nome do namespace (`prescriptions`) vira o prefixo das tools no router —
a tool `list_active` registrada acima fica exposta ao LLM como
`prescriptions__list_active`. Detalhes em
[`02-mcp-router.md`](./02-mcp-router.md).

## Passo 7: Adicionar ao `concurrently` (`package.json:12`)

Atualize o script `dev` na raiz para subir o novo app junto com os demais:

```json
"dev": "concurrently --kill-others-on-fail --names mcp-forms,mcp-consultations,mcp-prescriptions,chat,web --prefix-colors cyan,green,blue,yellow,magenta 'cd apps/mcp-forms && bun run dev' 'cd apps/mcp-consultations && bun run dev' 'cd apps/mcp-prescriptions && bun run dev' 'cd apps/chat && bun run dev' 'cd apps/web && bun run dev'"
```

## Passo 8: Smoke test

`bun run dev` é foreground (segura o terminal via `concurrently`), então o
smoke test usa **dois terminais**: um para subir tudo, outro para validar.

**Terminal 1 — start everything:**

```bash
bun install
bun --filter @mcp-forms/mcp-prescriptions test
bun run dev
```

**Terminal 2 — validate enquanto o dev roda:**

```bash
curl -s http://localhost:3003/health
# No chat web (http://localhost:5174): prompt "lista prescrições do paciente p1"
tail -f apps/mcp-prescriptions/audit-logs/prescriptions.ndjson
```

## Passo 9: Checklist final

- [ ] `domain/` + testes unit (≥ 1 caso bom)
- [ ] Tool com Zod, description clara em PT, audit em todos os caminhos
- [ ] `index.ts` chama `createMcpApp` e `app.listen`
- [ ] ENV registrada no chat (`MCP_ENDPOINTS` inclui o novo namespace)
- [ ] `concurrently` atualizado em `package.json` raiz
- [ ] Smoke test passa: `curl /health` responde e a tool aparece no catálogo
- [ ] LLM consegue invocar via prompt natural

## Diagrama D6: fluxo de adição de um MCP App

```mermaid
flowchart LR
  S1[1. Scaffold] --> S2[2. package/tsconfig/config]
  S2 --> S3[3. Domain + tests]
  S3 --> S4[4. Tool Zod + audit]
  S4 --> S5[5. index.ts]
  S5 --> S6[6. apps/chat/.env]
  S6 --> S7[7. concurrently]
  S7 --> S8[8. Smoke test]
  S8 --> S9[9. Checklist]
```

## Variante: MCP App com UI tool

Quando a tool deve renderizar um formulário HTML interativo no chat (em vez de
só retornar texto/JSON), o padrão muda em quatro pontos. Referência canônica:
`apps/mcp-forms/`. Detalhamento do flow (prefill, postMessage, persistência)
em [`03-mcp-app.md`](./03-mcp-app.md).

**1) Registre um resource UI** em `src/mcp/resources/<name>-form.ts` com URI
canônico `ui://<ns>/<form-name>/v1` — a versão `v1` permite evoluir o form
sem quebrar callers:

```typescript
const RESOURCE_URI = 'ui://prescriptions/list-active-form/v1' as const;

export async function registerListActiveFormResource(server: McpServer): Promise<string> {
  const html = await readFile(RESOURCE_PATH, 'utf8');
  const ui = createUIResource({ uri: RESOURCE_URI, encoding: 'text',
    content: { type: 'rawHtml', htmlString: html } });
  registerAppResource(server, 'list_active_form', ui.resource.uri,
    { title: '...', description: '...', mimeType: 'text/html' },
    async () => ({ contents: [ui.resource] }));
  return RESOURCE_URI;
}
```

(Veja `apps/mcp-forms/src/mcp/resources/ckd-epi-form.ts:1-32`.)

**2) Use `registerAppTool`** (não `server.tool`) e declare
`_meta.ui.resourceUri` apontando para o mesmo URI. Note que aqui o schema vai
dentro de um objeto-options, junto com `description` e annotations:

```typescript
registerAppTool(server, 'calculate_<name>',
  { description: '...', inputSchema, _meta: { ui: { resourceUri: RESOURCE_URI } } },
  async (raw) => { /* handler */ },
);
```

(Detalhes em `apps/mcp-forms/src/mcp/tools/ckd-epi.ts:25-36`.)

**3) Form React + bundler.** O form vive em `packages/forms/<form-name>/`;
`scripts/build-forms.ts` empacota e produz o HTML final em
`apps/mcp-<dominio>/resources/<form-name>.html`.

**4) `createMcpApp` recebe `registerResources`** além de `registerTools` —
sem isso o resource não é exposto. Veja `apps/mcp-forms/src/index.ts`.

---

> *Se algum passo deste tutorial não bateu com a realidade, abra PR atualizando
> este doc. Quem adiciona MCP é quem mantém a doc viva.*
