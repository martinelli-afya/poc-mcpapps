# Plano C — Web app chat + integração end-to-end Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Pré-requisitos:**
- Plano A concluído (backend MCP + tool + resource + `/chat`).
- Plano B concluído (form CKD-EPI bundlado em `apps/server/resources/ckd-epi.html`).

**Goal:** Construir o web app de chat (Vite + React) que orquestra o fluxo completo: usuário pede em linguagem natural → backend identifica intent → web app renderiza form via `<AppRenderer>` → form chama tool MCP → resultado volta ao chat e ao contexto do LLM. Validar todos os critérios de sucesso da spec §5.

**Architecture:**
- App Vite + React em `apps/web`, deployado standalone, falando com o backend Bun via `/chat` (HTTP) e `/mcp` (JSON-RPC).
- Cliente MCP único, instanciado no boot, passado para `<AppRenderer>` que faz o proxy do `app.callServerTool` do form.
- Estado do chat: lista de mensagens + mapa `tool_use_id → tool_result_pendente`. Após o form submeter e o resultado vir via `onMessage` do `AppRenderer`, a próxima `/chat` inclui o `tool_result` para o LLM.
- Orchestrator do backend (Plano A Task 12) é estendido para aceitar `tool_results` no payload e convertê-los em mensagens com `role: 'tool'` no formato OpenAI Chat Completions (que é o que o Databricks Model Serving consome).
- Auditoria já existe via tools/call (Plano A Task 10) e chat turns (Plano A Task 12); este plano valida que a cadeia completa grava entradas coerentes.

**Tech Stack:**
- Build: Vite 5+
- UI: React 18+, CSS Modules
- MCP host: `@mcp-ui/client` (`AppRenderer`), `@modelcontextprotocol/sdk` (Client + StreamableHTTPClientTransport)
- LLM: Databricks Model Serving via SDK `openai` (já no backend, do Plano A)
- E2E: Playwright (web app real + backend real + form bundlado real)

---

## File Structure

```
apps/web/
├── package.json
├── tsconfig.json
├── vite.config.ts
├── index.html
├── public/
│   └── sandbox_proxy.html        # cópia do helper @mcp-ui/client
├── src/
│   ├── main.tsx
│   ├── App.tsx                   # shell + estado do chat
│   ├── components/
│   │   ├── ChatLayout.tsx
│   │   ├── ChatInput.tsx
│   │   ├── ChatMessages.tsx
│   │   ├── ChatMessage.tsx       # bolha de texto
│   │   └── ToolUiBlock.tsx       # AppRenderer wrapper
│   ├── chat/
│   │   ├── api.ts                # fetch /chat
│   │   ├── types.ts              # ChatMessage, PendingToolResult
│   │   └── reducer.ts            # state machine pura
│   ├── mcp/
│   │   └── client.ts             # cria Client + StreamableHTTPClientTransport
│   ├── styles/
│   │   ├── App.module.css
│   │   ├── Chat.module.css
│   │   └── Tool.module.css
│   └── env.ts                    # VITE_BACKEND_URL etc.
└── tests/
    ├── unit/
    │   └── reducer.test.ts
    └── e2e/
        ├── playwright.config.ts
        └── roundtrip.spec.ts

apps/server/  (modificado)
└── src/
    ├── chat/orchestrator.ts      # aceita tool_results no body
    └── http/routes.ts            # validation schema atualizado

docs/
└── adicionar-nova-calculadora.md # guia 10–15 min
```

**Responsibilities:**
- `apps/web/src/chat/reducer.ts`: estado puro testável; `dispatch(action)` retorna novo state. Isola a lógica de transições.
- `apps/web/src/components/ToolUiBlock.tsx`: única dependência direta do `@mcp-ui/client`. Recebe `client`, `toolName`, callbacks; encapsula `AppRenderer`.
- `apps/web/src/mcp/client.ts`: instancia o cliente MCP uma vez por sessão; `connect()` lazy.
- `apps/server/src/chat/orchestrator.ts`: estendido para tool_results — comportamento aditivo, testes existentes continuam verdes.

---

## Task 1: Scaffold do web app `@mcp-forms/web`

**Files:**
- Create: `apps/web/package.json`
- Create: `apps/web/tsconfig.json`
- Create: `apps/web/vite.config.ts`
- Create: `apps/web/index.html`
- Create: `apps/web/src/main.tsx`
- Create: `apps/web/src/App.tsx`
- Create: `apps/web/src/env.ts`

- [ ] **Step 1: `apps/web/package.json`**

```json
{
  "name": "@mcp-forms/web",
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
    "@mcp-ui/client": "^5.0.0",
    "@modelcontextprotocol/sdk": "^1.18.0",
    "react": "^18.3.0",
    "react-dom": "^18.3.0"
  },
  "devDependencies": {
    "@playwright/test": "^1.45.0",
    "@types/react": "^18.3.0",
    "@types/react-dom": "^18.3.0",
    "@vitejs/plugin-react": "^4.3.0",
    "vite": "^5.4.0"
  }
}
```

- [ ] **Step 2: `tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "jsx": "react-jsx",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "rootDir": "src",
    "moduleResolution": "Bundler"
  },
  "include": ["src/**/*", "tests/**/*", "vite.config.ts"]
}
```

- [ ] **Step 3: `vite.config.ts`**

```typescript
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    proxy: {
      '/chat': 'http://localhost:3000',
      '/mcp': 'http://localhost:3000',
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
```

- [ ] **Step 4: `index.html`**

```html
<!DOCTYPE html>
<html lang="pt-br">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>mcp-forms — chat clínico</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 5: `src/env.ts`**

```typescript
const BACKEND_URL =
  (import.meta.env.VITE_BACKEND_URL as string | undefined) ?? '';

export const env = {
  /** Vazio = same origin (dev usa proxy do Vite). */
  backendUrl: BACKEND_URL,
  chatUrl: `${BACKEND_URL}/chat`,
  mcpUrl: `${BACKEND_URL}/mcp`,
  sandboxUrl: `${BACKEND_URL}/sandbox_proxy.html`,
};
```

- [ ] **Step 6: `src/main.tsx`**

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

- [ ] **Step 7: `src/App.tsx` stub**

```typescript
export function App() {
  return (
    <main style={{ fontFamily: 'system-ui', padding: '1rem' }}>
      <h1>mcp-forms</h1>
      <p>Chat clínico em construção.</p>
    </main>
  );
}
```

- [ ] **Step 8: Instalar deps + typecheck**

Run:

```bash
cd /Users/mateus/projects/mcp-forms && bun install
bun --filter '@mcp-forms/web' typecheck
```

Expected: 0 erros.

- [ ] **Step 9: Commit**

```bash
git add apps/web
git commit -m "chore(web): scaffold Vite + React"
```

---

## Task 2: Reducer do chat (TDD, unit)

**Files:**
- Create: `apps/web/src/chat/types.ts`
- Create: `apps/web/src/chat/reducer.ts`
- Create: `apps/web/tests/unit/reducer.test.ts`

- [ ] **Step 1: `apps/web/src/chat/types.ts`**

```typescript
import type { CkdEpiResult } from '@mcp-forms/shared';

export interface UserMessage {
  id: string;
  role: 'user';
  content: string;
}

export interface AssistantMessage {
  id: string;
  role: 'assistant';
  content: string;
  ui_resource_uri?: string;
  tool_use_id?: string;
  tool_name?: string;
  /** Resultado do form, quando recebido. */
  tool_result?: CkdEpiResult;
}

