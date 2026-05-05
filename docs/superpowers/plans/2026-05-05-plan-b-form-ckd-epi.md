# Plano B — Form CKD-EPI + pipeline de build Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Pré-requisito:** Plano A concluído (backend MCP + tool `calculate_ckd_epi` + resource `ui://forms/ckd-epi/v1` placeholder).

**Goal:** Construir o form React de CKD-EPI como um único HTML autocontido, integrado via `@modelcontextprotocol/ext-apps` ao host MCP Apps. Estabelecer o pipeline de build (Vite + `vite-plugin-singlefile`) e o mock-host para dev iterativo. Substituir o placeholder do servidor pelo bundle real.

**Architecture:**
- Pacote `packages/forms/ckd-epi` em Vite + React + TypeScript.
- Form chama `app.callServerTool({name: 'calculate_ckd_epi', arguments})` quando o usuário submete; host (`AppRenderer`, no Plano C) proxia ao MCP server.
- Resultado: form chama `app.updateModelContext({content})` para informar o LLM, e renderiza inline.
- Mock-host (`mock-host/index.html`) emula o lado do host com stubs determinísticos do `PostMessageTransport` para dev sem backend.
- Build: `vite build` por form + `vite-plugin-singlefile` inlina JS+CSS no HTML. Output em `dist/ckd-epi.html`. Script `bun scripts/build-forms.ts` copia para `apps/server/resources/ckd-epi.html`.
- Budget: ≤ 200 KB gzipped.

**Tech Stack:**
- Build: Vite 5+, `vite-plugin-singlefile`
- UI: React 18+, CSS Modules (sem Tailwind no POC para manter bundle enxuto)
- MCP-app SDK: `@modelcontextprotocol/ext-apps` (lado app)
- Testes: Playwright (UI), Bun (unit)
- Tipos: `@mcp-forms/shared` (workspace)

---

## File Structure

```
packages/forms/ckd-epi/
├── package.json
├── tsconfig.json
├── vite.config.ts
├── index.html                   # entry; minimal shell
├── src/
│   ├── main.tsx                 # bootstrap React + connect App ext-apps
│   ├── App.tsx                  # state machine: form → submitting → result
│   ├── components/
│   │   ├── CkdEpiForm.tsx       # inputs + validação local
│   │   ├── CkdEpiResult.tsx     # display do resultado + KDIGO
│   │   └── Disclaimer.tsx       # aviso clínico padrão
│   ├── styles/
│   │   ├── App.module.css
│   │   ├── Form.module.css
│   │   └── Result.module.css
│   ├── lib/
│   │   ├── mcp-app.ts           # wrapper sobre ext-apps App + reconnect
│   │   └── format.ts            # helpers de formatação
│   └── types.ts                 # re-export de @mcp-forms/shared
├── mock-host/
│   ├── index.html               # carrega o bundle e simula host
│   └── stub-server.ts           # responde callServerTool com cálculo real
├── tests/
│   ├── unit/
│   │   └── form-validation.test.ts
│   └── e2e/
│       ├── playwright.config.ts
│       └── form.spec.ts
└── README.md

scripts/
└── build-forms.ts               # build + copy → apps/server/resources/

apps/server/resources/ckd-epi.html  # substituído pelo bundle real ao final
```

**Responsibilities:**
- `src/App.tsx`: máquina de estados simples (`idle | calculating | result | error`). Sem lógica de cálculo.
- `src/components/`: presentational; recebem callbacks via props.
- `src/lib/mcp-app.ts`: única dependência direta do `@modelcontextprotocol/ext-apps`. Encapsula `connect()`, `callServerTool`, `updateModelContext`, `onhostcontextchanged`.
- `mock-host/`: vive ao lado do form para evitar setup de backend em dev. Importa o cálculo real de `@mcp-forms/server/domain/ckd-epi-calculate.js` (relative import via workspace) ou re-implementa simulando latência.
- `scripts/build-forms.ts`: ponto único de build de todos os forms. Iterável quando adicionarmos a próxima calculadora.

---

## Task 1: Scaffold do pacote `@mcp-forms/form-ckd-epi`

**Files:**
- Create: `packages/forms/ckd-epi/package.json`
- Create: `packages/forms/ckd-epi/tsconfig.json`
- Create: `packages/forms/ckd-epi/vite.config.ts`
- Create: `packages/forms/ckd-epi/index.html`
- Create: `packages/forms/ckd-epi/src/main.tsx`
- Create: `packages/forms/ckd-epi/src/App.tsx`
- Create: `packages/forms/ckd-epi/src/types.ts`

- [ ] **Step 1: Criar `packages/forms/ckd-epi/package.json`**

```json
{
  "name": "@mcp-forms/form-ckd-epi",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview",
    "test": "bun test tests/unit",
    "test:e2e": "playwright test",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@mcp-forms/shared": "workspace:*",
    "@modelcontextprotocol/ext-apps": "^0.4.0",
    "react": "^18.3.0",
    "react-dom": "^18.3.0"
  },
  "devDependencies": {
    "@playwright/test": "^1.45.0",
    "@types/react": "^18.3.0",
    "@types/react-dom": "^18.3.0",
    "@vitejs/plugin-react": "^4.3.0",
    "vite": "^5.4.0",
    "vite-plugin-singlefile": "^2.0.0"
  }
}
```

- [ ] **Step 2: `tsconfig.json` do form**

```json
{
  "extends": "../../../tsconfig.base.json",
  "compilerOptions": {
    "jsx": "react-jsx",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "rootDir": "src",
    "moduleResolution": "Bundler"
  },
  "include": ["src/**/*", "tests/**/*", "vite.config.ts", "mock-host/**/*"]
}
```

- [ ] **Step 3: `vite.config.ts`**

