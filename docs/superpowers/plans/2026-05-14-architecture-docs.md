# Architecture Documentation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Criar `docs/architecture/` (6 markdowns) cobrindo overview, MCP router, anatomia de MCP App, tutorial de novo MCP App e boas práticas; remover `docs/adicionar-nova-calculadora.md` (stale); apontar `README.md` da raiz para o índice novo.

**Architecture:** Documentação como referência viva (não histórica). Cada arquivo tem responsabilidade única; tamanho-alvo conhecido; citações `file:path:line` ao código real para detectar drift. Diagramas mermaid (renderizam no GitHub). Exemplo canônico CKD-EPI nos docs 01–03 e 05; exemplo fictício `mcp-prescriptions` no tutorial 04.

**Tech Stack:** Markdown + Mermaid. Sem código de runtime. Sem dependências externas.

**Referência do design:** `docs/superpowers/spec/2026-05-14-architecture-docs-design.md` (commit `2fa37d6`).

**Citações canônicas (verificar antes de citar):**
- `apps/chat/src/mcp/aggregator.ts` — `McpAggregator` (linha 44), `start()` (62), `reconnect()` (68), `callTool()` (121)
- `apps/chat/src/mcp/endpoints-config.ts` — `parseMcpEndpoints` (6)
- `apps/chat/src/chat/orchestrator.ts` — `SYSTEM_PROMPT` (8), `createChatHandler` (110)
- `apps/chat/src/chat/tools-catalog.ts` — `buildOpenAiToolsCatalog`
- `apps/chat/src/chat/prefill-sanitizers.ts` — `sanitizePrefill`
- `apps/mcp-forms/src/index.ts` — exemplo de `createMcpApp` com UI tool (8)
- `apps/mcp-consultations/src/index.ts` — exemplo de `createMcpApp` server-only
- `packages/mcp-runtime/src/index.ts` — exports `createMcpApp`, `createAuditLogger`, `mountMcpRoute`
- `package.json` — script `dev` com `concurrently` (12)

**Portas (fonte da verdade: `apps/<name>/src/config.ts`):** chat `:3000`, mcp-forms `:3001`, mcp-consultations `:3002` → exemplo fictício `mcp-prescriptions` usaria `:3003`.

---

## Task 1: Criar diretório e índice (`README.md`)

**Files:**
- Create: `docs/architecture/README.md`

- [ ] **Step 1: Criar o diretório**

```bash
mkdir -p docs/architecture
```

- [ ] **Step 2: Verificar que está vazio**

```bash
ls docs/architecture/
```

Expected: vazio (sem saída).

- [ ] **Step 3: Escrever `README.md`** (índice + navegação, ~30 linhas)

```markdown
# Arquitetura — mcp-forms

Documentação viva da arquitetura do projeto. Para histórico de decisões
e specs, ver `docs/superpowers/`.

O projeto é uma POC de **MCP Apps com router**: um MCP Root (`apps/chat`)
identifica a intenção do prompt e roteia para o MCP App mais adequado
(`apps/mcp-forms` para formulários ricos, `apps/mcp-consultations` para
dados de consulta). LLM consumido via Databricks Model Serving (OpenAI-compat).

## Por onde começar

| Arquivo | Quando ler |
|---|---|
| [01-overview.md](./01-overview.md) | Primeira leitura: visão geral, glossário, stack |
| [02-mcp-router.md](./02-mcp-router.md) | Quero entender como o `apps/chat` agrega tools e orquestra o LLM |
| [03-mcp-app.md](./03-mcp-app.md) | Quero entender a anatomia de um MCP App existente |
| [04-adding-mcp-app.md](./04-adding-mcp-app.md) | Vou adicionar um novo MCP App ao router |
| [05-best-practices.md](./05-best-practices.md) | Padrões adotados, gap-table vs. `mcp-builder`, decisões |

## Convenções desta documentação

- Citações `arquivo:linha` apontam para a fonte da verdade — se quebrarem, atualize ou remova
- Snippets ≤ 15 linhas ilustram shape, não substituem o código
- Diagramas em mermaid (GitHub renderiza nativamente)
```

- [ ] **Step 4: Commit**

```bash
git add docs/architecture/README.md
git commit -m "docs(architecture): add index for docs/architecture/"
```

---

## Task 2: `01-overview.md` (visão geral + diagrama D1)

**Files:**
- Create: `docs/architecture/01-overview.md`

- [ ] **Step 1: Verificar caminhos que serão citados**

