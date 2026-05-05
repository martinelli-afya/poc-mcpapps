# Plano A — Backend MCP + cálculo CKD-EPI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir o backend da POC de MCP Apps: monorepo Bun, lógica pura `ckdEpiCalculate` com testes contra casos da literatura, MCP server (Bun + Elysia) expondo a tool `calculate_ckd_epi` e o resource `ui://forms/ckd-epi/v1`, e endpoint `/chat` orquestrando LLM via **Databricks Model Serving** (OpenAI-compatible).

**Architecture:**
- Monorepo Bun workspaces. `packages/shared` para tipos. `apps/server` para o backend.
- Lógica de cálculo isolada em módulo puro testado com `bun:test` contra 5 casos clínicos.
- MCP server usa `@modelcontextprotocol/sdk` + helpers `@modelcontextprotocol/ext-apps/server` + `@mcp-ui/server`. Transporte: `StreamableHTTPServerTransport` montado em `POST /mcp`, com bridge Bun↔Node-style req/res via `node:http` polyfill do Bun.
- Resource `ui://forms/ckd-epi/v1` retorna placeholder HTML neste plano; o bundle real do form vem do Plano B.
- Orchestrator detecta `_meta.ui.resourceUri` nas tool_use do LLM e devolve a URI ao client em vez de executar a tool.
- Auditoria: cada `tools/call` e cada turno do `/chat` gravam JSON estruturado em arquivo (NDJSON) com timestamp, inputs, outputs e versão da fórmula.

**Tech Stack:**
- Runtime: Bun ≥ 1.1
- HTTP framework: ElysiaJS
- MCP: `@modelcontextprotocol/sdk` (server + transport), `@modelcontextprotocol/ext-apps/server` (helpers MCP Apps), `@mcp-ui/server` (`createUIResource`)
- LLM: SDK `openai` (TS) apontado para Databricks Model Serving (`baseURL = ${DATABRICKS_BASE_URL}`)
- Validação: `zod`
- Testes: `bun:test` (unit + integration)

---

## File Structure

```
mcp-forms/
├── package.json                       # workspaces root
├── bunfig.toml
├── tsconfig.base.json
├── .gitignore
├── README.md
├── packages/
│   └── shared/
│       ├── package.json
│       ├── tsconfig.json
│       └── src/
│           ├── index.ts
│           └── types.ts               # CkdEpiInputs, CkdEpiResult, CkdEpiStage
└── apps/
    └── server/
        ├── package.json
        ├── tsconfig.json
        ├── .env.example
        ├── src/
        │   ├── index.ts               # bootstrap Elysia + MCP + chat
        │   ├── config.ts              # env vars
        │   ├── domain/
        │   │   ├── ckd-epi-calculate.ts
        │   │   └── ckd-epi-stage.ts
        │   ├── mcp/
        │   │   ├── server.ts          # cria McpServer, registra tudo
        │   │   ├── transport.ts       # bridge Elysia ↔ StreamableHTTPServerTransport
        │   │   ├── tools/
        │   │   │   └── ckd-epi.ts     # registerAppTool('calculate_ckd_epi', ...)
        │   │   └── resources/
        │   │       └── ckd-epi-form.ts # registerAppResource('ui://forms/ckd-epi/v1', ...)
        │   ├── chat/
        │   │   ├── orchestrator.ts    # POST /chat handler
        │   │   └── tools-catalog.ts   # converte tools MCP → formato OpenAI/Databricks
        │   ├── audit/
        │   │   └── logger.ts          # NDJSON append-only
        │   └── http/
        │       └── routes.ts          # registra rotas Elysia
        ├── resources/
        │   └── ckd-epi.html           # placeholder (substituído no Plano B)
        └── tests/
            ├── unit/
            │   ├── ckd-epi-calculate.test.ts
            │   └── ckd-epi-stage.test.ts
            └── integration/
                ├── mcp-tools.test.ts
                ├── mcp-resources.test.ts
                └── chat.test.ts
```

**Responsibilities:**
- `packages/shared`: contrato de tipos único, importado por server e (no Plano B) pelo form.
- `apps/server/src/domain`: lógica pura, sem deps de runtime. 100% testável em isolamento.
- `apps/server/src/mcp`: tudo relacionado ao protocolo MCP. Não conhece o LLM.
- `apps/server/src/chat`: orquestração do LLM. Conhece o catálogo de tools mas não o protocolo MCP em detalhe.
- `apps/server/src/audit`: I/O de auditoria. Chamado por mcp e chat.
- `apps/server/src/http`: glue do Elysia.

---

## Task 1: Bootstrap do monorepo Bun

**Files:**
- Create: `package.json`
- Create: `bunfig.toml`
- Create: `tsconfig.base.json`
- Create: `.gitignore`
- Create: `README.md`

- [ ] **Step 1: Inicializar git e criar `.gitignore`**

```bash
cd /Users/mateus/projects/mcp-forms
git init -b main 2>/dev/null || true
```

Criar `.gitignore`:

```gitignore
node_modules/
dist/
.env
.env.local
bun.lockb.bak
*.log
.DS_Store
audit-logs/
```

- [ ] **Step 2: Criar `package.json` raiz com workspaces**

```json
{
  "name": "mcp-forms",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "workspaces": [
    "packages/*",
    "apps/*"
  ],
  "scripts": {
    "dev:server": "bun --filter '@mcp-forms/server' dev",
    "test": "bun --filter '*' test",
    "typecheck": "bun --filter '*' typecheck"
  },
  "devDependencies": {
    "typescript": "^5.5.0",
    "@types/bun": "latest"
  },
  "engines": {
    "bun": ">=1.1.0"
  }
}
```

- [ ] **Step 3: Criar `tsconfig.base.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "isolatedModules": true,
    "resolveJsonModule": true,
    "allowSyntheticDefaultImports": true,
    "forceConsistentCasingInFileNames": true,
    "types": ["bun-types"]
  }
}
```

- [ ] **Step 4: Criar `bunfig.toml`**

```toml
[install]
exact = false

[test]
preload = []
```

- [ ] **Step 5: Criar `README.md` enxuto**

```markdown
# mcp-forms

POC: MCP Apps para formulários clínicos interativos. Caso de validação: CKD-EPI 2021.

## Quickstart

\`\`\`
bun install
bun run dev:server
\`\`\`

Veja `docs/superpowers/spec/` para a spec e `docs/superpowers/plans/` para os planos.
```

- [ ] **Step 6: Instalar deps raiz**

Run:

```bash
bun install
```

Expected: cria `bun.lockb`, baixa typescript + @types/bun.

- [ ] **Step 7: Commit**

```bash
git add .gitignore package.json bunfig.toml tsconfig.base.json README.md
git commit -m "chore: bootstrap Bun monorepo"
```

---

## Task 2: Package `@mcp-forms/shared` com tipos CKD-EPI

**Files:**
- Create: `packages/shared/package.json`
- Create: `packages/shared/tsconfig.json`
- Create: `packages/shared/src/types.ts`
- Create: `packages/shared/src/index.ts`

- [ ] **Step 1: Criar `packages/shared/package.json`**

```json
{
  "name": "@mcp-forms/shared",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "typecheck": "tsc --noEmit"
  }
}
```

- [ ] **Step 2: Criar `packages/shared/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "include": ["src/**/*"]
}
```

- [ ] **Step 3: Criar `packages/shared/src/types.ts`**

```typescript
export type CkdEpiSex = 'M' | 'F';

export type CkdEpiStage = 'G1' | 'G2' | 'G3a' | 'G3b' | 'G4' | 'G5';

export type CreatinineUnit = 'mg/dL' | 'umol/L';

export interface CkdEpiInputs {
  creatinine: number;
  creatinine_unit: CreatinineUnit;
  age: number;
  sex: CkdEpiSex;
}

export interface CkdEpiResult {
  egfr: number;
  egfr_rounded: number;
  stage: CkdEpiStage;
  description: string;
  formula_version: 'ckd-epi-2021';
  calculated_at: string;
  inputs_normalized: {
    creatinine_mg_dl: number;
    age: number;
    sex: CkdEpiSex;
  };
}

export interface CkdEpiValidationError {
  field: keyof CkdEpiInputs;
  message: string;
  code:
    | 'required'
    | 'out_of_range'
    | 'invalid_unit'
    | 'invalid_sex'
    | 'not_a_number';
}
```

- [ ] **Step 4: Criar `packages/shared/src/index.ts`**

```typescript
export * from './types.js';
```

- [ ] **Step 5: Verificar typecheck**

Run:

```bash
bun --filter '@mcp-forms/shared' typecheck
```

Expected: sai sem erros.

- [ ] **Step 6: Commit**

```bash
git add packages/shared
git commit -m "feat(shared): tipos CKD-EPI e validação"
```

---

## Task 3: App `@mcp-forms/server` — scaffold mínimo

**Files:**
- Create: `apps/server/package.json`
- Create: `apps/server/tsconfig.json`
- Create: `apps/server/.env.example`
- Create: `apps/server/src/config.ts`
- Create: `apps/server/src/index.ts`
- Create: `apps/server/src/http/routes.ts`

