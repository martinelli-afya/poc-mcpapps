# Design — Pré-preenchimento de formulários MCP a partir do prompt

**Data:** 2026-05-12
**Status:** Spec aprovada, aguardando plano de implementação
**Escopo:** `apps/chat`, `apps/web`, `packages/forms/ckd-epi`, `packages/shared`

## Problema

Hoje, quando o LLM detecta que precisa abrir um formulário (ex.: CKD-EPI), o orquestrador instrui o modelo a chamar a tool com `{}` e o form sempre abre em branco. Mesmo quando o usuário escreve "calcule a TFG dessa paciente de 58 anos, mulher, com creatinina 1.4 mg/dL", os campos do form não aproveitam essas informações — o usuário precisa redigitar tudo.

## Objetivo

Permitir que formulários renderizados via UI tool venham pré-preenchidos com valores extraídos do prompt do usuário, mantendo o servidor MCP como fonte de verdade para validação clínica.

## Decisões fixadas (do brainstorming)

1. **Extração via LLM (function-calling).** O modelo preenche os `arguments` da tool a partir da inputSchema/descriptions existentes. Nenhum extrator determinístico paralelo.
2. **Mecânica genérica.** Qualquer tool com `_meta.ui.resourceUri` pode receber prefill via o mesmo trilho.
3. **Validação campo a campo.** Valores fora de faixa/tipo são descartados individualmente; os válidos seguem para o form.
4. **Sem marcação visual extra.** Os campos pré-preenchidos aparecem como se o usuário tivesse digitado.

## Arquitetura

```
User prompt ──► Chat orchestrator ──► LLM (Databricks)
                      │                       │
                      │                  tool_call com args parciais
                      ▼                       ▼
            ┌─────────────────────────────────────┐
            │ Orquestrador (apps/chat)            │
            │  1. detecta UI tool                 │
            │  2. valida args (partial, por campo)│  ← novo
            │  3. audita prefill_applied          │  ← novo
            │  4. devolve ui_resource_uri+prefill │  ← campo novo
            └─────────────────┬───────────────────┘
                              │ ChatAssistantMessage.prefill
                              ▼
            ┌─────────────────────────────────────┐
            │ Web ToolUiBlock                     │
            │  passa prefill via iframeRenderData │  ← canal já existe
            └─────────────────┬───────────────────┘
                              │ postMessage
                              ▼
            ┌─────────────────────────────────────┐
            │ Form React (packages/forms/...)     │
            │  lê iframeRenderData.prefill        │  ← novo
            │  → passa para CkdEpiForm initial    │  ← prop já existe
            └─────────────────────────────────────┘
```

Princípio chave: o servidor (orquestrador) é a fonte de verdade da validação. O form trata `prefill` como input "já confiável" mas ainda valida no submit. O MCP `tools/call` continua exigindo todos os campos via `validateCkdEpiInputs` rígido — clientes maliciosos não conseguem burlar via prefill.

## Componentes alterados

### `packages/shared` — novo sanitizer parcial

Adicionar `validateCkdEpiInputsPartial(input: Partial<CkdEpiInputs>): Partial<CkdEpiInputs>`:

- Itera campo a campo. Para cada campo presente, aplica a mesma regra de faixa/enum que `validateCkdEpiInputs` usa.
- Devolve apenas os campos válidos. Não retorna `errors[]` — saneamento, não validação rígida.
- Chaves desconhecidas (LLM inventou `weight`) são ignoradas silenciosamente.

Regras de faixa (idênticas às de `validateCkdEpiInputs`):
- `creatinine`: número em 0.1–15 (após conversão de unidade, se aplicável).
- `creatinine_unit`: `'mg/dL'` | `'umol/L'`.
- `age`: inteiro em 18–110.
- `sex`: `'M'` | `'F'`.

### `apps/chat/src/chat/prefill-sanitizers.ts` — registry novo

