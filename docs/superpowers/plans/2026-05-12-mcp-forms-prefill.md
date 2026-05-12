# MCP Forms Prefill Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permitir que formulários MCP renderizados via UI tool venham pré-preenchidos com valores que o LLM extraiu do prompt do usuário, mantendo o servidor MCP como fonte de verdade da validação clínica.

**Architecture:** O LLM preenche os `arguments` da tool (function-calling). O orquestrador (`apps/chat`) detecta tool com `_meta.ui.resourceUri`, sanitiza os args via um sanitizer registrado por tool (parcial, campo-a-campo — descarta os inválidos sem quebrar), audita, e devolve `prefill` na `assistant_message`. O web propaga `prefill` até o `ToolUiBlock`, que injeta no `iframeRenderData` do `@mcp-ui/client`. O form (`packages/forms/ckd-epi`) escuta `ui-lifecycle-iframe-render-data` no `window` e usa o `prefill` como `initial` do `CkdEpiForm` (prop que já existe e já não é alimentada hoje).

**Tech Stack:** TypeScript, Bun (runtime + test), React 18, mcp-ui/client (5.17), @modelcontextprotocol/ext-apps (0.4), OpenAI SDK (function-calling via Databricks), Playwright (e2e).

**Spec:** `docs/superpowers/specs/2026-05-12-mcp-forms-prefill-design.md`

**File structure (alterações):**

| Arquivo | Responsabilidade |
|---|---|
| `packages/shared/src/ckd-epi-validate.ts` | adicionar `validateCkdEpiInputsPartial` |
| `packages/shared/tests/ckd-epi-validate.test.ts` | testes do novo validator parcial |
| `packages/shared/src/index.ts` | (já reexporta tudo de `ckd-epi-validate` — sem mudança) |
| `apps/chat/src/chat/prefill-sanitizers.ts` | NOVO: registry `prefixedToolName → sanitizer` |
| `apps/chat/tests/unit/prefill-sanitizers.test.ts` | NOVO: testes do registry |
| `apps/chat/src/chat/orchestrator.ts` | system prompt; tipo `ChatAssistantMessage.prefill`; branch UI-tool aplica sanitizer + audit; mock LLM extrai args |
| `apps/chat/tests/integration/chat.test.ts` | novo teste: prefill ponta-a-ponta com mock LLM |
| `packages/mcp-runtime/src/audit/logger.ts` | estender `AuditEntry.kind` com `'prefill_applied' \| 'prefill_sanitize_failed'` |
| `apps/web/src/chat/types.ts` | `AssistantMessage.prefill?: Record<string, unknown>` |
| `apps/web/src/chat/api.ts` | `ChatApiResponse.assistant_message.prefill?: …`; reduzir prefill da resposta |
| `apps/web/tests/unit/reducer.test.ts` | teste: `request/success` preserva `prefill` |
| `apps/web/src/components/ToolUiBlock.tsx` | prop `prefill`; `iframeRenderData` compõe `existingResult` ou `prefill` |
| `apps/web/src/components/ChatMessage.tsx` | passa `message.prefill` para `<ToolUiBlock>` |
| `packages/forms/ckd-epi/src/App.tsx` | `useEffect` escuta `ui-lifecycle-iframe-render-data`; `prefill` em estado → `initial={prefill}` no `<CkdEpiForm>` |
| `apps/web/tests/e2e/prefill.spec.ts` | NOVO: 4 cenários e2e |

---

## Task 1: Novo validator parcial `validateCkdEpiInputsPartial`

**Files:**
- Modify: `packages/shared/src/ckd-epi-validate.ts`
- Test: `packages/shared/tests/ckd-epi-validate.test.ts`

- [ ] **Step 1.1: Adicionar testes do validator parcial (falham)**

Acrescentar ao final de `packages/shared/tests/ckd-epi-validate.test.ts`:

```ts
import { validateCkdEpiInputsPartial } from '../src/ckd-epi-validate.js';

describe('validateCkdEpiInputsPartial', () => {
  test('todos os campos válidos → retorna o mesmo conjunto', () => {
    const out = validateCkdEpiInputsPartial({
      creatinine: 1.4,
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'F',
    });
    expect(out).toEqual({
      creatinine: 1.4,
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'F',
    });
  });

  test('subset válido → mantém só o que veio', () => {
    const out = validateCkdEpiInputsPartial({ age: 58, sex: 'F' });
    expect(out).toEqual({ age: 58, sex: 'F' });
  });

  test('creatinine fora de faixa → descartada, resto preservado', () => {
    const out = validateCkdEpiInputsPartial({
      creatinine: 50,
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'F',
    });
    expect(out).toEqual({
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'F',
    });
  });

  test('creatinine sem unidade válida → ambos descartados', () => {
    const out = validateCkdEpiInputsPartial({
      creatinine: 1.4,
      creatinine_unit: 'kg' as 'mg/dL',
    });
    expect(out).toEqual({});
  });

  test('idade < 18 → descartada', () => {
    const out = validateCkdEpiInputsPartial({ age: 5, sex: 'F' });
    expect(out).toEqual({ sex: 'F' });
  });

  test('sex inválido → descartado', () => {
    const out = validateCkdEpiInputsPartial({ age: 58, sex: 'X' as 'M' });
    expect(out).toEqual({ age: 58 });
  });

  test('input vazio → {}', () => {
    expect(validateCkdEpiInputsPartial({})).toEqual({});
  });

  test('chaves desconhecidas → ignoradas silenciosamente', () => {
    const out = validateCkdEpiInputsPartial({
      age: 58,
      weight: 70,
    } as unknown as Partial<import('../src/types.js').CkdEpiInputs>);
    expect(out).toEqual({ age: 58 });
  });

  test('creatinina em umol/L convertida antes de validar — válida', () => {
    // 100 μmol/L ≈ 1.13 mg/dL → na faixa
    const out = validateCkdEpiInputsPartial({
      creatinine: 100,
      creatinine_unit: 'umol/L',
    });
    expect(out).toEqual({ creatinine: 100, creatinine_unit: 'umol/L' });
  });

  test('NaN em creatinine → descartada', () => {
    const out = validateCkdEpiInputsPartial({
      creatinine: Number.NaN,
      creatinine_unit: 'mg/dL',
      age: 58,
    });
    expect(out).toEqual({ creatinine_unit: 'mg/dL', age: 58 });
  });
});
```

- [ ] **Step 1.2: Rodar e confirmar que falham**

```bash
bun --cwd packages/shared test
```

Esperado: as 9 novas linhas falham com `validateCkdEpiInputsPartial is not a function` (ou similar).

- [ ] **Step 1.3: Implementar `validateCkdEpiInputsPartial`**

Acrescentar ao final de `packages/shared/src/ckd-epi-validate.ts`:

```ts
export function validateCkdEpiInputsPartial(
  input: Partial<CkdEpiInputs>,
): Partial<CkdEpiInputs> {
  const out: Partial<CkdEpiInputs> = {};

  const unitOk =
    typeof input.creatinine_unit === 'string' &&
    VALID_UNITS.includes(input.creatinine_unit);

  if (unitOk) {
    out.creatinine_unit = input.creatinine_unit;
  }

  if (
    typeof input.creatinine === 'number' &&
    !Number.isNaN(input.creatinine) &&
    unitOk
  ) {
    const mgDl =
      input.creatinine_unit === 'mg/dL'
        ? input.creatinine
        : input.creatinine * UMOL_L_TO_MG_DL;
    if (mgDl >= CREAT_MG_DL_MIN && mgDl <= CREAT_MG_DL_MAX) {
      out.creatinine = input.creatinine;
    }
  }

  if (
    typeof input.age === 'number' &&
    !Number.isNaN(input.age) &&
    Number.isInteger(input.age) &&
    input.age >= AGE_MIN &&
    input.age <= AGE_MAX
  ) {
    out.age = input.age;
  }

  if (
    typeof input.sex === 'string' &&
    VALID_SEX.includes(input.sex as CkdEpiSex)
  ) {
    out.sex = input.sex as CkdEpiSex;
  }

  return out;
}
```

Observações:
- Se `creatinine_unit` é inválida, **também** descarta `creatinine` (não dá para converter sem unidade conhecida).
- `creatinine_unit` sozinho é mantido — útil quando o LLM extrai só a unidade (raro, mas seguro).
- Chaves desconhecidas nunca entram em `out` porque só iteramos os campos conhecidos.

- [ ] **Step 1.4: Rodar e confirmar que passam**

```bash
bun --cwd packages/shared test
```

Esperado: todos os testes passam (os 8 antigos + 9 novos).

- [ ] **Step 1.5: Commit**

```bash
git add packages/shared/src/ckd-epi-validate.ts packages/shared/tests/ckd-epi-validate.test.ts
git commit -m "feat(shared): add validateCkdEpiInputsPartial for prefill sanitization

Field-by-field partial validator that drops invalid values without
breaking the whole input. Used by the chat orchestrator to sanitize
LLM-extracted prefill before passing it to the form."
```

---

## Task 2: Estender `AuditEntry.kind` para os novos eventos

**Files:**
- Modify: `packages/mcp-runtime/src/audit/logger.ts`

- [ ] **Step 2.1: Atualizar tipo `AuditEntry.kind`**

Em `packages/mcp-runtime/src/audit/logger.ts`, substituir:

```ts
export interface AuditEntry {
  kind: 'tool_call' | 'chat_turn' | 'error';
  [key: string]: unknown;
}
```

por:

```ts
export interface AuditEntry {
  kind:
    | 'tool_call'
    | 'chat_turn'
    | 'error'
    | 'prefill_applied'
    | 'prefill_sanitize_failed';
  [key: string]: unknown;
}
```

- [ ] **Step 2.2: Typecheck rápido**

```bash
bun --cwd packages/mcp-runtime run typecheck
```

Esperado: sem erros.

- [ ] **Step 2.3: Commit**