export type ChatMessage = UserMessage | AssistantMessage;

export interface ChatState {
  messages: ChatMessage[];
  /** Pendentes para enviar ao backend no próximo /chat. */
  pendingToolResults: Record<string, { tool_use_id: string; result: CkdEpiResult }>;
  isWaiting: boolean;
  /** Erro da última requisição, exibido inline. */
  error?: string;
}

export type ChatAction =
  | { type: 'user/submit'; id: string; content: string }
  | { type: 'request/start' }
  | { type: 'request/success'; assistant: AssistantMessage }
  | { type: 'request/error'; message: string }
  | {
      type: 'tool/result';
      tool_use_id: string;
      result: CkdEpiResult;
    };

export const initialChatState: ChatState = {
  messages: [],
  pendingToolResults: {},
  isWaiting: false,
};
```

- [ ] **Step 2: Escrever `reducer.test.ts` (failing)**

```typescript
import { describe, expect, test } from 'bun:test';
import { chatReducer } from '../../src/chat/reducer.js';
import { initialChatState, type CkdEpiResult } from '../../src/chat/types.js';

const SAMPLE_RESULT: CkdEpiResult = {
  egfr: 58.25,
  egfr_rounded: 58,
  stage: 'G3a',
  description: 'Levemente a moderadamente diminuída',
  formula_version: 'ckd-epi-2021',
  calculated_at: '2026-05-05T12:00:00.000Z',
  inputs_normalized: { creatinine_mg_dl: 1.4, age: 58, sex: 'M' },
};

describe('chatReducer', () => {
  test('user/submit adiciona mensagem do usuário e marca waiting=false (request/start fará isso)', () => {
    const s = chatReducer(initialChatState, {
      type: 'user/submit',
      id: 'u1',
      content: 'olá',
    });
    expect(s.messages).toEqual([{ id: 'u1', role: 'user', content: 'olá' }]);
    expect(s.isWaiting).toBe(false);
  });

  test('request/start liga isWaiting', () => {
    const s = chatReducer(initialChatState, { type: 'request/start' });
    expect(s.isWaiting).toBe(true);
    expect(s.error).toBeUndefined();
  });

  test('request/success adiciona assistant e desliga waiting', () => {
    const s = chatReducer(
      { ...initialChatState, isWaiting: true },
      {
        type: 'request/success',
        assistant: {
          id: 'a1',
          role: 'assistant',
          content: 'olá! como posso ajudar?',
        },
      },
    );
    expect(s.isWaiting).toBe(false);
    expect(s.messages).toHaveLength(1);
    expect(s.messages[0]?.role).toBe('assistant');
  });

  test('request/error desliga waiting e seta error', () => {
    const s = chatReducer(
      { ...initialChatState, isWaiting: true },
      { type: 'request/error', message: 'rede offline' },
    );
    expect(s.isWaiting).toBe(false);
    expect(s.error).toBe('rede offline');
  });

  test('tool/result anexa o resultado à mensagem com aquele tool_use_id e adiciona pendente', () => {
    const stateWithUi: typeof initialChatState = {
      ...initialChatState,
      messages: [
        {
          id: 'a1',
          role: 'assistant',
          content: '',
          ui_resource_uri: 'ui://forms/ckd-epi/v1',
          tool_use_id: 'tu_1',
          tool_name: 'calculate_ckd_epi',
        },
      ],
    };
    const s = chatReducer(stateWithUi, {
      type: 'tool/result',
      tool_use_id: 'tu_1',
      result: SAMPLE_RESULT,
    });
    expect((s.messages[0] as { tool_result: CkdEpiResult }).tool_result).toEqual(
      SAMPLE_RESULT,
    );
    expect(s.pendingToolResults['tu_1']).toEqual({
      tool_use_id: 'tu_1',
      result: SAMPLE_RESULT,
    });
  });

  test('user/submit após tool/result mantém pending até request/success limpar', () => {
    let s = chatReducer(initialChatState, {
      type: 'user/submit',
      id: 'u1',
      content: 'a',
    });
    s = chatReducer(s, {
      type: 'request/success',
      assistant: {
        id: 'a1',
        role: 'assistant',
        content: '',
        ui_resource_uri: 'ui://forms/ckd-epi/v1',
        tool_use_id: 'tu_1',
        tool_name: 'calculate_ckd_epi',
      },
    });
    s = chatReducer(s, {
      type: 'tool/result',
      tool_use_id: 'tu_1',
      result: SAMPLE_RESULT,
    });
    expect(Object.keys(s.pendingToolResults)).toEqual(['tu_1']);

    s = chatReducer(s, { type: 'user/submit', id: 'u2', content: 'b' });
    // pendentes ficam até a request iniciar e completar
    expect(Object.keys(s.pendingToolResults)).toEqual(['tu_1']);

    s = chatReducer(s, {
      type: 'request/success',
      assistant: { id: 'a2', role: 'assistant', content: 'ok' },
    });
    expect(s.pendingToolResults).toEqual({});
  });
});
```

- [ ] **Step 3: Rodar para confirmar failure**

Run:

```bash
cd apps/web && bun test
```

Expected: erro de import.

- [ ] **Step 4: Implementar reducer**

```typescript
import type { ChatAction, ChatState, AssistantMessage } from './types.js';

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'user/submit':
      return {
        ...state,
        messages: [
          ...state.messages,
          { id: action.id, role: 'user', content: action.content },
        ],
        error: undefined,
      };

    case 'request/start':
      return { ...state, isWaiting: true, error: undefined };

    case 'request/success':
      return {
        ...state,
        isWaiting: false,
        messages: [...state.messages, action.assistant],
        pendingToolResults: {},
      };

    case 'request/error':
      return { ...state, isWaiting: false, error: action.message };

    case 'tool/result': {
      const idx = state.messages.findIndex(
        (m): m is AssistantMessage =>
          m.role === 'assistant' && m.tool_use_id === action.tool_use_id,
      );
      if (idx < 0) return state;
      const target = state.messages[idx] as AssistantMessage;
      const updated: AssistantMessage = { ...target, tool_result: action.result };
      const newMessages = state.messages.slice();
      newMessages[idx] = updated;
      return {
        ...state,
        messages: newMessages,
        pendingToolResults: {
          ...state.pendingToolResults,
          [action.tool_use_id]: {
            tool_use_id: action.tool_use_id,
            result: action.result,
          },
        },
      };
    }
  }
}
```

- [ ] **Step 5: Rodar testes**

Run:

```bash
cd apps/web && bun test
```

Expected: 6 testes passam.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/chat apps/web/tests/unit
git commit -m "feat(web): chat reducer com handling de tool_result pendente"
```

---

## Task 3: Estender orchestrator para tool_results

**Files:**
- Modify: `apps/server/src/chat/orchestrator.ts`
- Modify: `apps/server/src/http/routes.ts`
- Modify: `apps/server/tests/integration/chat.test.ts`

**Background:** o orchestrator do Plano A devolve `ui_resource_uri` quando o LLM emite `tool_calls` em uma tool com `_meta.ui.resourceUri`, mas descarta o tool_call. Quando o web app reenvia o histórico com o resultado do form, o orchestrator precisa transformar isso em mensagens com `role: 'tool'` (formato OpenAI Chat Completions, que é o que o Databricks Model Serving consome) — caso contrário, o LLM falha ao ver um `assistant.tool_calls` sem `role: 'tool'` correspondente na conversa.

- [ ] **Step 1: Adicionar teste novo (failing)**

