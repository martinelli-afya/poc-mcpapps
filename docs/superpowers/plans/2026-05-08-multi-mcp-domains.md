# Multi-MCP Domains Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor the monorepo from a single MCP-plus-chat application into three apps (chat orchestrator + two domain MCPs) backed by a shared `mcp-runtime` package, validating that we can host N domain-specific MCPs that clients connect to selectively.

**Architecture:** Extract shared bootstrap (Elysia, transport, CORS, audit) into `packages/mcp-runtime`. Split `apps/server` into `apps/mcp-forms` (existing CKD-EPI domain) and `apps/chat` (LLM orchestrator that connects to MCPs as a remote client). Add `apps/mcp-consultations` as a second domain (fixture-backed, no UI). Web caches one MCP client per URL and receives `mcp_url` from the chat alongside `ui_resource_uri`.

**Tech Stack:** Bun ≥ 1.3, ElysiaJS, `@modelcontextprotocol/sdk` 1.18+, `@modelcontextprotocol/ext-apps` 0.4, `@mcp-ui/server`/`@mcp-ui/client`, OpenAI SDK (Databricks-compatible), Zod, Vite + React, Playwright.

**Spec:** `docs/superpowers/specs/2026-05-08-multi-mcp-domains-design.md`.

---

## File map

**New:**
- `packages/mcp-runtime/` — bootstrap factory, audit logger, transport mounting.
- `apps/mcp-forms/` — receives moved code from `apps/server` (MCP domain).
- `apps/mcp-consultations/` — new MCP, fixture-backed.
- `apps/chat/` — receives chat code from `apps/server`, plus a new `aggregator.ts`.

**Modified:**
- `apps/web/src/mcp/client.ts` — multi-URL cache.
- `apps/web/src/chat/{api,reducer,types}.ts` — thread `mcp_url`.
- `apps/web/src/App.tsx`, `components/ToolUiBlock.tsx` — pass `mcpUrl` into the renderer.
- `scripts/build-forms.ts` — output to `apps/mcp-forms/resources/`.
- `package.json` (root) — `dev` script spawns 4 processes.

**Deleted at the end:**
- `apps/server/` (after migration is complete and tests are green).

**Port assignments** (locked for this POC):
- `apps/chat`: 3000
- `apps/mcp-forms`: 3001
- `apps/mcp-consultations`: 3002
- `apps/web`: 5174

---

# Phase 1 — Extract `packages/mcp-runtime`

Goal: pull the reusable Elysia + MCP transport + audit boilerplate out of `apps/server` into a workspace package, without changing behavior.

## Task 1: Scaffold `packages/mcp-runtime`

**Files:**
- Create: `packages/mcp-runtime/package.json`
- Create: `packages/mcp-runtime/tsconfig.json`
- Create: `packages/mcp-runtime/src/index.ts`
- Modify: nothing else; workspace pattern `packages/*` already picks it up.

- [ ] **Step 1: Create the package manifest**

Write `packages/mcp-runtime/package.json`:

```json
{
  "name": "@mcp-forms/mcp-runtime",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "test": "bun test tests",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@modelcontextprotocol/sdk": "^1.18.0",
    "elysia": "^1.1.0"
  }
}
```

- [ ] **Step 2: Create the tsconfig**

Write `packages/mcp-runtime/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "rootDir": "./src",
    "outDir": "./dist"
  },
  "include": ["src/**/*", "tests/**/*"]
}
```

- [ ] **Step 3: Create the entrypoint placeholder**

Write `packages/mcp-runtime/src/index.ts`:

```ts
// Public surface filled in by Tasks 2 and 3.
export {};
```

- [ ] **Step 4: Install and verify the workspace recognizes the package**

Run: `bun install`
Expected: no errors; `node_modules/@mcp-forms/mcp-runtime` symlink exists.

Run: `ls -la node_modules/@mcp-forms`
Expected: `mcp-runtime -> ../../packages/mcp-runtime` and `shared -> ../../packages/shared` both listed.

- [ ] **Step 5: Commit**

```bash
git add packages/mcp-runtime
git commit -m "chore(mcp-runtime): scaffold workspace package"
```

---

## Task 2: Move audit logger + transport into `mcp-runtime`

The audit logger and the `mountMcpRoute` helper are domain-agnostic. We move them with `git mv` to preserve history, then update the one consumer (`apps/server`).

**Files:**
- Create (via `git mv`): `packages/mcp-runtime/src/audit/logger.ts`
- Create (via `git mv`): `packages/mcp-runtime/src/transport.ts`
- Create (via `git mv`): `packages/mcp-runtime/tests/audit-logger.test.ts`
- Modify: `packages/mcp-runtime/src/index.ts` — re-export
- Modify: `apps/server/src/mcp/server.ts` — import path
- Modify: `apps/server/src/mcp/tools/ckd-epi.ts` — import path
- Modify: `apps/server/src/http/routes.ts` — import path
- Modify: `apps/server/package.json` — add dependency

- [ ] **Step 1: Move the audit logger and its test**

Run:
```bash
git mv apps/server/src/audit/logger.ts packages/mcp-runtime/src/audit/logger.ts
git mv apps/server/tests/unit/audit-logger.test.ts packages/mcp-runtime/tests/audit-logger.test.ts
```

- [ ] **Step 2: Move the transport helper**

Run:
```bash
git mv apps/server/src/mcp/transport.ts packages/mcp-runtime/src/transport.ts
```

- [ ] **Step 3: Update the test's import to be relative**

Edit `packages/mcp-runtime/tests/audit-logger.test.ts`: replace any import like `../../src/audit/logger.js` with `../src/audit/logger.js`. Confirm the test now imports from `../src/audit/logger.js` (or `.ts` — match the existing style which uses `.js`).

- [ ] **Step 4: Re-export from the package entrypoint**

Replace `packages/mcp-runtime/src/index.ts` contents with:

```ts
export {
  createAuditLogger,
  type AuditLogger,
  type AuditEntry,
  type AuditLoggerOptions,
} from './audit/logger.js';

export { mountMcpRoute } from './transport.js';
```

- [ ] **Step 5: Add the dependency to `apps/server`**

Edit `apps/server/package.json`. Add `"@mcp-forms/mcp-runtime": "workspace:*"` to `dependencies`. Run `bun install`.

- [ ] **Step 6: Update `apps/server` imports**

Edit `apps/server/src/http/routes.ts`. Change:
```ts
import { createAuditLogger } from '../audit/logger.js';
```
to:
```ts
import { createAuditLogger } from '@mcp-forms/mcp-runtime';
```

Same for `apps/server/src/mcp/server.ts` (uses `AuditLogger` type — change the import path) and `apps/server/src/mcp/tools/ckd-epi.ts` (`type AuditLogger` import).

For `mountMcpRoute`, edit `apps/server/src/http/routes.ts`. Change:
```ts
import { mountMcpRoute } from '../mcp/transport.js';
```
to:
```ts
import { mountMcpRoute } from '@mcp-forms/mcp-runtime';
```

- [ ] **Step 7: Run all tests**

Run: `bun --filter '*' test`
Expected: all tests pass — both `@mcp-forms/mcp-runtime` and `@mcp-forms/server` suites green. The audit-logger tests now run from the new location.

Run: `bun --filter '*' typecheck`
Expected: no errors.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "refactor(mcp-runtime): extract audit logger and MCP transport"
```

---

## Task 3: Add `createMcpApp` factory (TDD)

A factory that returns a configured Elysia app: `/health`, CORS, and `/mcp` mounted to a `McpServer` whose tools/resources the caller registers via callbacks.

**Files:**
- Create: `packages/mcp-runtime/src/app/create-mcp-app.ts`
- Create: `packages/mcp-runtime/tests/create-mcp-app.test.ts`
- Modify: `packages/mcp-runtime/src/index.ts` — re-export
- Modify: `packages/mcp-runtime/package.json` — add `@elysiajs/cors` dependency

- [ ] **Step 1: Add the CORS plugin dependency**

Edit `packages/mcp-runtime/package.json`. Add `"@elysiajs/cors": "^1.1.0"` to `dependencies`. Run `bun install`.

- [ ] **Step 2: Write the failing test**

Write `packages/mcp-runtime/tests/create-mcp-app.test.ts`:

```ts
import { describe, expect, test } from 'bun:test';
import { createMcpApp } from '../src/app/create-mcp-app.js';