```ts
type Sanitizer = (raw: Record<string, unknown>) => Record<string, unknown>;
export const sanitizers = new Map<string, Sanitizer>([
  ['forms__calculate_ckd_epi', validateCkdEpiInputsPartial as Sanitizer],
]);
```

Tools sem entrada → orquestrador devolve `prefill` como `undefined`. Fallback seguro: form abre em branco.

### `apps/chat/src/chat/orchestrator.ts`

- `ChatAssistantMessage` ganha campo opcional `prefill?: Record<string, unknown>`.
- System prompt: trocar "Chamar a tool com argumentos vazios ({}) é o comportamento correto" por instrução que peça extração com cautela. Texto sugerido:

  > "Quando invocar uma tool de formulário, extraia do prompt do usuário todos os valores que conseguir identificar com confiança e passe-os como arguments. Omita campos sobre os quais você tem dúvida — o formulário aceita pré-preenchimento parcial e o usuário pode complementar."

- No ramo `if (m?.uiResourceUri)`:
  - `raw = parseToolArgs(call.function.arguments)` (helper já existe).
  - `sanitizer = sanitizers.get(call.function.name)`.
  - Se há sanitizer e `raw` não está vazio:
    - `try { sanitized = sanitizer(raw); } catch (err) { audit.write({ kind:'prefill_sanitize_failed', ... }); sanitized = undefined; }`
    - Se `sanitized` é não-vazio: anexar a `assistant.prefill` e emitir `audit.write({ kind:'prefill_applied', tool, raw, sanitized, dropped_fields })`.
- Demais ramos (server-side tool, sem tool, loop limit) inalterados.

### `apps/web` — propagação até o ToolUiBlock

- `chat/types.ts`: `ChatAssistantMessage` aceita `prefill?: Record<string, unknown>`.
- `chat/reducer.ts`: preserva `prefill` ao adicionar a mensagem.
- `components/ToolUiBlock.tsx`: nova prop `prefill?: Record<string, unknown>`. Composição de `iframeRenderData`:
  - `existingResult` presente → `{ structuredContent: existingResult }` (comportamento atual; resultado ganha).
  - sem `existingResult`, `prefill` presente → `{ prefill }`.
  - nenhum dos dois → `undefined`.
- `components/ChatMessage.tsx` (ou caller equivalente): passa `prefill` para `ToolUiBlock`.

### `packages/forms/ckd-epi`

- `src/types.ts`: tipo `CkdEpiPrefill = Partial<CkdEpiInputs>`.
- `src/App.tsx`:
  - Ler `prefill` do `iframeRenderData` via o canal que o `@mcp-ui/client` expõe ao iframe (mesmo canal já planejado para `existingResult`; verificar API exata na fase de implementação — provavelmente um global injetado pelo proxy ou via `connectMcpApp`).
  - Guardar em estado e passar como `initial={prefill}` para `<CkdEpiForm>` no ramo `kind === 'ready' | 'submitting'`.
- `src/components/CkdEpiForm.tsx`: nenhuma alteração (a prop `initial?: Partial<CkdEpiInputs>` já existe e já é usada).

### Inalterado

- `apps/mcp-forms/src/mcp/tools/ckd-epi.ts` — `inputSchema` continua estrito. O LLM segue a inputSchema sobre _que campos_ existem, mas o orquestrador aceita qualquer subconjunto.
- `apps/mcp-forms/src/mcp/resources/ckd-epi-form.ts` — recurso HTML inalterado.
- `validateCkdEpiInputs` — continua rígido, é o guardião do `tools/call`.

## Data flow

### Cenário-feliz

Prompt: "calcule a TFG dessa paciente, 58 anos, mulher, creatinina 1.4 mg/dL"