Editar `apps/server/tests/integration/chat.test.ts`. Adicionar este teste no final do `describe('POST /chat', ...)`:

```typescript
test('aceita tool_results no body e os converte em mensagens role:tool', async () => {
  const sentMessages: { role: string; content?: unknown; tool_calls?: unknown; tool_call_id?: string }[] = [];
  const fakeOpenAIWithCapture = {
    chat: {
      completions: {
        create: async (args: { messages: typeof sentMessages }) => {
          sentMessages.push(...args.messages);
          return {
            id: 'chatcmpl-2',
            object: 'chat.completion',
            created: 0,
            model: 'databricks-claude-sonnet-4',
            choices: [
              {
                index: 0,
                finish_reason: 'stop',
                message: {
                  role: 'assistant',
                  content: 'TFG 58 indica disfunção renal estágio G3a.',
                },
              },
            ],
            usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
          };
        },
      },
    },
  };

  // re-mount com fake atualizado
  await listening.stop?.();
  const app2 = new (await import('elysia')).Elysia();
  await registerRoutes(app2, { openai: fakeOpenAIWithCapture as never });
  listening = app2.listen(PORT);

  const r = await fetch(`http://localhost:${PORT}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [
        { role: 'user', content: 'calcular CKD-EPI' },
        {
          role: 'assistant',
          content: 'Abrindo formulário…',
          tool_use_id: 'tu_1',
          tool_name: 'calculate_ckd_epi',
        },
        { role: 'user', content: 'o que o resultado significa?' },
      ],
      tool_results: [
        {
          tool_use_id: 'tu_1',
          tool_name: 'calculate_ckd_epi',
          result: {
            egfr_rounded: 58,
            stage: 'G3a',
            description: 'Levemente a moderadamente diminuída',
          },
        },
      ],
    }),
  });
  expect(r.status).toBe(200);
  const body = await r.json();
  expect(body.assistant_message.content).toMatch(/G3a/);

  // O LLM deve ter recebido: system → user → assistant(tool_calls) → tool(role:tool, id=tu_1) → user
  const toolMsg = sentMessages.find(
    (m) => m.role === 'tool' && m.tool_call_id === 'tu_1',
  );
  expect(toolMsg).toBeDefined();
  const assistantWithCall = sentMessages.find(
    (m) =>
      m.role === 'assistant' &&
      Array.isArray(m.tool_calls) &&
      (m.tool_calls as { id: string }[]).some((c) => c.id === 'tu_1'),
  );
  expect(assistantWithCall).toBeDefined();
});
```

- [ ] **Step 2: Rodar para confirmar failure**

Run:

```bash
cd apps/server && bun test tests/integration/chat.test.ts
```

Expected: o teste novo falha (orchestrator não converte tool_results).

- [ ] **Step 3: Estender orchestrator**

Editar `apps/server/src/chat/orchestrator.ts` substituindo a função `createChatHandler` e adicionando tipos:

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

export interface ChatRequestMessage {
  role: 'user' | 'assistant';
  content: string;
  tool_use_id?: string;
  tool_name?: string;
}

export interface ChatRequestToolResult {
  tool_use_id: string;
  tool_name: string;
  result: Record<string, unknown>;
}

export interface ChatRequestBody {
  messages: ChatRequestMessage[];
  tool_results?: ChatRequestToolResult[];
}

export interface ChatAssistantMessage {
  role: 'assistant';
  content: string;
  ui_resource_uri?: string;
  tool_use_id?: string;
  tool_name?: string;
}

export interface ChatResponseBody {
  assistant_message: ChatAssistantMessage;
}

/** OpenAI Chat Completions message (subset usado pelo orchestrator). */
type OpenAiMessage =
  | { role: 'system' | 'user'; content: string }
  | {
      role: 'assistant';
      content: string | null;
      tool_calls?: {
        id: string;
        type: 'function';
        function: { name: string; arguments: string };
      }[];
    }
  | { role: 'tool'; tool_call_id: string; content: string };

function buildApiMessages(
  msgs: ChatRequestMessage[],
  toolResults: ChatRequestToolResult[],
): OpenAiMessage[] {
  const out: OpenAiMessage[] = [{ role: 'system', content: SYSTEM_PROMPT }];

  for (const m of msgs) {
    if (m.role === 'assistant' && m.tool_use_id && m.tool_name) {
      // Reproduz o tool_call original que o LLM emitiu
      out.push({
        role: 'assistant',
        content: m.content || null,
        tool_calls: [
          {
            id: m.tool_use_id,
            type: 'function',
            function: { name: m.tool_name, arguments: '{}' },
          },
        ],
      });

      // Se houver tool_result correspondente, anexa como mensagem role:tool imediatamente
      const tr = toolResults.find((r) => r.tool_use_id === m.tool_use_id);
      if (tr) {
        out.push({
          role: 'tool',
          tool_call_id: tr.tool_use_id,
          content: JSON.stringify(tr.result),
        });
      }
    } else {
      out.push({ role: m.role, content: m.content });
    }
  }

  // Tool results sem tool_call correspondente: ignora silenciosamente
  return out;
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

    const apiMessages = buildApiMessages(body.messages, body.tool_results ?? []);

    const resp = await client.chat.completions.create({
      model: config.databricksModel,
      max_tokens: 1024,
      tools: apiTools,
      messages: apiMessages as Parameters<typeof client.chat.completions.create>[0]['messages'],
    });

    const choice = resp.choices[0];
    const message = choice?.message;
    const textOut = message?.content ?? '';

    let uiResourceUri: string | undefined;
    let toolUseId: string | undefined;
    let toolName: string | undefined;
    for (const call of message?.tool_calls ?? []) {
      if (call.type !== 'function') continue;
      const ui = uiByName.get(call.function.name);
      if (ui) {
        uiResourceUri = ui;
        toolUseId = call.id;
        toolName = call.function.name;
        break;
      }
    }

    const assistant: ChatAssistantMessage = {
      role: 'assistant',
      content: (textOut ?? '').trim() || (uiResourceUri ? 'Abrindo formulário…' : ''),
      ...(uiResourceUri && { ui_resource_uri: uiResourceUri }),
      ...(toolUseId && { tool_use_id: toolUseId }),
      ...(toolName && { tool_name: toolName }),
    };

    await deps.audit.write({
      kind: 'chat_turn',
      user_messages: body.messages.length,
      tool_results_replayed: body.tool_results?.length ?? 0,
      assistant,
      finish_reason: choice?.finish_reason,
      usage: resp.usage,
    });

    return { assistant_message: assistant };
  };
}
```

- [ ] **Step 4: Atualizar schema do body em `routes.ts`**

Editar `apps/server/src/http/routes.ts`:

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
            tool_use_id: t.Optional(t.String()),
            tool_name: t.Optional(t.String()),
          }),
        ),
        tool_results: t.Optional(
          t.Array(
            t.Object({
              tool_use_id: t.String(),
              tool_name: t.String(),
              result: t.Unknown(),
            }),
          ),
        ),
      }),
    },
  );
  return app;
}
```

- [ ] **Step 5: Rodar testes**

Run:

```bash
cd apps/server && bun test tests/integration/chat.test.ts
```

Expected: ambos os testes (o do Plano A + o novo) passam.

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/chat/orchestrator.ts apps/server/src/http/routes.ts apps/server/tests/integration/chat.test.ts
git commit -m "feat(server): orchestrator converte tool_results em mensagens role:tool (OpenAI/Databricks)"
```

---

## Task 4: Cliente MCP no web app