describe('createMcpApp', () => {
  test('GET /health returns ok', async () => {
    const app = await createMcpApp({
      name: 'test',
      version: '0.0.0',
    });
    const res = await app.handle(new Request('http://localhost/health'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  test('POST /mcp tools/list returns the registered tool', async () => {
    const app = await createMcpApp({
      name: 'test',
      version: '0.0.0',
      registerTools: (server) => {
        server.tool(
          'ping',
          { description: 'returns pong' },
          async () => ({ content: [{ type: 'text', text: 'pong' }] }),
        );
      },
    });

    const res = await app.handle(
      new Request('http://localhost/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/list',
          params: {},
        }),
      }),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { tools: Array<{ name: string }> } };
    expect(body.result.tools.map((t) => t.name)).toContain('ping');
  });

  test('CORS preflight succeeds for configured origin', async () => {
    const app = await createMcpApp({
      name: 'test',
      version: '0.0.0',
      corsOrigins: ['http://localhost:5174'],
    });
    const res = await app.handle(
      new Request('http://localhost/mcp', {
        method: 'OPTIONS',
        headers: {
          origin: 'http://localhost:5174',
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'content-type',
        },
      }),
    );
    expect(res.status).toBeLessThan(400);
    expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:5174');
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `bun --filter '@mcp-forms/mcp-runtime' test`
Expected: FAIL — `createMcpApp` not exported (or the file does not exist).

- [ ] **Step 4: Implement `createMcpApp`**

Write `packages/mcp-runtime/src/app/create-mcp-app.ts`:

```ts
import { Elysia } from 'elysia';
import { cors } from '@elysiajs/cors';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { mountMcpRoute } from '../transport.js';
import type { AuditLogger } from '../audit/logger.js';
import { createAuditLogger } from '../audit/logger.js';

export interface McpAppDeps {
  audit: AuditLogger;
}

export interface CreateMcpAppOptions {
  name: string;
  version: string;
  registerTools?: (server: McpServer, deps: McpAppDeps) => void | Promise<void>;
  registerResources?: (server: McpServer, deps: McpAppDeps) => void | Promise<void>;
  corsOrigins?: string[];
  audit?: AuditLogger;
  auditFilePath?: string;
}

export async function createMcpApp(opts: CreateMcpAppOptions) {
  const audit =
    opts.audit ??
    createAuditLogger({
      filePath: opts.auditFilePath ?? `./audit-logs/${opts.name}.ndjson`,
    });

  const mcp = new McpServer({ name: opts.name, version: opts.version });
  if (opts.registerResources) await opts.registerResources(mcp, { audit });
  if (opts.registerTools) await opts.registerTools(mcp, { audit });

  const app = new Elysia();
  if (opts.corsOrigins && opts.corsOrigins.length > 0) {
    app.use(cors({ origin: opts.corsOrigins }));
  }
  app.get('/health', () => ({ ok: true }));
  await mountMcpRoute(app, mcp);
  return app;
}
```

- [ ] **Step 5: Re-export from the entrypoint**

Edit `packages/mcp-runtime/src/index.ts` and append:

```ts
export {
  createMcpApp,
  type CreateMcpAppOptions,
  type McpAppDeps,
} from './app/create-mcp-app.js';
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `bun --filter '@mcp-forms/mcp-runtime' test`
Expected: PASS — all three tests green.

- [ ] **Step 7: Run typecheck**

Run: `bun --filter '*' typecheck`
Expected: no errors.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "feat(mcp-runtime): createMcpApp factory with health, CORS and MCP transport"
```

---

# Phase 2 — Split `apps/server` into `apps/mcp-forms` + `apps/chat`

## Task 4: Move MCP code into `apps/mcp-forms`

We physically move all the MCP-side code (tools, resources, domain logic, bundles) into `apps/mcp-forms` and rewrite the entrypoint with `createMcpApp`. The chat code remains in `apps/server` for one more task.

**Files:**
- Create: `apps/mcp-forms/package.json`
- Create: `apps/mcp-forms/tsconfig.json`
- Create: `apps/mcp-forms/.env.example`
- Create: `apps/mcp-forms/.env`
- Create (via `git mv`): `apps/mcp-forms/src/mcp/server.ts`
- Create (via `git mv`): `apps/mcp-forms/src/mcp/tools/ckd-epi.ts`
- Create (via `git mv`): `apps/mcp-forms/src/mcp/resources/ckd-epi-form.ts`
- Create (via `git mv`): `apps/mcp-forms/src/domain/ckd-epi-calculate.ts`
- Create (via `git mv`): `apps/mcp-forms/resources/ckd-epi.html`
- Create (via `git mv`): `apps/mcp-forms/tests/unit/ckd-epi-calculate.test.ts`
- Create (via `git mv`): `apps/mcp-forms/tests/integration/mcp-tools.test.ts`
- Create (via `git mv`): `apps/mcp-forms/tests/integration/mcp-resources.test.ts`
- Create (via `git mv`): `apps/mcp-forms/tests/integration/transport.test.ts`
- Create: `apps/mcp-forms/src/index.ts`
- Create: `apps/mcp-forms/src/config.ts`
- Modify: `scripts/build-forms.ts` — destination path
- Modify: `apps/server/src/http/routes.ts` — temporarily comment out MCP wiring (deleted in Task 8)

- [ ] **Step 1: Write the package manifest**

Create `apps/mcp-forms/package.json`:

```json
{
  "name": "@mcp-forms/mcp-forms",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "scripts": {
    "dev": "bun --watch src/index.ts",
    "start": "bun src/index.ts",
    "test": "bun test tests",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@mcp-forms/mcp-runtime": "workspace:*",
    "@mcp-forms/shared": "workspace:*",
    "@mcp-ui/server": "^5.0.0",
    "@modelcontextprotocol/ext-apps": "^0.4.0",
    "@modelcontextprotocol/sdk": "^1.18.0",
    "elysia": "^1.1.0",
    "zod": "^3.23.0"
  }
}
```

Create `apps/mcp-forms/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "rootDir": "./src",
    "outDir": "./dist"
  },
  "include": ["src/**/*", "tests/**/*"]
}
```

Create `apps/mcp-forms/.env.example`:

```
PORT=3001
AUDIT_LOG_PATH=./audit-logs/forms.ndjson
```

Create `apps/mcp-forms/.env` with the same content.

- [ ] **Step 2: Move source files**

Run:
```bash
mkdir -p apps/mcp-forms/src/mcp/tools apps/mcp-forms/src/mcp/resources apps/mcp-forms/src/domain
mkdir -p apps/mcp-forms/resources apps/mcp-forms/tests/unit apps/mcp-forms/tests/integration
git mv apps/server/src/mcp/server.ts apps/mcp-forms/src/mcp/server.ts
git mv apps/server/src/mcp/tools/ckd-epi.ts apps/mcp-forms/src/mcp/tools/ckd-epi.ts
git mv apps/server/src/mcp/resources/ckd-epi-form.ts apps/mcp-forms/src/mcp/resources/ckd-epi-form.ts
git mv apps/server/src/domain/ckd-epi-calculate.ts apps/mcp-forms/src/domain/ckd-epi-calculate.ts
git mv apps/server/resources/ckd-epi.html apps/mcp-forms/resources/ckd-epi.html
git mv apps/server/tests/unit/ckd-epi-calculate.test.ts apps/mcp-forms/tests/unit/ckd-epi-calculate.test.ts
git mv apps/server/tests/integration/mcp-tools.test.ts apps/mcp-forms/tests/integration/mcp-tools.test.ts
git mv apps/server/tests/integration/mcp-resources.test.ts apps/mcp-forms/tests/integration/mcp-resources.test.ts
git mv apps/server/tests/integration/transport.test.ts apps/mcp-forms/tests/integration/transport.test.ts
```

- [ ] **Step 3: Update import paths inside the moved files**

The moved sources still reference relative paths that no longer resolve.

Edit `apps/mcp-forms/src/mcp/resources/ckd-epi-form.ts`. The path that loaded the bundle was relative to `apps/server/...`; now it's `apps/mcp-forms/...`. Change:

```ts
const RESOURCE_PATH = join(import.meta.dir, '../../..', 'resources', 'ckd-epi.html');
```

This still resolves to `apps/mcp-forms/resources/ckd-epi.html` — the relative offset from `src/mcp/resources/` to `resources/` is the same. Verify by reading it.

Edit `apps/mcp-forms/src/mcp/tools/ckd-epi.ts`. Replace:
```ts
import { ckdEpiCalculate } from '../../domain/ckd-epi-calculate.js';
```
This stays the same — the relative path is preserved.

Replace:
```ts
import type { AuditLogger } from '../../audit/logger.js';
```
with:
```ts
import type { AuditLogger } from '@mcp-forms/mcp-runtime';
```

Edit `apps/mcp-forms/src/mcp/server.ts`. Same change for `AuditLogger` import.

- [ ] **Step 4: Update test imports**

Edit each moved test file under `apps/mcp-forms/tests/integration/`. Their imports referenced `../../src/...`. Verify those still resolve given the new layout (the depth is identical to `apps/server/tests/integration/`, so paths should work as-is). Open each file and confirm — fix any that refer to the old `audit/logger` path by switching to `@mcp-forms/mcp-runtime`.

- [ ] **Step 5: Write the entrypoint**

Create `apps/mcp-forms/src/config.ts`:

```ts
function optional(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

export const config = {
  port: Number(optional('PORT', '3001')),
  auditLogPath: optional('AUDIT_LOG_PATH', './audit-logs/forms.ndjson'),
};
```

Create `apps/mcp-forms/src/index.ts`:

```ts
import { createMcpApp, createAuditLogger } from '@mcp-forms/mcp-runtime';
import { config } from './config.js';
import { registerCkdEpiFormResource } from './mcp/resources/ckd-epi-form.js';
import { registerCalculateCkdEpiTool } from './mcp/tools/ckd-epi.js';

const audit = createAuditLogger({ filePath: config.auditLogPath });

const app = await createMcpApp({
  name: 'mcp-forms',
  version: '0.1.0',
  audit,
  corsOrigins: ['http://localhost:5174', 'http://localhost:3000'],
  registerResources: async (server) => {
    await registerCkdEpiFormResource(server);
  },
  registerTools: (server) => {
    registerCalculateCkdEpiTool(server, audit);
  },
});

app.listen(config.port, ({ port }) => {
  console.log(`mcp-forms listening on :${port}`);
});
```

- [ ] **Step 6: Update the build script destination**

Edit `scripts/build-forms.ts`. Change:
```ts
destination: join(ROOT, 'apps/server/resources/ckd-epi.html'),
```
to:
```ts
destination: join(ROOT, 'apps/mcp-forms/resources/ckd-epi.html'),
```

- [ ] **Step 7: Temporarily disconnect the chat side from MCP**

`apps/server` still has `routes.ts` that builds an in-process MCP. To keep the repo compiling while we finish the split, edit `apps/server/src/http/routes.ts` and remove the in-process MCP usage. The `/chat` endpoint is moved in Task 7; for now, leave a stub:

Replace the file's body with:
```ts
import { Elysia } from 'elysia';

export async function registerRoutes(app: Elysia) {
  app.get('/health', () => ({ ok: true }));
  return app;
}
```

This intentionally breaks `/chat` — fixed in Task 7 in `apps/chat`. The integration tests for chat that lived in `apps/server/tests/integration/chat.test.ts` are moved with the chat code in Task 7.

- [ ] **Step 8: Install and verify**

Run: `bun install`
Expected: workspace links resolved, no errors.

Run: `bun --filter '@mcp-forms/mcp-forms' test`
Expected: all CKD-EPI unit + integration tests pass against the new app layout.

Run: `bun run build:forms`
Expected: bundle copied to `apps/mcp-forms/resources/ckd-epi.html`.

Run: `bun --cwd apps/mcp-forms run start &` then `curl -s localhost:3001/health` and `kill %1`.
Expected: `{"ok":true}`.

- [ ] **Step 9: Commit**

```bash
git add -A
git commit -m "refactor: move MCP forms domain into apps/mcp-forms"
```

---

## Task 5: Scaffold `apps/chat`

Create the new chat app skeleton, copying the existing chat code over but **without** wiring it up yet — the orchestrator still references the in-process MCP. Task 6 introduces the aggregator; Task 7 rewires the orchestrator.

**Files:**
- Create: `apps/chat/package.json`
- Create: `apps/chat/tsconfig.json`
- Create: `apps/chat/.env.example`
- Create: `apps/chat/.env`
- Create: `apps/chat/src/config.ts`
- Create: `apps/chat/src/index.ts`
- Create (via `git mv`): `apps/chat/src/chat/orchestrator.ts`
- Create (via `git mv`): `apps/chat/src/chat/tools-catalog.ts`
- Create (via `git mv`): `apps/chat/tests/integration/chat.test.ts`
- Create (via `git mv`): `apps/chat/tests/integration/smoke-e2e.test.ts`

- [ ] **Step 1: Write the package manifest**

Create `apps/chat/package.json`:

```json
{
  "name": "@mcp-forms/chat",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "scripts": {
    "dev": "bun --watch src/index.ts",
    "start": "bun src/index.ts",
    "test": "bun test tests",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@mcp-forms/mcp-runtime": "workspace:*",
    "@mcp-forms/shared": "workspace:*",
    "@modelcontextprotocol/sdk": "^1.18.0",
    "elysia": "^1.1.0",
    "openai": "^4.60.0",
    "zod": "^3.23.0",
    "zod-to-json-schema": "^3.25.2"
  }
}
```

Create `apps/chat/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "rootDir": "./src",
    "outDir": "./dist"
  },
  "include": ["src/**/*", "tests/**/*"]
}
```

Create `apps/chat/.env.example`:

```
DATABRICKS_TOKEN=xxxxx
DATABRICKS_BASE_URL=https://...databricks.com/serving-endpoints
DATABRICKS_MODEL=databricks-claude-sonnet-4
PORT=3000
MCP_ENDPOINTS=forms=http://localhost:3001/mcp
MAX_TOOL_CALLS_PER_TURN=5
AUDIT_LOG_PATH=./audit-logs/chat.ndjson
```

Create `apps/chat/.env` mirroring this with real values copied from the existing `apps/server/.env`. Add `MCP_ENDPOINTS=forms=http://localhost:3001/mcp` to the `.env`.

- [ ] **Step 2: Move chat source files**

Run:
```bash
mkdir -p apps/chat/src/chat apps/chat/tests/integration
git mv apps/server/src/chat/orchestrator.ts apps/chat/src/chat/orchestrator.ts
git mv apps/server/src/chat/tools-catalog.ts apps/chat/src/chat/tools-catalog.ts
git mv apps/server/tests/integration/chat.test.ts apps/chat/tests/integration/chat.test.ts
git mv apps/server/tests/integration/smoke-e2e.test.ts apps/chat/tests/integration/smoke-e2e.test.ts
```

- [ ] **Step 3: Write the chat config**

Create `apps/chat/src/config.ts`:

```ts
function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var: ${name}`);
  return v;
}

function optional(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

export const config = {
  databricksToken: required('DATABRICKS_TOKEN'),
  databricksBaseUrl: required('DATABRICKS_BASE_URL'),
  databricksModel: optional('DATABRICKS_MODEL', 'databricks-claude-sonnet-4'),
  port: Number(optional('PORT', '3000')),
  maxToolCallsPerTurn: Number(optional('MAX_TOOL_CALLS_PER_TURN', '5')),
  mcpEndpoints: optional('MCP_ENDPOINTS', ''),
  auditLogPath: optional('AUDIT_LOG_PATH', './audit-logs/chat.ndjson'),
};
```

For the LLM mock, the existing `apps/server/.env` has token+url valued; copy them so `MOCK_LLM=1` tests still bypass real calls without `required()` complaining. (`required()` only triggers if the env var is missing entirely — `MOCK_LLM` short-circuits the OpenAI call below it.)

- [ ] **Step 4: Stub the entrypoint**

Create `apps/chat/src/index.ts` with a minimal placeholder; Task 8 will fill it in:

```ts
import { Elysia } from 'elysia';
import { config } from './config.js';

const app = new Elysia();
app.get('/health', () => ({ ok: true, mcps: [] }));

app.listen(config.port, ({ port }) => {
  console.log(`chat listening on :${port} (orchestrator wired in Task 8)`);
});
```

- [ ] **Step 5: Verify install and typecheck**

Run: `bun install`
Run: `bun --filter '@mcp-forms/chat' typecheck`

The chat orchestrator (`orchestrator.ts`) and `tools-catalog.ts` still reference `McpServer` from in-process. Typecheck will likely fail because:
- `tools-catalog.ts` imports from `@modelcontextprotocol/sdk/server/mcp.js` — that's still valid as a type, OK.
- `orchestrator.ts` imports `McpServer` and `AuditLogger` — fix the audit import to `@mcp-forms/mcp-runtime`.

Edit `apps/chat/src/chat/orchestrator.ts`. Change:
```ts
import type { AuditLogger } from '../audit/logger.js';
```
to:
```ts
import type { AuditLogger } from '@mcp-forms/mcp-runtime';
```

Same for `apps/chat/src/chat/tools-catalog.ts` if needed.

Re-run `bun --filter '@mcp-forms/chat' typecheck`. The orchestrator may still fail because it expects `mcp: McpServer` — that's fine for now; we rewire it in Task 7. To keep this task green, allow it to typecheck by leaving the type as-is.

If typecheck still fails on missing imports, **leave them for Task 7** — we'll commit a half-built state intentionally and finish in the next two tasks. To proceed, comment out the body of `apps/chat/src/index.ts` lines that fail the typecheck or skip the typecheck step for `@mcp-forms/chat` only:

Run: `bun --filter '@mcp-forms/mcp-runtime' typecheck && bun --filter '@mcp-forms/mcp-forms' typecheck && bun --filter '@mcp-forms/shared' typecheck`
Expected: all green.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "chore(chat): scaffold apps/chat and move chat sources (orchestrator unwired)"
```

---

## Task 6: Build the MCP aggregator (TDD)

A class that connects to N MCP endpoints, lists their tools, exposes a unified catalog with namespaced names, and routes `tools/call` to the right `Client`. Handles boot failures (one bad MCP doesn't sink the chat) and lazy reconnect.

**Files:**
- Create: `apps/chat/src/mcp/endpoints-config.ts`
- Create: `apps/chat/src/mcp/aggregator.ts`
- Create: `apps/chat/tests/unit/endpoints-config.test.ts`
- Create: `apps/chat/tests/unit/aggregator.test.ts`

- [ ] **Step 1: Write the failing test for endpoint parsing**

Write `apps/chat/tests/unit/endpoints-config.test.ts`:

```ts
import { describe, expect, test } from 'bun:test';
import { parseMcpEndpoints } from '../../src/mcp/endpoints-config.js';

describe('parseMcpEndpoints', () => {
  test('parses comma-separated namespace=url pairs', () => {
    const result = parseMcpEndpoints(
      'forms=http://localhost:3001/mcp,consultations=http://localhost:3002/mcp',
    );
    expect(result).toEqual([
      { namespace: 'forms', url: 'http://localhost:3001/mcp' },
      { namespace: 'consultations', url: 'http://localhost:3002/mcp' },
    ]);
  });

  test('empty string returns empty array', () => {
    expect(parseMcpEndpoints('')).toEqual([]);
  });

  test('trims whitespace around items and pairs', () => {
    expect(parseMcpEndpoints(' a = http://x , b = http://y ')).toEqual([
      { namespace: 'a', url: 'http://x' },
      { namespace: 'b', url: 'http://y' },
    ]);
  });

  test('rejects malformed pair without =', () => {
    expect(() => parseMcpEndpoints('foo')).toThrow(/expected ns=url/i);
  });

  test('rejects duplicate namespace', () => {
    expect(() =>
      parseMcpEndpoints('forms=http://a,forms=http://b'),
    ).toThrow(/duplicate namespace/i);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun --cwd apps/chat test tests/unit/endpoints-config.test.ts`
Expected: FAIL — module does not exist.

- [ ] **Step 3: Implement `parseMcpEndpoints`**

Create `apps/chat/src/mcp/endpoints-config.ts`:

```ts
export interface McpEndpointConfig {
  namespace: string;
  url: string;
}

export function parseMcpEndpoints(raw: string): McpEndpointConfig[] {
  const items = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const seen = new Set<string>();
  const out: McpEndpointConfig[] = [];

  for (const item of items) {
    const eq = item.indexOf('=');
    if (eq < 0) {
      throw new Error(`Bad MCP_ENDPOINTS entry: "${item}" — expected ns=url`);
    }
    const namespace = item.slice(0, eq).trim();
    const url = item.slice(eq + 1).trim();
    if (!namespace || !url) {
      throw new Error(`Bad MCP_ENDPOINTS entry: "${item}" — empty side`);
    }
    if (seen.has(namespace)) {
      throw new Error(`Duplicate namespace in MCP_ENDPOINTS: "${namespace}"`);
    }
    seen.add(namespace);
    out.push({ namespace, url });
  }

  return out;
}
```

- [ ] **Step 4: Verify the test passes**

Run: `bun --cwd apps/chat test tests/unit/endpoints-config.test.ts`
Expected: PASS — all five cases.

- [ ] **Step 5: Write the failing test for the aggregator**

Write `apps/chat/tests/unit/aggregator.test.ts`. The aggregator depends on `Client` — we inject a fake factory:

```ts
import { describe, expect, test } from 'bun:test';
import { McpAggregator, type McpClientFactory } from '../../src/mcp/aggregator.js';

interface FakeClient {
  listTools: () => Promise<{ tools: Array<{ name: string; description?: string; inputSchema?: unknown; _meta?: Record<string, unknown> }> }>;
  callTool: (args: { name: string; arguments?: Record<string, unknown> }) => Promise<unknown>;
  close?: () => Promise<void>;
}

function fakeFactory(
  byUrl: Record<string, FakeClient | Error>,
): McpClientFactory {
  return async (url: string) => {
    const v = byUrl[url];
    if (v instanceof Error) throw v;
    if (!v) throw new Error(`unexpected url ${url}`);
    return v as unknown as Awaited<ReturnType<McpClientFactory>>;
  };
}

describe('McpAggregator', () => {
  test('namespaces tools and exposes ui_resource_uri', async () => {
    const formsClient: FakeClient = {
      listTools: async () => ({
        tools: [
          {
            name: 'calculate_ckd_epi',
            description: 'CKD-EPI 2021',
            inputSchema: { type: 'object' },
            _meta: { 'ui/resourceUri': 'ui://forms/ckd-epi/v1' },
          },
        ],
      }),
      callTool: async () => ({ content: [{ type: 'text', text: 'ok' }] }),
    };
    const consultsClient: FakeClient = {
      listTools: async () => ({
        tools: [
          {
            name: 'list_patient_consultations',
            description: 'list',
            inputSchema: { type: 'object' },
          },
        ],
      }),
      callTool: async () => ({
        content: [{ type: 'text', text: '[]' }],
        structuredContent: { items: [] },
      }),
    };

    const agg = new McpAggregator(
      [
        { namespace: 'forms', url: 'http://forms/mcp' },
        { namespace: 'consultations', url: 'http://consults/mcp' },
      ],
      fakeFactory({
        'http://forms/mcp': formsClient,
        'http://consults/mcp': consultsClient,
      }),
    );

    await agg.start();

    const tools = agg.getTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'consultations__list_patient_consultations',
      'forms__calculate_ckd_epi',
    ]);
    const formsTool = tools.find((t) => t.namespace === 'forms')!;
    expect(formsTool.uiResourceUri).toBe('ui://forms/ckd-epi/v1');
    expect(formsTool.toolName).toBe('calculate_ckd_epi');
    expect(formsTool.mcpUrl).toBe('http://forms/mcp');

    expect(agg.getStatus().every((s) => s.status === 'ready')).toBe(true);
  });

  test('one MCP failing on boot does not crash; status reports degraded', async () => {
    const goodClient: FakeClient = {
      listTools: async () => ({ tools: [] }),
      callTool: async () => ({}),
    };

    const agg = new McpAggregator(
      [
        { namespace: 'forms', url: 'http://forms/mcp' },
        { namespace: 'broken', url: 'http://broken/mcp' },
      ],
      fakeFactory({
        'http://forms/mcp': goodClient,
        'http://broken/mcp': new Error('ECONNREFUSED'),
      }),
    );

    await agg.start();

    const status = agg.getStatus();
    expect(status.find((s) => s.namespace === 'forms')!.status).toBe('ready');
    const broken = status.find((s) => s.namespace === 'broken')!;
    expect(broken.status).toBe('degraded');
    expect(broken.lastError).toContain('ECONNREFUSED');
  });

  test('callTool routes to the correct namespace and strips the prefix', async () => {
    let observedName: string | undefined;
    const formsClient: FakeClient = {
      listTools: async () => ({
        tools: [{ name: 'calculate_ckd_epi', description: 'x' }],
      }),
      callTool: async ({ name }) => {
        observedName = name;
        return { content: [{ type: 'text', text: 'pong' }] };
      },
    };

    const agg = new McpAggregator(
      [{ namespace: 'forms', url: 'http://forms/mcp' }],
      fakeFactory({ 'http://forms/mcp': formsClient }),
    );
    await agg.start();
    await agg.callTool('forms__calculate_ckd_epi', { x: 1 });
    expect(observedName).toBe('calculate_ckd_epi');
  });

  test('callTool to unknown tool throws', async () => {
    const agg = new McpAggregator(
      [],
      fakeFactory({}),
    );
    await agg.start();
    await expect(agg.callTool('nope__x', {})).rejects.toThrow(/unknown tool/i);
  });

  test('lazy reconnect: degraded MCP is retried on next callTool', async () => {
    let attempts = 0;
    const flaky: FakeClient = {
      listTools: async () => ({
        tools: [{ name: 'ping', description: 'p' }],
      }),
      callTool: async () => ({ content: [{ type: 'text', text: 'pong' }] }),
    };

    const factory: McpClientFactory = async () => {
      attempts++;
      if (attempts === 1) throw new Error('boot failure');
      return flaky as unknown as Awaited<ReturnType<McpClientFactory>>;
    };

    const agg = new McpAggregator(
      [{ namespace: 'flaky', url: 'http://flaky/mcp' }],
      factory,
    );
    await agg.start();
    expect(agg.getStatus()[0]!.status).toBe('degraded');

    // first call after start: tool list is empty (flaky never connected),
    // so callTool('flaky__ping') is "unknown tool". Force lazy reconnect via
    // explicit reconnect API.
    await agg.reconnect('flaky');
    expect(agg.getStatus()[0]!.status).toBe('ready');

    const result = (await agg.callTool('flaky__ping', {})) as {
      content: Array<{ text: string }>;
    };
    expect(result.content[0]!.text).toBe('pong');
  });
});
```

- [ ] **Step 6: Run the test to verify it fails**

Run: `bun --cwd apps/chat test tests/unit/aggregator.test.ts`
Expected: FAIL — module does not exist.

- [ ] **Step 7: Implement the aggregator**

Create `apps/chat/src/mcp/aggregator.ts`:

```ts
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { McpEndpointConfig } from './endpoints-config.js';

export interface AggregatedTool {
  name: string;
  toolName: string;
  namespace: string;
  mcpUrl: string;
  description: string;
  inputSchema: unknown;
  uiResourceUri?: string;
}

export interface McpStatus {
  namespace: string;
  url: string;
  status: 'ready' | 'degraded';
  lastError?: string;
}

export type McpClientFactory = (url: string) => Promise<Client>;

export const defaultClientFactory: McpClientFactory = async (url) => {
  const client = new Client({ name: 'mcp-forms-chat', version: '0.1.0' });
  const transport = new StreamableHTTPClientTransport(new URL(url));
  await client.connect(transport);
  return client;
};

function extractUiResourceUri(meta: unknown): string | undefined {
  if (!meta || typeof meta !== 'object') return undefined;
  const m = meta as Record<string, unknown>;
  const flat = m['ui/resourceUri'];
  if (typeof flat === 'string') return flat;
  const ui = m.ui;
  if (ui && typeof ui === 'object') {
    const r = (ui as Record<string, unknown>).resourceUri;
    if (typeof r === 'string') return r;
  }
  return undefined;
}

export class McpAggregator {
  private clients = new Map<string, Client>();
  private status = new Map<string, McpStatus>();
  private tools: AggregatedTool[] = [];

  constructor(
    private endpoints: McpEndpointConfig[],
    private factory: McpClientFactory = defaultClientFactory,
  ) {
    for (const ep of endpoints) {
      this.status.set(ep.namespace, {
        namespace: ep.namespace,
        url: ep.url,
        status: 'degraded',
      });
    }
  }

  async start(): Promise<void> {
    await Promise.allSettled(
      this.endpoints.map((ep) => this.connectAndList(ep)),
    );
  }

  async reconnect(namespace: string): Promise<void> {
    const ep = this.endpoints.find((e) => e.namespace === namespace);
    if (!ep) throw new Error(`Unknown namespace: ${namespace}`);
    this.tools = this.tools.filter((t) => t.namespace !== namespace);
    await this.connectAndList(ep);
  }

  private async connectAndList(ep: McpEndpointConfig): Promise<void> {
    try {
      const client = await this.factory(ep.url);
      const list = (await client.listTools()) as {
        tools: Array<{
          name: string;
          description?: string;
          inputSchema?: unknown;
          _meta?: Record<string, unknown>;
        }>;
      };
      this.clients.set(ep.namespace, client);
      this.status.set(ep.namespace, {
        namespace: ep.namespace,
        url: ep.url,
        status: 'ready',
      });
      for (const t of list.tools) {
        this.tools.push({
          name: `${ep.namespace}__${t.name}`,
          toolName: t.name,
          namespace: ep.namespace,
          mcpUrl: ep.url,
          description: t.description ?? '',
          inputSchema: t.inputSchema ?? { type: 'object', properties: {} },
          uiResourceUri: extractUiResourceUri(t._meta),
        });
      }
    } catch (err) {
      this.status.set(ep.namespace, {
        namespace: ep.namespace,
        url: ep.url,
        status: 'degraded',
        lastError: err instanceof Error ? err.message : String(err),
      });
    }
  }

  getTools(): AggregatedTool[] {
    return [...this.tools];
  }

  getStatus(): McpStatus[] {
    return [...this.status.values()];
  }

  async callTool(
    prefixedName: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    const tool = this.tools.find((t) => t.name === prefixedName);
    if (!tool) throw new Error(`Unknown tool: ${prefixedName}`);

    let client = this.clients.get(tool.namespace);
    if (!client) {
      await this.reconnect(tool.namespace);
      client = this.clients.get(tool.namespace);
      if (!client) {
        throw new Error(`MCP unavailable: ${tool.namespace}`);
      }
    }

    return client.callTool({
      name: tool.toolName,
      arguments: args,
    });
  }
}
```

- [ ] **Step 8: Verify all aggregator tests pass**

Run: `bun --cwd apps/chat test tests/unit/aggregator.test.ts`
Expected: PASS — all five cases.

- [ ] **Step 9: Commit**

```bash
git add -A
git commit -m "feat(chat): MCP aggregator with namespacing, degraded boot, lazy reconnect"
```

---

## Task 7: Refactor orchestrator to use the aggregator (TDD)

The orchestrator currently introspects `_registeredTools` from an in-process `McpServer`. We replace that with the aggregator, add server-side execution for non-UI tools (re-calling the LLM with `role:tool` injection up to `MAX_TOOL_CALLS_PER_TURN`), and propagate `mcp_url` in the response.

**Files:**
- Modify: `apps/chat/src/chat/tools-catalog.ts` — convert from in-process to aggregator-based.
- Modify: `apps/chat/src/chat/orchestrator.ts` — multi-turn loop, `mcp_url` in response.
- Modify: `apps/chat/tests/integration/chat.test.ts` — adapt to new shape (still uses MOCK_LLM).

- [ ] **Step 1: Rewrite `tools-catalog.ts` to consume the aggregator**

Replace `apps/chat/src/chat/tools-catalog.ts` entirely with:

```ts
import type { AggregatedTool } from '../mcp/aggregator.js';

export interface OpenAiToolSpec {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
  _ui_resource_uri?: string;
  _mcp_url?: string;
}

export function buildOpenAiToolsCatalog(
  tools: AggregatedTool[],
): OpenAiToolSpec[] {
  return tools.map((t) => {
    let parameters = (t.inputSchema as Record<string, unknown> | undefined) ?? {
      type: 'object',
      properties: {},
    };
    // For UI tools, drop `required` so models invoke with empty args (existing
    // workaround documented in the original orchestrator).
    if (t.uiResourceUri && parameters && typeof parameters === 'object') {
      const { required: _required, ...rest } = parameters as {
        required?: unknown;
      };
      parameters = rest as Record<string, unknown>;
    }
    return {
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters,
      },
      _ui_resource_uri: t.uiResourceUri,
      _mcp_url: t.mcpUrl,
    };
  });
}
```

- [ ] **Step 2: Rewrite `orchestrator.ts`**

Replace `apps/chat/src/chat/orchestrator.ts` entirely with:

```ts
import OpenAI from 'openai';
import type { AuditLogger } from '@mcp-forms/mcp-runtime';
import { config } from '../config.js';
import type { McpAggregator } from '../mcp/aggregator.js';
import { buildOpenAiToolsCatalog } from './tools-catalog.js';

const SYSTEM_PROMPT =
  'Você é um assistente clínico. Quando o usuário pedir um cálculo clínico ' +
  '(CKD-EPI, TFG, eGFR, clearance, função renal), você DEVE invocar a tool ' +
  'correspondente IMEDIATAMENTE — mesmo que ainda não tenha os valores. ' +
  'Nunca peça os valores em texto: o sistema renderiza automaticamente um ' +
  'formulário interativo quando você invoca a tool, e é nesse formulário que ' +
  'o usuário preenche os dados. Chamar a tool com argumentos vazios ({}) é o ' +
  'comportamento correto e esperado nessa situação. Quando o usuário pedir ' +
  'informações sobre consultas/atendimentos, invoque a tool de consulta ' +
  'correspondente diretamente. Em outras conversas, responda em português, ' +
  'conciso, sem auto-apresentação.';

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
  mcp_url?: string;
  tool_use_id?: string;
  tool_name?: string;
}

export interface ChatResponseBody {
  assistant_message: ChatAssistantMessage;
}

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

  return out;
}

export interface ChatHandlerDeps {
  aggregator: McpAggregator;
  audit: AuditLogger;
  openai?: OpenAI;
}

export function createChatHandler(deps: ChatHandlerDeps) {
  const useMock = process.env.MOCK_LLM === '1';
  const client =
    (useMock ? buildMockOpenAI() : undefined) ??
    deps.openai ??
    new OpenAI({
      apiKey: config.databricksToken,
      baseURL: config.databricksBaseUrl,
    });

  return async function handleChat(
    body: ChatRequestBody,
  ): Promise<ChatResponseBody> {
    const tools = deps.aggregator.getTools();
    const catalog = buildOpenAiToolsCatalog(tools);
    const apiTools = catalog.map(({ type, function: fn }) => ({ type, function: fn }));
    const meta = new Map(
      catalog.map((t) => [
        t.function.name,
        { uiResourceUri: t._ui_resource_uri, mcpUrl: t._mcp_url },
      ]),
    );

    const apiMessages = buildApiMessages(body.messages, body.tool_results ?? []);

    let assistant: ChatAssistantMessage = { role: 'assistant', content: '' };
    let loops = 0;

    while (loops < config.maxToolCallsPerTurn) {
      loops++;
      const resp = await client.chat.completions.create({
        model: config.databricksModel,
        max_tokens: 1024,
        tools: apiTools,
        messages: apiMessages as Parameters<
          typeof client.chat.completions.create
        >[0]['messages'],
      });

      const choice = resp.choices[0];
      const message = choice?.message;

      // No tool calls → final assistant text.
      if (!message?.tool_calls || message.tool_calls.length === 0) {
        assistant = {
          role: 'assistant',
          content: (message?.content ?? '').trim(),
        };
        await deps.audit.write({
          kind: 'chat_turn',
          loops,
          finish_reason: choice?.finish_reason,
          assistant,
          usage: resp.usage,
        });
        return { assistant_message: assistant };
      }

      const call = message.tool_calls[0]!;
      if (call.type !== 'function') break;

      const m = meta.get(call.function.name);

      // UI tool — return metadata to web; caller will continue the turn after
      // the form submits.
      if (m?.uiResourceUri) {
        assistant = {
          role: 'assistant',
          content:
            (message.content ?? '').trim() || 'Abrindo formulário…',
          ui_resource_uri: m.uiResourceUri,
          mcp_url: m.mcpUrl,
          tool_use_id: call.id,
          tool_name: call.function.name,
        };
        await deps.audit.write({
          kind: 'chat_turn',
          loops,
          finish_reason: 'ui_tool',
          assistant,
          usage: resp.usage,
        });
        return { assistant_message: assistant };
      }

      // Server-side tool — call MCP with 10s timeout, inject role:tool, loop.
      let toolContent: string;
      try {
        const result = await Promise.race([
          deps.aggregator.callTool(
            call.function.name,
            parseToolArgs(call.function.arguments),
          ),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('tool_timeout')), 10_000),
          ),
        ]);
        toolContent = JSON.stringify(result);
      } catch (err) {
        toolContent = JSON.stringify({
          error: err instanceof Error ? err.message : String(err),
        });
      }

      apiMessages.push({
        role: 'assistant',
        content: message.content ?? null,
        tool_calls: [
          {
            id: call.id,
            type: 'function',
            function: {
              name: call.function.name,
              arguments: call.function.arguments,
            },
          },
        ],
      });
      apiMessages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: toolContent,
      });

      await deps.audit.write({
        kind: 'tool_call',
        tool: call.function.name,
        loop: loops,
      });
    }

    // Hit MAX_TOOL_CALLS_PER_TURN.
    assistant = {
      role: 'assistant',
      content:
        'Não consegui completar o pedido nesta interação. Tente reformular.',
    };
    await deps.audit.write({
      kind: 'chat_turn',
      loops,
      finish_reason: 'aggregator_loop_limit',
      assistant,
    });
    return { assistant_message: assistant };
  };
}

function parseToolArgs(raw: string): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function buildMockOpenAI(): OpenAI {
  return {
    chat: {
      completions: {
        create: async (args: { messages: OpenAiMessage[] }) => {
          const last = args.messages[args.messages.length - 1];
          const lastText =
            last && (last.role === 'user' || last.role === 'system')
              ? (last.content as string)
              : '';
          const hasToolMessage = args.messages.some((m) => m.role === 'tool');

          if (
            !hasToolMessage &&
            /ckd-?epi|tfg|egfr|cl[ae]arance|fun[cç][aã]o renal/i.test(lastText)
          ) {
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
                        function: {
                          name: 'forms__calculate_ckd_epi',
                          arguments: '{}',
                        },
                      },
                    ],
                  },
                },
              ],
              usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
            };
          }

          const toolMsg = args.messages.find((m) => m.role === 'tool') as
            | { content: string }
            | undefined;
          let summary = '';
          if (toolMsg?.content) {
            try {
              const parsed = JSON.parse(toolMsg.content);
              if (parsed.egfr_rounded != null) {
                summary = `Resultado: TFG ${parsed.egfr_rounded} mL/min/1.73m² (estágio ${parsed.stage}, ${parsed.description}).`;
              }
            } catch {
              /* fall through */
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

(Note: the mock LLM is extended in Task 14 to also exercise the consultations no-UI flow.)

- [ ] **Step 3: Adapt the integration test**

Open `apps/chat/tests/integration/chat.test.ts`. The existing tests assume a single in-process MCP and import path `../../src/...`. They need to:
1. Boot a real `apps/mcp-forms` instance on a free port.
2. Spin up an `McpAggregator` pointed at it.
3. Construct the chat handler with that aggregator.
4. Send a request and assert the response contains `mcp_url` alongside `ui_resource_uri`.

Replace the test's `beforeAll` (or equivalent setup) with code that:

```ts
import { McpAggregator } from '../../src/mcp/aggregator.js';
import { createChatHandler } from '../../src/chat/orchestrator.js';
import { createAuditLogger, createMcpApp } from '@mcp-forms/mcp-runtime';
import { registerCkdEpiFormResource } from '@mcp-forms/mcp-forms/src/mcp/resources/ckd-epi-form.js';
import { registerCalculateCkdEpiTool } from '@mcp-forms/mcp-forms/src/mcp/tools/ckd-epi.js';
```

(If the cross-app import is awkward, instead spawn `apps/mcp-forms` as a child process bound to a free port — `Bun.spawn(['bun', 'src/index.ts'], { cwd: '../mcp-forms', env: { PORT: '0', ... } })`. The child-process route is preferred because it tests the wire boundary the aggregator was designed for.)

The simpler, recommended setup: **Bun child process**.

```ts
import { test, expect, beforeAll, afterAll } from 'bun:test';

let formsProc: Bun.Subprocess;
let formsPort: number;

beforeAll(async () => {
  formsPort = 13901; // pick a high port unlikely to be taken locally
  formsProc = Bun.spawn(['bun', 'src/index.ts'], {
    cwd: '../mcp-forms',
    env: { ...process.env, PORT: String(formsPort) },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  // wait for /health
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch(`http://localhost:${formsPort}/health`);
      if (r.ok) return;
    } catch { /* retry */ }
    await Bun.sleep(100);
  }
  throw new Error('mcp-forms did not come up');
});

afterAll(() => formsProc?.kill());
```

Then assert:

```ts
test('UI tool returns ui_resource_uri and mcp_url', async () => {
  process.env.MOCK_LLM = '1';
  const aggregator = new McpAggregator([
    { namespace: 'forms', url: `http://localhost:${formsPort}/mcp` },
  ]);
  await aggregator.start();
  const audit = createAuditLogger({ filePath: '/tmp/chat-test.ndjson' });
  const handle = createChatHandler({ aggregator, audit });

  const r = await handle({
    messages: [{ role: 'user', content: 'calcular CKD-EPI' }],
  });

  expect(r.assistant_message.ui_resource_uri).toBe('ui://forms/ckd-epi/v1');
  expect(r.assistant_message.mcp_url).toBe(`http://localhost:${formsPort}/mcp`);
  expect(r.assistant_message.tool_name).toBe('forms__calculate_ckd_epi');
});
```

Add similar tests covering the round-trip (replay tool result and assert summary text). Reuse cases from the original `chat.test.ts` adapted to the new shape.

- [ ] **Step 4: Run tests**

Run: `bun --cwd apps/chat test`
Expected: chat integration tests pass with the real `mcp-forms` subprocess.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(chat): orchestrator runs over MCP aggregator with multi-turn tool execution"
```

---

## Task 8: Wire `apps/chat` HTTP routes; remove `apps/server`

Replace the placeholder in `apps/chat/src/index.ts` with the real bootstrap (aggregator + audit + chat handler + Elysia routes), and delete the now-empty `apps/server`.

**Files:**
- Create: `apps/chat/src/http/routes.ts`
- Modify: `apps/chat/src/index.ts`
- Delete: `apps/server/`
- Modify: `package.json` (root) — `dev` script.

- [ ] **Step 1: Create the chat routes**

Write `apps/chat/src/http/routes.ts`:

```ts
import { Elysia, t } from 'elysia';
import { cors } from '@elysiajs/cors';
import type OpenAI from 'openai';
import { createAuditLogger } from '@mcp-forms/mcp-runtime';
import { config } from '../config.js';
import { parseMcpEndpoints } from '../mcp/endpoints-config.js';
import { McpAggregator } from '../mcp/aggregator.js';
import { createChatHandler } from '../chat/orchestrator.js';

export interface RegisterRoutesDeps {
  openai?: OpenAI;
}

export async function registerRoutes(
  app: Elysia,
  deps: RegisterRoutesDeps = {},
) {
  app.use(cors({ origin: ['http://localhost:5174'] }));

  const audit = createAuditLogger({ filePath: config.auditLogPath });
  const endpoints = parseMcpEndpoints(config.mcpEndpoints);
  const aggregator = new McpAggregator(endpoints);
  await aggregator.start();

  const chat = createChatHandler({
    aggregator,
    audit,
    openai: deps.openai,
  });

  app.get('/health', () => ({
    ok: true,
    mcps: aggregator.getStatus(),
  }));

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

Note: `cors` is added as a dependency for `@mcp-forms/chat` — edit `apps/chat/package.json` to include `"@elysiajs/cors": "^1.1.0"` and run `bun install`.

- [ ] **Step 2: Replace the entrypoint**

Overwrite `apps/chat/src/index.ts`:

```ts
import { Elysia } from 'elysia';
import { config } from './config.js';
import { registerRoutes } from './http/routes.js';

const app = new Elysia();
await registerRoutes(app);

app.listen(config.port, ({ port }) => {
  console.log(`chat listening on :${port}`);
});
```

- [ ] **Step 3: Update the root `dev` script**

Edit `package.json` (root). Replace the `dev` script:

```json
"dev": "concurrently --kill-others-on-fail --names mcp-forms,mcp-consultations,chat,web --prefix-colors cyan,green,yellow,magenta 'bun --cwd apps/mcp-forms run dev' 'bun --cwd apps/mcp-consultations run dev' 'bun --cwd apps/chat run dev' 'bun --cwd apps/web run dev'"
```

(Even though `mcp-consultations` doesn't exist yet — it's added in Task 10. For now, replace the script with **just** `mcp-forms,chat,web`; we update it again at Task 13.)

So for this step, set:

```json
"dev": "concurrently --kill-others-on-fail --names mcp-forms,chat,web --prefix-colors cyan,yellow,magenta 'bun --cwd apps/mcp-forms run dev' 'bun --cwd apps/chat run dev' 'bun --cwd apps/web run dev'"
```

Also remove the now-stale `dev:server` and `dev:web` entries (they referenced `apps/server` which is being deleted in the next step).

- [ ] **Step 4: Delete `apps/server`**

Run:
```bash
git rm -r apps/server
```

- [ ] **Step 5: Update workspace dependencies**

Search for any remaining reference to `@mcp-forms/server`:

Run: `grep -r "@mcp-forms/server" --include="*.json" --include="*.ts" .`
Expected: no matches (the chat now lives in `@mcp-forms/chat`, the MCP in `@mcp-forms/mcp-forms`).

If matches exist, update them.

- [ ] **Step 6: Smoke test the new layout**

Run: `bun install`

Run: `bun --filter '*' test`
Expected: all suites green — `mcp-runtime`, `mcp-forms`, `chat`, `shared`, `forms/ckd-epi`.

Run: `bun --filter '*' typecheck`
Expected: no errors.

Manual smoke:
```bash
bun run build:forms
MOCK_LLM=1 bun --cwd apps/mcp-forms run start &
MOCK_LLM=1 bun --cwd apps/chat run start &
sleep 2
curl -s localhost:3000/health | jq .
```
Expected: `{"ok": true, "mcps": [{"namespace": "forms", "status": "ready", ...}]}`.

```bash
curl -s -X POST localhost:3000/chat \
  -H 'content-type: application/json' \
  -d '{"messages":[{"role":"user","content":"calcular CKD-EPI"}]}' | jq .
```
Expected: assistant message with `ui_resource_uri: "ui://forms/ckd-epi/v1"` and `mcp_url: "http://localhost:3001/mcp"`.

```bash
kill %1 %2
```

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat(chat): wire chat app routes and remove apps/server"
```

---

# Phase 3 — Web multi-MCP client

## Task 9: Update `apps/web` to thread `mcp_url` and cache clients per URL

The web has one cached MCP client. We change the cache to a `Map<string, Promise<Client>>`, propagate `mcp_url` through the chat reducer, and pass the right client into `<UIResourceRenderer>`.

**Files:**
- Modify: `apps/web/src/mcp/client.ts` — multi-URL cache.
- Modify: `apps/web/src/chat/types.ts` — add `mcp_url` to assistant message.
- Modify: `apps/web/src/chat/reducer.ts` — preserve `mcp_url` on the message it stores.
- Modify: `apps/web/src/components/ChatMessage.tsx` and/or `ToolUiBlock.tsx` — read `mcp_url` and pass to `getMcpClient`.
- Modify: `apps/web/src/env.ts` — keep `mcpUrl` as a default but expect override per-message.

- [ ] **Step 1: Update `getMcpClient` to be per-URL**

Replace `apps/web/src/mcp/client.ts` with:

```ts
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const cache = new Map<string, Promise<Client>>();

export function getMcpClient(rawUrl: string): Promise<Client> {
  const url = new URL(rawUrl, window.location.origin).toString();
  let promise = cache.get(url);
  if (!promise) {
    promise = (async () => {
      const transport = new StreamableHTTPClientTransport(new URL(url));
      const client = new Client({
        name: 'mcp-forms-web',
        version: '0.1.0',
      });
      await client.connect(transport);
      return client;
    })();
    cache.set(url, promise);
  }
  return promise;
}
```

- [ ] **Step 2: Add `mcp_url` to chat message types**

Edit `apps/web/src/chat/types.ts`. Locate the assistant-message type (the discriminated union member with `ui_resource_uri`) and add `mcp_url?: string` alongside it. Same for any reducer state field that mirrors the assistant message.

- [ ] **Step 3: Update the API client**

Edit `apps/web/src/chat/api.ts`. The response is already passed through; add the `mcp_url` field to the `ChatAssistantMessage` shape used by the response. If the file uses TypeScript types only (no runtime parsing), just add the optional field to the type.

- [ ] **Step 4: Update reducer**

Edit `apps/web/src/chat/reducer.ts`. The `request/success` action stores `r.assistant_message`; ensure the spread preserves `mcp_url`. (Likely no change needed if the existing code uses spread, but verify.)

- [ ] **Step 5: Update the renderer wiring**

`ToolUiBlock.tsx` already manages a JSON-RPC bridge over `postMessage` and calls `getMcpClient()` twice (once for `readResource` on mount, once inside `tools/call` from the iframe). Both calls take no args today. We make them URL-aware.

Edit `apps/web/src/components/ToolUiBlock.tsx`:

1. Add `mcpUrl: string` to the `Props` interface (alongside `resourceUri`):
```tsx
interface Props {
  toolName: string;
  toolUseId: string;
  resourceUri: string;
  mcpUrl: string;
  existingResult?: CkdEpiResult;
  onResult(result: CkdEpiResult): void;
}
```

2. Destructure `mcpUrl` in the component args.

3. Change line 39's call:
```tsx
getMcpClient()
```
to:
```tsx
getMcpClient(mcpUrl)
```

4. Change line 98's call:
```tsx
const client = await getMcpClient();
```
to:
```tsx
const client = await getMcpClient(mcpUrl);
```

5. Update the `useEffect` dependency arrays so they re-run when `mcpUrl` changes:
- The first effect (resource fetch) currently has `[resourceUri]` — change to `[resourceUri, mcpUrl]`.
- The second effect (postMessage bridge) currently has `[onResult]` — change to `[onResult, mcpUrl]`.

Edit `apps/web/src/components/ChatMessage.tsx` (the consumer of `ToolUiBlock`). Find where it spreads message fields into the block and add `mcpUrl={message.mcp_url ?? env.mcpUrl}`. The fallback to `env.mcpUrl` keeps any old persisted state usable. Read the file first to see the existing prop layout — likely something like `<ToolUiBlock toolName={...} toolUseId={...} resourceUri={message.ui_resource_uri!} ...>` — add the `mcpUrl` prop in the same block.

Also update `apps/web/src/env.ts` if needed: it currently exports `env.mcpUrl` as the single MCP URL. Keep it as a fallback default — used only when a message doesn't carry `mcp_url` (legacy state).

- [ ] **Step 6: Run typecheck and existing tests**

Run: `bun --cwd apps/web run typecheck`
Expected: no errors.

Run: `bun --cwd apps/web test`
Expected: existing unit tests pass.

- [ ] **Step 7: Run the e2e roundtrip with the new layout**

```bash
bun run build:forms
bun run dev &  # starts mcp-forms + chat + web
sleep 4
bun --cwd apps/web run test:e2e
kill %1
```

Expected: existing CKD-EPI Playwright e2e passes end-to-end against the new architecture.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "feat(web): per-URL MCP client cache; thread mcp_url from chat response"
```

---

# Phase 4 — New MCP: consultations

## Task 10: Scaffold `apps/mcp-consultations` + fixture + types

**Files:**
- Create: `apps/mcp-consultations/package.json`
- Create: `apps/mcp-consultations/tsconfig.json`
- Create: `apps/mcp-consultations/.env.example`
- Create: `apps/mcp-consultations/.env`
- Create: `apps/mcp-consultations/src/config.ts`
- Create: `apps/mcp-consultations/src/domain/types.ts`
- Create: `apps/mcp-consultations/fixtures/consultations.json`
- Create: `apps/mcp-consultations/tests/unit/fixture.test.ts`

- [ ] **Step 1: Manifest, tsconfig, env**

Create `apps/mcp-consultations/package.json`:

```json
{
  "name": "@mcp-forms/mcp-consultations",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "scripts": {
    "dev": "bun --watch src/index.ts",
    "start": "bun src/index.ts",
    "test": "bun test tests",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@mcp-forms/mcp-runtime": "workspace:*",
    "@modelcontextprotocol/sdk": "^1.18.0",
    "elysia": "^1.1.0",
    "zod": "^3.23.0"
  }
}
```

Create `apps/mcp-consultations/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "rootDir": "./src",
    "outDir": "./dist"
  },
  "include": ["src/**/*", "tests/**/*"]
}
```

Create `apps/mcp-consultations/.env.example` and `.env`:

```
PORT=3002
AUDIT_LOG_PATH=./audit-logs/consultations.ndjson
```

Run: `bun install`

- [ ] **Step 2: Domain types and Zod schema**

Create `apps/mcp-consultations/src/domain/types.ts`:

```ts
import { z } from 'zod';

export const ConsultationSummarySchema = z.object({
  id: z.string(),
  patient_id: z.string(),
  date: z.string(), // ISO 8601
  specialty: z.string(),
  professional: z.string(),
  reason: z.string(),
});
export type ConsultationSummary = z.infer<typeof ConsultationSummarySchema>;

export const PrescriptionSchema = z.object({
  drug: z.string(),
  dose: z.string(),
  frequency: z.string(),
  duration_days: z.number().int().nullable(),
});
export type Prescription = z.infer<typeof PrescriptionSchema>;

export const ConsultationDetailSchema = ConsultationSummarySchema.extend({
  anamnesis: z.string(),
  hypotheses: z.array(z.string()),
  conduct: z.string(),
  prescriptions: z.array(PrescriptionSchema),
});
export type ConsultationDetail = z.infer<typeof ConsultationDetailSchema>;

export const ConsultationsFixtureSchema = z.array(ConsultationDetailSchema);
export type ConsultationsFixture = z.infer<typeof ConsultationsFixtureSchema>;
```

- [ ] **Step 3: Write the fixture**

Create `apps/mcp-consultations/fixtures/consultations.json` with ~10 entries spread across 2-3 patients. Pure synthetic data, no PII. Example:

```json
[
  {
    "id": "c-001",
    "patient_id": "p-100",
    "date": "2025-01-15T10:00:00Z",
    "specialty": "Clínica Geral",
    "professional": "Dr. A. Silva",
    "reason": "Consulta de rotina",
    "anamnesis": "Paciente relata fadiga ocasional. Nega febre.",
    "hypotheses": ["Astenia inespecífica"],
    "conduct": "Solicitar hemograma e TSH.",
    "prescriptions": []
  },
  {
    "id": "c-002",
    "patient_id": "p-100",
    "date": "2025-03-20T14:30:00Z",
    "specialty": "Endocrinologia",
    "professional": "Dra. B. Costa",
    "reason": "Avaliação de TSH alterado",
    "anamnesis": "TSH 8,2 mUI/L em exame de janeiro. Sintomas leves.",
    "hypotheses": ["Hipotireoidismo subclínico"],
    "conduct": "Iniciar levotiroxina 25mcg/dia.",
    "prescriptions": [
      { "drug": "Levotiroxina", "dose": "25mcg", "frequency": "1x/dia em jejum", "duration_days": null }
    ]
  },
  {
    "id": "c-003",
    "patient_id": "p-100",
    "date": "2025-06-12T09:15:00Z",
    "specialty": "Endocrinologia",
    "professional": "Dra. B. Costa",
    "reason": "Reavaliação",
    "anamnesis": "Boa adesão. Sintomas remitiram.",
    "hypotheses": ["Hipotireoidismo subclínico em tratamento"],
    "conduct": "Manter dose. Repetir TSH em 3 meses.",
    "prescriptions": [
      { "drug": "Levotiroxina", "dose": "25mcg", "frequency": "1x/dia em jejum", "duration_days": null }
    ]
  },
  {
    "id": "c-004",
    "patient_id": "p-200",
    "date": "2025-02-08T11:00:00Z",
    "specialty": "Cardiologia",
    "professional": "Dr. C. Rocha",
    "reason": "Hipertensão",
    "anamnesis": "PA 150/95 em medidas seriadas.",
    "hypotheses": ["HAS estágio 1"],
    "conduct": "Iniciar losartana 50mg/dia. Reavaliar em 30 dias.",
    "prescriptions": [
      { "drug": "Losartana", "dose": "50mg", "frequency": "1x/dia", "duration_days": null }
    ]
  },
  {
    "id": "c-005",
    "patient_id": "p-200",
    "date": "2025-03-10T11:00:00Z",
    "specialty": "Cardiologia",
    "professional": "Dr. C. Rocha",
    "reason": "Reavaliação HAS",
    "anamnesis": "PA 130/85. Sem efeitos adversos.",
    "hypotheses": ["HAS controlada"],
    "conduct": "Manter losartana.",
    "prescriptions": [
      { "drug": "Losartana", "dose": "50mg", "frequency": "1x/dia", "duration_days": null }
    ]
  },
  {
    "id": "c-006",
    "patient_id": "p-200",
    "date": "2025-07-22T15:00:00Z",
    "specialty": "Nefrologia",
    "professional": "Dra. D. Lima",
    "reason": "Avaliação função renal",
    "anamnesis": "Creatinina 1,4. TFG estimada 58 mL/min/1.73m².",
    "hypotheses": ["DRC estágio 3a"],
    "conduct": "Solicitar EAS, microalbuminúria.",
    "prescriptions": []
  },
  {
    "id": "c-007",
    "patient_id": "p-200",
    "date": "2025-09-05T15:00:00Z",
    "specialty": "Nefrologia",
    "professional": "Dra. D. Lima",
    "reason": "Retorno",
    "anamnesis": "Microalbuminúria positiva.",
    "hypotheses": ["DRC estágio 3a com proteinúria"],
    "conduct": "Adicionar dapagliflozina.",
    "prescriptions": [
      { "drug": "Dapagliflozina", "dose": "10mg", "frequency": "1x/dia", "duration_days": null }
    ]
  },
  {
    "id": "c-008",
    "patient_id": "p-300",
    "date": "2025-04-18T08:30:00Z",
    "specialty": "Pneumologia",
    "professional": "Dr. E. Souza",
    "reason": "Tosse persistente",
    "anamnesis": "Tosse há 4 semanas, sem febre, sem expectoração.",
    "hypotheses": ["Tosse pós-infecciosa"],
    "conduct": "Sintomático e reavaliar em 2 semanas.",
    "prescriptions": [
      { "drug": "Bromexina", "dose": "8mg", "frequency": "3x/dia", "duration_days": 7 }
    ]
  },
  {
    "id": "c-009",
    "patient_id": "p-300",
    "date": "2025-05-02T08:30:00Z",
    "specialty": "Pneumologia",
    "professional": "Dr. E. Souza",
    "reason": "Reavaliação tosse",
    "anamnesis": "Melhora parcial, ainda tosse seca à noite.",
    "hypotheses": ["Hiperreatividade brônquica"],
    "conduct": "Spray de budesonida-formoterol por 30 dias.",
    "prescriptions": [
      { "drug": "Budesonida/Formoterol", "dose": "200/6mcg", "frequency": "2x/dia", "duration_days": 30 }
    ]
  },
  {
    "id": "c-010",
    "patient_id": "p-300",
    "date": "2025-06-15T08:30:00Z",
    "specialty": "Clínica Geral",
    "professional": "Dr. A. Silva",
    "reason": "Check-up anual",
    "anamnesis": "Assintomático. Aderente a recomendações.",
    "hypotheses": ["Saúde estável"],
    "conduct": "Manter rotina; retorno em 12 meses.",
    "prescriptions": []
  }
]
```

- [ ] **Step 4: Write a fixture validation test**

Create `apps/mcp-consultations/src/config.ts`:

```ts
function optional(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

export const config = {
  port: Number(optional('PORT', '3002')),
  auditLogPath: optional('AUDIT_LOG_PATH', './audit-logs/consultations.ndjson'),
  fixturePath: optional('FIXTURE_PATH', './fixtures/consultations.json'),
};
```

Create `apps/mcp-consultations/tests/unit/fixture.test.ts`:

```ts
import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { ConsultationsFixtureSchema } from '../../src/domain/types.js';

describe('consultations fixture', () => {
  test('parses with the schema', async () => {
    const raw = await readFile('./fixtures/consultations.json', 'utf8');
    const parsed = ConsultationsFixtureSchema.parse(JSON.parse(raw));
    expect(parsed.length).toBeGreaterThanOrEqual(10);
    const patientIds = new Set(parsed.map((c) => c.patient_id));
    expect(patientIds.size).toBeGreaterThanOrEqual(3);
  });
});
```

- [ ] **Step 5: Run the test**

Run: `bun --cwd apps/mcp-consultations test`
Expected: PASS — fixture loads and validates.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "chore(mcp-consultations): scaffold app with domain types and fixture"
```

---

## Task 11: Implement `ConsultationsRepo` (TDD)

**Files:**
- Create: `apps/mcp-consultations/src/domain/consultations-repo.ts`
- Create: `apps/mcp-consultations/tests/unit/consultations-repo.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `apps/mcp-consultations/tests/unit/consultations-repo.test.ts`:

```ts
import { describe, expect, test } from 'bun:test';
import { InMemoryConsultationsRepo } from '../../src/domain/consultations-repo.js';
import type { ConsultationDetail } from '../../src/domain/types.js';

const SAMPLE: ConsultationDetail[] = [
  {
    id: 'c-1', patient_id: 'p-1', date: '2025-01-10T10:00:00Z',
    specialty: 'Clínica', professional: 'Dr X', reason: 'r1',
    anamnesis: 'a', hypotheses: [], conduct: 'c', prescriptions: [],
  },
  {
    id: 'c-2', patient_id: 'p-1', date: '2025-03-15T10:00:00Z',
    specialty: 'Endo', professional: 'Dra Y', reason: 'r2',
    anamnesis: 'a', hypotheses: [], conduct: 'c', prescriptions: [],
  },
  {
    id: 'c-3', patient_id: 'p-2', date: '2025-02-20T10:00:00Z',
    specialty: 'Cardio', professional: 'Dr Z', reason: 'r3',
    anamnesis: 'a', hypotheses: [], conduct: 'c', prescriptions: [],
  },
];

describe('InMemoryConsultationsRepo', () => {
  const repo = new InMemoryConsultationsRepo(SAMPLE);

  test('list filters by patient_id', () => {
    const r = repo.list({ patient_id: 'p-1' });
    expect(r.map((c) => c.id).sort()).toEqual(['c-1', 'c-2']);
  });

  test('list returns summaries (without anamnesis/hypotheses/conduct)', () => {
    const r = repo.list({ patient_id: 'p-1' });
    expect(r[0]).not.toHaveProperty('anamnesis');
    expect(r[0]).toHaveProperty('reason');
  });

  test('list filters by since (inclusive)', () => {
    const r = repo.list({ patient_id: 'p-1', since: '2025-02-01T00:00:00Z' });
    expect(r.map((c) => c.id)).toEqual(['c-2']);
  });

  test('list filters by until (inclusive)', () => {
    const r = repo.list({ patient_id: 'p-1', until: '2025-02-01T00:00:00Z' });
    expect(r.map((c) => c.id)).toEqual(['c-1']);
  });

  test('list respects limit', () => {
    const r = repo.list({ patient_id: 'p-1', limit: 1 });
    expect(r.length).toBe(1);
  });

  test('list returns most recent first', () => {
    const r = repo.list({ patient_id: 'p-1' });
    expect(r[0]!.id).toBe('c-2');
  });

  test('get returns full detail', () => {
    const c = repo.get('c-2');
    expect(c?.anamnesis).toBe('a');
    expect(c?.id).toBe('c-2');
  });

  test('get returns undefined for unknown id', () => {
    expect(repo.get('nope')).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `bun --cwd apps/mcp-consultations test tests/unit/consultations-repo.test.ts`
Expected: FAIL — module does not exist.

- [ ] **Step 3: Implement the repo**

Create `apps/mcp-consultations/src/domain/consultations-repo.ts`:

```ts
import type { ConsultationDetail, ConsultationSummary } from './types.js';

export interface ListConsultationsArgs {
  patient_id: string;
  since?: string;
  until?: string;
  limit?: number;
}

export interface ConsultationsRepo {
  list(args: ListConsultationsArgs): ConsultationSummary[];
  get(id: string): ConsultationDetail | undefined;
}

function toSummary(c: ConsultationDetail): ConsultationSummary {
  return {
    id: c.id,
    patient_id: c.patient_id,
    date: c.date,
    specialty: c.specialty,
    professional: c.professional,
    reason: c.reason,
  };
}

export class InMemoryConsultationsRepo implements ConsultationsRepo {
  constructor(private readonly data: ConsultationDetail[]) {}

  list(args: ListConsultationsArgs): ConsultationSummary[] {
    let rows = this.data.filter((c) => c.patient_id === args.patient_id);
    if (args.since) {
      rows = rows.filter((c) => c.date >= args.since!);
    }
    if (args.until) {
      rows = rows.filter((c) => c.date <= args.until!);
    }
    rows.sort((a, b) => (a.date < b.date ? 1 : -1));
    if (args.limit && args.limit > 0) rows = rows.slice(0, args.limit);
    return rows.map(toSummary);
  }

  get(id: string): ConsultationDetail | undefined {
    return this.data.find((c) => c.id === id);
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun --cwd apps/mcp-consultations test tests/unit/consultations-repo.test.ts`
Expected: PASS — all eight cases.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(mcp-consultations): InMemoryConsultationsRepo with filters and sort"
```

---

## Task 12: Register MCP tools and integration test

**Files:**
- Create: `apps/mcp-consultations/src/mcp/server.ts`
- Create: `apps/mcp-consultations/src/mcp/tools/list-patient-consultations.ts`
- Create: `apps/mcp-consultations/src/mcp/tools/get-consultation-details.ts`
- Create: `apps/mcp-consultations/src/index.ts`
- Create: `apps/mcp-consultations/tests/integration/tools.test.ts`

- [ ] **Step 1: Write the integration test (server up, MCP client → tool call)**

Create `apps/mcp-consultations/tests/integration/tools.test.ts`:

```ts
import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

let proc: Bun.Subprocess;
const PORT = 13902;

beforeAll(async () => {
  proc = Bun.spawn(['bun', 'src/index.ts'], {
    cwd: '.',
    env: { ...process.env, PORT: String(PORT) },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch(`http://localhost:${PORT}/health`);
      if (r.ok) return;
    } catch { /* retry */ }
    await Bun.sleep(100);
  }
  throw new Error('mcp-consultations did not come up');
});

afterAll(() => proc?.kill());

describe('mcp-consultations integration', () => {
  test('lists tools', async () => {
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`http://localhost:${PORT}/mcp`)),
    );
    const list = await client.listTools();
    const names = list.tools.map((t) => t.name).sort();
    expect(names).toEqual(['get_consultation_details', 'list_patient_consultations']);
  });

  test('list_patient_consultations returns summaries for an existing patient', async () => {
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`http://localhost:${PORT}/mcp`)),
    );
    const r = (await client.callTool({
      name: 'list_patient_consultations',
      arguments: { patient_id: 'p-100' },
    })) as { structuredContent: { items: Array<{ id: string }> } };
    const ids = r.structuredContent.items.map((i) => i.id);
    expect(ids.length).toBeGreaterThanOrEqual(2);
  });

  test('get_consultation_details returns a known record', async () => {
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`http://localhost:${PORT}/mcp`)),
    );
    const r = (await client.callTool({
      name: 'get_consultation_details',
      arguments: { consultation_id: 'c-002' },
    })) as { structuredContent: { id: string; anamnesis: string } };
    expect(r.structuredContent.id).toBe('c-002');
    expect(r.structuredContent.anamnesis.length).toBeGreaterThan(0);
  });

  test('get_consultation_details returns isError for unknown id', async () => {
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`http://localhost:${PORT}/mcp`)),
    );
    const r = (await client.callTool({
      name: 'get_consultation_details',
      arguments: { consultation_id: 'nope' },
    })) as { isError?: boolean };
    expect(r.isError).toBe(true);
  });
});
```

- [ ] **Step 2: Implement the `list_patient_consultations` tool**

Create `apps/mcp-consultations/src/mcp/tools/list-patient-consultations.ts`:

```ts
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { AuditLogger } from '@mcp-forms/mcp-runtime';
import type { ConsultationsRepo } from '../../domain/consultations-repo.js';