1. Web envia messages para `/api/chat`.
2. Orquestrador chama LLM com system prompt novo e `apiTools` do aggregator.
3. LLM retorna `tool_calls: [{ name:'forms__calculate_ckd_epi', arguments:'{"creatinine":1.4,"creatinine_unit":"mg/dL","age":58,"sex":"F"}' }]`.
4. Orquestrador: detecta UI tool, parseia args, aplica `validateCkdEpiInputsPartial` → todos válidos.
5. Emite audit `prefill_applied`. Retorna `assistant_message` com `prefill: {creatinine:1.4, creatinine_unit:'mg/dL', age:58, sex:'F'}` além do `ui_resource_uri`/`tool_use_id`.
6. Web reducer preserva a mensagem. `ToolUiBlock` recebe `prefill`, monta `iframeRenderData: { prefill }`.
7. Iframe carrega; `App.tsx` lê `prefill` e passa para `CkdEpiForm` via `initial`. Inputs aparecem preenchidos.
8. Usuário confere, clica Calcular. Submit segue o fluxo atual: `app.callServerTool` → bridge no `ToolUiBlock` → MCP `tools/call` → `validateCkdEpiInputs` rígido → resultado.

### Cenário misto

Prompt: "calcule a TFG dessa paciente de 58 anos, mulher" (sem creatinina)

- LLM manda `{"age":58,"sex":"F"}`.
- Sanitizer aceita ambos. Form abre com idade=58, sexo=F. Creatinina em branco. Unidade fica no default `'mg/dL'` do `useState` (já existe).
- Usuário só digita creatinina e submete.

### Cenário "valor fora de faixa"

Prompt: "creatinina 50 mg/dL, 58 anos, mulher"

- LLM repassa `{"creatinine":50, "creatinine_unit":"mg/dL", "age":58, "sex":"F"}`.
- Sanitizer descarta `creatinine` (faixa 0.1–15). `sanitized = {creatinine_unit:'mg/dL', age:58, sex:'F'}`. `dropped_fields = ['creatinine']`.
- Audit registra `raw` (com 50) e `sanitized` (sem creatinina).
- Form abre com creatinina **em branco**, idade/sexo prefilled. Usuário corrige.

### Cenário "LLM alucina"

Prompt: "calcule a TFG de paciente jovem"

- LLM pode inventar valores plausíveis (ex.: `{"creatinine":1.0, "age":25, "sex":"M"}`). Esses passam pelo sanitizer (estão em faixa).
- **Risco inerente à decisão de confiar no LLM.** Mitigações:
  - System prompt instrui "omita campos sobre os quais você tem dúvida".
  - Audit `prefill_applied` permite revisão offline da qualidade da extração.
  - Validação rígida no submit continua sendo a porta de entrada do cálculo.

### Cenário "sem args / sem sanitizer"

- `raw = {}` → `prefill` ausente.
- Tool sem entrada no registry → `prefill` ausente.
- `iframeRenderData` indefinido → form abre em branco (comportamento atual preservado).

## Tratamento de erros

- **JSON inválido nos args** — `parseToolArgs` já retorna `{}`. Sem prefill, sem 500.
- **Sanitizer lança** — orquestrador captura, registra `prefill_sanitize_failed`, segue sem prefill. Fluxo de UI não pode quebrar por bug de extração.
- **Conflito com `existingResult`** — regra explícita: `existingResult` ganha sobre `prefill`. Garante que reabrir uma mensagem com resultado não regride para "form prefilled".

## Segurança e privacidade

- O valor que vai para o cálculo é sempre o do **submit**, não o do `prefill`. O servidor MCP não confia no prefill.
- `inputSchema` da tool MCP **não muda** — chamadas diretas via `tools/call` continuam exigindo todos os campos.
- Faixas de plausibilidade em `validateCkdEpiInputsPartial` são idênticas às de `validateCkdEpiInputs`. Não há regra mais frouxa "porque é prefill".
- O audit `prefill_applied` registra `raw` e `sanitized`. Esses já apareceriam no `tool_call` do submit, então não há expansão de superfície de dados sensíveis. Mantém granularidade adequada para audit clínico.

### Schema de audit novo