**Files:**
- Create: `apps/web/src/mcp/client.ts`

- [ ] **Step 1: Implementar**

```typescript
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { env } from '../env.js';

let cached: Promise<Client> | null = null;

export function getMcpClient(): Promise<Client> {
  if (!cached) {
    cached = (async () => {
      const url = new URL(env.mcpUrl, window.location.origin);
      const transport = new StreamableHTTPClientTransport(url);
      const client = new Client({ name: 'mcp-forms-web', version: '0.1.0' });
      await client.connect(transport);
      return client;
    })();
  }
  return cached;
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/web/src/mcp
git commit -m "feat(web): cliente MCP singleton via StreamableHTTPClientTransport"
```

---

## Task 5: Cliente HTTP do `/chat`

**Files:**
- Create: `apps/web/src/chat/api.ts`

- [ ] **Step 1: Implementar**

```typescript
import { env } from '../env.js';
import type { ChatMessage, ChatState } from './types.js';

export interface ChatApiResponse {
  assistant_message: {
    role: 'assistant';
    content: string;
    ui_resource_uri?: string;
    tool_use_id?: string;
    tool_name?: string;
  };
}

export interface SendChatArgs {
  messages: ChatMessage[];
  pendingToolResults: ChatState['pendingToolResults'];
}

export async function sendChat({
  messages,
  pendingToolResults,
}: SendChatArgs): Promise<ChatApiResponse> {
  const body = {
    messages: messages.map((m) =>
      m.role === 'assistant'
        ? {
            role: 'assistant' as const,
            content: m.content,
            ...(m.tool_use_id && { tool_use_id: m.tool_use_id }),
            ...(m.tool_name && { tool_name: m.tool_name }),
          }
        : { role: 'user' as const, content: m.content },
    ),
    tool_results: Object.values(pendingToolResults).map(({ tool_use_id, result }) => ({
      tool_use_id,
      tool_name: 'calculate_ckd_epi',
      result,
    })),
  };

  const r = await fetch(env.chatUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    throw new Error(`/chat retornou ${r.status}: ${await r.text().catch(() => '')}`);
  }
  return (await r.json()) as ChatApiResponse;
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/web/src/chat/api.ts
git commit -m "feat(web): cliente HTTP do /chat com tool_results no payload"
```

---

## Task 6: Componentes de chat (`ChatLayout`, `ChatInput`, `ChatMessages`, `ChatMessage`)

**Files:**
- Create: `apps/web/src/styles/Chat.module.css`
- Create: `apps/web/src/styles/App.module.css`
- Create: `apps/web/src/components/ChatInput.tsx`
- Create: `apps/web/src/components/ChatMessage.tsx`
- Create: `apps/web/src/components/ChatMessages.tsx`
- Create: `apps/web/src/components/ChatLayout.tsx`

- [ ] **Step 1: `App.module.css`**

```css
.root {
  font-family: system-ui, -apple-system, sans-serif;
  max-width: 720px;
  margin: 0 auto;
  height: 100vh;
  display: flex;
  flex-direction: column;
  padding: 1rem;
  box-sizing: border-box;
}
.title { margin: 0 0 0.5rem; font-size: 1.125rem; }
.subtitle { color: #555; margin: 0 0 1rem; font-size: 0.875rem; }
```

- [ ] **Step 2: `Chat.module.css`**

```css
.layout {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  flex: 1;
  min-height: 0;
}
.scroller {
  flex: 1;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding-right: 0.25rem;
}
.bubble {
  max-width: 80%;
  padding: 0.5rem 0.75rem;
  border-radius: 8px;
  font-size: 0.9375rem;
  line-height: 1.4;
  white-space: pre-wrap;
}
.user { align-self: flex-end; background: #4f46e5; color: white; }
.assistant { align-self: flex-start; background: #f3f4f6; color: #111; }
.systemHint {
  align-self: stretch;
  text-align: center;
  color: #777;
  font-size: 0.75rem;
  font-style: italic;
}
.inputRow {
  display: flex;
  gap: 0.5rem;
}
.input {
  flex: 1;
  padding: 0.5rem 0.75rem;
  border: 1px solid #ccc;
  border-radius: 8px;
  font-size: 0.9375rem;
}
.sendBtn {
  padding: 0.5rem 1rem;
  background: #4f46e5;
  color: white;
  border: 0;
  border-radius: 8px;
  cursor: pointer;
}
.sendBtn:disabled { background: #888; cursor: not-allowed; }
.error {
  color: #b91c1c;
  font-size: 0.875rem;
}
```

- [ ] **Step 3: `ChatInput.tsx`**

```typescript
import { useState } from 'react';
import styles from '../styles/Chat.module.css';

interface Props {
  isWaiting: boolean;
  onSubmit(text: string): void;
}

export function ChatInput({ isWaiting, onSubmit }: Props) {
  const [text, setText] = useState('');

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || isWaiting) return;
    setText('');
    onSubmit(trimmed);
  }

  return (
    <form className={styles.inputRow} onSubmit={handleSubmit}>
      <input
        className={styles.input}
        type="text"
        placeholder="Digite uma mensagem…"
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={isWaiting}
        aria-label="mensagem"
      />
      <button className={styles.sendBtn} type="submit" disabled={isWaiting}>
        Enviar
      </button>
    </form>
  );
}
```

- [ ] **Step 4: `ChatMessage.tsx`**

```typescript
import type { ChatMessage as ChatMsg } from '../chat/types.js';
import styles from '../styles/Chat.module.css';
import { ToolUiBlock } from './ToolUiBlock.js';

interface Props {
  message: ChatMsg;
  onToolResult(toolUseId: string, result: import('@mcp-forms/shared').CkdEpiResult): void;
}

export function ChatMessage({ message, onToolResult }: Props) {
  if (message.role === 'user') {
    return (
      <div data-testid="msg-user" className={`${styles.bubble} ${styles.user}`}>
        {message.content}
      </div>
    );
  }
  return (
    <div className={`${styles.bubble} ${styles.assistant}`} data-testid="msg-assistant">
      {message.content && <p style={{ margin: 0 }}>{message.content}</p>}
      {message.ui_resource_uri && message.tool_use_id && message.tool_name && (
        <ToolUiBlock
          toolName={message.tool_name}
          toolUseId={message.tool_use_id}
          resourceUri={message.ui_resource_uri}
          existingResult={message.tool_result}
          onResult={(r) => onToolResult(message.tool_use_id!, r)}
        />
      )}
    </div>
  );
}
```

- [ ] **Step 5: `ChatMessages.tsx`**

```typescript
import { useEffect, useRef } from 'react';
import type { CkdEpiResult } from '@mcp-forms/shared';
import type { ChatMessage as ChatMsg } from '../chat/types.js';
import { ChatMessage } from './ChatMessage.js';
import styles from '../styles/Chat.module.css';

interface Props {
  messages: ChatMsg[];
  isWaiting: boolean;
  onToolResult(toolUseId: string, result: CkdEpiResult): void;
}

export function ChatMessages({ messages, isWaiting, onToolResult }: Props) {
  const scrollerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollerRef.current?.scrollTo({ top: 1e9, behavior: 'smooth' });
  }, [messages.length, isWaiting]);

  return (
    <div className={styles.scroller} ref={scrollerRef}>
      {messages.map((m) => (
        <ChatMessage key={m.id} message={m} onToolResult={onToolResult} />
      ))}
      {isWaiting && (
        <div className={styles.systemHint} data-testid="waiting">
          assistente está pensando…
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 6: `ChatLayout.tsx`**

```typescript
import type { CkdEpiResult } from '@mcp-forms/shared';
import type { ChatMessage as ChatMsg } from '../chat/types.js';
import { ChatMessages } from './ChatMessages.js';
import { ChatInput } from './ChatInput.js';
import styles from '../styles/Chat.module.css';