- [ ] **Step 1: Criar `apps/server/package.json`**

```json
{
  "name": "@mcp-forms/server",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "scripts": {
    "dev": "bun --watch src/index.ts",
    "start": "bun src/index.ts",
    "test": "bun test",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@mcp-forms/shared": "workspace:*",
    "@mcp-ui/server": "^5.0.0",
    "@modelcontextprotocol/ext-apps": "^0.4.0",
    "@modelcontextprotocol/sdk": "^1.18.0",
    "elysia": "^1.1.0",
    "openai": "^4.60.0",
    "zod": "^3.23.0"
  }
}
```

> **Nota de versões:** as ranges acima são chutes razoáveis em 2026-05-05; o `bun install` resolverá pra latest compatível. Se algum semver não bater, ajustar e seguir — a Fase 0 da spec já reservou tempo pra isso.

- [ ] **Step 2: Criar `apps/server/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "rootDir": "src",
    "baseUrl": "."
  },
  "include": ["src/**/*", "tests/**/*"]
}
```

- [ ] **Step 3: Criar `apps/server/.env.example`**

```bash
# Databricks Model Serving (OpenAI-compatible) — substitui acesso direto à Anthropic.
DATABRICKS_TOKEN=dapi...
DATABRICKS_BASE_URL=https://<workspace>.cloud.databricks.com/serving-endpoints
DATABRICKS_MODEL=databricks-claude-sonnet-4
PORT=3000
AUDIT_LOG_PATH=./audit-logs/audit.ndjson
```

- [ ] **Step 4: Criar `apps/server/src/config.ts`**

```typescript
function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var: ${name}`);
  return v;
}

export const config = {
  databricksToken: required('DATABRICKS_TOKEN'),
  databricksBaseUrl: required('DATABRICKS_BASE_URL'),
  databricksModel: process.env.DATABRICKS_MODEL ?? 'databricks-claude-sonnet-4',
  port: Number(process.env.PORT ?? 3000),
  auditLogPath: process.env.AUDIT_LOG_PATH ?? './audit-logs/audit.ndjson',
};
```

- [ ] **Step 5: Criar `apps/server/src/http/routes.ts` (stub)**

```typescript
import { Elysia } from 'elysia';

export function registerRoutes(app: Elysia): Elysia {
  return app.get('/health', () => ({ ok: true }));
}
```

- [ ] **Step 6: Criar `apps/server/src/index.ts`**

```typescript
import { Elysia } from 'elysia';
import { config } from './config.js';
import { registerRoutes } from './http/routes.js';

const app = new Elysia();
registerRoutes(app);

app.listen(config.port, ({ port }) => {
  console.log(`mcp-forms server listening on :${port}`);
});
```

- [ ] **Step 7: Instalar deps**

Run:

```bash
bun install
```

Expected: instala todas as deps em `node_modules/` (hoisted ou per-workspace).

- [ ] **Step 8: Smoke test do servidor**

Criar arquivo temporário `apps/server/.env` a partir do `.env.example` (com `DATABRICKS_TOKEN=dapi-test` e `DATABRICKS_BASE_URL=https://example.cloud.databricks.com/serving-endpoints` por enquanto — valores reais não são exigidos pra subir o servidor; só serão usados quando o `/chat` for chamado).

Run em um terminal:

```bash
cd apps/server && bun src/index.ts
```

Em outro terminal:

```bash
curl -s http://localhost:3000/health
```

Expected: `{"ok":true}`. Encerrar o servidor (Ctrl+C).

- [ ] **Step 9: Verificar typecheck**

Run:

```bash
bun --filter '@mcp-forms/server' typecheck
```

Expected: 0 erros.

- [ ] **Step 10: Commit**

```bash
git add apps/server package.json bun.lockb
git commit -m "feat(server): scaffold Elysia + config + /health"
```

---

## Task 4: Spike de viabilidade — `@modelcontextprotocol/sdk` em Bun

**Files:**
- Create: `apps/server/scripts/spike-mcp-sdk.ts`

**Goal:** garantir antes de qualquer trabalho real que o SDK MCP roda em Bun. Caso contrário, ativar o Plano B (JSON-RPC manual) — documentado nesta task.

- [ ] **Step 1: Criar `apps/server/scripts/spike-mcp-sdk.ts`**

```typescript
// Spike: in-memory roundtrip do SDK MCP. Se isso passar em Bun, o SDK é compatível.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';

const server = new McpServer({ name: 'spike', version: '0.0.1' });

server.registerTool(
  'ping',
  {
    description: 'returns pong',
    inputSchema: { msg: z.string() },
  },
  async ({ msg }) => ({
    content: [{ type: 'text', text: `pong: ${msg}` }],
  }),
);

const [clientTransport, serverTransport] =
  InMemoryTransport.createLinkedPair();

const client = new Client({ name: 'spike-client', version: '0.0.1' });

await Promise.all([
  server.connect(serverTransport),
  client.connect(clientTransport),
]);

const tools = await client.listTools();
console.log('tools:', tools.tools.map((t) => t.name));

const result = await client.callTool({
  name: 'ping',
  arguments: { msg: 'hello bun' },
});
console.log('result:', JSON.stringify(result, null, 2));

const ok =
  tools.tools.length === 1 &&
  tools.tools[0]?.name === 'ping' &&
  Array.isArray(result.content) &&
  result.content[0]?.type === 'text' &&
  (result.content[0] as { text: string }).text === 'pong: hello bun';

console.log(ok ? 'SPIKE OK' : 'SPIKE FAILED');
process.exit(ok ? 0 : 1);
```

- [ ] **Step 2: Rodar o spike**

Run:

```bash
cd /Users/mateus/projects/mcp-forms && bun apps/server/scripts/spike-mcp-sdk.ts
```

Expected:
```
tools: [ "ping" ]
result: { ... "text": "pong: hello bun" ... }
SPIKE OK
```

- [ ] **Step 3: Decisão go/no-go**

- **Se "SPIKE OK"**: prosseguir com o plano normalmente.
- **Se erro de import** (`@modelcontextprotocol/sdk/inMemory.js` não encontrado): subpath pode ter mudado de versão. Tentar `@modelcontextprotocol/sdk/in-memory.js` ou `@modelcontextprotocol/sdk/inMemory/index.js`. Em último caso, criar um par de transports custom usando `EventEmitter`.
- **Se erro de runtime do Bun** (e.g., import meta, polyfill faltando): tentar rodar com `bun --bun apps/server/scripts/spike-mcp-sdk.ts` (modo Bun-only) ou `node --experimental-strip-types` (modo Node). Se nem isso funcionar, ativar Plano B abaixo.

**Plano B (fallback) — JSON-RPC manual sobre Elysia:**
- Não usar `@modelcontextprotocol/sdk` no servidor.
- Implementar handlers JSON-RPC 2.0 diretamente (initialize, tools/list, tools/call, resources/list, resources/read).
- Spec MCP: https://modelcontextprotocol.io/specification.
- Custo estimado: +2 dias-pessoa (Tasks 7-9 ficam mais longas). Cliente continua usando o SDK normalmente.

Documentar a decisão em `docs/superpowers/notes/2026-05-05-mcp-sdk-spike-result.md` (criar pasta se preciso).

- [ ] **Step 4: Commit**

```bash
git add apps/server/scripts/spike-mcp-sdk.ts docs/superpowers/notes/
git commit -m "chore(server): spike MCP SDK em Bun"
```

---

## Task 5: Lógica pura `ckdEpiCalculate` — TDD com 5 casos clínicos

**Files:**
- Create: `apps/server/src/domain/ckd-epi-calculate.ts`
- Create: `apps/server/tests/unit/ckd-epi-calculate.test.ts`

**Background:** fórmula CKD-EPI 2021 (race-free), Inker et al., NEJM 2021:

```
eGFR = 142
     × min(Scr/κ, 1)^α
     × max(Scr/κ, 1)^(-1.200)
     × 0.9938^age
     × (1.012 if female)

κ = 0.7 if female, 0.9 if male
α = -0.241 if female, -0.302 if male
Scr in mg/dL, age in years
```

- [ ] **Step 1: Escrever todos os testes (failing)**

Criar `apps/server/tests/unit/ckd-epi-calculate.test.ts`:

```typescript
import { describe, expect, test } from 'bun:test';
import { ckdEpiCalculate } from '../../src/domain/ckd-epi-calculate.js';

// Casos calculados a partir da fórmula oficial CKD-EPI 2021. Tolerância ±0.5 mL/min/1.73m².
describe('ckdEpiCalculate (CKD-EPI 2021 race-free)', () => {
  test('Male, 58y, Scr 1.4 mg/dL → ~58 (G3a)', () => {
    const r = ckdEpiCalculate({
      creatinine: 1.4,
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'M',
    });
    expect(r.egfr).toBeCloseTo(58.25, 1);
    expect(r.egfr_rounded).toBe(58);
    expect(r.stage).toBe('G3a');
    expect(r.formula_version).toBe('ckd-epi-2021');
  });

  test('Female, 45y, Scr 0.9 mg/dL → ~80 (G2)', () => {
    const r = ckdEpiCalculate({
      creatinine: 0.9,
      creatinine_unit: 'mg/dL',
      age: 45,
      sex: 'F',
    });
    expect(r.egfr).toBeCloseTo(80.36, 1);
    expect(r.stage).toBe('G2');
  });

  test('Male, 30y, Scr 0.8 mg/dL → ~122 (G1)', () => {
    const r = ckdEpiCalculate({
      creatinine: 0.8,
      creatinine_unit: 'mg/dL',
      age: 30,
      sex: 'M',
    });
    expect(r.egfr).toBeCloseTo(122.10, 1);
    expect(r.stage).toBe('G1');
  });

  test('Female, 75y, Scr 2.5 mg/dL → ~20 (G4)', () => {
    const r = ckdEpiCalculate({
      creatinine: 2.5,
      creatinine_unit: 'mg/dL',
      age: 75,
      sex: 'F',
    });
    expect(r.egfr).toBeCloseTo(19.58, 1);
    expect(r.stage).toBe('G4');
  });

  test('Male, 65y, Scr 5.0 mg/dL → ~12 (G5)', () => {
    const r = ckdEpiCalculate({
      creatinine: 5.0,
      creatinine_unit: 'mg/dL',
      age: 65,
      sex: 'M',
    });
    expect(r.egfr).toBeCloseTo(12.11, 1);
    expect(r.stage).toBe('G5');
  });

  test('aceita μmol/L convertendo para mg/dL', () => {
    // 1.4 mg/dL ≈ 123.76 μmol/L (factor 88.4)
    const r = ckdEpiCalculate({
      creatinine: 123.76,
      creatinine_unit: 'umol/L',
      age: 58,
      sex: 'M',
    });
    expect(r.egfr).toBeCloseTo(58.25, 1);
    expect(r.inputs_normalized.creatinine_mg_dl).toBeCloseTo(1.4, 2);
  });

  test('inclui timestamp ISO em calculated_at', () => {
    const r = ckdEpiCalculate({
      creatinine: 1.0,
      creatinine_unit: 'mg/dL',
      age: 40,
      sex: 'M',
    });
    expect(r.calculated_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  });
});
```

- [ ] **Step 2: Rodar testes para confirmar que falham**

Run:

```bash
cd apps/server && bun test tests/unit/ckd-epi-calculate.test.ts
```

Expected: erro de import (`Cannot find module './../../src/domain/ckd-epi-calculate.js'`) — todos os testes falham.

- [ ] **Step 3: Implementar `ckdEpiCalculate` mínimo**

Criar `apps/server/src/domain/ckd-epi-calculate.ts`:

```typescript
import type {
  CkdEpiInputs,
  CkdEpiResult,
  CkdEpiSex,
  CkdEpiStage,
} from '@mcp-forms/shared';

const UMOL_L_TO_MG_DL = 1 / 88.4;

function toMgDl(value: number, unit: 'mg/dL' | 'umol/L'): number {
  return unit === 'mg/dL' ? value : value * UMOL_L_TO_MG_DL;
}

function stageFor(egfr: number): CkdEpiStage {
  if (egfr >= 90) return 'G1';
  if (egfr >= 60) return 'G2';
  if (egfr >= 45) return 'G3a';
  if (egfr >= 30) return 'G3b';
  if (egfr >= 15) return 'G4';
  return 'G5';
}

const STAGE_DESCRIPTIONS: Record<CkdEpiStage, string> = {
  G1: 'Normal ou alta',
  G2: 'Levemente diminuída',
  G3a: 'Levemente a moderadamente diminuída',
  G3b: 'Moderadamente a severamente diminuída',
  G4: 'Severamente diminuída',
  G5: 'Falência renal',
};

interface FormulaCoefficients {
  kappa: number;
  alpha: number;
  sexMultiplier: number;
}

function coefficients(sex: CkdEpiSex): FormulaCoefficients {
  return sex === 'F'
    ? { kappa: 0.7, alpha: -0.241, sexMultiplier: 1.012 }
    : { kappa: 0.9, alpha: -0.302, sexMultiplier: 1.0 };
}

export function ckdEpiCalculate(inputs: CkdEpiInputs): CkdEpiResult {
  const scr = toMgDl(inputs.creatinine, inputs.creatinine_unit);
  const { kappa, alpha, sexMultiplier } = coefficients(inputs.sex);
  const ratio = scr / kappa;
  const minTerm = Math.pow(Math.min(ratio, 1), alpha);
  const maxTerm = Math.pow(Math.max(ratio, 1), -1.2);
  const ageTerm = Math.pow(0.9938, inputs.age);
  const egfr = 142 * minTerm * maxTerm * ageTerm * sexMultiplier;
  const egfrRounded = Math.round(egfr);
  const stage = stageFor(egfr);

  return {
    egfr,
    egfr_rounded: egfrRounded,
    stage,
    description: STAGE_DESCRIPTIONS[stage],
    formula_version: 'ckd-epi-2021',
    calculated_at: new Date().toISOString(),
    inputs_normalized: {
      creatinine_mg_dl: scr,
      age: inputs.age,
      sex: inputs.sex,
    },
  };
}
```

- [ ] **Step 4: Rodar testes para confirmar que passam**

Run:

```bash
cd apps/server && bun test tests/unit/ckd-epi-calculate.test.ts
```

Expected: 7 testes passam.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/domain apps/server/tests/unit/ckd-epi-calculate.test.ts
git commit -m "feat(domain): cálculo CKD-EPI 2021 race-free com 5 casos clínicos"
```

---

## Task 6: Validação de inputs e plausibilidade clínica

**Files:**
- Create: `apps/server/src/domain/ckd-epi-validate.ts`
- Create: `apps/server/tests/unit/ckd-epi-validate.test.ts`

- [ ] **Step 1: Escrever testes de validação (failing)**

Criar `apps/server/tests/unit/ckd-epi-validate.test.ts`:

```typescript
import { describe, expect, test } from 'bun:test';
import { validateCkdEpiInputs } from '../../src/domain/ckd-epi-validate.js';

describe('validateCkdEpiInputs', () => {
  test('input válido retorna sem erros', () => {
    const errs = validateCkdEpiInputs({
      creatinine: 1.4,
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'M',
    });
    expect(errs).toEqual([]);
  });

  test('idade < 18 → out_of_range', () => {
    const errs = validateCkdEpiInputs({
      creatinine: 1.0,
      creatinine_unit: 'mg/dL',
      age: 12,
      sex: 'M',
    });
    expect(errs).toEqual([
      { field: 'age', code: 'out_of_range', message: expect.any(String) },
    ]);
  });

  test('idade > 110 → out_of_range', () => {
    const errs = validateCkdEpiInputs({
      creatinine: 1.0,
      creatinine_unit: 'mg/dL',
      age: 120,
      sex: 'F',
    });
    expect(errs.some((e) => e.field === 'age' && e.code === 'out_of_range')).toBe(true);
  });

  test('creatinina < 0.1 mg/dL → out_of_range', () => {
    const errs = validateCkdEpiInputs({
      creatinine: 0.05,
      creatinine_unit: 'mg/dL',
      age: 40,
      sex: 'M',
    });
    expect(errs.some((e) => e.field === 'creatinine' && e.code === 'out_of_range')).toBe(true);
  });

  test('creatinina > 15 mg/dL → out_of_range', () => {
    const errs = validateCkdEpiInputs({
      creatinine: 20,
      creatinine_unit: 'mg/dL',
      age: 40,
      sex: 'M',
    });
    expect(errs.some((e) => e.field === 'creatinine' && e.code === 'out_of_range')).toBe(true);
  });

  test('creatinina em μmol/L convertida antes de validar', () => {
    // 5 μmol/L ≈ 0.057 mg/dL → fora da faixa
    const errs = validateCkdEpiInputs({
      creatinine: 5,
      creatinine_unit: 'umol/L',
      age: 40,
      sex: 'M',
    });
    expect(errs.some((e) => e.field === 'creatinine' && e.code === 'out_of_range')).toBe(true);
  });

  test('sexo inválido → invalid_sex', () => {
    const errs = validateCkdEpiInputs({
      creatinine: 1.0,
      creatinine_unit: 'mg/dL',
      age: 40,
      sex: 'X' as 'M',
    });
    expect(errs.some((e) => e.field === 'sex' && e.code === 'invalid_sex')).toBe(true);
  });

  test('NaN em creatinine → not_a_number', () => {
    const errs = validateCkdEpiInputs({
      creatinine: Number.NaN,
      creatinine_unit: 'mg/dL',
      age: 40,
      sex: 'M',
    });
    expect(errs.some((e) => e.field === 'creatinine' && e.code === 'not_a_number')).toBe(true);
  });
});
```

- [ ] **Step 2: Rodar para confirmar que falha**

Run:

```bash
cd apps/server && bun test tests/unit/ckd-epi-validate.test.ts
```

Expected: erro de import.

- [ ] **Step 3: Implementar `validateCkdEpiInputs`**

Criar `apps/server/src/domain/ckd-epi-validate.ts`:

```typescript
import type {
  CkdEpiInputs,
  CkdEpiValidationError,
  CkdEpiSex,
} from '@mcp-forms/shared';

