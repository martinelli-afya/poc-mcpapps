# Como adicionar uma nova calculadora

Tempo-alvo: 10–15 minutos (após este molde).

Como exemplo, vamos imaginar a adição de **Cockcroft-Gault** (`cockcroft_gault`).

## 1. Domain — lógica pura (5 min)

`apps/server/src/domain/cockcroft-gault-calculate.ts`:

```typescript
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
```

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

```bash
cp -r packages/forms/ckd-epi packages/forms/cockcroft-gault
```

Editar:
- `package.json` → name `@mcp-forms/form-cockcroft-gault`
- `src/components/CkdEpiForm.tsx` → renomear, ajustar campos (peso novo)
- `src/lib/mcp-app.ts` → trocar tool name em `callServerTool`
- `tests/e2e/form.spec.ts` → ajustar casos clínicos

Adicionar entry em `scripts/build-forms.ts`:

```typescript
{
  name: 'cockcroft-gault',
  pkgPath: join(ROOT, 'packages/forms/cockcroft-gault'),
  output: 'index.html',
  destination: join(ROOT, 'apps/server/resources/cockcroft-gault.html'),
}
```

## 5. Web app — nada a fazer

O `ToolUiBlock` é genérico. Qualquer tool com `_meta.ui.resourceUri` é renderizada automaticamente — o orchestrator detecta a URI e devolve ao web app, que o ToolUiBlock pega via `client.readResource(uri)` e renderiza via `UIResourceRenderer`.

## 6. Validação

```bash
bun --filter '*' test
bun run build:forms
bun --cwd apps/web run test:e2e
```

Adicionar casos clínicos no roundtrip e2e (`apps/web/tests/e2e/helpers.ts`).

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
