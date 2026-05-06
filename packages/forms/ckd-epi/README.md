# @mcp-forms/form-ckd-epi

Form React do CKD-EPI 2021 race-free, empacotado como HTML autocontido para servir como resource MCP `ui://forms/ckd-epi/v1`.

## Dev

```
bun run dev          # abre mock-host iframe + form, hot reload
bun run test         # unit
bun run test:e2e     # Playwright contra mock-host
```

## Build

```
bun run build:forms  # (do root) → apps/server/resources/ckd-epi.html
```

Budget: ≤ 200 KB gzipped por form. Quebra se exceder.

## Como adicionar uma nova calculadora

1. Copiar este pacote para `packages/forms/<nome>/`.
2. Trocar imports de `ckd-epi-calculate` pela nova lógica.
3. Atualizar `scripts/build-forms.ts` adicionando entrada em `FORMS`.
4. No backend, registrar a tool e o resource correspondentes em `apps/server/src/mcp/`.

## Depuração

- Mock-host com console aberto mostra trace dos `postMessage` em ambos sentidos.
- Se conectar falhar, ver `[data-testid=connection-error]` no iframe.