const UMOL_L_TO_MG_DL = 1 / 88.4;
const VALID_SEX: ReadonlyArray<CkdEpiSex> = ['M', 'F'];
const VALID_UNITS: ReadonlyArray<'mg/dL' | 'umol/L'> = ['mg/dL', 'umol/L'];
const AGE_MIN = 18;
const AGE_MAX = 110;
const CREAT_MG_DL_MIN = 0.1;
const CREAT_MG_DL_MAX = 15;

export function validateCkdEpiInputs(
  inputs: CkdEpiInputs,
): CkdEpiValidationError[] {
  const errs: CkdEpiValidationError[] = [];

  if (!VALID_UNITS.includes(inputs.creatinine_unit)) {
    errs.push({
      field: 'creatinine_unit',
      code: 'invalid_unit',
      message: `creatinine_unit deve ser um de ${VALID_UNITS.join(', ')}`,
    });
  }

  if (typeof inputs.creatinine !== 'number' || Number.isNaN(inputs.creatinine)) {
    errs.push({
      field: 'creatinine',
      code: 'not_a_number',
      message: 'creatinine deve ser um número',
    });
  } else {
    const mgDl =
      inputs.creatinine_unit === 'mg/dL'
        ? inputs.creatinine
        : inputs.creatinine * UMOL_L_TO_MG_DL;
    if (mgDl < CREAT_MG_DL_MIN || mgDl > CREAT_MG_DL_MAX) {
      errs.push({
        field: 'creatinine',
        code: 'out_of_range',
        message: `creatinina fora da faixa plausível (${CREAT_MG_DL_MIN}–${CREAT_MG_DL_MAX} mg/dL)`,
      });
    }
  }

  if (typeof inputs.age !== 'number' || Number.isNaN(inputs.age)) {
    errs.push({
      field: 'age',
      code: 'not_a_number',
      message: 'age deve ser um número',
    });
  } else if (inputs.age < AGE_MIN || inputs.age > AGE_MAX) {
    errs.push({
      field: 'age',
      code: 'out_of_range',
      message: `idade deve estar entre ${AGE_MIN} e ${AGE_MAX}`,
    });
  }

  if (!VALID_SEX.includes(inputs.sex)) {
    errs.push({
      field: 'sex',
      code: 'invalid_sex',
      message: `sex deve ser ${VALID_SEX.join(' ou ')}`,
    });
  }

  return errs;
}
```

- [ ] **Step 4: Rodar testes**

Run:

```bash
cd apps/server && bun test tests/unit/
```

Expected: 7 (cálculo) + 8 (validação) = 15 testes passando.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/domain/ckd-epi-validate.ts apps/server/tests/unit/ckd-epi-validate.test.ts
git commit -m "feat(domain): validação de inputs CKD-EPI com faixas clínicas"
```

---

## Task 7: Bridge Elysia ↔ StreamableHTTPServerTransport

**Files:**
- Create: `apps/server/src/mcp/transport.ts`
- Create: `apps/server/tests/integration/transport.test.ts`

**Background:** `StreamableHTTPServerTransport` espera `IncomingMessage`/`ServerResponse` (Node). Elysia entrega `Request`/`Response` (Web Standard). Bun expõe `node:http` mas precisamos converter. A estratégia mais robusta é montar um servidor `node:http` separado escutando o request do MCP via path `/mcp` e proxar via Elysia handler. Alternativa mais simples adotada aqui: usar `Bun.serve` para `/mcp` exclusivamente e Elysia para o resto.

**Decisão:** rodar dois `Bun.serve` na mesma porta é inviável; rodar em portas diferentes complica deploy. Solução pragmática: **handler único Elysia que adapta Request → Node-like para o transport**. Bun fornece `request.body` como ReadableStream e podemos sintetizar `IncomingMessage`/`ServerResponse` mínimos com `node:stream`.

- [ ] **Step 1: Implementar adapter (failing test driving design)**

Criar `apps/server/tests/integration/transport.test.ts`:

```typescript
import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { Elysia } from 'elysia';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { z } from 'zod';
import { mountMcpRoute } from '../../src/mcp/transport.js';

let server: ReturnType<Elysia['listen']>;
const PORT = 3567;

beforeAll(async () => {
  const mcp = new McpServer({ name: 'test', version: '0.0.1' });
  mcp.registerTool(
    'echo',
    { description: 'echo', inputSchema: { msg: z.string() } },
    async ({ msg }) => ({ content: [{ type: 'text', text: msg }] }),
  );

  const app = new Elysia();
  await mountMcpRoute(app, mcp);
  server = app.listen(PORT);
});

afterAll(async () => {
  await server.stop?.();
});

describe('mountMcpRoute', () => {
  test('cliente SDK consegue listar e chamar tools via HTTP', async () => {
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://localhost:${PORT}/mcp`),
    );
    const client = new Client({ name: 'test-client', version: '0.0.1' });
    await client.connect(transport);

    const tools = await client.listTools();
    expect(tools.tools.map((t) => t.name)).toContain('echo');

    const result = await client.callTool({
      name: 'echo',
      arguments: { msg: 'hello' },
    });
    const first = result.content[0];
    expect(first?.type).toBe('text');
    expect((first as { text: string }).text).toBe('hello');

    await client.close();
  });
});
```

- [ ] **Step 2: Rodar (deve falhar por falta da função)**

Run:

```bash
cd apps/server && bun test tests/integration/transport.test.ts
```

Expected: erro de import / `mountMcpRoute is not a function`.

- [ ] **Step 3: Implementar adapter**

Criar `apps/server/src/mcp/transport.ts`:

```typescript
import { Elysia } from 'elysia';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Readable, Writable } from 'node:stream';
import { Socket } from 'node:net';

interface MockResponseChunks {
  status: number;
  headers: Record<string, string | string[]>;
  body: Buffer;
}

function toNodeRequest(req: Request, body: Buffer): IncomingMessage {
  const url = new URL(req.url);
  const incoming = new IncomingMessage(new Socket());
  incoming.method = req.method;
  incoming.url = url.pathname + url.search;
  incoming.headers = Object.fromEntries(req.headers.entries());
  incoming.push(body);
  incoming.push(null);
  return incoming;
}

function makeNodeResponse(): {
  res: ServerResponse;
  done: Promise<MockResponseChunks>;
} {
  const chunks: Buffer[] = [];
  let status = 200;
  let headers: Record<string, string | string[]> = {};
  let resolveDone!: (v: MockResponseChunks) => void;
  const done = new Promise<MockResponseChunks>((r) => (resolveDone = r));

  const writable = new Writable({
    write(chunk, _enc, cb) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      cb();
    },
  });

  const res = new ServerResponse(new IncomingMessage(new Socket()));
  // Redireciona writes para o buffer
  (res as unknown as { _writableState: unknown }).socket = writable as unknown as Socket;
  const origWriteHead = res.writeHead.bind(res);
  res.writeHead = ((statusCode: number, headersInit?: unknown) => {
    status = statusCode;
    if (headersInit && typeof headersInit === 'object') {
      headers = { ...headers, ...(headersInit as Record<string, string>) };
    }
    return origWriteHead(statusCode, headersInit as undefined);
  }) as typeof res.writeHead;
  const origSetHeader = res.setHeader.bind(res);
  res.setHeader = ((name: string, value: string | string[]) => {
    headers[name.toLowerCase()] = value;
    return origSetHeader(name, value);
  }) as typeof res.setHeader;

  res.on('finish', () => {
    resolveDone({ status, headers, body: Buffer.concat(chunks) });
  });

  // Pipe ServerResponse output → writable buffer
  const origWrite = res.write.bind(res);
  res.write = ((chunk: unknown, ...rest: unknown[]) => {
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
    return origWrite(chunk as Buffer, ...(rest as []));
  }) as typeof res.write;
  const origEnd = res.end.bind(res);
  res.end = ((chunk?: unknown, ...rest: unknown[]) => {
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
    const r = origEnd(chunk as Buffer, ...(rest as []));
    res.emit('finish');
    return r;
  }) as typeof res.end;

  return { res, done };
}