interface Props {
  messages: ChatMsg[];
  isWaiting: boolean;
  error?: string;
  onSubmit(text: string): void;
  onToolResult(toolUseId: string, result: CkdEpiResult): void;
}

export function ChatLayout({
  messages,
  isWaiting,
  error,
  onSubmit,
  onToolResult,
}: Props) {
  return (
    <div className={styles.layout}>
      <ChatMessages
        messages={messages}
        isWaiting={isWaiting}
        onToolResult={onToolResult}
      />
      {error && (
        <div className={styles.error} data-testid="chat-error">
          {error}
        </div>
      )}
      <ChatInput isWaiting={isWaiting} onSubmit={onSubmit} />
    </div>
  );
}
```

- [ ] **Step 7: NÃO commitar ainda**

`ChatMessage.tsx` importa `./ToolUiBlock.js` que será criado no Task 7. Se commitar agora, o typecheck quebra. Avançar para o Task 7 e commitar tudo junto ao final dele.

---

## Task 7: `ToolUiBlock` — wrapper sobre `<AppRenderer>`

**Files:**
- Create: `apps/web/src/components/ToolUiBlock.tsx`
- Create: `apps/web/src/styles/Tool.module.css`
- Create: `apps/web/public/sandbox_proxy.html`

**Background:** o `<AppRenderer>` da `@mcp-ui/client` precisa de:
1. `client` — instância do Client MCP (Task 4).
2. `toolName` — nome da tool com `_meta.ui.resourceUri`.
3. `sandbox: { url }` — URL pública do `sandbox_proxy.html` da própria lib, hospedado no nosso domínio para preservar same-origin do iframe interno.
4. `toolInput` — args originais da tool_use (vazio nesta POC porque o orchestrator não preencheu).
5. `toolResult` — resultado do tool, se já houver. Como nosso fluxo é pre-render, deixamos `undefined`; o app recebe vazio em `ontoolinput` e o usuário preenche.
6. `onMessage` — chamado quando o app envia mensagem (via `app.sendMessage` ou `updateModelContext`). Aqui capturamos o resultado do form.

- [ ] **Step 1: Copiar `sandbox_proxy.html` da lib**

Run:

```bash
cp /Users/mateus/projects/mcp-forms/node_modules/@mcp-ui/client/sandbox_proxy.html \
   /Users/mateus/projects/mcp-forms/apps/web/public/sandbox_proxy.html
```

> Se o caminho diferir (versões), ajustar com `find node_modules/@mcp-ui -name 'sandbox_proxy.html'` e usar o resultado. O path costuma ficar em `dist/` ou na raiz do package.

- [ ] **Step 2: `Tool.module.css`**

```css
.frame {
  margin-top: 0.5rem;
  width: 100%;
  height: 520px;
  border: 1px solid #d1d5db;
  border-radius: 8px;
  overflow: hidden;
  background: white;
  display: block;
}
.fallback {
  margin-top: 0.5rem;
  font-size: 0.75rem;
  color: #777;
}
```

- [ ] **Step 3: Implementar `ToolUiBlock.tsx`**

```typescript
import { useEffect, useState } from 'react';
import { AppRenderer } from '@mcp-ui/client';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { CkdEpiResult } from '@mcp-forms/shared';
import { getMcpClient } from '../mcp/client.js';
import { env } from '../env.js';
import styles from '../styles/Tool.module.css';

interface Props {
  toolName: string;
  toolUseId: string;
  resourceUri: string;
  existingResult?: CkdEpiResult;
  onResult(result: CkdEpiResult): void;
}

export function ToolUiBlock({
  toolName,
  toolUseId,
  resourceUri,
  existingResult,
  onResult,
}: Props) {
  const [client, setClient] = useState<Client | null>(null);

  useEffect(() => {
    let active = true;
    getMcpClient().then((c) => {
      if (active) setClient(c);
    });
    return () => {
      active = false;
    };
  }, []);

  if (!client) {
    return (
      <div className={styles.fallback} data-testid="ui-block-loading">
        Conectando ao servidor MCP…
      </div>
    );
  }

  return (
    <div data-testid="ui-block" data-tool-use-id={toolUseId} data-resource-uri={resourceUri}>
      <AppRenderer
        client={client}
        toolName={toolName}
        sandbox={{ url: new URL(env.sandboxUrl, window.location.origin).toString() }}
        toolInput={{}}
        toolResult={existingResult ? { structuredContent: existingResult } : undefined}
        onOpenLink={async ({ url }) => {
          if (url.startsWith('https://') || url.startsWith('http://')) {
            window.open(url, '_blank', 'noopener,noreferrer');
          }
          return { isError: false };
        }}
        onMessage={async (params: {
          content?: { type: string; text?: string }[];
          structuredContent?: unknown;
        }) => {
          const sc = params.structuredContent as CkdEpiResult | undefined;
          if (sc?.formula_version === 'ckd-epi-2021') {
            onResult(sc);
          }
          return { isError: false };
        }}
        onError={(err) => console.error('AppRenderer error:', err)}
      />
    </div>
  );
}
```

> **Decisão chave:** capturamos o resultado do form através do `onMessage` do `AppRenderer`. Quando o form chama `app.updateModelContext({content: [...]})`, o `AppRenderer` repassa pelo `onMessage` (interface oficial). Validar isso na Fase 0; se não funcionar, alternativa: o form chama `app.sendMessage()` em vez de `updateModelContext`, e o `onMessage` recebe o objeto do post.

- [ ] **Step 4: Typecheck**

Run:

```bash
bun --filter '@mcp-forms/web' typecheck
```

Expected: 0 erros.

- [ ] **Step 5: Commit (inclui artefatos do Task 6 que ficaram pendentes)**

```bash
git add apps/web/src/components apps/web/src/styles apps/web/public/sandbox_proxy.html
git commit -m "feat(web): chat UI completa (ChatLayout + ToolUiBlock via AppRenderer)"
```

---

## Task 8: `App.tsx` integrando reducer + API + componentes

**Files:**
- Modify: `apps/web/src/App.tsx`

- [ ] **Step 1: Implementar**

```typescript
import { useCallback, useReducer } from 'react';
import type { CkdEpiResult } from '@mcp-forms/shared';
import { ChatLayout } from './components/ChatLayout.js';
import { sendChat } from './chat/api.js';
import { chatReducer } from './chat/reducer.js';
import { initialChatState } from './chat/types.js';
import styles from './styles/App.module.css';

let nextId = 0;
const makeId = (prefix: string) => `${prefix}_${++nextId}_${Date.now()}`;