```typescript
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  plugins: [react(), viteSingleFile()],
  build: {
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    minify: 'esbuild',
    target: 'es2022',
    rollupOptions: {
      output: { inlineDynamicImports: true },
    },
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    open: '/mock-host/index.html',
  },
});
```

- [ ] **Step 4: `index.html` mínimo**

```html
<!DOCTYPE html>
<html lang="pt-br">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>CKD-EPI 2021</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 5: `src/types.ts`**

```typescript
export type {
  CkdEpiInputs,
  CkdEpiResult,
  CkdEpiSex,
  CkdEpiStage,
  CkdEpiValidationError,
  CreatinineUnit,
} from '@mcp-forms/shared';
```

- [ ] **Step 6: Stub `src/main.tsx`**

```typescript
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';

const root = document.getElementById('root');
if (!root) throw new Error('root not found');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
```

- [ ] **Step 7: Stub `src/App.tsx`**

```typescript
export function App() {
  return (
    <main>
      <h1>CKD-EPI 2021</h1>
      <p>Form em construção.</p>
    </main>
  );
}
```

- [ ] **Step 8: Instalar deps**

Run:

```bash
cd /Users/mateus/projects/mcp-forms && bun install
```

Expected: instala React, Vite, Playwright, ext-apps.

- [ ] **Step 9: Smoke test do dev server**

Run:

```bash
cd packages/forms/ckd-epi && bun run dev
```

Expected: Vite sobe em http://localhost:5173 (vai falhar abrir mock-host porque ainda não existe; tudo bem). Encerrar.

- [ ] **Step 10: Typecheck**

Run:

```bash
bun --filter '@mcp-forms/form-ckd-epi' typecheck
```

Expected: 0 erros.

- [ ] **Step 11: Commit**

```bash
git add packages/forms/ckd-epi
git commit -m "chore(form-ckd-epi): scaffold Vite + React"
```

---

## Task 2: Validação local do form (TDD, unit)

**Files:**
- Create: `packages/forms/ckd-epi/src/lib/local-validate.ts`
- Create: `packages/forms/ckd-epi/tests/unit/form-validation.test.ts`

**Background:** o servidor já valida (Plano A Task 6). O form replica validação localmente para dar feedback inline em < 50 ms. Mesmas faixas, mesmas mensagens — ambos consomem `validateCkdEpiInputs` da `@mcp-forms/shared`.

> **Decisão:** mover `validateCkdEpiInputs` de `apps/server/src/domain/` para `packages/shared/src/`. Lógica pura, sem deps de runtime — pertence ao shared. Faremos isso na Step 1.

- [ ] **Step 1: Mover validação para `@mcp-forms/shared`**

```bash
git mv apps/server/src/domain/ckd-epi-validate.ts packages/shared/src/ckd-epi-validate.ts
git mv apps/server/tests/unit/ckd-epi-validate.test.ts packages/shared/tests/ckd-epi-validate.test.ts
mkdir -p packages/shared/tests
```

Ajustar imports em `packages/shared/src/ckd-epi-validate.ts`: trocar `from '@mcp-forms/shared'` por `from './types.js'`.

Atualizar `packages/shared/src/index.ts`:

```typescript
export * from './types.js';
export * from './ckd-epi-validate.js';
```

Atualizar `packages/shared/package.json` para adicionar:

```json
"scripts": {
  "test": "bun test tests",
  "typecheck": "tsc --noEmit"
}
```

Ajustar import em `apps/server/src/mcp/tools/ckd-epi.ts`: substituir

```typescript
import { validateCkdEpiInputs } from '../../domain/ckd-epi-validate.js';
```

por

```typescript
import { validateCkdEpiInputs } from '@mcp-forms/shared';
```

Ajustar imports nos testes movidos (`packages/shared/tests/ckd-epi-validate.test.ts`):

```typescript
import { validateCkdEpiInputs } from '../src/ckd-epi-validate.js';
```

- [ ] **Step 2: Confirmar que tudo continua passando**

Run:

```bash
cd /Users/mateus/projects/mcp-forms && bun test
```

Expected: todos os testes do Plano A continuam verdes (validação foi apenas movida).

- [ ] **Step 3: Escrever teste de validação local com mensagens em pt-br (failing)**

Criar `packages/forms/ckd-epi/tests/unit/form-validation.test.ts`:

```typescript
import { describe, expect, test } from 'bun:test';
import { fieldErrorsForUI } from '../../src/lib/local-validate.js';

describe('fieldErrorsForUI', () => {
  test('input válido → mapa vazio', () => {
    expect(
      fieldErrorsForUI({
        creatinine: 1.4,
        creatinine_unit: 'mg/dL',
        age: 58,
        sex: 'M',
      }),
    ).toEqual({});
  });

  test('idade fora da faixa → mensagem em pt-br', () => {
    const errs = fieldErrorsForUI({
      creatinine: 1.4,
      creatinine_unit: 'mg/dL',
      age: 12,
      sex: 'M',
    });
    expect(errs.age).toMatch(/idade/i);
  });

  test('creatinine NaN → mensagem específica', () => {
    const errs = fieldErrorsForUI({
      creatinine: Number.NaN,
      creatinine_unit: 'mg/dL',
      age: 40,
      sex: 'M',
    });
    expect(errs.creatinine).toMatch(/número/i);
  });

  test('sexo inválido → mensagem específica', () => {
    const errs = fieldErrorsForUI({
      creatinine: 1.4,
      creatinine_unit: 'mg/dL',
      age: 40,
      sex: 'X' as 'M',
    });
    expect(errs.sex).toMatch(/M ou F/i);
  });
});
```

- [ ] **Step 4: Rodar teste para confirmar falha**

Run:

```bash
cd packages/forms/ckd-epi && bun test tests/unit
```

Expected: erro de import.

- [ ] **Step 5: Implementar `local-validate.ts`**

```typescript
import {
  validateCkdEpiInputs,
  type CkdEpiInputs,
  type CkdEpiValidationError,
} from '@mcp-forms/shared';