```bash
git add packages/mcp-runtime/src/audit/logger.ts
git commit -m "feat(mcp-runtime): extend AuditEntry kinds with prefill_applied and prefill_sanitize_failed"
```

---

## Task 3: Registry de sanitizers no chat

**Files:**
- Create: `apps/chat/src/chat/prefill-sanitizers.ts`
- Test: `apps/chat/tests/unit/prefill-sanitizers.test.ts`

- [ ] **Step 3.1: Escrever o teste (falha)**

Criar `apps/chat/tests/unit/prefill-sanitizers.test.ts`:

```ts
import { describe, expect, test } from 'bun:test';
import { sanitizePrefill } from '../../src/chat/prefill-sanitizers.js';

describe('sanitizePrefill', () => {
  test('tool conhecida (forms__calculate_ckd_epi) — sanitiza via partial validator', () => {
    const out = sanitizePrefill('forms__calculate_ckd_epi', {
      creatinine: 1.4,
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'F',
    });
    expect(out).toEqual({
      creatinine: 1.4,
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'F',
    });
  });

  test('tool conhecida com 1 campo fora de faixa — descarta esse campo', () => {
    const out = sanitizePrefill('forms__calculate_ckd_epi', {
      creatinine: 50,
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'F',
    });
    expect(out).toEqual({
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'F',
    });
  });

  test('tool desconhecida → undefined (sem prefill)', () => {
    const out = sanitizePrefill('forms__some_unknown_tool', { x: 1 });
    expect(out).toBeUndefined();
  });

  test('tool conhecida com args vazios → {} (chamador decide se emite prefill_applied)', () => {
    const out = sanitizePrefill('forms__calculate_ckd_epi', {});
    expect(out).toEqual({});
  });
});
```

- [ ] **Step 3.2: Rodar e confirmar que falha**

```bash
bun --cwd apps/chat test tests/unit/prefill-sanitizers.test.ts
```

Esperado: falha com "Cannot find module '../../src/chat/prefill-sanitizers.js'".

- [ ] **Step 3.3: Implementar o registry**

Criar `apps/chat/src/chat/prefill-sanitizers.ts`:

```ts
import { validateCkdEpiInputsPartial } from '@mcp-forms/shared';

export type PrefillSanitizer = (
  raw: Record<string, unknown>,
) => Record<string, unknown>;

const sanitizers: Map<string, PrefillSanitizer> = new Map([
  [
    'forms__calculate_ckd_epi',
    ((raw) =>
      validateCkdEpiInputsPartial(raw as never) as Record<
        string,
        unknown
      >) as PrefillSanitizer,
  ],
]);

export function sanitizePrefill(
  prefixedToolName: string,
  raw: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const fn = sanitizers.get(prefixedToolName);
  if (!fn) return undefined;
  return fn(raw);
}
```

- [ ] **Step 3.4: Rodar e confirmar que passa**

```bash
bun --cwd apps/chat test tests/unit/prefill-sanitizers.test.ts
```

Esperado: 4 testes passam.

- [ ] **Step 3.5: Commit**

```bash
git add apps/chat/src/chat/prefill-sanitizers.ts apps/chat/tests/unit/prefill-sanitizers.test.ts
git commit -m "feat(chat): add prefill sanitizer registry per UI tool

Maps prefixed tool name to a sanitizer function. Tools without an
entry yield undefined (no prefill) — safe default."
```

---

## Task 4: Tipos, system prompt e mock LLM no orquestrador

Tudo em `apps/chat/src/chat/orchestrator.ts`. Vamos preparar o "esqueleto" antes do branch que usa o sanitizer (Task 5), para que os dois commits sejam revisáveis isoladamente.

**Files:**
- Modify: `apps/chat/src/chat/orchestrator.ts`

- [ ] **Step 4.1: Adicionar `prefill` ao tipo `ChatAssistantMessage`**

Em `apps/chat/src/chat/orchestrator.ts`, em `ChatAssistantMessage`:

```ts
export interface ChatAssistantMessage {
  role: 'assistant';
  content: string;
  ui_resource_uri?: string;
  mcp_url?: string;
  tool_use_id?: string;
  tool_name?: string;
  /** Valores extraídos do prompt e saneados, para o form abrir pré-preenchido. */
  prefill?: Record<string, unknown>;
}
```

- [ ] **Step 4.2: Trocar a instrução "{}" no `SYSTEM_PROMPT`**

Substituir:

```ts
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
```

por:

```ts
'Você é um assistente clínico. Quando o usuário pedir um cálculo clínico ' +
'(CKD-EPI, TFG, eGFR, clearance, função renal), você DEVE invocar a tool ' +
'correspondente IMEDIATAMENTE — mesmo que ainda não tenha todos os valores. ' +
'Nunca peça os valores em texto: o sistema renderiza automaticamente um ' +
'formulário interativo quando você invoca a tool. Ao invocar uma tool de ' +
'formulário, extraia do prompt do usuário todos os valores que conseguir ' +
'identificar com confiança e passe-os como arguments — o formulário aceita ' +
'pré-preenchimento parcial e o usuário pode complementar/corrigir. Omita ' +
'campos sobre os quais você tem dúvida: nunca invente valores. Se nenhum ' +
'valor for identificável, chame a tool com {} — também é correto. ' +
'Quando o usuário pedir informações sobre consultas/atendimentos, invoque a ' +
'tool de consulta correspondente diretamente. Em outras conversas, responda ' +
'em português, conciso, sem auto-apresentação.';
```