```bash
grep -n "createMcpApp" packages/mcp-runtime/src/index.ts
grep -n "McpAggregator" apps/chat/src/mcp/aggregator.ts
ls apps/
```

Expected: todos resolvem (caso contrário, atualizar citações antes de escrever).

- [ ] **Step 2: Escrever o documento** (~150 linhas)

Estrutura obrigatória:

1. **Sobre o MCP** — 1 parágrafo definindo Model Context Protocol e MCP Apps.
2. **Conceito do projeto** — MCP Root (router) + MCP Apps por domínio; por que essa separação (isolamento, fail-open, ownership).
3. **Diagrama D1 (mermaid `flowchart`):**

````markdown
```mermaid
flowchart LR
  U[Usuário] --> W[apps/web]
  W -->|POST /chat| C[apps/chat<br/>router/orchestrator]
  C <-->|OpenAI-compat| L[Databricks<br/>Model Serving]
  C <-->|MCP/HTTP| F[apps/mcp-forms]
  C <-->|MCP/HTTP| K[apps/mcp-consultations]
  F -.->|UI resource HTML| W
```
````

4. **Glossário curto** (1 linha cada): namespace, UI tool, server tool, prefill, audit, MCP endpoint.
5. **Stack**: Bun + Elysia + `@modelcontextprotocol/sdk` (TS) + OpenAI SDK contra Databricks. Citar `packages/mcp-runtime/src/index.ts:11` (`createMcpApp`).
6. **Convenções de monorepo**: workspaces em `package.json:7-10`, apps em `apps/`, packages compartilhados em `packages/`. Cada MCP App roda em porta dedicada (ver `apps/<name>/src/config.ts`).

- [ ] **Step 3: Auto-check**

```bash
# Confirmar que cada referência citada existe
grep -n "createMcpApp" packages/mcp-runtime/src/index.ts
grep -n "workspaces" package.json
# Verificar contagem de linhas-alvo (~150 ± 30%)
wc -l docs/architecture/01-overview.md
```

Expected: todos passam; `wc -l` entre 100–200.

- [ ] **Step 4: Commit**

```bash
git add docs/architecture/01-overview.md
git commit -m "docs(architecture): add 01-overview with end-to-end diagram"
```

---

## Task 3: `02-mcp-router.md` (router + D2 + D3)

**Files:**
- Create: `docs/architecture/02-mcp-router.md`

- [ ] **Step 1: Verificar citações**

```bash
grep -n "class McpAggregator" apps/chat/src/mcp/aggregator.ts
grep -n "async start" apps/chat/src/mcp/aggregator.ts
grep -n "async callTool" apps/chat/src/mcp/aggregator.ts
grep -n "parseMcpEndpoints" apps/chat/src/mcp/endpoints-config.ts
grep -n "SYSTEM_PROMPT" apps/chat/src/chat/orchestrator.ts
grep -n "createChatHandler" apps/chat/src/chat/orchestrator.ts
```

Expected: todas as referências resolvem. Se alguma linha mudou, atualizar o número no doc.

- [ ] **Step 2: Escrever o documento** (~250 linhas)

Estrutura obrigatória:

1. **Papel do `apps/chat`** — 2 parágrafos: descobre tools dos MCPs, expõe catálogo unificado ao LLM, roteia `tool_calls`, devolve resultado/UI ao `apps/web`.

2. **Componentes** — uma subseção por componente, cada uma com 5–10 linhas + snippet curto + citação:
   - `McpAggregator` (`apps/chat/src/mcp/aggregator.ts:44`): start/reconnect/status/callTool com fail-open.
   - `McpEndpointConfig` + `parseMcpEndpoints` (`apps/chat/src/mcp/endpoints-config.ts:6`): formato `MCP_ENDPOINTS=ns=url,…`, ENV é fonte da verdade.
   - Namespacing `<ns>__<tool>` — por quê (colisão de nomes entre MCPs).
   - `buildOpenAiToolsCatalog` (`apps/chat/src/chat/tools-catalog.ts`): conversão para formato OpenAI/Databricks (`type: 'function', function: { name, description, parameters }`).
   - `createChatHandler` (`apps/chat/src/chat/orchestrator.ts:110`): loop de tool-calls com `maxToolCallsPerTurn`, distinção UI tool vs server tool, timeout 10s, audit, prefill sanitization.

3. **Diagrama D2 (mermaid `flowchart`):** Aggregator lifecycle