export function App() {
  const [state, dispatch] = useReducer(chatReducer, initialChatState);

  const handleSubmit = useCallback(
    async (content: string) => {
      const id = makeId('u');
      dispatch({ type: 'user/submit', id, content });
      dispatch({ type: 'request/start' });
      try {
        const messagesAfter = [
          ...state.messages,
          { id, role: 'user' as const, content },
        ];
        const r = await sendChat({
          messages: messagesAfter,
          pendingToolResults: state.pendingToolResults,
        });
        dispatch({
          type: 'request/success',
          assistant: { id: makeId('a'), ...r.assistant_message },
        });
      } catch (err) {
        dispatch({ type: 'request/error', message: String(err) });
      }
    },
    [state.messages, state.pendingToolResults],
  );

  const handleToolResult = useCallback((toolUseId: string, result: CkdEpiResult) => {
    dispatch({ type: 'tool/result', tool_use_id: toolUseId, result });
  }, []);

  return (
    <main className={styles.root}>
      <h1 className={styles.title}>Chat clínico (POC)</h1>
      <p className={styles.subtitle}>
        Tente: <em>"calcular CKD-EPI"</em>.
      </p>
      <ChatLayout
        messages={state.messages}
        isWaiting={state.isWaiting}
        error={state.error}
        onSubmit={handleSubmit}
        onToolResult={handleToolResult}
      />
    </main>
  );
}
```

- [ ] **Step 2: Smoke test manual**

Em três terminais:

Terminal A (backend):

```bash
cd /Users/mateus/projects/mcp-forms && bun run dev:server
```

Terminal B (form bundle, se ainda não buildou):

```bash
cd /Users/mateus/projects/mcp-forms && bun run build:forms
```

Terminal C (web):

```bash
cd /Users/mateus/projects/mcp-forms/apps/web && bun run dev
```

Abrir http://localhost:5174/. Digitar "calcular CKD-EPI". Form aparece. Preencher. Resultado aparece. Digitar "o que isso significa?" — assistant responde com awareness do resultado.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/App.tsx
git commit -m "feat(web): App integra reducer + chat API + AppRenderer"
```

---

## Task 9: E2E roundtrip com Playwright (5+ casos clínicos)

**Files:**
- Create: `apps/web/tests/e2e/playwright.config.ts`
- Create: `apps/web/tests/e2e/roundtrip.spec.ts`
- Create: `apps/web/tests/e2e/helpers.ts`

**Background:** este é o teste-mestre da POC. Sobe backend (com fake do SDK OpenAI determinístico, simulando Databricks) + web em modo build estático, navega no browser real, exercita os 5 casos clínicos do Plano A Task 5 + 1 caso de erro.

- [ ] **Step 1: `playwright.config.ts`**

```typescript
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  timeout: 60_000,
  fullyParallel: false,
  retries: 0,
  use: {
    baseURL: 'http://localhost:5174',
    trace: 'on-first-retry',
  },
  webServer: [
    {
      command:
        'PORT=3000 DATABRICKS_TOKEN=dapi-test ' +
        'DATABRICKS_BASE_URL=https://example.cloud.databricks.com/serving-endpoints ' +
        'DATABRICKS_MODEL=mock-model ' +
        'bun --cwd ../../../apps/server src/index.ts',
      url: 'http://localhost:3000/health',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: 'bun run dev',
      cwd: '../..',
      url: 'http://localhost:5174',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
});
```

> O backend chama Databricks por padrão. Para testes determinísticos sem custo, ligar `MOCK_LLM=1` (Step 2 cria essa flag) — neste modo o orchestrator não chama Databricks de verdade.

- [ ] **Step 2: Adicionar modo `MOCK_LLM=1` no backend**

Editar `apps/server/src/chat/orchestrator.ts`. No início de `createChatHandler`, substituir a inicialização do `client` por:

```typescript
const useMock = process.env.MOCK_LLM === '1';
const mockClient = useMock ? buildMockOpenAI() : undefined;
const client =
  mockClient ??
  deps.openai ??
  new OpenAI({ apiKey: config.databricksToken, baseURL: config.databricksBaseUrl });
```

E no final do arquivo, adicionar:

```typescript
function buildMockOpenAI(): OpenAI {
  return {
    chat: {
      completions: {
        create: async (args: { messages: OpenAiMessage[] }) => {
          // Heurística: se a última mensagem do usuário menciona "CKD-EPI"
          // e ainda não há resposta de tool, emitir tool_call(calculate_ckd_epi).
          // Se há mensagem role:tool, responder com o stage do JSON e comentário.
          const last = args.messages[args.messages.length - 1];
          const lastText =
            last && (last.role === 'user' || last.role === 'system')
              ? (last.content as string)
              : '';

          const hasToolMessage = args.messages.some((m) => m.role === 'tool');

          if (!hasToolMessage && /ckd-?epi|tfg|egfr|cl[ae]arance|fun[cç][aã]o renal/i.test(lastText)) {
            return {
              id: 'mock_chatcmpl_1',
              object: 'chat.completion',
              created: 0,
              model: 'mock',
              choices: [
                {
                  index: 0,
                  finish_reason: 'tool_calls',
                  message: {
                    role: 'assistant',
                    content: 'Vou abrir o formulário de CKD-EPI.',
                    tool_calls: [
                      {
                        id: `tu_${Date.now()}`,
                        type: 'function',
                        function: { name: 'calculate_ckd_epi', arguments: '{}' },
                      },
                    ],
                  },
                },
              ],
              usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
            };
          }

          // Caso geral: responder texto curto baseado no role:tool, se houver
          const toolMsg = args.messages.find((m) => m.role === 'tool') as
            | { content: string }
            | undefined;
          let summary = '';
          if (toolMsg?.content) {
            try {
              const parsed = JSON.parse(toolMsg.content);
              summary = `Resultado: TFG ${parsed.egfr_rounded} mL/min/1.73m² (estágio ${parsed.stage}, ${parsed.description}).`;
            } catch {
              summary = 'Resultado registrado.';
            }
          }
          return {
            id: 'mock_chatcmpl_2',
            object: 'chat.completion',
            created: 0,
            model: 'mock',
            choices: [
              {
                index: 0,
                finish_reason: 'stop',
                message: {
                  role: 'assistant',
                  content: summary || 'Em que posso ajudar?',
                },
              },
            ],
            usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
          };
        },
      },
    },
  } as unknown as OpenAI;
}
```

> Nota: se preferir manter o orchestrator limpo, esse mock pode viver em `apps/server/src/chat/mock-openai.ts` e ser injetado via `deps.openai`. Para simplicidade do POC, mantemos inline com guard `MOCK_LLM=1`.

- [ ] **Step 3: Atualizar `playwright.config.ts` para usar `MOCK_LLM=1`**

Editar a linha `command:` do backend:

```typescript
command:
  'PORT=3000 DATABRICKS_TOKEN=dapi-test ' +
  'DATABRICKS_BASE_URL=https://example.cloud.databricks.com/serving-endpoints ' +
  'DATABRICKS_MODEL=mock-model MOCK_LLM=1 ' +
  'bun --cwd ../../../apps/server src/index.ts',
```

- [ ] **Step 4: `helpers.ts`**

