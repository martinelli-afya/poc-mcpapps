# Resultados — Critérios de sucesso (POC MCP Apps CKD-EPI)

**Data:** 2026-05-06
**Branch:** main (último commit: 04f7b672ac699b2b49f2a48dfee98eddeab8b2ec)

| Critério (§5 spec) | Status | Evidência |
|---|---|---|
| Funcional: digitar "calcular CKD-EPI" → form → cálculo correto em ≥ 5 casos | ✅ | `apps/web/tests/e2e/roundtrip.spec.ts` (5/5 cases + 1 server error = 6/6 verde) |
| Performance: intent → form ≤ 2s | ✅ | 224 ms aferido em chromium headless local |
| Arquitetural: 2ª calculadora < 1 dia | A validar (esboço) | guia em `docs/adicionar-nova-calculadora.md` |
| Auditoria: registro estruturado por submissão | ✅ | `audit-logs/audit.ndjson` (lines: 131); cada `tool_call` tem timestamp, inputs, result, status |
| DX: hot reload local | ✅ | mock-host (`bun run dev:form:ckd-epi`) e `bun --cwd apps/web run dev` ambos funcionam |
| Aderência: protocolo MCP (resources, tools/call) end-to-end | ✅ | testes integration `apps/server/tests/integration/{mcp-resources,mcp-tools,chat,smoke-e2e}.test.ts` (8 testes verdes) |

## Achados não-óbvios

1. **`@mcp-ui/client@5.17.3` exporta `UIResourceRenderer`, não `AppRenderer`.** A spec v3 mencionava `AppRenderer` (pattern novo MCP Apps), mas a versão instalada é a "legacy" — exibição + onUIAction. Solução: ToolUiBlock virou um bridge JSON-RPC entre o iframe (ext-apps) e o MCP client.
2. **`sandbox_proxy.html` não está incluso no package.** Usado placeholder; modo same-origin via Vite funciona.
3. **`@modelcontextprotocol/ext-apps` usa `ui/initialize`/`ui/update-model-context`** (não JSON-RPC MCP padrão). Bridge customizado no ToolUiBlock acomoda.
4. **Iframe sandboxed precisa de `allow-forms allow-same-origin`** para o `<form onSubmit>` disparar e Playwright introspectar.
5. **Bridge Bun + Elysia ↔ MCP transport:** SDK 1.29 já tem `WebStandardStreamableHTTPServerTransport` que aceita `Request`/`Response` direto — adapter Node-style virou desnecessário.
6. **Validação de range de creatinina delegada ao servidor** (idade continua local) para preservar semântica de "servidor é fonte de verdade clínica".

## Riscos remanescentes

- **`UIResourceRenderer` legacy:** quando `AppRenderer` (ou equivalente) chegar oficialmente, refatorar o bridge.
- **Performance da inicialização do iframe:** depende do tamanho do bundle (132.9 KB gz, abaixo do budget) e do handshake `ui/initialize`.
- **Tipo do tool result no orchestrator:** `Record<string, unknown>` perde precisão. Estreitar com Zod para a próxima calculadora.
- **MOCK_LLM heurístico:** regex captura intent CKD-EPI bem para POC, mas não generaliza. Para 2ª calculadora, ampliar.

## Próximos passos sugeridos

1. Validar arquitetural: implementar Cockcroft-Gault seguindo `docs/adicionar-nova-calculadora.md` e cronometrar.
2. Substituir placeholder `sandbox_proxy.html` por implementação real ou aguardar versão do `@mcp-ui/client` que reintroduza `AppRenderer`.
3. Validação clínica: revisão por médico antes de habilitar em produção (já listado nos riscos da spec §13).
4. Testar com Databricks real (sem `MOCK_LLM`) para validar latência ponta-a-ponta.