````markdown
```mermaid
flowchart TD
  E[ENV: MCP_ENDPOINTS] --> P[parseMcpEndpoints]
  P --> S[aggregator.start]
  S -->|Promise.allSettled| C[connectAndList por endpoint]
  C -->|sucesso| R[status=ready<br/>tools.push namespaced]
  C -->|falha| D[status=degraded<br/>lastError]
  R --> CT[callTool prefixed]
  D -.->|reconnect on demand| C
  CT -->|erro| D
```
````

4. **Diagrama D3 (mermaid `sequenceDiagram`):** loop completo de tool-calls

````markdown
```mermaid
sequenceDiagram
  participant Web
  participant Chat as apps/chat
  participant LLM as Databricks
  participant Forms as mcp-forms
  participant Consults as mcp-consultations

  Web->>Chat: POST /chat (messages)
  Chat->>LLM: chat.completions.create(tools=catalog)
  LLM-->>Chat: tool_call
  alt UI tool (_meta.ui.resourceUri)
    Chat-->>Web: assistant + ui_resource_uri + prefill
    Web->>Forms: readResource(uri)
    Forms-->>Web: HTML
    Note over Web: usuário preenche e submete
    Web->>Chat: POST /chat (tool_results)
    Chat->>LLM: continue com tool result
    LLM-->>Chat: texto final
  else Server tool
    Chat->>Consults: callTool via aggregator
    Consults-->>Chat: structuredContent
    Chat->>LLM: tool result + loop
    LLM-->>Chat: texto final
  end
  Chat-->>Web: assistant_message
```
````

5. **Distinção UI tool × server tool** — critério explícito: presença de `_meta.ui.resourceUri` na tool entry. Onde isso é detectado: `extractUiResourceUri` (`apps/chat/src/mcp/aggregator.ts:31-42`).

6. **Degradação** — o que acontece se um MCP cai: status `degraded` setado, `callTool` tenta reconnect on demand, falha é registrada em audit, chat retorna mensagem amigável ao usuário sem derrubar a sessão.

7. **Prefill** — fluxo: LLM extrai args do prompt → `sanitizePrefill` (`apps/chat/src/chat/prefill-sanitizers.ts`) filtra/converte por tool → audit entry `prefill_applied` ou `prefill_sanitize_failed` → web renderiza form pré-preenchido.

- [ ] **Step 3: Auto-check**

```bash
# Verificar todas as citações citadas
for ref in \
  "apps/chat/src/mcp/aggregator.ts:44" \
  "apps/chat/src/mcp/endpoints-config.ts:6" \
  "apps/chat/src/chat/orchestrator.ts:110"; do
  file="${ref%:*}"; line="${ref##*:}"
  test -f "$file" && echo "OK: $ref" || echo "BROKEN: $ref"
done
wc -l docs/architecture/02-mcp-router.md
```

Expected: todas OK; `wc -l` entre 180–320.

- [ ] **Step 4: Commit**

```bash
git add docs/architecture/02-mcp-router.md
git commit -m "docs(architecture): add 02-mcp-router with aggregator and orchestrator flow"
```

---

## Task 4: `03-mcp-app.md` (anatomia + D4 + D5)

**Files:**
- Create: `docs/architecture/03-mcp-app.md`

- [ ] **Step 1: Verificar citações**

```bash
ls apps/mcp-forms/src/
ls apps/mcp-consultations/src/
grep -n "createMcpApp" apps/mcp-forms/src/index.ts apps/mcp-consultations/src/index.ts
grep -n "export" packages/mcp-runtime/src/index.ts
```

- [ ] **Step 2: Escrever o documento** (~200 linhas)

Estrutura obrigatória:

1. **Estrutura comum de um MCP App** — bloco mostrando layout (sem mudanças):

````markdown
```
apps/mcp-<dominio>/
  src/
    config.ts       ← env + porta
    domain/         ← lógica pura, testável
    mcp/
      server.ts     ← buildMcpServer (composição)
      tools/        ← register*Tool por tool
      resources/    ← register*Resource (UI tools, opcional)
    index.ts        ← createMcpApp + listen
  audit-logs/       ← NDJSON, gitignored
  tests/
```
````

2. **`packages/mcp-runtime`** — o que cada export faz:
   - `createMcpApp` (citar `packages/mcp-runtime/src/index.ts:11`): monta Elysia, CORS, monta rota MCP via `mountMcpRoute`, devolve app para `.listen()`.
   - `createAuditLogger` (idem `:2`): logger NDJSON file-based; cada handler recebe e chama `.write({kind, …})`.
   - `mountMcpRoute` (idem `:8`): transporte streamable HTTP.

3. **Exemplo: server-only MCP App** — snippet curto de `apps/mcp-consultations/src/index.ts` (≤ 15 linhas) mostrando padrão `createMcpApp` sem `registerResources`.