- [ ] **Step 4.3: Estender o mock LLM (`buildMockOpenAI`) para extrair args do user message**

Na função `buildMockOpenAI` em `apps/chat/src/chat/orchestrator.ts`, encontrar o branch que dispara o tool CKD-EPI:

```ts
if (
  !hasToolMessage &&
  /ckd-?epi|tfg|egfr|cl[ae]arance|fun[cç][aã]o renal/i.test(lastText)
) {
  return {
    ...
    arguments: '{}',
    ...
  };
}
```

Substituir o `arguments: '{}'` por uma extração leve via regex aplicada ao `lastText`:

```ts
if (
  !hasToolMessage &&
  /ckd-?epi|tfg|egfr|cl[ae]arance|fun[cç][aã]o renal/i.test(lastText)
) {
  const args: Record<string, unknown> = {};
  // creatinina X[.,]Y mg/dL ou umol/L
  const creat = lastText.match(
    /creatinina[^\d-]*([0-9]+(?:[.,][0-9]+)?)\s*(mg\/dl|umol\/l|μmol\/l)?/i,
  );
  if (creat) {
    args.creatinine = Number(creat[1]!.replace(',', '.'));
    const unitRaw = (creat[2] ?? 'mg/dL').toLowerCase();
    args.creatinine_unit = unitRaw.startsWith('umol') || unitRaw.startsWith('μmol')
      ? 'umol/L'
      : 'mg/dL';
  }
  // idade: "58 anos" ou "idade 58"
  const age = lastText.match(/(?:idade[^\d]*|\b)(\d{1,3})\s*anos?/i);
  if (age) args.age = Number(age[1]);
  // sexo
  if (/\bmulher|feminin[ao]|paciente do sexo feminino\b/i.test(lastText))
    args.sex = 'F';
  else if (/\bhomem|masculin[ao]|paciente do sexo masculino\b/i.test(lastText))
    args.sex = 'M';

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
                arguments: JSON.stringify(args),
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

(O resto da função `buildMockOpenAI` permanece igual.)

- [ ] **Step 4.4: Rodar os testes existentes para garantir não-regressão**

```bash
bun --cwd apps/chat test
```

Esperado: testes que existem continuam passando. O teste antigo `integration/chat.test.ts > UI tool returns ui_resource_uri and mcp_url` continua válido (não dependia de `arguments: '{}'`).

- [ ] **Step 4.5: Commit**

```bash
git add apps/chat/src/chat/orchestrator.ts
git commit -m "feat(chat): teach LLM to extract prefill args; add prefill type field

