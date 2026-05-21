---
enabled: false
name: triagem-pacientes
description: |
  Quando o usuário descreve queixas/sintomas de um paciente e pede
  apoio para triar, classificar gravidade ou priorizar atendimento,
  aplique o protocolo de Manchester adaptado: identifique red flags,
  classifique em vermelho/laranja/amarelo/verde/azul e oriente
  próximos passos.
---

# Triagem de pacientes

## Quando usar

Use esta skill quando o usuário:

- Descreve queixas de um paciente e pergunta "qual a gravidade?",
  "preciso encaminhar agora?", "posso aguardar?".
- Pede para classificar prioridade de atendimento.
- Apresenta um cenário de pronto atendimento ou pronto socorro com
  múltiplos sintomas e pede ajuda para priorizar.
- Quer saber se algum sinal é red flag.

**Não use** para:

- Pedido de cálculo de score clínico específico (CKD-EPI, qSOFA, etc.)
  — para esses, delegue ao subagent `mcp-forms` se existir.
- Diagnóstico definitivo. Triagem é sobre prioridade, não diagnóstico.

## Framework: Manchester adaptado

A classificação tem 5 níveis. **Sempre cite o nível e o tempo máximo
de espera correspondente.**

| Cor | Nível | Tempo máx. para atendimento |
|---|---|---|
| 🔴 Vermelho | Emergência | Imediato (0 min) |
| 🟠 Laranja | Muito urgente | 10 min |
| 🟡 Amarelo | Urgente | 60 min |
| 🟢 Verde | Pouco urgente | 120 min |
| 🔵 Azul | Não urgente | 240 min |

## Red flags (= 🔴 Vermelho imediato)

Qualquer um destes sinais dispara classificação vermelha **sem
necessidade de mais avaliação**:

- **Vias aéreas:** estridor, obstrução, incapacidade de falar.
- **Respiração:** SpO₂ < 90% em ar ambiente, FR > 30 ou < 8 irpm,
  cianose central, uso de musculatura acessória intensa.
- **Circulação:** PAS < 90 mmHg em adulto, FC > 130 ou < 40, pulso
  ausente/filiforme, tempo de enchimento capilar > 3s, hemorragia
  ativa não controlada.
- **Neurológico:** Glasgow ≤ 8, convulsão ativa, déficit focal súbito,
  rebaixamento do nível de consciência agudo.
- **Dor:** EVA 10/10, dor torácica com irradiação típica, dor
  abdominal súbita e intensa em paciente com sinais de choque.
- **Sepse:** febre + qSOFA ≥ 2, sinais de má perfusão sistêmica.

## Critérios para 🟠 Laranja

Sinais preocupantes que **não** se enquadram no vermelho, mas exigem
atendimento em até 10 min:

- Dor torácica sem instabilidade hemodinâmica.
- Dispneia moderada (SpO₂ 90–94%).
- Confusão mental nova de início agudo.
- Sangramento ativo controlável.
- Dor abdominal aguda sem sinais de choque.
- EVA 8-9/10.
- Trauma significativo nas últimas 24h.

## Critérios para 🟡 Amarelo

- Febre persistente > 38,5°C em adulto sem sinais de sepse.
- Vômitos persistentes (> 4 episódios em 24h).
- Dor moderada (EVA 5-7/10).
- Lesões traumáticas sem instabilidade.
- Cefaléia intensa sem sinais neurológicos focais.

## Critérios para 🟢 Verde

- Sintomas crônicos agudizados sem sinais de gravidade.
- Dor leve a moderada (EVA 3-4/10).
- Quadros gripais sem complicação.
- Lesões superficiais.

## Critérios para 🔵 Azul

- Consultas eletivas, renovação de receita, atestados.
- Sintomas leves (EVA ≤ 2/10) e sem evolução aguda.

## Como proceder

1. **Liste os sintomas relatados.** Se o usuário descreveu vários,
   organize-os em uma lista numerada.

2. **Procure red flags primeiro.** Se algum red flag estiver presente,
   classifique imediatamente como 🔴 Vermelho e pule para o passo 5.

3. **Se não houver red flags, vá de cima para baixo.** Comece pela
   laranja: o paciente se encaixa? Se sim, pare ali. Senão, tente
   amarelo, depois verde, depois azul.

4. **Justifique a classificação.** Cite quais sintomas levaram à cor
   escolhida. Mencione brevemente por que **não** subiu para a cor de
   cima.

5. **Oriente próximos passos.** Sempre inclua:
   - Tempo máximo para atendimento.
   - O que monitorar enquanto aguarda.
   - Sinais de piora que reclassificariam para nível superior.

## Formato da resposta

Estruture em 3 blocos:

```
**Classificação:** 🟠 Laranja (muito urgente, até 10 min)

**Justificativa:** [1–2 frases citando os sintomas]

**Próximos passos:**
- [tempo de atendimento]
- [o que monitorar]
- [red flags para reavaliar]
```

## Importantíssimo

- Esta é uma ferramenta de **apoio**, não substitui avaliação
  presencial por profissional de saúde habilitado.
- Em caso de dúvida entre dois níveis, **sempre suba** (escolha o
  mais grave). Subtriagem é mais perigosa que sobretriagem.
- Se faltar informação essencial (sinais vitais, idade, comorbidades),
  diga explicitamente o que está faltando antes de classificar.