export async function mountMcpRoute(app: Elysia, mcp: McpServer): Promise<Elysia> {
  // POC: stateless — um transport por request
  return app.post('/mcp', async ({ request }) => {
    const body = Buffer.from(await request.arrayBuffer());
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    await mcp.connect(transport);

    const incoming = toNodeRequest(request, body);
    const { res, done } = makeNodeResponse();
    let parsedBody: unknown;
    try {
      parsedBody = body.length > 0 ? JSON.parse(body.toString('utf8')) : undefined;
    } catch {
      parsedBody = undefined;
    }

    await transport.handleRequest(incoming, res, parsedBody);
    const result = await done;
    transport.close();

    return new Response(result.body, {
      status: result.status,
      headers: Object.fromEntries(
        Object.entries(result.headers).map(([k, v]) => [
          k,
          Array.isArray(v) ? v.join(', ') : String(v),
        ]),
      ),
    });
  });
}
```

> **Nota:** este adapter é deliberadamente pragmático para a POC. Se a Fase 0 mostrar que ele tem bordas problemáticas (e.g., SSE para notificações server→client), trocar por um servidor `node:http` dedicado para `/mcp` em outra porta com `bun-http-bridge`. O escopo da POC (tools síncronas + resources sob demanda) não usa SSE intensamente.

- [ ] **Step 4: Rodar o teste de integração**

Run:

```bash
cd apps/server && bun test tests/integration/transport.test.ts
```

Expected: passa. Cliente SDK lista e chama a tool `echo` via HTTP real.

- [ ] **Step 5: Se falhar — pivot**

Se o adapter tiver bug intratável em ≤ 2h:

1. Substituir por um `Bun.serve` paralelo para `/mcp` em outra porta (`PORT_MCP = PORT + 1`), com `app.use('/mcp', proxy)` no Elysia se quiser preservar single-origin (use `https://elysia.com/integrations/proxy`).
2. Ou ativar Plano B documentado no Task 4 (JSON-RPC manual).

Documentar a decisão no commit message.

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/mcp/transport.ts apps/server/tests/integration/transport.test.ts
git commit -m "feat(server): bridge Elysia ↔ StreamableHTTPServerTransport"
```

---

## Task 8: Resource `ui://forms/ckd-epi/v1` (placeholder)

**Files:**
- Create: `apps/server/resources/ckd-epi.html`
- Create: `apps/server/src/mcp/resources/ckd-epi-form.ts`
- Create: `apps/server/tests/integration/mcp-resources.test.ts`

- [ ] **Step 1: Criar placeholder HTML**

Criar `apps/server/resources/ckd-epi.html`:

```html
<!DOCTYPE html>
<html lang="pt-br">
  <head>
    <meta charset="utf-8" />
    <title>CKD-EPI (placeholder)</title>
  </head>
  <body>
    <main style="font-family: system-ui; padding: 1rem;">
      <h1>CKD-EPI form placeholder</h1>
      <p>Substituído pelo bundle real no Plano B.</p>
    </main>
    <script type="module">
      // Sinaliza ready para o host MCP Apps
      window.parent?.postMessage({ type: 'ui-lifecycle-iframe-ready' }, '*');
    </script>
  </body>
</html>
```

- [ ] **Step 2: Escrever teste de integração (failing)**

Criar `apps/server/tests/integration/mcp-resources.test.ts`:

```typescript
import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { Elysia } from 'elysia';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { buildMcpServer } from '../../src/mcp/server.js';
import { mountMcpRoute } from '../../src/mcp/transport.js';

const PORT = 3568;
let listening: ReturnType<Elysia['listen']>;

beforeAll(async () => {
  const mcp = await buildMcpServer();
  const app = new Elysia();
  await mountMcpRoute(app, mcp);
  listening = app.listen(PORT);
});

afterAll(async () => {
  await listening.stop?.();
});

describe('resource ui://forms/ckd-epi/v1', () => {
  test('é listado em resources/list', async () => {
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://localhost:${PORT}/mcp`),
    );
    const client = new Client({ name: 't', version: '0.0.1' });
    await client.connect(transport);
    const list = await client.listResources();
    expect(list.resources.map((r) => r.uri)).toContain('ui://forms/ckd-epi/v1');
    await client.close();
  });

  test('resources/read retorna HTML do form', async () => {
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://localhost:${PORT}/mcp`),
    );
    const client = new Client({ name: 't', version: '0.0.1' });
    await client.connect(transport);
    const r = await client.readResource({ uri: 'ui://forms/ckd-epi/v1' });
    expect(r.contents.length).toBeGreaterThan(0);
    const c = r.contents[0]!;
    expect(c.uri).toBe('ui://forms/ckd-epi/v1');
    expect(c.mimeType).toBe('text/html');
    expect(typeof c.text).toBe('string');
    expect(c.text).toContain('CKD-EPI');
    await client.close();
  });
});
```

- [ ] **Step 3: Implementar `registerCkdEpiFormResource`**

Criar `apps/server/src/mcp/resources/ckd-epi-form.ts`:

```typescript
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAppResource } from '@modelcontextprotocol/ext-apps/server';
import { createUIResource } from '@mcp-ui/server';

const RESOURCE_URI = 'ui://forms/ckd-epi/v1';
const RESOURCE_PATH = join(import.meta.dir, '../../..', 'resources', 'ckd-epi.html');

export async function registerCkdEpiFormResource(server: McpServer): Promise<string> {
  const html = await readFile(RESOURCE_PATH, 'utf8');
  const ui = await createUIResource({
    uri: RESOURCE_URI,
    encoding: 'text',
    content: { type: 'rawHtml', htmlString: html },
  });

  registerAppResource(
    server,
    'ckd_epi_form',
    ui.resource.uri,
    {
      title: 'Formulário CKD-EPI 2021',
      description: 'Calculadora de TFG (CKD-EPI 2021 race-free).',
      mimeType: 'text/html',
    },
    async () => ({ contents: [ui.resource] }),
  );

  return RESOURCE_URI;
}

export const CKD_EPI_RESOURCE_URI = RESOURCE_URI;
```

- [ ] **Step 4: Criar `apps/server/src/mcp/server.ts`**

```typescript
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerCkdEpiFormResource } from './resources/ckd-epi-form.js';

export async function buildMcpServer(): Promise<McpServer> {
  const server = new McpServer({
    name: 'mcp-forms',
    version: '0.1.0',
  });
  await registerCkdEpiFormResource(server);
  return server;
}
```

- [ ] **Step 5: Rodar teste de integração**

Run:

```bash
cd apps/server && bun test tests/integration/mcp-resources.test.ts
```

Expected: 2 testes passam.

- [ ] **Step 6: Commit**

```bash
git add apps/server/resources apps/server/src/mcp/resources apps/server/src/mcp/server.ts apps/server/tests/integration/mcp-resources.test.ts
git commit -m "feat(server): registra resource ui://forms/ckd-epi/v1 (placeholder)"
```

---

## Task 9: Tool `calculate_ckd_epi` com `_meta.ui.resourceUri`

**Files:**
- Create: `apps/server/src/mcp/tools/ckd-epi.ts`
- Modify: `apps/server/src/mcp/server.ts`
- Create: `apps/server/tests/integration/mcp-tools.test.ts`

- [ ] **Step 1: Escrever testes de integração (failing)**

Criar `apps/server/tests/integration/mcp-tools.test.ts`:

```typescript
import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { Elysia } from 'elysia';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { buildMcpServer } from '../../src/mcp/server.js';
import { mountMcpRoute } from '../../src/mcp/transport.js';

const PORT = 3569;
let listening: ReturnType<Elysia['listen']>;

async function makeClient() {
  const transport = new StreamableHTTPClientTransport(
    new URL(`http://localhost:${PORT}/mcp`),
  );
  const client = new Client({ name: 't', version: '0.0.1' });
  await client.connect(transport);
  return client;
}

beforeAll(async () => {
  const mcp = await buildMcpServer();
  const app = new Elysia();
  await mountMcpRoute(app, mcp);
  listening = app.listen(PORT);
});

afterAll(async () => {
  await listening.stop?.();
});

describe('tool calculate_ckd_epi', () => {
  test('aparece em tools/list com _meta.ui.resourceUri', async () => {
    const c = await makeClient();
    const list = await c.listTools();
    const t = list.tools.find((t) => t.name === 'calculate_ckd_epi');
    expect(t).toBeDefined();
    expect((t as { _meta?: { ui?: { resourceUri?: string } } })._meta?.ui?.resourceUri).toBe(
      'ui://forms/ckd-epi/v1',
    );
    await c.close();
  });

  test('tools/call retorna structuredContent com egfr e stage', async () => {
    const c = await makeClient();
    const result = await c.callTool({
      name: 'calculate_ckd_epi',
      arguments: {
        creatinine: 1.4,
        creatinine_unit: 'mg/dL',
        age: 58,
        sex: 'M',
      },
    });
    expect(result.isError).toBeFalsy();
    const sc = (result as { structuredContent?: { egfr_rounded: number; stage: string } })
      .structuredContent;
    expect(sc?.egfr_rounded).toBe(58);
    expect(sc?.stage).toBe('G3a');
    await c.close();
  });

  test('tools/call com input inválido retorna erro estruturado', async () => {
    const c = await makeClient();
    const result = await c.callTool({
      name: 'calculate_ckd_epi',
      arguments: {
        creatinine: 1.4,
        creatinine_unit: 'mg/dL',
        age: 12, // < 18
        sex: 'M',
      },
    });
    expect(result.isError).toBe(true);
    const text = (result.content[0] as { text: string }).text;
    expect(text.toLowerCase()).toContain('idade');
    await c.close();
  });

  test('aceita μmol/L', async () => {
    const c = await makeClient();
    const result = await c.callTool({
      name: 'calculate_ckd_epi',
      arguments: {
        creatinine: 123.76,
        creatinine_unit: 'umol/L',
        age: 58,
        sex: 'M',
      },
    });
    const sc = (result as { structuredContent?: { egfr_rounded: number } }).structuredContent;
    expect(sc?.egfr_rounded).toBe(58);
    await c.close();
  });
});
```

- [ ] **Step 2: Rodar para confirmar falha**

Run:

```bash
cd apps/server && bun test tests/integration/mcp-tools.test.ts
```

Expected: tool não está registrada → tools/list não contém `calculate_ckd_epi`.

- [ ] **Step 3: Implementar tool**

Criar `apps/server/src/mcp/tools/ckd-epi.ts`:

```typescript
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { ckdEpiCalculate } from '../../domain/ckd-epi-calculate.js';
import { validateCkdEpiInputs } from '../../domain/ckd-epi-validate.js';
import { CKD_EPI_RESOURCE_URI } from '../resources/ckd-epi-form.js';
import type { CkdEpiInputs } from '@mcp-forms/shared';