4. **Exemplo: MCP App com UI tool** — snippet curto de `apps/mcp-forms/src/index.ts:8-19` mostrando `registerResources` + `registerTools`.

5. **Dois tipos de tool** — tabela comparativa:

| | Server tool | UI tool |
|---|---|---|
| Onde executa | Servidor MCP | Web app (form HTML) + servidor (calculate) |
| Inputs | Args do LLM | Args do LLM (prefill) + valores do usuário |
| Output ao LLM | `structuredContent` | Resultado do form após submit |
| Marcador | nenhum | `_meta.ui.resourceUri` na tool |
| Exemplo | `consultations__list_patient_consultations` | `forms__calculate_ckd_epi` |

6. **Diagrama D4 (mermaid `flowchart`):** Anatomia

````markdown
```mermaid
flowchart TD
  I[index.ts] --> CA[createMcpApp<br/>mcp-runtime]
  CA --> RT[registerTools]
  CA --> RR[registerResources<br/>opcional]
  RT --> T1[tool 1<br/>Zod + audit]
  RT --> T2[tool 2<br/>Zod + audit]
  RR --> R1[ui resource HTML]
  CA --> L[Elysia .listen<br/>porta dedicada]
  L --> HTTP[Streamable HTTP /mcp]
```
````

7. **Diagrama D5 (mermaid `sequenceDiagram`):** UI tool flow detalhado

````markdown
```mermaid
sequenceDiagram
  participant LLM
  participant Chat as apps/chat
  participant Web as apps/web
  participant MCP as mcp-forms

  LLM->>Chat: tool_call forms__calculate_ckd_epi(args)
  Chat-->>Web: ui_resource_uri + prefill
  Web->>MCP: readResource(ui://forms/ckd-epi/v1)
  MCP-->>Web: HTML bundle
  Note over Web: ToolUiBlock + UIResourceRenderer
  Web->>MCP: callServerTool(forms__calculate_ckd_epi, values)
  MCP-->>Web: structuredContent (eGFR, stage)
  Web->>Chat: POST /chat (tool_results)
  Chat->>LLM: tool result
  LLM-->>Chat: texto final
```
````

8. **Schema + audit em cada handler** — toda tool valida input com Zod e grava audit entry (kind dependente do contexto). Apontar para um exemplo concreto: `apps/mcp-consultations/src/mcp/tools/list-patient-consultations.ts`.

9. **Auditoria** — formato NDJSON, gravado em `audit-logs/<app>.ndjson`, gitignored. Tipos de entry definidos em `packages/mcp-runtime/src/audit/logger.ts` (citar arquivo).

- [ ] **Step 3: Auto-check**

```bash
wc -l docs/architecture/03-mcp-app.md
grep -c "mermaid" docs/architecture/03-mcp-app.md
```

Expected: `wc -l` entre 150–260; `grep -c mermaid` retorna 2 (D4 + D5).

- [ ] **Step 4: Commit**

```bash
git add docs/architecture/03-mcp-app.md
git commit -m "docs(architecture): add 03-mcp-app with anatomy and UI tool flow"
```

---

## Task 5: `04-adding-mcp-app.md` (tutorial + D6)

**Files:**
- Create: `docs/architecture/04-adding-mcp-app.md`

- [ ] **Step 1: Verificar portas em uso**

```bash
grep -rn "PORT" apps/*/src/config.ts
grep -n "concurrently" package.json
```

Expected: chat 3000, mcp-forms 3001, mcp-consultations 3002. (Novo `prescriptions` → 3003.)

- [ ] **Step 2: Escrever o tutorial** (~250 linhas)

Estrutura obrigatória:

1. **Cabeçalho** — "Tempo-alvo: 30 min para alguém que já fez `bun install` e tem `.env` válido."

2. **Exemplo canônico:** `mcp-prescriptions` (fictício, **não está no repo**). Tool `prescriptions__list_active`. Server tool, sem UI, exercita paginação correta.

   **Importante:** logo no início, deixar explícito: *"Os arquivos abaixo são exemplos para você copiar. O app `mcp-prescriptions` não existe no repositório — é um exemplo didático."*

3. **Passo 1: Scaffold** (server-only, copia `mcp-consultations`):

```bash
mkdir -p apps/mcp-prescriptions/src/{domain,mcp/tools}
mkdir -p apps/mcp-prescriptions/tests
```

4. **Passo 2: `package.json`, `tsconfig.json`, `config.ts`**

`apps/mcp-prescriptions/package.json`:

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