export type FormErrorMap = Partial<
  Record<keyof CkdEpiInputs, string>
>;

export function fieldErrorsForUI(inputs: CkdEpiInputs): FormErrorMap {
  const errors = validateCkdEpiInputs(inputs);
  const map: FormErrorMap = {};
  for (const e of errors) {
    if (!map[e.field]) map[e.field] = humanize(e);
  }
  return map;
}

function humanize(err: CkdEpiValidationError): string {
  switch (err.code) {
    case 'required':
      return 'Campo obrigatório.';
    case 'not_a_number':
      return `${labelOf(err.field)} deve ser um número.`;
    case 'out_of_range':
      return err.message;
    case 'invalid_sex':
      return 'Selecione M ou F.';
    case 'invalid_unit':
      return 'Unidade inválida.';
    default:
      return err.message;
  }
}

function labelOf(field: keyof CkdEpiInputs): string {
  switch (field) {
    case 'creatinine':
      return 'Creatinina';
    case 'creatinine_unit':
      return 'Unidade';
    case 'age':
      return 'Idade';
    case 'sex':
      return 'Sexo';
  }
}
```

- [ ] **Step 6: Testes passam**

Run:

```bash
cd packages/forms/ckd-epi && bun test tests/unit
```

Expected: 4 testes passam.

- [ ] **Step 7: Commit**

```bash
git add packages/shared packages/forms/ckd-epi/src/lib packages/forms/ckd-epi/tests/unit apps/server/src/mcp/tools/ckd-epi.ts
git commit -m "refactor(shared): move validação CKD-EPI; feat(form): humanizer pt-br"
```

---

## Task 3: Mock-host para dev iterativo

**Files:**
- Create: `packages/forms/ckd-epi/mock-host/index.html`
- Create: `packages/forms/ckd-epi/mock-host/stub-server.ts`

**Background:** o mock-host carrega o form no iframe e responde ao protocolo `PostMessageTransport` do `@modelcontextprotocol/ext-apps`. Isso permite dev iterativo sem subir o backend Bun. Implementa apenas o subset de capabilities que o form usa: `initialize`, `tools/call('calculate_ckd_epi', ...)`, e os notifications de host context.

- [ ] **Step 1: Criar `mock-host/stub-server.ts`**

```typescript
// Mock-host: simula o lado do host MCP Apps respondendo ao postMessage do form.
// Não é o McpServer real — é apenas o suficiente para o form funcionar em dev.
import { ckdEpiCalculate } from '../../../../apps/server/src/domain/ckd-epi-calculate.js';
import { validateCkdEpiInputs, type CkdEpiInputs } from '@mcp-forms/shared';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: number | string;
  method: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: number | string;
  result?: unknown;
  error?: { code: number; message: string };
}

export function attachMockHost(iframe: HTMLIFrameElement): () => void {
  function send(msg: unknown) {
    iframe.contentWindow?.postMessage(msg, '*');
  }

  function onMessage(event: MessageEvent) {
    if (event.source !== iframe.contentWindow) return;
    const data = event.data;

    if (data?.type === 'ui-lifecycle-iframe-ready') {
      // Sinal do form: pronto pra receber renderData. Não enviamos nada nesta POC.
      return;
    }

    if (data?.jsonrpc === '2.0' && typeof data.method === 'string') {
      handleJsonRpc(data as JsonRpcRequest).then(send).catch((err) => {
        send({
          jsonrpc: '2.0',
          id: (data as JsonRpcRequest).id,
          error: { code: -32603, message: String(err) },
        } satisfies JsonRpcResponse);
      });
    }
  }

  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

async function handleJsonRpc(req: JsonRpcRequest): Promise<JsonRpcResponse> {
  switch (req.method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id: req.id,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: { tools: {} },
          serverInfo: { name: 'mock-host', version: '0.0.1' },
        },
      };

    case 'tools/call': {
      const params = req.params as { name?: string; arguments?: unknown };
      if (params.name !== 'calculate_ckd_epi') {
        return {
          jsonrpc: '2.0',
          id: req.id,
          error: { code: -32601, message: `tool não conhecida: ${params.name}` },
        };
      }
      const inputs = params.arguments as CkdEpiInputs;
      const errors = validateCkdEpiInputs(inputs);
      if (errors.length > 0) {
        return {
          jsonrpc: '2.0',
          id: req.id,
          result: {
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
          },
        };
      }
      const out = ckdEpiCalculate(inputs);
      return {
        jsonrpc: '2.0',
        id: req.id,
        result: {
          content: [
            {
              type: 'text',
              text: `TFG estimada: ${out.egfr_rounded} mL/min/1.73m² (${out.stage} — ${out.description}).`,
            },
          ],
          structuredContent: out,
        },
      };
    }

    default:
      return {
        jsonrpc: '2.0',
        id: req.id,
        error: { code: -32601, message: `método não implementado: ${req.method}` },
      };
  }
}
```

> **Nota:** o `PostMessageTransport` do ext-apps tem nuances de protocolo (envelope `mcp-message`, ack, etc.). Esta stub é "boa o suficiente" para a POC; se a Fase 0 mostrar mismatches, usar o utilitário oficial do ext-apps `EmbeddedHostStub` se existir, ou ajustar conforme observado no devtools.

- [ ] **Step 2: Criar `mock-host/index.html`**

```html
<!DOCTYPE html>
<html lang="pt-br">
  <head>
    <meta charset="utf-8" />
    <title>mock-host CKD-EPI</title>
    <style>
      body {
        font-family: system-ui;
        margin: 0;
        padding: 1rem;
        background: #f5f5f7;
      }
      header {
        margin-bottom: 0.75rem;
      }
      iframe {
        width: 100%;
        max-width: 480px;
        height: 640px;
        border: 1px solid #ccc;
        border-radius: 8px;
        background: white;
      }
      .log {
        margin-top: 1rem;
        font-family: monospace;
        font-size: 12px;
        max-width: 480px;
        max-height: 200px;
        overflow: auto;
        background: #111;
        color: #eee;
        padding: 0.5rem;
        border-radius: 4px;
      }
    </style>
  </head>
  <body>
    <header>
      <strong>mock-host</strong> — dev iterativo do CKD-EPI form (sem backend).
    </header>
    <iframe
      id="form"
      sandbox="allow-scripts"
      src="/index.html"
    ></iframe>
    <pre class="log" id="log"></pre>
    <script type="module">
      import { attachMockHost } from './stub-server.ts';

      const iframe = document.getElementById('form');
      const log = document.getElementById('log');
      const detach = attachMockHost(iframe);

      window.addEventListener('message', (e) => {
        if (e.source === iframe.contentWindow) {
          log.textContent +=
            new Date().toISOString().substring(11, 23) +
            ' ← ' +
            JSON.stringify(e.data) +
            '\n';
          log.scrollTop = log.scrollHeight;
        }
      });

      window.addEventListener('beforeunload', detach);
    </script>
  </body>