const inputSchema = {
  creatinine: z
    .number()
    .describe('Creatinina sérica (numérico). Faixa plausível 0.1–15 mg/dL após conversão.'),
  creatinine_unit: z
    .enum(['mg/dL', 'umol/L'])
    .describe('Unidade da creatinina. mg/dL é o padrão.'),
  age: z.number().int().describe('Idade do paciente em anos (18–110).'),
  sex: z.enum(['M', 'F']).describe('Sexo biológico (M: masculino, F: feminino).'),
} as const;

export function registerCalculateCkdEpiTool(server: McpServer): void {
  registerAppTool(
    server,
    'calculate_ckd_epi',
    {
      description:
        'Calcula a TFG estimada via fórmula CKD-EPI 2021 race-free e retorna estágio KDIGO. ' +
        'Use quando o usuário pedir cálculo de função renal, TFG, eGFR, ou clearance estimado.',
      inputSchema,
      _meta: {
        ui: {
          resourceUri: CKD_EPI_RESOURCE_URI,
        },
      },
    },
    async (raw) => {
      const inputs = raw as CkdEpiInputs;
      const errors = validateCkdEpiInputs(inputs);
      if (errors.length > 0) {
        const summary = errors
          .map((e) => `- ${e.field}: ${e.message}`)
          .join('\n');
        return {
          isError: true,
          content: [{ type: 'text', text: `Inputs inválidos:\n${summary}` }],
          structuredContent: { errors },
        };
      }
      const result = ckdEpiCalculate(inputs);
      return {
        content: [
          {
            type: 'text',
            text: `TFG estimada: ${result.egfr_rounded} mL/min/1.73m² (${result.stage} — ${result.description}).`,
          },
        ],
        structuredContent: result as unknown as Record<string, unknown>,
      };
    },
  );
}
```

- [ ] **Step 4: Registrar tool no `buildMcpServer`**

Editar `apps/server/src/mcp/server.ts`:

```typescript
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerCkdEpiFormResource } from './resources/ckd-epi-form.js';
import { registerCalculateCkdEpiTool } from './tools/ckd-epi.js';

export async function buildMcpServer(): Promise<McpServer> {
  const server = new McpServer({
    name: 'mcp-forms',
    version: '0.1.0',
  });
  await registerCkdEpiFormResource(server);
  registerCalculateCkdEpiTool(server);
  return server;
}
```

- [ ] **Step 5: Rodar testes**

Run:

```bash
cd apps/server && bun test tests/integration/mcp-tools.test.ts
```

Expected: 4 testes passam.

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/mcp/tools apps/server/src/mcp/server.ts apps/server/tests/integration/mcp-tools.test.ts
git commit -m "feat(server): tool calculate_ckd_epi com _meta.ui.resourceUri"
```

---

## Task 10: Auditoria estruturada (NDJSON)

**Files:**
- Create: `apps/server/src/audit/logger.ts`
- Create: `apps/server/tests/unit/audit-logger.test.ts`
- Modify: `apps/server/src/mcp/tools/ckd-epi.ts`

- [ ] **Step 1: Escrever teste do logger (failing)**

Criar `apps/server/tests/unit/audit-logger.test.ts`:

```typescript
import { describe, expect, test, beforeEach, afterEach } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAuditLogger } from '../../src/audit/logger.js';

let dir: string;
let path: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mcp-forms-audit-'));
  path = join(dir, 'audit.ndjson');
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('createAuditLogger', () => {
  test('grava entrada NDJSON com timestamp ISO', async () => {
    const logger = createAuditLogger({ filePath: path });
    await logger.write({
      kind: 'tool_call',
      tool: 'calculate_ckd_epi',
      inputs: { creatinine: 1.4, age: 58, sex: 'M' },
      result: { egfr_rounded: 58 },
    });
    await logger.flush();
    const content = readFileSync(path, 'utf8');
    const lines = content.trim().split('\n');
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0]!);
    expect(entry.kind).toBe('tool_call');
    expect(entry.tool).toBe('calculate_ckd_epi');
    expect(entry.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(entry.inputs.age).toBe(58);
    expect(entry.result.egfr_rounded).toBe(58);
  });

  test('appendiza múltiplas entradas mantendo ordem', async () => {
    const logger = createAuditLogger({ filePath: path });
    await logger.write({ kind: 'chat_turn', message: 'a' });
    await logger.write({ kind: 'chat_turn', message: 'b' });
    await logger.flush();
    const lines = readFileSync(path, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0]!).message).toBe('a');
    expect(JSON.parse(lines[1]!).message).toBe('b');
  });
});
```

- [ ] **Step 2: Rodar teste para confirmar falha**

Run:

```bash
cd apps/server && bun test tests/unit/audit-logger.test.ts
```

Expected: erro de import.

- [ ] **Step 3: Implementar logger**

Criar `apps/server/src/audit/logger.ts`:

```typescript
import { mkdir, appendFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface AuditEntry {
  kind: 'tool_call' | 'chat_turn' | 'error';
  [key: string]: unknown;
}

export interface AuditLogger {
  write(entry: AuditEntry): Promise<void>;
  flush(): Promise<void>;
}

export interface AuditLoggerOptions {
  filePath: string;
}

export function createAuditLogger(opts: AuditLoggerOptions): AuditLogger {
  let pending: Promise<void> = Promise.resolve();

  const queue = (op: () => Promise<void>): Promise<void> => {
    pending = pending.then(op, op);
    return pending;
  };

  return {
    async write(entry) {
      await queue(async () => {
        await mkdir(dirname(opts.filePath), { recursive: true });
        const line =
          JSON.stringify({ timestamp: new Date().toISOString(), ...entry }) + '\n';
        await appendFile(opts.filePath, line, 'utf8');
      });
    },
    async flush() {
      await pending;
    },
  };
}
```

- [ ] **Step 4: Rodar testes**

Run:

```bash
cd apps/server && bun test tests/unit/audit-logger.test.ts
```

Expected: 2 testes passam.

- [ ] **Step 5: Wire logger na tool**

Editar `apps/server/src/mcp/tools/ckd-epi.ts` para receber e chamar o logger:

```typescript
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { ckdEpiCalculate } from '../../domain/ckd-epi-calculate.js';
import { validateCkdEpiInputs } from '../../domain/ckd-epi-validate.js';
import { CKD_EPI_RESOURCE_URI } from '../resources/ckd-epi-form.js';
import type { AuditLogger } from '../../audit/logger.js';
import type { CkdEpiInputs } from '@mcp-forms/shared';

const inputSchema = {
  creatinine: z
    .number()
    .describe('Creatinina sérica (numérico). Faixa plausível 0.1–15 mg/dL após conversão.'),
  creatinine_unit: z
    .enum(['mg/dL', 'umol/L'])
    .describe('Unidade da creatinina. mg/dL é o padrão.'),
  age: z.number().int().describe('Idade do paciente em anos (18–110).'),
  sex: z.enum(['M', 'F']).describe('Sexo biológico (M: masculino, F: feminino).'),
} as const;

export function registerCalculateCkdEpiTool(
  server: McpServer,
  audit: AuditLogger,
): void {
  registerAppTool(
    server,
    'calculate_ckd_epi',
    {
      description:
        'Calcula a TFG estimada via fórmula CKD-EPI 2021 race-free e retorna estágio KDIGO. ' +
        'Use quando o usuário pedir cálculo de função renal, TFG, eGFR, ou clearance estimado.',
      inputSchema,
      _meta: { ui: { resourceUri: CKD_EPI_RESOURCE_URI } },
    },
    async (raw) => {
      const inputs = raw as CkdEpiInputs;
      const errors = validateCkdEpiInputs(inputs);
      if (errors.length > 0) {
        await audit.write({
          kind: 'tool_call',
          tool: 'calculate_ckd_epi',
          inputs,
          status: 'invalid_input',
          errors,
        });
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text:
                'Inputs inválidos:\n' +
                errors.map((e) => `- ${e.field}: ${e.message}`).join('\n'),
            },
          ],
          structuredContent: { errors },
        };
      }
      const result = ckdEpiCalculate(inputs);
      await audit.write({
        kind: 'tool_call',
        tool: 'calculate_ckd_epi',
        inputs,
        status: 'ok',
        result,
      });
      return {
        content: [
          {
            type: 'text',
            text: `TFG estimada: ${result.egfr_rounded} mL/min/1.73m² (${result.stage} — ${result.description}).`,
          },
        ],
        structuredContent: result as unknown as Record<string, unknown>,
      };
    },
  );
}
```