`apps/mcp-prescriptions/src/config.ts`:

```typescript
function optional(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}
export const config = {
  port: Number(optional('PORT', '3003')),
  auditLogPath: optional('AUDIT_LOG_PATH', './audit-logs/prescriptions.ndjson'),
};
```

5. **Passo 3: Domain layer** — código de exemplo com tipos + implementação pura + 1 teste:

`apps/mcp-prescriptions/src/domain/types.ts`:

```typescript
export interface Prescription {
  id: string;
  patient_id: string;
  drug: string;
  dose: string;
  expires_at: string;
}
export interface ListActiveArgs {
  patient_id: string;
  include_expired?: boolean;
  limit?: number;
}
export interface ListActiveResult {
  items: Prescription[];
  count: number;
  has_more: boolean;
  next_offset?: number;
}
```

`apps/mcp-prescriptions/src/domain/list-active.ts`:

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

Teste mínimo (`apps/mcp-prescriptions/tests/list-active.test.ts`):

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

6. **Passo 4: Tool MCP com Zod, audit e annotations**

> **Importante (verificação obrigatória):** antes de copiar o snippet abaixo, abrir `apps/mcp-consultations/src/mcp/tools/list-patient-consultations.ts` e confirmar a **assinatura exata de `server.tool()`** usada no repo (ordem de argumentos, formato do schema — `Schema.shape` vs schema completo). Se divergir do snippet abaixo, **adaptar para casar com o padrão do repo, não o contrário** — o repo é a fonte da verdade.

`apps/mcp-prescriptions/src/mcp/tools/list-active.ts`:

```typescript
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { AuditLogger } from '@mcp-forms/mcp-runtime';
import type { Prescription } from '../../domain/types.js';
import { listActive } from '../../domain/list-active.js';

const InputSchema = z.object({
  patient_id: z.string().min(1),
  include_expired: z.boolean().optional(),
  limit: z.number().int().positive().max(100).optional(),
});

export function registerListActive(
  server: McpServer,
  store: Prescription[],
  audit: AuditLogger,
): void {
  server.tool(
    'list_active',
    'Lista prescrições ativas (não expiradas) de um paciente. Aceita include_expired e limit.',
    InputSchema.shape,
    { readOnlyHint: true },
    async (args) => {
      const result = listActive(store, args);
      await audit.write({ kind: 'tool_call', tool: 'list_active', args, count: result.count });
      return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
    },
  );
}
```

**Nota didática:** explicar por que `readOnlyHint: true` e por que `openWorldHint` fica no default `true` (consulta estado externo).

7. **Passo 5: `index.ts`**

`apps/mcp-prescriptions/src/index.ts`:

```typescript
import { createMcpApp, createAuditLogger } from '@mcp-forms/mcp-runtime';
import { config } from './config.js';
import { registerListActive } from './mcp/tools/list-active.js';

const store = [
  // TODO: substituir por repo real (fixtures ou DB)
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

8. **Passo 6: Registrar no `apps/chat/.env`**

Editar `apps/chat/.env` (ou `.env.example` para o template):

```
MCP_ENDPOINTS=forms=http://localhost:3001/mcp,consultations=http://localhost:3002/mcp,prescriptions=http://localhost:3003/mcp
```

9. **Passo 7: Adicionar ao `concurrently` do `package.json` raiz**

Editar o script `dev` (`package.json:12`) acrescentando `mcp-prescriptions`:

```json
"dev": "concurrently --kill-others-on-fail --names mcp-forms,mcp-consultations,mcp-prescriptions,chat,web --prefix-colors cyan,green,blue,yellow,magenta 'cd apps/mcp-forms && bun run dev' 'cd apps/mcp-consultations && bun run dev' 'cd apps/mcp-prescriptions && bun run dev' 'cd apps/chat && bun run dev' 'cd apps/web && bun run dev'"
```

10. **Passo 8: Smoke test**

```bash
bun install
bun --filter @mcp-forms/mcp-prescriptions test
bun run dev
# Em outro terminal:
curl -s http://localhost:3003/mcp/health
# Mandar prompt no chat: "lista prescrições do paciente p1"
```

Verificar audit: `tail -f apps/mcp-prescriptions/audit-logs/prescriptions.ndjson`.

11. **Passo 9: Checklist final**

- [ ] `domain/` + testes
- [ ] Tool com Zod, descrição clara em PT, annotations apropriadas
- [ ] Audit em todo handler
- [ ] ENV registrada no chat
- [ ] `concurrently` atualizado
- [ ] Smoke test passa
- [ ] Tool aparece no catálogo do chat (LLM consegue invocar)

12. **Diagrama D6 (mermaid `flowchart`):** os 9 passos sequenciais

````markdown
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
````

13. **Seção "Variante: MCP App com UI tool"** — deltas para registrar resource HTML (incorpora o útil de `docs/adicionar-nova-calculadora.md`):

   - Adicionar `src/mcp/resources/<name>-form.ts` com `server.resource(uri, …)`.
   - URI canônico: `ui://<ns>/<form-name>/v1`.
   - Tool aponta para resource via `_meta: { ui: { resourceUri: '...' } }`.
   - Form React em `packages/forms/<name>/`; bundler em `scripts/build-forms.ts` gera HTML em `apps/mcp-<dominio>/resources/`.
   - Referência canônica: `apps/mcp-forms/src/mcp/resources/ckd-epi-form.ts` e `apps/mcp-forms/src/mcp/tools/ckd-epi.ts`.