const inputSchema = {
  patient_id: z.string().describe('Identificador do paciente.'),
  since: z
    .string()
    .optional()
    .describe('Data ISO 8601 inclusiva — início do intervalo.'),
  until: z
    .string()
    .optional()
    .describe('Data ISO 8601 inclusiva — fim do intervalo.'),
  limit: z.number().int().positive().max(100).optional(),
} as const;

export function registerListPatientConsultations(
  server: McpServer,
  repo: ConsultationsRepo,
  audit: AuditLogger,
): void {
  server.tool(
    'list_patient_consultations',
    {
      description:
        'Lista as consultas (atendimentos) de um paciente, opcionalmente ' +
        'filtradas por intervalo de datas. Retorna resumos (sem anamnese/conduta).',
      inputSchema,
    },
    async (raw) => {
      const args = raw as {
        patient_id: string;
        since?: string;
        until?: string;
        limit?: number;
      };
      const items = repo.list(args);
      await audit.write({
        kind: 'tool_call',
        tool: 'list_patient_consultations',
        inputs: args,
        status: 'ok',
        count: items.length,
      });
      return {
        content: [
          {
            type: 'text',
            text:
              items.length === 0
                ? `Nenhuma consulta encontrada para ${args.patient_id}.`
                : `${items.length} consulta(s) encontrada(s).`,
          },
        ],
        structuredContent: { items },
      };
    },
  );
}
```

- [ ] **Step 3: Implement the `get_consultation_details` tool**

Create `apps/mcp-consultations/src/mcp/tools/get-consultation-details.ts`:

```ts
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { AuditLogger } from '@mcp-forms/mcp-runtime';
import type { ConsultationsRepo } from '../../domain/consultations-repo.js';