```json
{
  "kind": "prefill_applied",
  "ts": "2026-05-12T14:23:00.000Z",
  "tool": "forms__calculate_ckd_epi",
  "raw": { "creatinine": 50, "creatinine_unit": "mg/dL", "age": 58, "sex": "F" },
  "sanitized": { "creatinine_unit": "mg/dL", "age": 58, "sex": "F" },
  "dropped_fields": ["creatinine"]
}
```

`dropped_fields` calculado a partir do diff `keys(raw) \ keys(sanitized)`.

E `prefill_sanitize_failed` quando o sanitizer lança:

```json
{
  "kind": "prefill_sanitize_failed",
  "ts": "...",
  "tool": "forms__calculate_ckd_epi",
  "raw": { ... },
  "error": "..."
}
```

## Estratégia de testes

### Unit

**`packages/shared`** — `validateCkdEpiInputsPartial`:
- Todos os campos válidos → retorna idêntico ao input.
- Creatinina fora de faixa → retorna sem creatinina, mantém resto.
- Sexo `'X'` → retorna sem sexo.
- Idade `5` (< 18) → retorna sem idade.
- Input vazio → `{}`.
- Chaves extras (`weight: 70`) → ignoradas.

**`apps/chat/src/chat`** — `orchestrator.test`:
- LLM com args completos → `assistant_message.prefill` saneados; audit `prefill_applied` emitido.
- LLM com 1 campo inválido → `prefill` sem aquele campo; `dropped_fields` contém ele.
- LLM com `arguments:''` → `prefill` ausente; nenhum `prefill_applied`.
- Tool sem sanitizer registrado → `prefill` ausente.
- Sanitizer lança → captura, audit `prefill_sanitize_failed`, segue sem prefill.

**`prefill-sanitizers.test`** — registry mapeia `forms__calculate_ckd_epi`.

**`apps/web`**:
- `ToolUiBlock`: `prefill` + sem `existingResult` → `iframeRenderData = { prefill }`. `existingResult` + `prefill` → `iframeRenderData = { structuredContent: existingResult }`.
- `reducer.test`: assistant message com `prefill` é preservada no estado.

**`packages/forms/ckd-epi`**:
- App mounta com `iframeRenderData.prefill` → `CkdEpiForm` recebe `initial` correto → inputs aparecem com os valores.
- App sem prefill → inputs em branco (regressão).

### Integration

**`apps/chat`** — estender `buildMockOpenAI`:
- Branch nova: quando user message contém `creatinina X mg/dL` + idade + sexo, retorna `tool_calls` com args preenchidos. Integration test verifica que `assistant_message.prefill` chega ao consumidor.
- Caso "consultas" (não-UI tool) — garantir que **não** dispara prefill.

### E2E

**`apps/web/tests/e2e/prefill.spec.ts`** (novo):
- "calcule TFG, mulher 58, creatinina 1.4 mg/dL" → form abre com 4 inputs preenchidos → submit → resultado.
- "calcule TFG, mulher 58" → form abre com idade/sexo prefilled, creatinina vazia, unit default.
- "calcule TFG" sem dados → form em branco (regressão).
- "calcule TFG, creatinina 99, mulher 58" → form abre com creatinina **em branco** (descartada), idade/sexo prefilled.

### Critérios de done

- `bun --filter '*' test` verde.
- `bun --cwd apps/web run test:e2e` verde, incluindo novos cenários.
- Audit `prefill_applied` observável no NDJSON após e2e.
- Comportamento atual (form em branco quando LLM não extrai) preservado, coberto por test explícito.

## Fora de escopo

- Generalizar o registry de sanitizers em factory automática a partir do `inputSchema` (Zod) — vale apenas a partir do 2º form que se beneficiar.
- UI de "veja o que o sistema entendeu" antes de abrir o form.
- Confiança/score do LLM por campo.
- Extração determinística paralela (regex/heurística) como fallback.