14. **Fechamento (anti-staleness):**

> *Se algum passo deste tutorial não bateu com a realidade, abra PR atualizando este doc. Quem adiciona MCP é quem mantém a doc viva.*

- [ ] **Step 3: Auto-check**

```bash
wc -l docs/architecture/04-adding-mcp-app.md
grep -c "mcp-prescriptions" docs/architecture/04-adding-mcp-app.md
grep -c "exemplo didático\|não existe no repositório" docs/architecture/04-adding-mcp-app.md
```

Expected: `wc -l` entre 200–320; `mcp-prescriptions` ≥ 8 ocorrências; aviso "fictício/exemplo" ≥ 1.

- [ ] **Step 4: Commit**

```bash
git add docs/architecture/04-adding-mcp-app.md
git commit -m "docs(architecture): add 04-adding-mcp-app tutorial with prescriptions example"
```

---

## Task 6: `05-best-practices.md` (parts 1–3)

**Files:**
- Create: `docs/architecture/05-best-practices.md`

- [ ] **Step 1: Verificar referências cruzadas**

```bash
ls ~/.agents/skills/mcp-builder/reference/mcp_best_practices.md
grep -n "SYSTEM_PROMPT" apps/chat/src/chat/orchestrator.ts
grep -n "kind:" packages/mcp-runtime/src/audit/logger.ts || grep -rn "kind:" packages/mcp-runtime/src/audit/
```

- [ ] **Step 2: Escrever o documento** (~200 linhas)

Estrutura obrigatória — três partes:

**Parte 1: Padrões adotados no projeto** (≥ 11 itens; ≤ 5 linhas cada)

Cobrir, na ordem:
1. Naming: tool `snake_case`, namespace `<ns>__<tool>` no aggregator, app `mcp-<dominio>`.
2. Schema: Zod em todo input. Citar exemplo: `apps/mcp-forms/src/mcp/tools/ckd-epi.ts`.
3. Audit logging: kinds + `audit-logs/<app>.ndjson`. Citar `packages/mcp-runtime/src/audit/logger.ts`.
4. UI vs Server tool: critério; UI tem `_meta.ui.resourceUri`.
5. Transport: streamable HTTP stateless.
6. CORS: allowlist explícita em `createMcpApp({ corsOrigins })`.
7. Aggregator lifecycle: fail-open no start; reconnect on `callTool` failure; status `degraded` exposto.
8. Domain layer separada: lógica pura em `src/domain/`.
9. LLM via Databricks: SDK `openai` com `baseURL`. Citar `apps/chat/src/chat/orchestrator.ts:115`.
10. System prompt no chat (não em cada tool description). Citar `orchestrator.ts:8`.
11. Tool descriptions: ação-orientadas, em PT.
12. Prefill sanitization: extração no LLM → sanitizer registry → audit.

**Parte 2: Gap-table — projeto × `mcp-builder` (Anthropic)**

Começar pelo preâmbulo (literal do spec):

- **Por que existe**: transparência (decisão consciente vs. dívida), roteiro de evolução (gaps viram issues), justificar omissões (evita "correções" sem contexto).
- **Como ler**: definir *Alinhado*, *Gap*, *Gap consciente*, *Equivalente*, *N/A* (1 linha cada).
- **Quando atualizar**: (a) novo MCP App, (b) mudança arquitetural, (c) saída da fase POC, (d) atualização da skill `mcp-builder`.

Tabela (literal do spec, 12 linhas):