</html>
```

- [ ] **Step 3: Smoke test manual do mock-host**

Run:

```bash
cd packages/forms/ckd-epi && bun run dev
```

Expected: Vite abre http://localhost:5173/mock-host/index.html. O iframe carrega `/index.html` (form stub) e mostra "Form em construção". Painel de log fica vazio (form ainda não fala MCP). Encerrar.

- [ ] **Step 4: Commit**

```bash
git add packages/forms/ckd-epi/mock-host
git commit -m "feat(form-ckd-epi): mock-host para dev iterativo sem backend"
```

---

## Task 4: Wrapper `mcp-app.ts` (lado app)

**Files:**
- Create: `packages/forms/ckd-epi/src/lib/mcp-app.ts`

- [ ] **Step 1: Implementar wrapper**

```typescript
import { App, PostMessageTransport } from '@modelcontextprotocol/ext-apps';
import type { CkdEpiInputs, CkdEpiResult } from '@mcp-forms/shared';

export interface CalculationFailure {
  ok: false;
  message: string;
  errors?: { field: string; message: string }[];
}

export interface CalculationSuccess {
  ok: true;
  result: CkdEpiResult;
}

export type CalculationOutcome = CalculationSuccess | CalculationFailure;

export interface McpAppHandle {
  calculateCkdEpi(inputs: CkdEpiInputs): Promise<CalculationOutcome>;
  announceResult(result: CkdEpiResult): Promise<void>;
  onThemeChange(handler: (theme: 'light' | 'dark' | undefined) => void): () => void;
}