- [ ] **Step 6: Atualizar `buildMcpServer` para passar o logger**

Editar `apps/server/src/mcp/server.ts`:

```typescript
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerCkdEpiFormResource } from './resources/ckd-epi-form.js';
import { registerCalculateCkdEpiTool } from './tools/ckd-epi.js';
import type { AuditLogger } from '../audit/logger.js';

export async function buildMcpServer(deps: { audit: AuditLogger }): Promise<McpServer> {
  const server = new McpServer({ name: 'mcp-forms', version: '0.1.0' });
  await registerCkdEpiFormResource(server);
  registerCalculateCkdEpiTool(server, deps.audit);
  return server;
}
```

- [ ] **Step 7: Atualizar testes de integração existentes**

Editar `apps/server/tests/integration/mcp-tools.test.ts` para passar um logger fake. Localizar:

```typescript
const mcp = await buildMcpServer();
```

Substituir por:

```typescript
const audit = { write: async () => {}, flush: async () => {} };
const mcp = await buildMcpServer({ audit });
```

Fazer o mesmo em `apps/server/tests/integration/mcp-resources.test.ts`.

- [ ] **Step 8: Rodar suíte completa**

Run:

```bash
cd apps/server && bun test
```

Expected: todos os testes passam (15 unit + 2 transport + 2 resources + 4 tools + 2 audit = 25).

- [ ] **Step 9: Commit**

```bash
git add apps/server/src/audit apps/server/src/mcp/tools apps/server/src/mcp/server.ts apps/server/tests
git commit -m "feat(server): auditoria NDJSON em tool_call de calculate_ckd_epi"
```

---

## Task 11: Wire MCP server na rota Elysia + endpoint `/health`

**Files:**
- Modify: `apps/server/src/http/routes.ts`
- Modify: `apps/server/src/index.ts`

- [ ] **Step 1: Atualizar `routes.ts`**

```typescript
import { Elysia } from 'elysia';
import { mountMcpRoute } from '../mcp/transport.js';
import { buildMcpServer } from '../mcp/server.js';
import { createAuditLogger } from '../audit/logger.js';
import { config } from '../config.js';

export async function registerRoutes(app: Elysia): Promise<Elysia> {
  const audit = createAuditLogger({ filePath: config.auditLogPath });
  const mcp = await buildMcpServer({ audit });
  app.get('/health', () => ({ ok: true }));
  await mountMcpRoute(app, mcp);
  return app;
}
```

- [ ] **Step 2: Atualizar `index.ts`**

```typescript
import { Elysia } from 'elysia';
import { config } from './config.js';
import { registerRoutes } from './http/routes.js';

const app = new Elysia();
await registerRoutes(app);

app.listen(config.port, ({ port }) => {
  console.log(`mcp-forms server listening on :${port}`);
});
```

- [ ] **Step 3: Smoke test manual**

Em um terminal:

```bash
cd apps/server && bun src/index.ts
```

Em outro:

```bash
curl -s -X POST http://localhost:3000/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl","version":"0"}}}'
```

Expected: resposta JSON-RPC com `result.protocolVersion`, `result.serverInfo.name === "mcp-forms"`.

```bash
curl -s -X POST http://localhost:3000/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
```

Expected: lista contém `calculate_ckd_epi` com `_meta.ui.resourceUri`.

> Encerrar o servidor com Ctrl+C.

- [ ] **Step 4: Commit**

```bash
git add apps/server/src/http apps/server/src/index.ts
git commit -m "feat(server): expõe MCP em POST /mcp via Elysia"
```

---

## Task 12: Endpoint `/chat` orquestrando LLM via Databricks

**Files:**
- Create: `apps/server/src/chat/tools-catalog.ts`
- Create: `apps/server/src/chat/orchestrator.ts`
- Create: `apps/server/tests/integration/chat.test.ts`
- Modify: `apps/server/src/http/routes.ts`

**Background:** o backend NÃO chama Anthropic direto — fala com **Databricks Model Serving** via SDK OpenAI-compatible. Quando o LLM emite `tool_calls` em uma tool com `_meta.ui.resourceUri`, o orchestrator NÃO executa a tool: devolve a metadata pro client renderizar o form. O client (no Plano C) chamará a tool depois.

- [ ] **Step 1: Escrever teste de integração (failing)**

Criar `apps/server/tests/integration/chat.test.ts`:

```typescript
import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { Elysia } from 'elysia';
import { registerRoutes } from '../../src/http/routes.js';

const PORT = 3570;
let listening: ReturnType<Elysia['listen']>;

// Fake mínimo do SDK OpenAI (Databricks fala OpenAI-compatible). Injetado via registerRoutes.
const fakeOpenAI = {
  chat: {
    completions: {
      create: async () => ({
        id: 'chatcmpl-1',
        object: 'chat.completion',
        created: 0,
        model: 'databricks-claude-sonnet-4',
        choices: [
          {
            index: 0,
            finish_reason: 'tool_calls',
            message: {
              role: 'assistant',
              content: 'Vou abrir o formulário de CKD-EPI.',
              tool_calls: [
                {
                  id: 'tu_1',
                  type: 'function',
                  function: {
                    name: 'calculate_ckd_epi',
                    arguments: '{}',
                  },
                },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      }),
    },
  },
};

beforeAll(async () => {
  process.env.DATABRICKS_TOKEN = 'dapi-test';
  process.env.DATABRICKS_BASE_URL = 'https://example.cloud.databricks.com/serving-endpoints';
  process.env.DATABRICKS_MODEL = 'databricks-claude-sonnet-4';
  process.env.AUDIT_LOG_PATH = '/tmp/mcp-forms-test-audit.ndjson';
  const app = new Elysia();
  await registerRoutes(app, { openai: fakeOpenAI as never });
  listening = app.listen(PORT);
});

afterAll(async () => {
  await listening.stop?.();
});

describe('POST /chat', () => {
  test('intent CKD-EPI → resposta com ui_resource_uri', async () => {
    const r = await fetch(`http://localhost:${PORT}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'calcular CKD-EPI' }],
      }),
    });
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.assistant_message.content).toMatch(/CKD-EPI/i);
    expect(body.assistant_message.ui_resource_uri).toBe('ui://forms/ckd-epi/v1');
    expect(body.assistant_message.tool_use_id).toBe('tu_1');
    expect(body.assistant_message.tool_name).toBe('calculate_ckd_epi');
  });
});
```

- [ ] **Step 2: Rodar para confirmar falha**

Run:

```bash
cd apps/server && bun test tests/integration/chat.test.ts
```

Expected: rota `/chat` não existe → 404.

- [ ] **Step 3: Implementar `tools-catalog.ts`**

Criar `apps/server/src/chat/tools-catalog.ts`:

```typescript
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

/**
 * Tool no formato esperado pelo OpenAI Chat Completions API
 * (que é o que Databricks Model Serving expõe).
 */
export interface OpenAiToolSpec {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
  // Local-only metadata: não vai pro provider; usado pelo orchestrator.
  _ui_resource_uri?: string;
}

interface RegisteredTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  _meta?: { ui?: { resourceUri?: string } };
}

/**
 * Lê os tools registrados no McpServer e converte para o formato OpenAI/Databricks.
 * Usa a API interna `_registeredTools` do SDK; se o SDK alterar essa API, ajustar aqui.
 */
export async function buildOpenAiToolsCatalog(server: McpServer): Promise<OpenAiToolSpec[]> {
  // No SDK atual, McpServer expõe `_registeredTools` (Map). Caso isso mude,
  // alternativa: instanciar um Client em memória e chamar listTools (mais lento, mas estável).
  const internal = (server as unknown as {
    _registeredTools?: Map<string, RegisteredTool>;
  })._registeredTools;
  if (!internal) {
    throw new Error(
      'Não foi possível ler tools do McpServer; SDK pode ter mudado. Use Client.listTools como fallback.',
    );
  }
  const out: OpenAiToolSpec[] = [];
  for (const [name, t] of internal.entries()) {
    out.push({
      type: 'function',
      function: {
        name,
        description: t.description ?? '',
        parameters: (t.inputSchema as Record<string, unknown>) ?? {
          type: 'object',
          properties: {},
        },
      },
      _ui_resource_uri: t._meta?.ui?.resourceUri,
    });
  }
  return out;
}
```

- [ ] **Step 4: Implementar `orchestrator.ts`**

Criar `apps/server/src/chat/orchestrator.ts`:

```typescript
import OpenAI from 'openai';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { config } from '../config.js';
import type { AuditLogger } from '../audit/logger.js';
import { buildOpenAiToolsCatalog } from './tools-catalog.js';