| Dimensão | mcp-builder recomenda | Projeto hoje | Gap / decisão |
|---|---|---|---|
| Tool naming | prefixo de serviço (`github_create_issue`) | namespace externo (`forms__calculate_ckd_epi`) | Equivalente — `<ns>__` cumpre o papel do prefixo, gerado pelo aggregator |
| Tool annotations | `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint` | Não usados | **Gap** — adicionar nas próximas tools; baixo custo |
| Response format | suporte `json` + `markdown` via param | Só `structuredContent` JSON | **Gap consciente** — POC não precisa de markdown; revisitar se houver consumo humano direto |
| Pagination | `limit`, `has_more`, `next_offset`/`cursor` em listagens | `consultations__list_*` retorna lista inteira | **Gap** — implementar quando dataset crescer; tutorial 04 já mostra o padrão correto |
| Transport | Streamable HTTP stateless para remoto | ✅ stateless HTTP via `mcp-runtime` | Alinhado |
| Input validation | Zod/Pydantic na borda | ✅ Zod em todas as tools | Alinhado |
| Auth | OAuth 2.1 ou API key em ENV | ❌ POC sem auth (local-only) | **Gap consciente** — adicionar antes de qualquer deploy externo |
| DNS rebinding | validar `Origin`, bind 127.0.0.1 | CORS allowlist apenas | **Gap parcial** — aceitável local; revisitar |
| Error handling | erros dentro do `result` + msg acionável | ✅ Aggregator captura, `tool_timeout`, audit | Alinhado |
| Logging em stdio | nunca stdout em stdio | N/A (usamos HTTP) | Não aplicável |
| Testing | functional + integration + security + perf | unit + integration + e2e Playwright | Alinhado para POC; security/perf não cobertos |
| Docs | exemplos práticos + permissões | Spec + plans + este conjunto | Esta documentação fecha o gap |

**Parte 3: Decisões arquiteturais explícitas** (≤ 10 linhas cada)

1. **Multi-MCP por domínio (não monolito)** — isolamento de deploy, fail-open por domínio, ownership por equipe.
2. **LLM no `chat`, não em cada MCP** — MCP é provedor puro de capacidades; orquestração e prompt engineering num único lugar.
3. **Aggregator próprio (não multi-server do MCP SDK)** — controle total sobre namespacing, audit, retry/degraded, prefill, timeouts.
4. **Databricks via OpenAI SDK** — política org (camada padrão de IA da afya parceiro hub); sem perda de capacidade vs. Anthropic direta.
5. **`mcp-runtime` como package** — cada MCP App fica curto; lifecycle (CORS, audit, transport) num só lugar; mudar transporte é mudar um arquivo.

- [ ] **Step 3: Auto-check**

```bash
wc -l docs/architecture/05-best-practices.md
grep -c "^| " docs/architecture/05-best-practices.md  # linhas de tabela
grep -c "^### \|^## " docs/architecture/05-best-practices.md  # seções
```

Expected: `wc -l` entre 170–260; ≥ 12 linhas de tabela (gap-table); ≥ 6 cabeçalhos.

- [ ] **Step 4: Commit**

```bash
git add docs/architecture/05-best-practices.md
git commit -m "docs(architecture): add 05-best-practices with gap-table vs mcp-builder"
```

---

## Task 7: Atualizar `README.md` da raiz

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Ler estado atual do README**

```bash
cat README.md
```

Expected: arquivo existe; seção `## Documentação` aponta para `docs/superpowers/spec/2026-05-05_mcp_form.md` e `docs/adicionar-nova-calculadora.md` (este último será deletado em Task 8).

- [ ] **Step 2: Substituir a seção `## Documentação`**

Trocar:

```markdown
## Documentação

- Spec: `docs/superpowers/spec/2026-05-05_mcp_form.md`
- Planos: `docs/superpowers/plans/`
- Guia "nova calculadora": `docs/adicionar-nova-calculadora.md`
- Resultados da POC: `docs/superpowers/notes/2026-05-05-resultado-criterios.md`
```

Por:

```markdown
## Documentação

- **Arquitetura (referência viva): [`docs/architecture/`](./docs/architecture/README.md)** — comece por aqui
- Specs: `docs/superpowers/spec/`
- Planos: `docs/superpowers/plans/`
- Notas/resultados: `docs/superpowers/notes/`
```

- [ ] **Step 3: Verificar diff**

```bash
git diff README.md
```