export async function connectMcpApp(): Promise<McpAppHandle> {
  const app = new App(
    { name: 'ckd-epi-form', version: '0.1.0' },
    {},
  );

  const themeHandlers = new Set<(theme: 'light' | 'dark' | undefined) => void>();
  app.onhostcontextchanged = (ctx: { theme?: 'light' | 'dark' }) => {
    for (const h of themeHandlers) h(ctx.theme);
  };

  await app.connect(new PostMessageTransport());

  return {
    async calculateCkdEpi(inputs) {
      try {
        const result = await app.callServerTool({
          name: 'calculate_ckd_epi',
          arguments: inputs as unknown as Record<string, unknown>,
        });
        if (result.isError) {
          const text =
            (result.content?.find((c) => c.type === 'text') as
              | { text: string }
              | undefined)?.text ?? 'erro desconhecido';
          const errors = (result.structuredContent as
            | { errors?: { field: string; message: string }[] }
            | undefined)?.errors;
          return { ok: false, message: text, errors };
        }
        const sc = result.structuredContent as CkdEpiResult | undefined;
        if (!sc) {
          return { ok: false, message: 'Servidor não retornou structuredContent.' };
        }
        return { ok: true, result: sc };
      } catch (err) {
        return { ok: false, message: `Falha de comunicação: ${String(err)}` };
      }
    },

    async announceResult(result) {
      const md =
        `### Resultado CKD-EPI\n\n` +
        `- **TFG estimada:** ${result.egfr_rounded} mL/min/1.73m²\n` +
        `- **Estágio KDIGO:** ${result.stage} — ${result.description}\n` +
        `- **Versão da fórmula:** ${result.formula_version}\n` +
        `- **Calculado em:** ${result.calculated_at}`;
      await app.updateModelContext({
        content: [{ type: 'text', text: md }],
      });
    },

    onThemeChange(handler) {
      themeHandlers.add(handler);
      return () => themeHandlers.delete(handler);
    },
  };
}
```

- [ ] **Step 2: Typecheck**

Run:

```bash
bun --filter '@mcp-forms/form-ckd-epi' typecheck
```

Expected: 0 erros.

- [ ] **Step 3: Commit**

```bash
git add packages/forms/ckd-epi/src/lib/mcp-app.ts
git commit -m "feat(form-ckd-epi): wrapper sobre @modelcontextprotocol/ext-apps"
```

---

## Task 5: Componentes `CkdEpiForm` + `CkdEpiResult` (TDD via Playwright)

**Files:**
- Create: `packages/forms/ckd-epi/src/components/CkdEpiForm.tsx`
- Create: `packages/forms/ckd-epi/src/components/CkdEpiResult.tsx`
- Create: `packages/forms/ckd-epi/src/components/Disclaimer.tsx`
- Create: `packages/forms/ckd-epi/src/styles/Form.module.css`
- Create: `packages/forms/ckd-epi/src/styles/Result.module.css`
- Create: `packages/forms/ckd-epi/src/styles/App.module.css`
- Modify: `packages/forms/ckd-epi/src/App.tsx`
- Create: `packages/forms/ckd-epi/tests/e2e/playwright.config.ts`
- Create: `packages/forms/ckd-epi/tests/e2e/form.spec.ts`

- [ ] **Step 1: `playwright.config.ts`**

```typescript
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  fullyParallel: false,
  retries: 0,
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
  },
  webServer: {
    command: 'bun run dev',
    url: 'http://localhost:5173/mock-host/index.html',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
```

- [ ] **Step 2: Instalar browsers do Playwright**

Run:

```bash
cd packages/forms/ckd-epi && bunx playwright install chromium
```

Expected: baixa Chromium.

- [ ] **Step 3: Escrever `form.spec.ts` (failing)**

```typescript
import { expect, test } from '@playwright/test';

test.describe('CKD-EPI form (mock-host)', () => {
  test('renderiza inputs vazios e botão Calcular', async ({ page }) => {
    await page.goto('/mock-host/index.html');
    const iframe = page.frameLocator('#form');
    await expect(iframe.getByRole('heading', { name: /CKD-EPI/i })).toBeVisible();
    await expect(iframe.getByLabel(/creatinina/i)).toBeVisible();
    await expect(iframe.getByLabel(/idade/i)).toBeVisible();
    await expect(iframe.getByLabel(/sexo/i)).toBeVisible();
    await expect(iframe.getByRole('button', { name: /calcular/i })).toBeVisible();
  });

  test('cálculo válido (Male, 58y, Scr 1.4) → mostra TFG e estágio G3a', async ({ page }) => {
    await page.goto('/mock-host/index.html');
    const f = page.frameLocator('#form');
    await f.getByLabel(/creatinina/i).fill('1.4');
    await f.getByLabel(/unidade/i).selectOption('mg/dL');
    await f.getByLabel(/idade/i).fill('58');
    await f.getByLabel(/sexo/i).selectOption('M');
    await f.getByRole('button', { name: /calcular/i }).click();
    await expect(f.getByTestId('egfr-value')).toHaveText('58');
    await expect(f.getByTestId('kdigo-stage')).toHaveText(/G3a/);
  });

  test('inputs inválidos → exibe mensagens inline antes de submeter', async ({ page }) => {
    await page.goto('/mock-host/index.html');
    const f = page.frameLocator('#form');
    await f.getByLabel(/idade/i).fill('12');
    await f.getByLabel(/creatinina/i).fill('1.0');
    await f.getByLabel(/unidade/i).selectOption('mg/dL');
    await f.getByLabel(/sexo/i).selectOption('M');
    await f.getByRole('button', { name: /calcular/i }).click();
    await expect(f.getByTestId('error-age')).toContainText(/idade/i);
    await expect(f.getByTestId('egfr-value')).toHaveCount(0);
  });

  test('erro do servidor (Scr fora da faixa) → mostra mensagem do servidor', async ({ page }) => {
    await page.goto('/mock-host/index.html');
    const f = page.frameLocator('#form');
    await f.getByLabel(/creatinina/i).fill('20');
    await f.getByLabel(/unidade/i).selectOption('mg/dL');
    await f.getByLabel(/idade/i).fill('40');
    await f.getByLabel(/sexo/i).selectOption('M');
    await f.getByRole('button', { name: /calcular/i }).click();
    await expect(f.getByTestId('server-error')).toContainText(/creatinina/i);
  });

  test('exibe disclaimer clínico fixo', async ({ page }) => {
    await page.goto('/mock-host/index.html');
    const f = page.frameLocator('#form');
    await expect(f.getByTestId('disclaimer')).toBeVisible();
    await expect(f.getByTestId('disclaimer')).toContainText(/auxiliar/i);
  });

  test('conversão de unidade μmol/L', async ({ page }) => {
    await page.goto('/mock-host/index.html');
    const f = page.frameLocator('#form');
    await f.getByLabel(/creatinina/i).fill('123.76');
    await f.getByLabel(/unidade/i).selectOption('umol/L');
    await f.getByLabel(/idade/i).fill('58');
    await f.getByLabel(/sexo/i).selectOption('M');
    await f.getByRole('button', { name: /calcular/i }).click();
    await expect(f.getByTestId('egfr-value')).toHaveText('58');
  });
});
```

- [ ] **Step 4: Rodar para confirmar failures**

Run:

```bash
cd packages/forms/ckd-epi && bun run test:e2e
```

Expected: testes falham (form ainda é stub).

- [ ] **Step 5: CSS estilos básicos**

Criar `src/styles/App.module.css`:

```css
.root {
  font-family: system-ui, -apple-system, sans-serif;
  max-width: 480px;
  margin: 0 auto;
  padding: 1rem;
  color: #111;
}
.title { font-size: 1.25rem; margin: 0 0 0.5rem; }
.subtitle { color: #555; margin: 0 0 1rem; font-size: 0.875rem; }
```

Criar `src/styles/Form.module.css`:

```css
.form { display: flex; flex-direction: column; gap: 0.75rem; }
.field { display: flex; flex-direction: column; gap: 0.25rem; }
.label { font-size: 0.875rem; color: #333; }
.input,
.select {
  padding: 0.5rem 0.75rem;
  font-size: 1rem;
  border: 1px solid #ccc;
  border-radius: 6px;
  background: white;
}
.input:focus,
.select:focus { outline: 2px solid #4f46e5; outline-offset: 1px; }
.error { color: #b91c1c; font-size: 0.75rem; }
.row { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; }
.submit {
  padding: 0.625rem 1rem;
  background: #4f46e5;
  color: white;
  border: 0;
  border-radius: 6px;
  font-size: 1rem;
  cursor: pointer;
  margin-top: 0.5rem;
}
.submit:disabled { background: #888; cursor: not-allowed; }
.serverError {
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #991b1b;
  padding: 0.5rem 0.75rem;
  border-radius: 6px;
  font-size: 0.875rem;
}
```

Criar `src/styles/Result.module.css`:

```css
.result {
  background: #f0fdf4;
  border: 1px solid #bbf7d0;
  border-radius: 8px;
  padding: 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.headline { font-size: 1rem; margin: 0; }
.egfr { font-size: 2rem; font-weight: 600; }
.unit { color: #555; font-size: 0.875rem; }
.stage { font-weight: 600; }
.description { color: #333; }
.disclaimer {
  margin-top: 1rem;
  padding: 0.5rem;
  font-size: 0.75rem;
  color: #555;
  border-top: 1px dashed #ccc;
}
.again {
  align-self: flex-start;
  background: transparent;
  border: 1px solid #4f46e5;
  color: #4f46e5;
  padding: 0.375rem 0.75rem;
  border-radius: 6px;
  cursor: pointer;
}
```

- [ ] **Step 6: Implementar `Disclaimer.tsx`**

```typescript
import styles from '../styles/Result.module.css';

export function Disclaimer() {
  return (
    <p data-testid="disclaimer" className={styles.disclaimer}>
      Calculadora auxiliar; não substitui avaliação médica. Fórmula CKD-EPI 2021 (race-free).
    </p>
  );
}
```

- [ ] **Step 7: Implementar `CkdEpiForm.tsx`**

```typescript
import { useState } from 'react';
import type {
  CkdEpiInputs,
  CkdEpiSex,
  CreatinineUnit,
} from '@mcp-forms/shared';
import { fieldErrorsForUI, type FormErrorMap } from '../lib/local-validate.js';
import styles from '../styles/Form.module.css';

interface Props {
  initial?: Partial<CkdEpiInputs>;
  isSubmitting: boolean;
  serverError?: string;
  onSubmit(inputs: CkdEpiInputs): void;
}

export function CkdEpiForm({ initial, isSubmitting, serverError, onSubmit }: Props) {
  const [creatinine, setCreatinine] = useState<string>(
    initial?.creatinine != null ? String(initial.creatinine) : '',
  );
  const [unit, setUnit] = useState<CreatinineUnit>(
    (initial?.creatinine_unit as CreatinineUnit) ?? 'mg/dL',
  );
  const [age, setAge] = useState<string>(
    initial?.age != null ? String(initial.age) : '',
  );
  const [sex, setSex] = useState<CkdEpiSex | ''>(
    (initial?.sex as CkdEpiSex) ?? '',
  );
  const [errors, setErrors] = useState<FormErrorMap>({});

  function build(): CkdEpiInputs {
    return {
      creatinine: Number(creatinine),
      creatinine_unit: unit,
      age: Number(age),
      sex: sex as CkdEpiSex,
    };
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const inputs = build();
    const errs = fieldErrorsForUI(inputs);
    setErrors(errs);
    if (Object.keys(errs).length === 0) onSubmit(inputs);
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit} noValidate>
      <div className={styles.row}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="creatinine">
            Creatinina sérica
          </label>
          <input
            id="creatinine"
            className={styles.input}
            type="number"
            step="0.01"
            inputMode="decimal"
            value={creatinine}
            onChange={(e) => setCreatinine(e.target.value)}
          />
          {errors.creatinine && (
            <span data-testid="error-creatinine" className={styles.error}>
              {errors.creatinine}
            </span>
          )}
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="unit">
            Unidade
          </label>
          <select
            id="unit"
            className={styles.select}
            value={unit}
            onChange={(e) => setUnit(e.target.value as CreatinineUnit)}
          >
            <option value="mg/dL">mg/dL</option>
            <option value="umol/L">μmol/L</option>
          </select>
        </div>
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="age">
          Idade (anos)
        </label>
        <input
          id="age"
          className={styles.input}
          type="number"
          step="1"
          inputMode="numeric"
          value={age}
          onChange={(e) => setAge(e.target.value)}
        />
        {errors.age && (
          <span data-testid="error-age" className={styles.error}>
            {errors.age}
          </span>
        )}
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="sex">
          Sexo biológico
        </label>
        <select
          id="sex"
          className={styles.select}
          value={sex}
          onChange={(e) => setSex(e.target.value as CkdEpiSex | '')}
        >
          <option value="">Selecione…</option>
          <option value="M">M</option>
          <option value="F">F</option>
        </select>
        {errors.sex && (
          <span data-testid="error-sex" className={styles.error}>
            {errors.sex}
          </span>
        )}
      </div>

      {serverError && (
        <div data-testid="server-error" className={styles.serverError}>
          {serverError}
        </div>
      )}

      <button className={styles.submit} type="submit" disabled={isSubmitting}>
        {isSubmitting ? 'Calculando…' : 'Calcular'}
      </button>
    </form>
  );
}
```

- [ ] **Step 8: Implementar `CkdEpiResult.tsx`**

```typescript
import type { CkdEpiResult as CkdEpiResultData } from '@mcp-forms/shared';
import styles from '../styles/Result.module.css';

interface Props {
  data: CkdEpiResultData;
  onAgain(): void;
}

export function CkdEpiResult({ data, onAgain }: Props) {
  return (
    <section className={styles.result}>
      <h2 className={styles.headline}>TFG estimada</h2>
      <div>
        <span data-testid="egfr-value" className={styles.egfr}>
          {data.egfr_rounded}
        </span>
        <span className={styles.unit}> mL/min/1.73m²</span>
      </div>
      <div>
        <span data-testid="kdigo-stage" className={styles.stage}>
          {data.stage}
        </span>{' '}
        <span data-testid="kdigo-description" className={styles.description}>
          — {data.description}
        </span>
      </div>
      <button type="button" className={styles.again} onClick={onAgain}>
        Calcular novamente
      </button>
    </section>
  );
}
```

- [ ] **Step 9: `App.tsx` orquestrando**

```typescript
import { useEffect, useState } from 'react';
import type { CkdEpiInputs, CkdEpiResult as CkdEpiResultData } from '@mcp-forms/shared';
import { CkdEpiForm } from './components/CkdEpiForm.js';
import { CkdEpiResult } from './components/CkdEpiResult.js';
import { Disclaimer } from './components/Disclaimer.js';
import { connectMcpApp, type McpAppHandle } from './lib/mcp-app.js';
import styles from './styles/App.module.css';

type State =
  | { kind: 'connecting' }
  | { kind: 'ready' }
  | { kind: 'submitting' }
  | { kind: 'result'; data: CkdEpiResultData }
  | { kind: 'error'; message: string };

export function App() {
  const [state, setState] = useState<State>({ kind: 'connecting' });
  const [handle, setHandle] = useState<McpAppHandle | null>(null);
  const [serverError, setServerError] = useState<string | undefined>();

  useEffect(() => {
    let active = true;
    connectMcpApp().then(
      (h) => {
        if (!active) return;
        setHandle(h);
        setState({ kind: 'ready' });
      },
      (err) => {
        if (!active) return;
        setState({ kind: 'error', message: `Falha de conexão: ${String(err)}` });
      },
    );
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(inputs: CkdEpiInputs) {
    if (!handle) return;
    setServerError(undefined);
    setState({ kind: 'submitting' });
    const outcome = await handle.calculateCkdEpi(inputs);
    if (outcome.ok) {
      setState({ kind: 'result', data: outcome.result });
      void handle.announceResult(outcome.result);
    } else {
      setServerError(outcome.message);
      setState({ kind: 'ready' });
    }
  }

  return (
    <main className={styles.root}>
      <h1 className={styles.title}>CKD-EPI 2021</h1>
      <p className={styles.subtitle}>Estimativa de TFG (race-free).</p>
      {state.kind === 'connecting' && <p>Conectando ao host…</p>}
      {state.kind === 'error' && (
        <p data-testid="connection-error" style={{ color: '#b91c1c' }}>
          {state.message}
        </p>
      )}
      {(state.kind === 'ready' || state.kind === 'submitting') && (
        <CkdEpiForm
          isSubmitting={state.kind === 'submitting'}
          serverError={serverError}
          onSubmit={handleSubmit}
        />
      )}
      {state.kind === 'result' && (
        <CkdEpiResult
          data={state.data}
          onAgain={() => setState({ kind: 'ready' })}
        />
      )}
      <Disclaimer />
    </main>
  );
}
```

- [ ] **Step 10: Rodar testes Playwright**

Run:

```bash
cd packages/forms/ckd-epi && bun run test:e2e
```

Expected: 6 testes passam.

> Se o `PostMessageTransport` do ext-apps não casar com a stub do mock-host (e.g., diferenças de envelope), você verá `connection-error` e os testes 2-6 falham. Investigar via DevTools no `/mock-host/index.html` e ajustar `mock-host/stub-server.ts` para match exato do protocolo. Ver registro `data-testid="connection-error"`.

- [ ] **Step 11: Commit**

```bash
git add packages/forms/ckd-epi/src/components packages/forms/ckd-epi/src/styles packages/forms/ckd-epi/src/App.tsx packages/forms/ckd-epi/tests/e2e
git commit -m "feat(form-ckd-epi): inputs, validação inline, resultado, disclaimer"
```

---

## Task 6: Pipeline de build (Vite singlefile + script de copy)

**Files:**
- Create: `scripts/build-forms.ts`
- Create: `scripts/package.json`
- Modify: `package.json` (root)

- [ ] **Step 1: `scripts/package.json`**

```json
{
  "name": "@mcp-forms/scripts",
  "version": "0.1.0",
  "private": true,
  "type": "module"
}
```

- [ ] **Step 2: `scripts/build-forms.ts`**

```typescript
import { spawn } from 'node:child_process';
import { copyFile, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';

interface FormBuild {
  /** Nome lógico, usado em audit logs e URI MCP. */
  name: string;
  /** Path absoluto do pacote do form. */
  pkgPath: string;
  /** Filename do output do Vite, dentro de dist/. */
  output: string;
  /** Path final no servidor (dentro de apps/server/resources/). */
  destination: string;
}

const ROOT = new URL('..', import.meta.url).pathname;

const FORMS: FormBuild[] = [
  {
    name: 'ckd-epi',
    pkgPath: join(ROOT, 'packages/forms/ckd-epi'),
    output: 'index.html',
    destination: join(ROOT, 'apps/server/resources/ckd-epi.html'),
  },
];

const SIZE_BUDGET_GZIPPED_BYTES = 200 * 1024; // 200 KB

async function runVite(pkgPath: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn('bun', ['run', 'build'], {
      cwd: pkgPath,
      stdio: 'inherit',
    });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`vite build exit ${code}`))));
  });
}

async function ensureBudget(filePath: string, name: string): Promise<void> {
  const buf = await readFile(filePath);
  const gzipped = gzipSync(buf).length;
  const kb = (gzipped / 1024).toFixed(1);
  const budgetKb = (SIZE_BUDGET_GZIPPED_BYTES / 1024).toFixed(0);
  if (gzipped > SIZE_BUDGET_GZIPPED_BYTES) {
    throw new Error(`[budget] ${name} = ${kb} KB gz, acima do budget de ${budgetKb} KB`);
  }
  console.log(`[budget] ${name} = ${kb} KB gz (orçamento ${budgetKb} KB)`);
}

async function buildOne(form: FormBuild): Promise<void> {
  console.log(`\n=== building ${form.name} ===`);
  await runVite(form.pkgPath);
  const built = join(form.pkgPath, 'dist', form.output);
  await stat(built);
  await mkdir(join(form.destination, '..'), { recursive: true });
  await copyFile(built, form.destination);
  console.log(`copied → ${form.destination}`);
  await ensureBudget(form.destination, form.name);
}

for (const form of FORMS) {
  await buildOne(form);
}

console.log('\n✓ todos os forms construídos.');
```

- [ ] **Step 3: Adicionar script ao root `package.json`**

Editar `package.json` raiz para adicionar:

```json
"scripts": {
  "dev:server": "bun --filter '@mcp-forms/server' dev",
  "dev:form:ckd-epi": "bun --filter '@mcp-forms/form-ckd-epi' dev",
  "build:forms": "bun scripts/build-forms.ts",
  "test": "bun --filter '*' test",
  "typecheck": "bun --filter '*' typecheck"
}
```

- [ ] **Step 4: Rodar build**

Run:

```bash
cd /Users/mateus/projects/mcp-forms && bun run build:forms
```

Expected:
```
=== building ckd-epi ===
... output do vite ...
copied → /Users/mateus/projects/mcp-forms/apps/server/resources/ckd-epi.html
[budget] ckd-epi = ~XX KB gz (orçamento 200 KB)

✓ todos os forms construídos.
```

Se o budget falhar, considerar:
- Trocar React por Preact + `preact/compat` no Vite (alias).
- Tree-shake a lib `@modelcontextprotocol/ext-apps` (verificar se está full-bundled).

- [ ] **Step 5: Verificar bundle no servidor**

```bash
ls -la apps/server/resources/ckd-epi.html
head -c 200 apps/server/resources/ckd-epi.html
```

Expected: arquivo > 1 KB; primeiras linhas mostram `<!DOCTYPE html>`.

- [ ] **Step 6: Commit**

```bash
git add scripts package.json apps/server/resources/ckd-epi.html
git commit -m "feat(build): pipeline build-forms com singlefile + budget gzipado"
```

---

## Task 7: Re-validação do servidor com bundle real

**Files:**
- Modify: `apps/server/tests/integration/mcp-resources.test.ts`

- [ ] **Step 1: Adicionar asserts mais específicos**

Editar `apps/server/tests/integration/mcp-resources.test.ts`. Localizar o teste `'resources/read retorna HTML do form'` e estender:

```typescript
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
  expect(c.text).toContain('<!DOCTYPE html>');
  expect(c.text).toContain('CKD-EPI');
  // Bundle real tem o root div do React
  expect(c.text).toContain('id="root"');
  await client.close();
});
```

- [ ] **Step 2: Rodar testes**

Run:

```bash
cd apps/server && bun test
```

Expected: todos os testes passam, agora com o bundle real do form.

- [ ] **Step 3: Commit**

```bash
git add apps/server/tests/integration/mcp-resources.test.ts
git commit -m "test(server): valida bundle real CKD-EPI no resource"
```

---

## Task 8: README do form + smoke run iframe

**Files:**
- Create: `packages/forms/ckd-epi/README.md`

- [ ] **Step 1: README**

```markdown
# @mcp-forms/form-ckd-epi

Form React do CKD-EPI 2021 race-free, empacotado como HTML autocontido para servir como resource MCP `ui://forms/ckd-epi/v1`.

## Dev

\`\`\`
bun run dev          # abre mock-host iframe + form, hot reload
bun run test         # unit
bun run test:e2e     # Playwright contra mock-host
\`\`\`

## Build

\`\`\`
bun run build:forms  # (do root) → apps/server/resources/ckd-epi.html
\`\`\`

Budget: ≤ 200 KB gzipped por form. Quebra se exceder.

## Como adicionar uma nova calculadora

1. Copiar este pacote para `packages/forms/<nome>/`.
2. Trocar imports de `ckd-epi-calculate` pela nova lógica.
3. Atualizar `scripts/build-forms.ts` adicionando entrada em `FORMS`.
4. No backend, registrar a tool e o resource correspondentes em `apps/server/src/mcp/`.
\`\`\`

## Depuração

- Mock-host com console aberto mostra trace dos `postMessage` em ambos sentidos.
- Se conectar falhar, ver `[data-testid=connection-error]` no iframe.
```

- [ ] **Step 2: Smoke test manual: form via servidor real**

Em um terminal:

```bash
cd /Users/mateus/projects/mcp-forms && bun run dev:server
```

Em outro terminal:

```bash
curl -s -X POST http://localhost:3000/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"resources/read","params":{"uri":"ui://forms/ckd-epi/v1"}}' \
  | grep -o '<title>.*</title>'
```

Expected: `<title>CKD-EPI 2021</title>`.

- [ ] **Step 3: Commit**

```bash
git add packages/forms/ckd-epi/README.md
git commit -m "docs(form-ckd-epi): README + guia de nova calculadora (esboço)"
```

---

## Critérios de saída do Plano B

Antes de avançar para o Plano C, confirmar:

- [ ] `bun --filter '*' test` passa (≥ 30 testes incluindo Plano A).
- [ ] `bun run test:e2e` no form passa (6 testes Playwright).
- [ ] `bun run build:forms` produz `apps/server/resources/ckd-epi.html` ≤ 200 KB gz.
- [ ] `curl POST /mcp resources/read` retorna o bundle real (não mais o placeholder).
- [ ] Mock-host roda em `bun run dev:form:ckd-epi` e exercita o form sem precisar do backend.
- [ ] Validação do form (inline + servidor) cobre os 4 códigos de erro (`required`/`out_of_range`/`invalid_unit`/`invalid_sex`/`not_a_number`).

Quando todos os boxes estiverem ✅, este plano está pronto para review e o Plano C (web app + integração) pode iniciar.