System prompt asks the LLM to fill arguments with values it can
identify from the prompt; omitting fields is allowed. Adds the
optional prefill field on ChatAssistantMessage (not populated yet).
The mock LLM is updated to extract creatinine/age/sex from user text
so integration/E2E tests can exercise the new flow."
```

---

## Task 5: Orquestrador aplica sanitizer e emite audit

**Files:**
- Modify: `apps/chat/src/chat/orchestrator.ts`

- [ ] **Step 5.1: Importar o sanitizer e calcular o prefill no branch UI-tool**

No topo do arquivo, adicionar:

```ts
import { sanitizePrefill } from './prefill-sanitizers.js';
```

Localizar o branch `if (m?.uiResourceUri) { ... }` dentro do `while (loops < ...)`. Substituir:

```ts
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
```

por:

```ts
if (m?.uiResourceUri) {
  const raw = parseToolArgs(call.function.arguments);
  let prefill: Record<string, unknown> | undefined;
  if (Object.keys(raw).length > 0) {
    try {
      const sanitized = sanitizePrefill(call.function.name, raw);
      if (sanitized && Object.keys(sanitized).length > 0) {
        prefill = sanitized;
        const droppedFields = Object.keys(raw).filter(
          (k) => !(k in sanitized),
        );
        await deps.audit.write({
          kind: 'prefill_applied',
          tool: call.function.name,
          raw,
          sanitized,
          dropped_fields: droppedFields,
        });
      }
    } catch (err) {
      await deps.audit.write({
        kind: 'prefill_sanitize_failed',
        tool: call.function.name,
        raw,
        error: err instanceof Error ? err.message : String(err),
      });
      prefill = undefined;
    }
  }

  assistant = {
    role: 'assistant',
    content:
      (message.content ?? '').trim() || 'Abrindo formulário…',
    ui_resource_uri: m.uiResourceUri,
    mcp_url: m.mcpUrl,
    tool_use_id: call.id,
    tool_name: call.function.name,
    ...(prefill && { prefill }),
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
```

- [ ] **Step 5.2: Estender `apps/chat/tests/integration/chat.test.ts` com cenários de prefill**

Acrescentar **depois** do bloco `describe(...)` existente (no fim do arquivo):

```ts
describe('chat orchestrator prefill (integration with mcp-forms)', () => {
  test('LLM extrai args completos → prefill no assistant_message', async () => {
    const audit = createAuditLogger({ filePath: '/tmp/chat-test-prefill.ndjson' });
    const handle = createChatHandler({ aggregator, audit });

    const r = await handle({
      messages: [
        {
          role: 'user',
          content:
            'calcule CKD-EPI dessa paciente, mulher, 58 anos, creatinina 1.4 mg/dL',
        },
      ],
    });

    expect(r.assistant_message.ui_resource_uri).toBe('ui://forms/ckd-epi/v1');
    expect(r.assistant_message.prefill).toEqual({
      creatinine: 1.4,
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'F',
    });
  });

  test('LLM extrai parcial (idade/sexo) → prefill parcial', async () => {
    const audit = createAuditLogger({ filePath: '/tmp/chat-test-prefill-partial.ndjson' });
    const handle = createChatHandler({ aggregator, audit });

    const r = await handle({
      messages: [
        {
          role: 'user',
          content: 'calcule CKD-EPI para mulher de 58 anos',
        },
      ],
    });

    expect(r.assistant_message.prefill).toEqual({ age: 58, sex: 'F' });
  });

  test('LLM extrai creatinine fora de faixa → campo descartado', async () => {
    const audit = createAuditLogger({ filePath: '/tmp/chat-test-prefill-dropped.ndjson' });
    const handle = createChatHandler({ aggregator, audit });

    const r = await handle({
      messages: [
        {
          role: 'user',
          content:
            'calcule CKD-EPI: mulher, 58 anos, creatinina 99 mg/dL',
        },
      ],
    });

    expect(r.assistant_message.prefill).toEqual({
      creatinine_unit: 'mg/dL',
      age: 58,
      sex: 'F',
    });
    expect(r.assistant_message.prefill).not.toHaveProperty('creatinine');
  });

  test('LLM não extrai nada → sem prefill (regressão)', async () => {
    const audit = createAuditLogger({ filePath: '/tmp/chat-test-prefill-none.ndjson' });
    const handle = createChatHandler({ aggregator, audit });

    const r = await handle({
      messages: [{ role: 'user', content: 'calcular CKD-EPI' }],
    });

    expect(r.assistant_message.ui_resource_uri).toBe('ui://forms/ckd-epi/v1');
    expect(r.assistant_message.prefill).toBeUndefined();
  });
});
```

- [ ] **Step 5.3: Rodar a integração**

```bash
bun --cwd apps/chat test tests/integration/chat.test.ts
```

Esperado: tudo passa, inclusive os 4 novos.

- [ ] **Step 5.4: Rodar todos os testes do chat**

```bash
bun --cwd apps/chat test
```

Esperado: tudo verde.

- [ ] **Step 5.5: Commit**

```bash
git add apps/chat/src/chat/orchestrator.ts apps/chat/tests/integration/chat.test.ts
git commit -m "feat(chat): apply prefill sanitizer in UI-tool branch + audit

Orchestrator now parses LLM tool-call arguments, runs the registered
sanitizer for that tool, and attaches the result as
assistant_message.prefill when non-empty. Audits prefill_applied
with raw/sanitized/dropped_fields; emits prefill_sanitize_failed if
the sanitizer throws. Behavior preserved when LLM returns {}: no
prefill field, no prefill_applied audit."
```

---

## Task 6: Propagar `prefill` no web (types, api, reducer)

**Files:**
- Modify: `apps/web/src/chat/types.ts`
- Modify: `apps/web/src/chat/api.ts`
- Test: `apps/web/tests/unit/reducer.test.ts`

- [ ] **Step 6.1: Estender `AssistantMessage` com `prefill`**

Em `apps/web/src/chat/types.ts`:

```ts
export interface AssistantMessage {
  id: string;
  role: 'assistant';
  content: string;
  ui_resource_uri?: string;
  mcp_url?: string;
  tool_use_id?: string;
  tool_name?: string;
  /** Resultado do form, quando recebido. */
  tool_result?: CkdEpiResult;
  /** Valores pré-preenchidos extraídos pelo orquestrador. */
  prefill?: Record<string, unknown>;
}
```

- [ ] **Step 6.2: Estender `ChatApiResponse` em `apps/web/src/chat/api.ts`**

```ts
export interface ChatApiResponse {
  assistant_message: {
    role: 'assistant';
    content: string;
    ui_resource_uri?: string;
    mcp_url?: string;
    tool_use_id?: string;
    tool_name?: string;
    prefill?: Record<string, unknown>;
  };
}
```

(O caller em `App.tsx`/hook que mapeia `assistant_message` para o reducer deve passar `prefill` adiante. Encontrar onde isso acontece e propagar.)

- [ ] **Step 6.3: Propagar `prefill` no caller**

Localizar o arquivo que chama `sendChat()` e dispara `{ type: 'request/success', assistant: { ... } }`:

```bash
grep -rn "request/success\|sendChat" apps/web/src --include="*.ts" --include="*.tsx"
```

Esperado: provavelmente `apps/web/src/App.tsx` (ou um hook chamado por ele). Onde o objeto `assistant` for construído a partir de `response.assistant_message`, copiar também o campo `prefill`. Exemplo da forma final:

```ts
dispatch({
  type: 'request/success',
  assistant: {
    id: crypto.randomUUID(),
    role: 'assistant',
    content: response.assistant_message.content,
    ui_resource_uri: response.assistant_message.ui_resource_uri,
    mcp_url: response.assistant_message.mcp_url,
    tool_use_id: response.assistant_message.tool_use_id,
    tool_name: response.assistant_message.tool_name,
    prefill: response.assistant_message.prefill,
  },
});
```

(Manter os campos exatos que o caller já mapeia hoje — só **adicionar** `prefill`.)

- [ ] **Step 6.4: Adicionar teste de reducer preservando `prefill`**

Em `apps/web/tests/unit/reducer.test.ts`, adicionar:

```ts
test('request/success preserva prefill da assistant message', () => {
  const s = chatReducer(
    { ...initialChatState, isWaiting: true },
    {
      type: 'request/success',
      assistant: {
        id: 'a1',
        role: 'assistant',
        content: 'Abrindo formulário…',
        ui_resource_uri: 'ui://forms/ckd-epi/v1',
        tool_use_id: 'tu_1',
        tool_name: 'forms__calculate_ckd_epi',
        prefill: { age: 58, sex: 'F' },
      },
    },
  );
  const msg = s.messages[0] as Extract<typeof s.messages[number], { role: 'assistant' }>;
  expect(msg.prefill).toEqual({ age: 58, sex: 'F' });
});
```

- [ ] **Step 6.5: Rodar testes do web**

```bash
bun --cwd apps/web test
```

Esperado: tudo passa.

- [ ] **Step 6.6: Commit**

```bash
git add apps/web/src/chat/types.ts apps/web/src/chat/api.ts apps/web/src/App.tsx apps/web/tests/unit/reducer.test.ts
git commit -m "feat(web): plumb prefill through chat types, api response, and reducer"
```

---

## Task 7: `ToolUiBlock` aceita `prefill` e compõe `iframeRenderData`

**Files:**
- Modify: `apps/web/src/components/ToolUiBlock.tsx`

- [ ] **Step 7.1: Adicionar `prefill` à `Props` e à composição de `iframeRenderData`**

Em `apps/web/src/components/ToolUiBlock.tsx`, atualizar `Props`:

```ts
interface Props {
  toolName: string;
  toolUseId: string;
  resourceUri: string;
  mcpUrl: string;
  existingResult?: CkdEpiResult;
  prefill?: Record<string, unknown>;
  onResult(result: CkdEpiResult): void;
}
```

Atualizar a desestruturação e o `iframeRenderData` final (procurar `iframeRenderData: existingResult`):

```tsx
export function ToolUiBlock({
  toolUseId,
  resourceUri,
  mcpUrl,
  existingResult,
  prefill,
  onResult,
}: Props) {
  // ...mesmo corpo...

  const renderData: Record<string, unknown> | undefined = existingResult
    ? { structuredContent: existingResult }
    : prefill
      ? { prefill }
      : undefined;

  return (
    <div
      data-testid="ui-block"
      data-tool-use-id={toolUseId}
      data-resource-uri={resourceUri}
    >
      <UIResourceRenderer
        resource={resource}
        htmlProps={{
          proxy: proxyUrl,
          style: { width: '100%', height: '520px', border: 'none' },
          iframeRenderData: renderData,
          sandboxPermissions: 'allow-forms',
        }}
      />
    </div>
  );
}
```

Regra: **`existingResult` ganha** sobre `prefill`. Quando o usuário reabre uma mensagem com resultado já calculado, não regredimos para "form em branco com prefill".

- [ ] **Step 7.2: Typecheck**

```bash
bun --cwd apps/web run typecheck
```

Esperado: sem erros.

- [ ] **Step 7.3: Commit**

```bash
git add apps/web/src/components/ToolUiBlock.tsx
git commit -m "feat(web): forward prefill to iframeRenderData in ToolUiBlock

existingResult wins over prefill so reopening a finished form
doesn't regress."
```

---

## Task 8: `ChatMessage` passa `prefill` ao `ToolUiBlock`

**Files:**
- Modify: `apps/web/src/components/ChatMessage.tsx`

- [ ] **Step 8.1: Encaminhar `prefill`**

No JSX que renderiza `<ToolUiBlock>`:

```tsx
{message.ui_resource_uri && message.tool_use_id && message.tool_name && (
  <ToolUiBlock
    toolName={message.tool_name}
    toolUseId={message.tool_use_id}
    resourceUri={message.ui_resource_uri}
    mcpUrl={message.mcp_url ?? env.mcpUrl}
    existingResult={message.tool_result}
    prefill={message.prefill}
    onResult={(r) => onToolResult(message.tool_use_id!, r)}
  />
)}
```

- [ ] **Step 8.2: Typecheck**

```bash
bun --cwd apps/web run typecheck
```

Esperado: sem erros.

- [ ] **Step 8.3: Commit**

```bash
git add apps/web/src/components/ChatMessage.tsx
git commit -m "feat(web): pass message.prefill to ToolUiBlock"
```

---

## Task 9: Form lê `renderData` e passa como `initial`

**Files:**
- Modify: `packages/forms/ckd-epi/src/App.tsx`

- [ ] **Step 9.1: Adicionar listener de `ui-lifecycle-iframe-render-data` e usar `prefill`**

O host (`@mcp-ui/client`) entrega o `iframeRenderData` para o iframe via `postMessage` com `type: 'ui-lifecycle-iframe-render-data'` e payload `{ renderData }`. O form atualmente não escuta isso.

Em `packages/forms/ckd-epi/src/App.tsx`, ajustar imports e adicionar estado/efeito:

```tsx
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
  const [prefill, setPrefill] = useState<Partial<CkdEpiInputs> | undefined>();

  // Listen for renderData from the host (mcp-ui client).
  useEffect(() => {
    function handler(e: MessageEvent) {
      const data = e.data as
        | { type?: string; payload?: { renderData?: Record<string, unknown> } }
        | null;
      if (data?.type === 'ui-lifecycle-iframe-render-data') {
        const renderData = data.payload?.renderData ?? {};
        // existingResult wins on the host; here we just consume prefill if present.
        if (
          'prefill' in renderData &&
          renderData.prefill &&
          typeof renderData.prefill === 'object'
        ) {
          setPrefill(renderData.prefill as Partial<CkdEpiInputs>);
        }
      }
    }
    window.addEventListener('message', handler);
    // Ask the host explicitly in case the host already finished its initial post.
    window.parent.postMessage(
      { type: 'ui-request-render-data', messageId: 'req-prefill-1' },
      '*',
    );
    return () => window.removeEventListener('message', handler);
  }, []);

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
          initial={prefill}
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

Observações:
- A diff real é pequena: 1 `useState`, 1 `useEffect`, 1 `initial={prefill}` no `<CkdEpiForm>`. O bloco completo aqui é para evitar ambiguidade ao editar.
- O `CkdEpiForm` já consome `initial?: Partial<CkdEpiInputs>` corretamente (line 14 do componente). Sem mudança nele.

- [ ] **Step 9.2: Typecheck do form**

```bash
bun --cwd packages/forms/ckd-epi run typecheck
```

Esperado: sem erros.

- [ ] **Step 9.3: Rebuild do form para que `apps/mcp-forms/resources/ckd-epi.html` reflita a mudança**

```bash
bun run --cwd . build:forms
```

(Comando declarado em `scripts/build-forms.ts` — gera o HTML standalone que o resource MCP serve.)

Esperado: rebuild ok, bundle size ainda ≤ ~200 KB gz.

- [ ] **Step 9.4: Commit**

```bash
git add packages/forms/ckd-epi/src/App.tsx apps/mcp-forms/resources/ckd-epi.html
git commit -m "feat(form-ckd-epi): consume prefill from iframeRenderData

Listens for ui-lifecycle-iframe-render-data postMessages from the
mcp-ui host and uses renderData.prefill as the CkdEpiForm initial
values. Sends ui-request-render-data on mount in case the host's
initial post already fired before this listener attached."
```

---

## Task 10: E2E — 4 cenários de prefill

**Files:**
- Create: `apps/web/tests/e2e/prefill.spec.ts`

- [ ] **Step 10.1: Inspecionar os helpers e2e existentes**

```bash
cat apps/web/tests/e2e/helpers.ts
cat apps/web/tests/e2e/roundtrip.spec.ts | head -60
```

Identificar como o spec atual: (a) sobe os serviços, (b) envia mensagem no chat, (c) acessa o iframe do form e seus inputs. Reaproveitar exatamente esses padrões.

- [ ] **Step 10.2: Escrever o novo spec**

Criar `apps/web/tests/e2e/prefill.spec.ts` seguindo o mesmo padrão de `roundtrip.spec.ts`:

```ts
import { test, expect } from '@playwright/test';
import { gotoChat, sendMessage, formFrame } from './helpers.js';
// Ajustar imports conforme o que existe em helpers.ts (a Task 10.1 confirma os nomes).

test.describe('prefill', () => {
  test('prompt completo → form abre 100% preenchido e submete', async ({ page }) => {
    await gotoChat(page);
    await sendMessage(
      page,
      'calcule CKD-EPI dessa paciente, mulher, 58 anos, creatinina 1.4 mg/dL',
    );
    const frame = await formFrame(page);
    await expect(frame.locator('#creatinine')).toHaveValue('1.4');
    await expect(frame.locator('#unit')).toHaveValue('mg/dL');
    await expect(frame.locator('#age')).toHaveValue('58');
    await expect(frame.locator('#sex')).toHaveValue('F');
    await frame.getByRole('button', { name: /calcular/i }).click();
    await expect(page.getByTestId('msg-assistant').last()).toContainText(/TFG/);
  });

  test('prompt parcial (idade/sexo) → creatinina vazia, idade/sexo preenchidos', async ({ page }) => {
    await gotoChat(page);
    await sendMessage(page, 'calcule CKD-EPI para mulher de 58 anos');
    const frame = await formFrame(page);
    await expect(frame.locator('#creatinine')).toHaveValue('');
    await expect(frame.locator('#age')).toHaveValue('58');
    await expect(frame.locator('#sex')).toHaveValue('F');
    // unit fica no default do useState mesmo sem prefill
    await expect(frame.locator('#unit')).toHaveValue('mg/dL');
  });

  test('prompt sem dados → form em branco (regressão)', async ({ page }) => {
    await gotoChat(page);
    await sendMessage(page, 'calcule CKD-EPI');
    const frame = await formFrame(page);
    await expect(frame.locator('#creatinine')).toHaveValue('');
    await expect(frame.locator('#age')).toHaveValue('');
    await expect(frame.locator('#sex')).toHaveValue('');
  });

  test('valor inválido extraído → campo descartado, demais preenchidos', async ({ page }) => {
    await gotoChat(page);
    await sendMessage(
      page,
      'calcule CKD-EPI: mulher, 58 anos, creatinina 99 mg/dL',
    );
    const frame = await formFrame(page);
    await expect(frame.locator('#creatinine')).toHaveValue('');
    await expect(frame.locator('#age')).toHaveValue('58');
    await expect(frame.locator('#sex')).toHaveValue('F');
  });
});
```

Se `helpers.ts` não tiver `formFrame`/`sendMessage`/`gotoChat`, inline a lógica equivalente ao que `roundtrip.spec.ts` faz hoje (Task 10.1 mostrou o padrão exato). NÃO duplicar helpers já existentes em outro nome.

- [ ] **Step 10.3: Rodar o spec novo**

```bash
bun --cwd apps/web run test:e2e -- prefill.spec.ts
```

(Ou o equivalente da playwright config do repo: ver `apps/web/playwright.config.ts`.)

Esperado: 4 cenários verdes. Se o servidor de chat não estiver rodando com `MOCK_LLM=1`, ajustar o `webServer` da config (provavelmente já está nesse modo no e2e).

- [ ] **Step 10.4: Commit**

```bash
git add apps/web/tests/e2e/prefill.spec.ts
git commit -m "test(web): e2e for form prefill — full, partial, blank, invalid-dropped"
```

---

## Task 11: Verificação final

- [ ] **Step 11.1: Suíte de testes do monorepo**

```bash
bun --filter '*' test
```

Esperado: tudo verde — incluindo `packages/shared`, `apps/chat`, `apps/web`, `packages/forms/ckd-epi`, `packages/mcp-runtime`.

- [ ] **Step 11.2: Rebuild de forms (idempotente, confere bundle)**

```bash
bun run build:forms
```

Esperado: bundle gerado, sem erro.

- [ ] **Step 11.3: E2E completo do web**

```bash
bun --cwd apps/web run test:e2e
```

Esperado: roundtrip antigo + prefill novo + consultations (se existir) — todos verdes.

- [ ] **Step 11.4: Inspeção manual do audit**

```bash
ls -lah apps/mcp-forms/audit-logs/forms.ndjson 2>/dev/null
ls -lah apps/chat/audit-logs/*.ndjson 2>/dev/null
```

Verificar que os e2e produziram pelo menos uma linha `"kind":"prefill_applied"` no NDJSON do chat (path exato depende do `AUDIT_LOG_PATH` configurado para o test runner).

- [ ] **Step 11.5: Sanity check — comportamento antigo preservado**

Re-rodar o teste de regressão isoladamente:

```bash
bun --cwd apps/chat test -t 'sem prefill'
```

Esperado: passa (mensagem sem dados extraíveis ainda abre form em branco).

---

## Notas de implementação

- **Não alterar `apps/mcp-forms/src/mcp/tools/ckd-epi.ts`.** O `inputSchema` continua estrito — clientes diretos via `tools/call` (form-submit, scripts) ainda devem mandar todos os campos. O orquestrador aceita qualquer subconjunto via prefill **antes** de chamar o tool real.
- **Não alterar `validateCkdEpiInputs`.** Ele permanece sendo o guardião do `tools/call` do MCP server. Apenas adicionamos o complementar `validateCkdEpiInputsPartial`.
- **Não adicionar marcação visual** dos campos prefilled (decidido no brainstorming: "apenas valor no campo, sem marcação extra").
- **Não generalizar o registry para Zod** automático — esperar o 2º form antes de abstrair.