Expected: diff mostra só a seção Documentação alterada; nenhuma outra mudança.

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: point root README to new docs/architecture/"
```

---

## Task 8: Deletar `docs/adicionar-nova-calculadora.md` (legacy)

**Files:**
- Delete: `docs/adicionar-nova-calculadora.md`

- [ ] **Step 1: Confirmar que o conteúdo útil migrou**

```bash
grep -l "cockcroft\|cockcroft-gault\|nova calculadora" docs/architecture/04-adding-mcp-app.md
grep -l "_meta.ui.resourceUri\|ui resource\|UI tool" docs/architecture/03-mcp-app.md docs/architecture/04-adding-mcp-app.md
```

Expected: a "Variante: MCP App com UI tool" cobre o caso de calculadoras; conceitos-chave de `_meta.ui.resourceUri` aparecem em 03 e 04.

- [ ] **Step 2: Verificar que nenhum doc do repo ainda referencia o arquivo legado**

```bash
grep -rn "adicionar-nova-calculadora" --include="*.md" .
```

Expected: nenhuma ocorrência além do próprio arquivo. Se aparecer alguma referência, atualizar antes de deletar.

- [ ] **Step 3: Deletar via git rm**

```bash
git rm docs/adicionar-nova-calculadora.md
```

- [ ] **Step 4: Commit**

```bash
git commit -m "docs: drop stale adicionar-nova-calculadora.md (migrated to docs/architecture/04)"
```

---

## Task 9: Revisão final de integridade

**Files:** (sem mudanças esperadas; só verifica)

- [ ] **Step 1: Confirmar estrutura final**

```bash
ls docs/architecture/
```

Expected (ordem alfabética):
```
01-overview.md
02-mcp-router.md
03-mcp-app.md
04-adding-mcp-app.md
05-best-practices.md
README.md
```

- [ ] **Step 2: Verificar que todos os links internos resolvem**

```bash
# Extrai todos os links markdown [texto](./caminho) dentro de docs/architecture/
# e verifica que o arquivo existe
grep -rEho "\[[^]]+\]\(\.\.?/?[^)]+\)" docs/architecture/ | sed -E 's/.*\(([^)]+)\)/\1/' | while read ref; do
  base=$(dirname docs/architecture/README.md)
  abs=$(realpath -m "$base/$ref" 2>/dev/null || echo "$base/$ref")
  test -e "$abs" && echo "OK: $ref" || echo "BROKEN: $ref"
done
```

Expected: todas linhas começam com `OK:`. Se aparecer `BROKEN:`, atualizar o link.

- [ ] **Step 3: Verificar citações `file:line` apontam para arquivos existentes**

```bash
# Lista citações no formato apps/.../*.ts:NNN ou packages/.../*.ts:NNN
grep -rEho "(apps|packages)/[a-zA-Z0-9/_-]+\.(ts|tsx|md|json)(:[0-9]+)?" docs/architecture/ \
  | sort -u \
  | while read ref; do
    file="${ref%:*}"
    test -f "$file" && echo "OK: $ref" || echo "BROKEN: $ref"
  done
```

Expected: todas `OK:`. Se algum arquivo citado não existe mais (ex.: renomeado), corrigir antes de fechar.

- [ ] **Step 4: Renderização mermaid (visual, manual)**

Abrir `docs/architecture/01-overview.md` no GitHub (ou preview do VS Code com extensão mermaid) e confirmar que D1 renderiza. Repetir para D2/D3 em `02-mcp-router.md`, D4/D5 em `03-mcp-app.md`, D6 em `04-adding-mcp-app.md`.

Se algum diagrama não renderiza, abrir o bloco e revisar sintaxe mermaid (geralmente: chaves não fechadas, label com `<br/>` em local errado, ou seta inválida).

- [ ] **Step 5: Se alguma correção foi feita, commit final**

```bash
git status -s docs/architecture/
# Se houver mudanças:
git add docs/architecture/
git commit -m "docs(architecture): fix broken citations and mermaid syntax"
```

Se nenhuma correção foi feita, pular esse commit.

---

## Checklist final do plano

Após executar todas as tasks:

- [ ] `docs/architecture/` tem exatamente 6 arquivos (README + 01–05).
- [ ] `docs/adicionar-nova-calculadora.md` não existe mais.
- [ ] `README.md` da raiz aponta para `docs/architecture/`.
- [ ] Todo diagrama mermaid renderiza no preview do GitHub.
- [ ] Todas as citações `file:line` apontam para arquivos que existem.
- [ ] 9 commits separados (um por task), com mensagens descritivas.

Critérios de sucesso (do spec):

- Dev novo consegue montar o modelo mental do sistema lendo só esses 6 arquivos.
- Adicionar um MCP App seguindo `04-adding-mcp-app.md` leva ≤ 30 min.
- A gap-table torna explícito o que é estado-da-arte / decisão consciente / dívida.