```typescript
import type { Page, FrameLocator } from '@playwright/test';

export interface ClinicalCase {
  label: string;
  inputs: {
    creatinine: string;
    unit: 'mg/dL' | 'umol/L';
    age: string;
    sex: 'M' | 'F';
  };
  expectedEgfrRounded: string;
  expectedStage: 'G1' | 'G2' | 'G3a' | 'G3b' | 'G4' | 'G5';
}

export const CLINICAL_CASES: ClinicalCase[] = [
  {
    label: 'Male 58y Scr 1.4',
    inputs: { creatinine: '1.4', unit: 'mg/dL', age: '58', sex: 'M' },
    expectedEgfrRounded: '58',
    expectedStage: 'G3a',
  },
  {
    label: 'Female 45y Scr 0.9',
    inputs: { creatinine: '0.9', unit: 'mg/dL', age: '45', sex: 'F' },
    expectedEgfrRounded: '80',
    expectedStage: 'G2',
  },
  {
    label: 'Male 30y Scr 0.8',
    inputs: { creatinine: '0.8', unit: 'mg/dL', age: '30', sex: 'M' },
    expectedEgfrRounded: '122',
    expectedStage: 'G1',
  },
  {
    label: 'Female 75y Scr 2.5',
    inputs: { creatinine: '2.5', unit: 'mg/dL', age: '75', sex: 'F' },
    expectedEgfrRounded: '20',
    expectedStage: 'G4',
  },
  {
    label: 'Male 65y Scr 5.0',
    inputs: { creatinine: '5.0', unit: 'mg/dL', age: '65', sex: 'M' },
    expectedEgfrRounded: '12',
    expectedStage: 'G5',
  },
];

export async function fillAndSubmit(
  iframe: FrameLocator,
  c: ClinicalCase['inputs'],
): Promise<void> {
  await iframe.getByLabel(/creatinina/i).fill(c.creatinine);
  await iframe.getByLabel(/unidade/i).selectOption(c.unit);
  await iframe.getByLabel(/idade/i).fill(c.age);
  await iframe.getByLabel(/sexo/i).selectOption(c.sex);
  await iframe.getByRole('button', { name: /calcular/i }).click();
}

export async function sendChat(page: Page, text: string): Promise<void> {
  await page.getByLabel('mensagem').fill(text);
  await page.getByRole('button', { name: /enviar/i }).click();
}

export function formIframe(page: Page): FrameLocator {
  // O AppRenderer cria iframe(s) aninhado(s); o form fica num iframe interno.
  // Esta query precisa ser ajustada após inspecionar o DOM real do AppRenderer.
  return page.frameLocator('[data-testid=ui-block] iframe').last();
}
```

> **Nota:** `formIframe` pode precisar de ajuste após observar o DOM do `AppRenderer` em runtime. Pode haver dois iframes aninhados (sandbox proxy + form). Inspecionar via `page.locator('iframe').count()` durante debug.

- [ ] **Step 5: `roundtrip.spec.ts`**

```typescript
import { expect, test } from '@playwright/test';
import { CLINICAL_CASES, fillAndSubmit, formIframe, sendChat } from './helpers.js';

test.describe('roundtrip end-to-end CKD-EPI', () => {
  for (const c of CLINICAL_CASES) {
    test(`caso ${c.label} → eGFR ${c.expectedEgfrRounded} ${c.expectedStage}`, async ({ page }) => {
      await page.goto('/');
      await sendChat(page, 'calcular CKD-EPI');

      // Espera o assistant responder e renderizar o iframe
      await expect(page.getByTestId('ui-block')).toBeVisible({ timeout: 10_000 });

      const iframe = formIframe(page);
      await fillAndSubmit(iframe, c.inputs);

      await expect(iframe.getByTestId('egfr-value')).toHaveText(c.expectedEgfrRounded);
      await expect(iframe.getByTestId('kdigo-stage')).toHaveText(new RegExp(c.expectedStage));

      // Próxima mensagem deve ter awareness do resultado
      await sendChat(page, 'o que esse resultado significa?');
      const lastAssistant = page.getByTestId('msg-assistant').last();
      await expect(lastAssistant).toContainText(new RegExp(c.expectedStage), {
        timeout: 10_000,
      });
    });
  }

  test('input fora da faixa → server error visível no form', async ({ page }) => {
    await page.goto('/');
    await sendChat(page, 'calcular CKD-EPI');
    await expect(page.getByTestId('ui-block')).toBeVisible({ timeout: 10_000 });
    const iframe = formIframe(page);
    await fillAndSubmit(iframe, {
      creatinine: '20',
      unit: 'mg/dL',
      age: '40',
      sex: 'M',
    });
    await expect(iframe.getByTestId('server-error')).toContainText(/creatinina/i);
  });
});
```

- [ ] **Step 6: Rodar suíte e2e**

Run:

```bash
cd apps/web && bun run test:e2e
```

Expected: 6 testes passam (5 casos clínicos + 1 erro). Tempo total < 60s.

> Se algum teste falhar por flakiness do AppRenderer (race no iframe ready), aumentar timeouts pontuais. Se falhar por estrutura do DOM (`formIframe` selector), inspecionar e ajustar.

- [ ] **Step 7: Commit**

```bash
git add apps/web/tests/e2e apps/server/src/chat/orchestrator.ts
git commit -m "test(web): roundtrip e2e com 5 casos clínicos + MOCK_LLM"
```

---

## Task 10: Validar critérios de sucesso §5 da spec

**Files:**
- Create: `docs/superpowers/notes/2026-05-05-resultado-criterios.md`

- [ ] **Step 1: Validar performance — tempo intent → form pronto ≤ 2s**

Run com backend e web em modo dev (sem mock):

```bash
# terminal A
PORT=3000 bun --cwd apps/server src/index.ts

# terminal B
cd apps/web && bun run dev

# terminal C — instrumentação
cd apps/web && bunx playwright test --config tests/e2e/playwright.config.ts --grep 'caso Male 58y' --trace on
```

No DevTools / trace viewer, medir desde o click em "Enviar" até `[data-testid=ui-block]` visível. Documentar em `docs/superpowers/notes/2026-05-05-resultado-criterios.md`.

- [ ] **Step 2: Validar bundle size do form**

Run:

```bash
ls -la apps/server/resources/ckd-epi.html
gzip -c apps/server/resources/ckd-epi.html | wc -c
```

Documentar tamanho. Critério: ≤ 200 KB gzipped (já enforced no `scripts/build-forms.ts`).

- [ ] **Step 3: Validar auditoria**

Após uma execução do roundtrip:

```bash
cat apps/server/audit-logs/audit.ndjson | jq -s 'group_by(.kind) | map({kind: .[0].kind, count: length})'
```

Esperado:
- `chat_turn` com count >= 2
- `tool_call` com count >= 1
- Cada entry tem `timestamp`, inputs/result onde aplicável.

- [ ] **Step 4: Documento de saída**

Criar `docs/superpowers/notes/2026-05-05-resultado-criterios.md`:

```markdown
# Resultados — Critérios de sucesso (POC MCP Apps CKD-EPI)

Data: <data da execução>
Branch / commit: <sha>

| Critério (§5 spec) | Status | Evidência |
|---|---|---|
| Funcional: digitar "calcular CKD-EPI" → form → cálculo correto em ≥ 5 casos | ✅ / ❌ | `apps/web/tests/e2e/roundtrip.spec.ts` |
| Performance: intent → form ≤ 2s | ✅ / ❌ | trace Playwright, tempo medido: __ ms |
| Arquitetural: 2ª calculadora < 1 dia | A validar | guia em `docs/adicionar-nova-calculadora.md` |
| Auditoria: registro estruturado por submissão | ✅ / ❌ | `audit-logs/audit.ndjson` (lines: __) |
| DX: hot reload local | ✅ | `bun run dev:form:ckd-epi` + mock-host |
| Aderência: protocolo MCP (resources, tools/call) end-to-end | ✅ | testes integration `apps/server/tests/integration/*` |

## Notas

- <observações sobre o que funcionou bem>
- <riscos remanescentes>
- <próximos passos sugeridos>
```

- [ ] **Step 5: Commit**

```bash
git add docs/superpowers/notes/2026-05-05-resultado-criterios.md
git commit -m "docs: resultados da validação dos critérios de sucesso"
```

---

## Task 11: Guia "como adicionar uma nova calculadora"

**Files:**
- Create: `docs/adicionar-nova-calculadora.md`

- [ ] **Step 1: Escrever o guia**

```markdown
# Como adicionar uma nova calculadora

Tempo-alvo: 10–15 minutos (após este molde).

Como exemplo, vamos imaginar a adição de **Cockcroft-Gault** (`cockcroft_gault`).

## 1. Domain — lógica pura (5 min)

`apps/server/src/domain/cockcroft-gault-calculate.ts`:

\`\`\`typescript
import type { CockcroftGaultInputs, CockcroftGaultResult } from '@mcp-forms/shared';

export function cockcroftGaultCalculate(
  inputs: CockcroftGaultInputs,
): CockcroftGaultResult {
  const factor = inputs.sex === 'F' ? 0.85 : 1;
  const cl = ((140 - inputs.age) * inputs.weight_kg * factor) / (72 * inputs.creatinine_mg_dl);
  return {
    clearance: cl,
    clearance_rounded: Math.round(cl),
    formula_version: 'cockcroft-gault',
    calculated_at: new Date().toISOString(),
  };
}
\`\`\`

Adicionar tipos em `packages/shared/src/types.ts`. Escrever testes em `apps/server/tests/unit/cockcroft-gault-calculate.test.ts` com 3+ casos.

## 2. Tool MCP (3 min)

`apps/server/src/mcp/tools/cockcroft-gault.ts` — copiar a estrutura de `ckd-epi.ts`, trocar:
- nome da tool: `calculate_cockcroft_gault`
- inputSchema com Zod
- `_meta.ui.resourceUri = 'ui://forms/cockcroft-gault/v1'`
- handler chama o domain novo + audit

Registrar no `buildMcpServer`.

## 3. Resource HTML

`apps/server/src/mcp/resources/cockcroft-gault-form.ts` — equivalente a `ckd-epi-form.ts`.

## 4. Form React (5 min)

\`\`\`bash
cp -r packages/forms/ckd-epi packages/forms/cockcroft-gault
\`\`\`

Editar:
- `package.json` → name `@mcp-forms/form-cockcroft-gault`
- `src/components/CkdEpiForm.tsx` → renomear, ajustar campos (peso novo)
- `src/lib/mcp-app.ts` → trocar tool name
- `tests/e2e/form.spec.ts` → ajustar casos clínicos

Adicionar entry em `scripts/build-forms.ts`:

\`\`\`typescript
{
  name: 'cockcroft-gault',
  pkgPath: join(ROOT, 'packages/forms/cockcroft-gault'),
  output: 'index.html',
  destination: join(ROOT, 'apps/server/resources/cockcroft-gault.html'),
}
\`\`\`

## 5. Web app — nada a fazer

`<AppRenderer>` é genérico. Qualquer tool com `_meta.ui.resourceUri` é renderizada automaticamente.

## 6. Validação

\`\`\`bash
bun --filter '*' test
bun run build:forms
bun --cwd apps/web run test:e2e
\`\`\`

Adicionar casos clínicos no roundtrip e2e.

## Checklist final

- [ ] Tipos em `@mcp-forms/shared`
- [ ] Domain + testes unit
- [ ] Tool MCP com `_meta.ui.resourceUri`
- [ ] Resource registrado
- [ ] Form React no monorepo
- [ ] Entry no `build-forms.ts`
- [ ] Bundle size ≤ 200 KB gz
- [ ] Casos clínicos no roundtrip e2e
- [ ] Auditoria gera entries para a nova tool
\`\`\`

- [ ] **Step 2: Commit**

```bash
git add docs/adicionar-nova-calculadora.md
git commit -m "docs: guia de adição de nova calculadora"
```

---

## Task 12: README final + smoke check

**Files:**
- Modify: `README.md` (root)
- Create: `apps/web/README.md`

- [ ] **Step 1: Atualizar `README.md` raiz**

```markdown
# mcp-forms

POC: MCP Apps para formulários clínicos interativos. Caso de validação: **CKD-EPI 2021**.

## Visão geral

\`\`\`
apps/web      ← chat UI (Vite + React + @mcp-ui/client)
apps/server   ← MCP server + chat orchestrator (Bun + ElysiaJS)
packages/
  forms/      ← React forms (1 calculadora por pacote)
  shared/     ← tipos + validação compartilhados
\`\`\`

Fluxo end-to-end: usuário pede em linguagem natural → backend invoca tool MCP → form renderiza no chat → usuário preenche → cálculo determinístico no servidor → resultado volta para o chat e para o contexto do LLM.

## Quickstart

\`\`\`bash
bun install
cp apps/server/.env.example apps/server/.env  # editar DATABRICKS_TOKEN/BASE_URL/MODEL
bun run build:forms
bun run dev:server &
bun --cwd apps/web run dev
\`\`\`

Abrir http://localhost:5174.

## Comandos

| Comando | O quê |
|---|---|
| `bun run dev:server` | sobe Elysia em :3000 |
| `bun run dev:form:ckd-epi` | sobe Vite + mock-host (sem backend) |
| `bun --cwd apps/web run dev` | sobe web app em :5174 |
| `bun run build:forms` | bundla forms → `apps/server/resources/` |
| `bun --filter '*' test` | unit + integration |
| `bun --cwd apps/web run test:e2e` | roundtrip Playwright (precisa backend) |

## Documentação

- Spec: `docs/superpowers/spec/2026-05-05_mcp_form.md`
- Planos: `docs/superpowers/plans/`
- Guia "nova calculadora": `docs/adicionar-nova-calculadora.md`
- Resultados da POC: `docs/superpowers/notes/2026-05-05-resultado-criterios.md`
```

- [ ] **Step 2: README do web app**

```markdown
# @mcp-forms/web

Chat UI da POC. Renderiza forms MCP via `@mcp-ui/client`.

## Dev

\`\`\`
bun run dev
\`\`\`

Proxy Vite encaminha `/chat` e `/mcp` para `localhost:3000` (backend).

## E2E

\`\`\`
bun run test:e2e
\`\`\`

Sobe backend em `MOCK_LLM=1` automaticamente, exercita 5 casos clínicos.
```

- [ ] **Step 3: Commit**

```bash
git add README.md apps/web/README.md
git commit -m "docs: README do projeto + web app"
```

---

## Critérios de saída do Plano C / POC

Antes de declarar a POC concluída, todos verdes:

- [ ] `bun --filter '*' test` passa (≥ 35 testes verdes).
- [ ] `bun --cwd apps/web run test:e2e` passa (5 casos clínicos + 1 erro).
- [ ] Smoke manual com Databricks real (sem `MOCK_LLM`, com `DATABRICKS_TOKEN/BASE_URL/MODEL` reais no `.env`): "calcular CKD-EPI" abre form, preenche, resultado aparece, próxima mensagem do LLM cita o estágio KDIGO.
- [ ] `apps/server/audit-logs/audit.ndjson` tem entradas `tool_call` + `chat_turn` coerentes para cada execução.
- [ ] Bundle do form ≤ 200 KB gz.
- [ ] Tempo intent → form pronto ≤ 2s.
- [ ] `docs/superpowers/notes/2026-05-05-resultado-criterios.md` preenchido com evidências.
- [ ] `docs/adicionar-nova-calculadora.md` revisado por outro dev (idealmente reproduzindo Cockcroft-Gault em ≤ 1 dia para confirmar §5 "arquitetural").

Quando todos os boxes estiverem ✅, a POC está concluída e pronta para apresentação ao time clínico (riscos §13 da spec) e decisão go/no-go para próxima fase.