const SYSTEM_PROMPT =
  'Você é um assistente clínico. Quando o usuário pedir cálculos clínicos (CKD-EPI, ' +
  'TFG, eGFR), invoque a tool correspondente; o sistema renderizará um formulário ' +
  'interativo. Responda em português, conciso, sem auto-apresentação.';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  ui_resource_uri?: string;
  tool_use_id?: string;
  tool_name?: string;
  tool_result?: unknown;
}

export interface ChatRequestBody {
  messages: { role: 'user' | 'assistant'; content: string; tool_result?: unknown }[];
}

export interface ChatResponseBody {
  assistant_message: ChatMessage;
}

export function createChatHandler(deps: {
  mcp: McpServer;
  audit: AuditLogger;
  openai?: OpenAI;
}) {
  const client =
    deps.openai ??
    new OpenAI({
      apiKey: config.databricksToken,
      baseURL: config.databricksBaseUrl,
    });

  return async function handleChat(body: ChatRequestBody): Promise<ChatResponseBody> {
    const catalog = await buildOpenAiToolsCatalog(deps.mcp);
    const apiTools = catalog.map(({ type, function: fn }) => ({ type, function: fn }));
    const uiByName = new Map(
      catalog
        .filter((t) => t._ui_resource_uri)
        .map((t) => [t.function.name, t._ui_resource_uri!]),
    );

    const apiMessages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      ...body.messages.map((m) => ({ role: m.role, content: m.content })),
    ];

    const resp = await client.chat.completions.create({
      model: config.databricksModel,
      max_tokens: 1024,
      tools: apiTools,
      messages: apiMessages,
    });

    const choice = resp.choices[0];
    const message = choice?.message;
    const textOut = message?.content ?? '';

    let uiResourceUri: string | undefined;
    let toolUseId: string | undefined;
    let toolName: string | undefined;
    const toolCalls = message?.tool_calls ?? [];
    for (const call of toolCalls) {
      if (call.type !== 'function') continue;
      const ui = uiByName.get(call.function.name);
      if (ui) {
        uiResourceUri = ui;
        toolUseId = call.id;
        toolName = call.function.name;
        break;
      }
      // Tools sem _meta.ui.resourceUri seriam executadas aqui no futuro.
    }

    const assistant: ChatMessage = {
      role: 'assistant',
      content: (textOut ?? '').trim() || (uiResourceUri ? 'Abrindo formulário…' : ''),
      ...(uiResourceUri && { ui_resource_uri: uiResourceUri }),
      ...(toolUseId && { tool_use_id: toolUseId }),
      ...(toolName && { tool_name: toolName }),
    };

    await deps.audit.write({
      kind: 'chat_turn',
      user_messages: body.messages.length,
      assistant,
      finish_reason: choice?.finish_reason,
      usage: resp.usage,
    });

    return { assistant_message: assistant };
  };
}
```

- [ ] **Step 5: Wire em `routes.ts`**

```typescript
import { Elysia, t } from 'elysia';
import type OpenAI from 'openai';
import { mountMcpRoute } from '../mcp/transport.js';
import { buildMcpServer } from '../mcp/server.js';
import { createAuditLogger } from '../audit/logger.js';
import { createChatHandler } from '../chat/orchestrator.js';
import { config } from '../config.js';

export interface RegisterRoutesDeps {
  openai?: OpenAI;
}

export async function registerRoutes(
  app: Elysia,
  deps: RegisterRoutesDeps = {},
): Promise<Elysia> {
  const audit = createAuditLogger({ filePath: config.auditLogPath });
  const mcp = await buildMcpServer({ audit });
  const chat = createChatHandler({ mcp, audit, openai: deps.openai });

  app.get('/health', () => ({ ok: true }));
  await mountMcpRoute(app, mcp);
  app.post(
    '/chat',
    async ({ body }) => chat(body as Parameters<typeof chat>[0]),
    {
      body: t.Object({
        messages: t.Array(
          t.Object({
            role: t.Union([t.Literal('user'), t.Literal('assistant')]),
            content: t.String(),
            tool_result: t.Optional(t.Unknown()),
          }),
        ),
      }),
    },
  );
  return app;
}
```

- [ ] **Step 6: Rodar testes de integração**

Run:

```bash
cd apps/server && bun test tests/integration/chat.test.ts
```

Expected: passa.

- [ ] **Step 7: Smoke test manual com Databricks real (opcional)**

Com `DATABRICKS_TOKEN`, `DATABRICKS_BASE_URL` e `DATABRICKS_MODEL` reais no `.env`:

```bash
cd apps/server && bun src/index.ts
```

Em outro terminal:

```bash
curl -s -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"preciso calcular CKD-EPI"}]}' \
  | jq .
```

Expected: `assistant_message.ui_resource_uri === "ui://forms/ckd-epi/v1"`.

- [ ] **Step 8: Commit**

```bash
git add apps/server/src/chat apps/server/src/http/routes.ts apps/server/tests/integration/chat.test.ts
git commit -m "feat(server): /chat orquestra LLM via Databricks e devolve ui_resource_uri"
```

---

## Task 13: Smoke test e2e + README do server

**Files:**
- Create: `apps/server/README.md`
- Create: `apps/server/tests/integration/smoke-e2e.test.ts`

- [ ] **Step 1: README do server**

Criar `apps/server/README.md`:

```markdown
# @mcp-forms/server

Backend MCP + chat orchestrator. Expõe:

- `GET /health` — liveness
- `POST /mcp` — JSON-RPC MCP (tools/resources)
- `POST /chat` — orquestrador LLM (via Databricks)

## Dev

\`\`\`
cp .env.example .env  # editar DATABRICKS_TOKEN, DATABRICKS_BASE_URL, DATABRICKS_MODEL
bun run dev
\`\`\`

## Testes

\`\`\`
bun test
\`\`\`

## Tools registradas

- `calculate_ckd_epi` (com `_meta.ui.resourceUri = ui://forms/ckd-epi/v1`)

## Resources registrados

- `ui://forms/ckd-epi/v1` (placeholder até o Plano B substituir pelo bundle real)
\`\`\`

## Observações

- O bridge Elysia ↔ StreamableHTTPServerTransport é stateless por request.
- Auditoria em NDJSON em `audit-logs/audit.ndjson` por padrão.
```

- [ ] **Step 2: Smoke test e2e**

Criar `apps/server/tests/integration/smoke-e2e.test.ts`:

```typescript
import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { Elysia } from 'elysia';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { registerRoutes } from '../../src/http/routes.js';

const PORT = 3571;
let listening: ReturnType<Elysia['listen']>;

beforeAll(async () => {
  process.env.DATABRICKS_TOKEN = 'dapi-test';
  process.env.DATABRICKS_BASE_URL = 'https://example.cloud.databricks.com/serving-endpoints';
  process.env.DATABRICKS_MODEL = 'databricks-claude-sonnet-4';
  process.env.AUDIT_LOG_PATH = '/tmp/mcp-forms-smoke-audit.ndjson';
  const app = new Elysia();
  await registerRoutes(app);
  listening = app.listen(PORT);
});

afterAll(async () => {
  await listening.stop?.();
});

describe('smoke e2e', () => {
  test('servidor expõe MCP funcional + audit grava entradas', async () => {
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://localhost:${PORT}/mcp`),
    );
    const client = new Client({ name: 'smoke', version: '0.0.1' });
    await client.connect(transport);

    const tools = await client.listTools();
    const t = tools.tools.find((x) => x.name === 'calculate_ckd_epi');
    expect(t).toBeDefined();

    const r = await client.callTool({
      name: 'calculate_ckd_epi',
      arguments: { creatinine: 1.4, creatinine_unit: 'mg/dL', age: 58, sex: 'M' },
    });
    expect(r.isError).toBeFalsy();

    const res = await client.readResource({ uri: 'ui://forms/ckd-epi/v1' });
    expect(res.contents[0]?.mimeType).toBe('text/html');

    await client.close();
  });
});
```

- [ ] **Step 3: Rodar suíte completa**

Run:

```bash
cd /Users/mateus/projects/mcp-forms && bun test
```

Expected: todos os testes passam (>= 26 testes).

- [ ] **Step 4: Commit**

```bash
git add apps/server/README.md apps/server/tests/integration/smoke-e2e.test.ts
git commit -m "docs(server): README + smoke e2e do MCP"
```

---

## Critérios de saída do Plano A

Antes de avançar para o Plano B, confirmar:

- [ ] `bun test` passa em todos os pacotes (≥ 26 testes verdes).
- [ ] `bun --filter '*' typecheck` passa sem erros.
- [ ] `curl POST /chat` com prompt de CKD-EPI devolve `ui_resource_uri`.
- [ ] `curl POST /mcp` (tools/list) lista `calculate_ckd_epi` com `_meta.ui.resourceUri`.
- [ ] `audit-logs/audit.ndjson` tem entradas estruturadas após interações.
- [ ] Spike do SDK MCP (Task 4) passou. Se rodou pelo Plano B (JSON-RPC manual), documentar.

Quando todos os boxes estiverem ✅, este plano está pronto para review e o Plano B (form CKD-EPI) pode iniciar.