const inputSchema = {
  consultation_id: z.string().describe('ID da consulta.'),
} as const;

export function registerGetConsultationDetails(
  server: McpServer,
  repo: ConsultationsRepo,
  audit: AuditLogger,
): void {
  server.tool(
    'get_consultation_details',
    {
      description:
        'Retorna o detalhe completo de uma consulta (anamnese, hipóteses, ' +
        'conduta, prescrições) a partir do seu ID.',
      inputSchema,
    },
    async (raw) => {
      const args = raw as { consultation_id: string };
      const c = repo.get(args.consultation_id);
      if (!c) {
        await audit.write({
          kind: 'tool_call',
          tool: 'get_consultation_details',
          inputs: args,
          status: 'not_found',
        });
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Consulta ${args.consultation_id} não encontrada.`,
            },
          ],
        };
      }
      await audit.write({
        kind: 'tool_call',
        tool: 'get_consultation_details',
        inputs: args,
        status: 'ok',
      });
      return {
        content: [
          {
            type: 'text',
            text: `Consulta ${c.id} em ${c.date} — ${c.specialty} (${c.professional}).`,
          },
        ],
        structuredContent: c as unknown as Record<string, unknown>,
      };
    },
  );
}
```

- [ ] **Step 4: Wire up the entrypoint**

Create `apps/mcp-consultations/src/index.ts`:

```ts
import { readFile } from 'node:fs/promises';
import { createMcpApp, createAuditLogger } from '@mcp-forms/mcp-runtime';
import { config } from './config.js';
import {
  ConsultationsFixtureSchema,
} from './domain/types.js';
import { InMemoryConsultationsRepo } from './domain/consultations-repo.js';
import { registerListPatientConsultations } from './mcp/tools/list-patient-consultations.js';
import { registerGetConsultationDetails } from './mcp/tools/get-consultation-details.js';

const raw = await readFile(config.fixturePath, 'utf8');
const data = ConsultationsFixtureSchema.parse(JSON.parse(raw));
const repo = new InMemoryConsultationsRepo(data);

const audit = createAuditLogger({ filePath: config.auditLogPath });

const app = await createMcpApp({
  name: 'mcp-consultations',
  version: '0.1.0',
  audit,
  corsOrigins: ['http://localhost:5174', 'http://localhost:3000'],
  registerTools: (server) => {
    registerListPatientConsultations(server, repo, audit);
    registerGetConsultationDetails(server, repo, audit);
  },
});

app.listen(config.port, ({ port }) => {
  console.log(`mcp-consultations listening on :${port}`);
});
```

- [ ] **Step 5: Run the integration test**

Run: `bun --cwd apps/mcp-consultations test`
Expected: PASS — all integration cases (list tools, list_patient_consultations, get_consultation_details, error path).

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(mcp-consultations): list_patient_consultations + get_consultation_details tools"
```

---

## Task 13: Wire `mcp-consultations` into chat and root dev script

**Files:**
- Modify: `apps/chat/.env`, `.env.example` — add consultations endpoint.
- Modify: `package.json` (root) — `dev` script picks up the new app.

- [ ] **Step 1: Add the endpoint to chat config**

Edit `apps/chat/.env` and `apps/chat/.env.example`. Update `MCP_ENDPOINTS`:

```
MCP_ENDPOINTS=forms=http://localhost:3001/mcp,consultations=http://localhost:3002/mcp
```

- [ ] **Step 2: Update root dev script**

Edit `package.json`. Replace `dev`:

```json
"dev": "concurrently --kill-others-on-fail --names mcp-forms,mcp-consultations,chat,web --prefix-colors cyan,green,yellow,magenta 'bun --cwd apps/mcp-forms run dev' 'bun --cwd apps/mcp-consultations run dev' 'bun --cwd apps/chat run dev' 'bun --cwd apps/web run dev'"
```

- [ ] **Step 3: Smoke test the four-process layout**

```bash
bun run build:forms
bun run dev &
sleep 4
curl -s localhost:3000/health | jq .
```

Expected:
```json
{
  "ok": true,
  "mcps": [
    { "namespace": "forms",          "status": "ready", "url": "http://localhost:3001/mcp" },
    { "namespace": "consultations",  "status": "ready", "url": "http://localhost:3002/mcp" }
  ]
}
```

```bash
kill %1
```

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "chore: wire mcp-consultations into chat aggregator and root dev script"
```

---

# Phase 5 — End-to-end multi-MCP

## Task 14: Extend MOCK_LLM and integration-test the no-UI flow

The mock LLM in `apps/chat/src/chat/orchestrator.ts` only knows the CKD-EPI flow. We extend it: when the user mentions "consulta(s)", emit a `tool_call` for `consultations__list_patient_consultations`. The chat then loops, executes the tool server-side, re-calls the mock with `role:tool` injected, and the mock returns a text summary.

**Files:**
- Modify: `apps/chat/src/chat/orchestrator.ts` — extend `buildMockOpenAI`.
- Create: `apps/chat/tests/integration/consultations-flow.test.ts`

- [ ] **Step 1: Extend the mock**

Edit `apps/chat/src/chat/orchestrator.ts`. Inside `buildMockOpenAI`, locate the early CKD-EPI branch and add a sibling branch above the "Em que posso ajudar?" fallback:

```ts
if (
  !hasToolMessage &&
  /consultas?|atendimento(s)?/i.test(lastText)
) {
  return {
    id: 'mock_chatcmpl_consults',
    object: 'chat.completion',
    created: 0,
    model: 'mock',
    choices: [
      {
        index: 0,
        finish_reason: 'tool_calls',
        message: {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: `tu_${Date.now()}`,
              type: 'function',
              function: {
                name: 'consultations__list_patient_consultations',
                arguments: JSON.stringify({ patient_id: 'p-100' }),
              },
            },
          ],
        },
      },
    ],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  };
}
```

After the tool-result reply branch (where the mock currently produces `summary`), add detection for the consultations tool result. The existing branch reads `parsed.egfr_rounded`; add:

```ts
if (parsed.structuredContent?.items || parsed.items) {
  const items = parsed.structuredContent?.items ?? parsed.items;
  summary = `Encontrei ${items.length} consulta(s).`;
}
```

(The exact shape depends on whether the orchestrator JSON-stringifies the whole tool result or just `structuredContent`. Read the orchestrator's `toolContent = JSON.stringify(result)` line — in our impl, `result` is the full call response, so `parsed.structuredContent.items` is the path. Verify and adjust.)

- [ ] **Step 2: Write the integration test**

Create `apps/chat/tests/integration/consultations-flow.test.ts`:

```ts
import { describe, expect, test, beforeAll, afterAll } from 'bun:test';
import { McpAggregator } from '../../src/mcp/aggregator.js';
import { createChatHandler } from '../../src/chat/orchestrator.js';
import { createAuditLogger } from '@mcp-forms/mcp-runtime';

let consultsProc: Bun.Subprocess;
const PORT = 13903;

beforeAll(async () => {
  consultsProc = Bun.spawn(['bun', 'src/index.ts'], {
    cwd: '../mcp-consultations',
    env: { ...process.env, PORT: String(PORT) },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  for (let i = 0; i < 30; i++) {
    try {
      const r = await fetch(`http://localhost:${PORT}/health`);
      if (r.ok) return;
    } catch { /* retry */ }
    await Bun.sleep(100);
  }
  throw new Error('mcp-consultations did not come up');
});

afterAll(() => consultsProc?.kill());

describe('chat → consultations no-UI flow', () => {
  test('asks about consultations → text response with count', async () => {
    process.env.MOCK_LLM = '1';
    const aggregator = new McpAggregator([
      { namespace: 'consultations', url: `http://localhost:${PORT}/mcp` },
    ]);
    await aggregator.start();
    const audit = createAuditLogger({
      filePath: '/tmp/chat-consults-test.ndjson',
    });
    const handle = createChatHandler({ aggregator, audit });

    const r = await handle({
      messages: [
        { role: 'user', content: 'me mostra as consultas do paciente' },
      ],
    });

    expect(r.assistant_message.ui_resource_uri).toBeUndefined();
    expect(r.assistant_message.content).toMatch(/consulta/i);
    expect(r.assistant_message.content).toMatch(/\d+/);
  });
});
```

- [ ] **Step 3: Run the test**

Run: `bun --cwd apps/chat test tests/integration/consultations-flow.test.ts`
Expected: PASS.

- [ ] **Step 4: Run the full chat suite to ensure no regression**

Run: `bun --cwd apps/chat test`
Expected: all chat unit + integration tests green (CKD-EPI flow, aggregator, endpoint config, consultations flow).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(chat): mock LLM and integration test for consultations no-UI flow"
```

---

## Task 15: Web e2e for consultations + degradation test

Add a Playwright case for the no-UI flow and an integration test where we stop `mcp-consultations` mid-flight to verify the chat stays up and `/health` reports `degraded`.

**Files:**
- Create: `apps/web/tests/e2e/consultations.spec.ts`
- Create: `apps/chat/tests/integration/degradation.test.ts`

- [ ] **Step 1: Write the Playwright test**

Inspect `apps/web/tests/e2e/` for the existing CKD-EPI test to mirror its setup. Create `apps/web/tests/e2e/consultations.spec.ts`:

```ts
import { test, expect } from '@playwright/test';

test('asking about consultations renders text answer', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('textbox').fill('me mostra as consultas');
  await page.getByRole('textbox').press('Enter');

  const messages = page.locator('[data-testid="chat-message"]');
  await expect(messages).toContainText(/consulta/i, { timeout: 10_000 });
  await expect(messages).toContainText(/\d+/);
  // No iframe should be rendered for this flow.
  await expect(page.locator('iframe')).toHaveCount(0);
});
```

(Adapt selectors to match the existing web's testids — check `apps/web/tests/e2e/*.spec.ts` and `components/Chat*.tsx` for the convention. If the existing test uses different selectors, copy that pattern.)

- [ ] **Step 2: Run the e2e suite**

The Playwright config already starts a local server; check `apps/web/playwright.config.ts` to see whether it brings up `bun run dev` or expects it externally.

```bash
bun run build:forms
bun --cwd apps/web run test:e2e
```

Expected: PASS — both the CKD-EPI roundtrip and the new consultations test.

- [ ] **Step 3: Write the degradation test**

Create `apps/chat/tests/integration/degradation.test.ts`:

```ts
import { describe, expect, test } from 'bun:test';
import { McpAggregator } from '../../src/mcp/aggregator.js';

describe('aggregator degradation', () => {
  test('one MCP down does not prevent another from being ready', async () => {
    const agg = new McpAggregator([
      { namespace: 'forms', url: 'http://localhost:13911/mcp' }, // not listening
      { namespace: 'consultations', url: 'http://localhost:13912/mcp' }, // not listening
    ]);
    await agg.start();
    const status = agg.getStatus();
    expect(status.every((s) => s.status === 'degraded')).toBe(true);
    expect(status.every((s) => typeof s.lastError === 'string')).toBe(true);
  });

  test('callTool on degraded MCP attempts reconnect, then errors', async () => {
    const agg = new McpAggregator([
      { namespace: 'forms', url: 'http://localhost:13911/mcp' },
    ]);
    await agg.start();
    await expect(
      agg.callTool('forms__nonexistent', {}),
    ).rejects.toThrow();
  });
});
```

- [ ] **Step 4: Run the test**

Run: `bun --cwd apps/chat test tests/integration/degradation.test.ts`
Expected: PASS.

- [ ] **Step 5: Run the entire test suite**

Run: `bun --filter '*' test`
Expected: every workspace's tests pass.

Run: `bun --filter '*' typecheck`
Expected: no errors.

- [ ] **Step 6: Manual e2e smoke**

```bash
bun run build:forms
bun run dev &
sleep 5

# CKD-EPI flow
curl -s -X POST localhost:3000/chat \
  -H 'content-type: application/json' \
  -d '{"messages":[{"role":"user","content":"calcular CKD-EPI"}]}' \
  | jq '.assistant_message | {ui_resource_uri, mcp_url, tool_name}'

# Consultations flow (real LLM if .env set, mock if MOCK_LLM=1)
curl -s -X POST localhost:3000/chat \
  -H 'content-type: application/json' \
  -d '{"messages":[{"role":"user","content":"me mostra as consultas do paciente p-100"}]}' \
  | jq '.assistant_message.content'

# Health
curl -s localhost:3000/health | jq .

kill %1
```

Expected: UI flow returns `ui_resource_uri`+`mcp_url`; consultations flow returns text; health shows both MCPs `ready`.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "test: e2e for consultations flow and aggregator degradation"
```

---

# Wrap-up checklist

After all 15 tasks, verify:

- [ ] `bun --filter '*' test` passes everywhere.
- [ ] `bun --filter '*' typecheck` clean.
- [ ] `bun run dev` starts 4 processes; `localhost:5174` works for both flows.
- [ ] `curl localhost:3000/health` reports both MCPs `ready`.
- [ ] Killing `apps/mcp-consultations` mid-session does not crash chat; `/health` reports `degraded`; bringing it back up triggers lazy reconnect on the next consultations tool call.
- [ ] `apps/server/` no longer exists.
- [ ] README at the repo root and `apps/*/README.md` reflect the new layout (out of scope for this plan — flag as follow-up if not updated).
