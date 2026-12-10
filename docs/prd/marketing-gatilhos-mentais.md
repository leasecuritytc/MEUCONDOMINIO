# PRD · Marketing com gatilhos mentais

Seção nova do PRD (10/12/2026). Não altera módulos nem telas: orienta as peças de divulgação do Meu Condomínio (Instagram, anúncios pagos, landing `/conheca`).

## 1. Regra de honestidade (invariante)

- Cada gatilho só é usado se o fato por trás dele for verdadeiro e verificável hoje.
- Proibido inventar depoimento, número de clientes, prazo, desconto, vaga limitada, teste grátis ou cancelamento sem multa.
- Autoridade só com comprovação. Sem comprovação da empresa, usa-se a autoridade da fonte (Código Civil, LGPD), citando o artigo.
- Promessas técnicas só do que o sistema faz: ex. "não faz transferência nem saque" (invariante 4 do `CLAUDE.md`).
- Nada de "100% seguro". Identidade visual SECURITY3C e logo oficial em toda peça.

## 2. Gatilhos escolhidos (10 de 12) e base real

| # | Gatilho | Status | Fato que sustenta |
|---|---|---|---|
| 1 | Identificação | Ativo | Público-alvo: síndicos e administradoras |
| 2 | Praticidade | Ativo | Avisos, boletos, chamados e manutenção no mesmo sistema (M03–M06) |
| 3 | Clareza | Ativo | Valor por número de unidades; mensalidade pela SECURITY3C; boletos na conta Asaas do condomínio, com tarifas do Asaas (M13, M05) |
| 4 | Demonstração | Ativo | Demonstração com dados fictícios (staging/seed de demonstração) |
| 5 | Curiosidade | Ativo | Pergunta sobre a rotina, sem promessa |
| 6 | Autoridade | Ativo, só da lei | Código Civil, art. 1.348. Autoridade da empresa: bloqueada até haver comprovação |
| 8 | Reciprocidade | Ativo | Checklists gratuitos para síndicos |
| 9 | Novidade | Ativo | Plataforma em lançamento; canais de aviso, app de campo offline, chamado com sigilo |
| 10 | Redução de risco | Ativo, só técnico | Sem transferência/saque, MFA, isolamento por condomínio, auditoria. Teste grátis/cancelamento: bloqueado |
| 7 | Prova social | Bloqueado | Ainda não há clientes |
| 11 | Urgência | Bloqueado | Não há prazo promocional real |
| 12 | Exclusividade | Bloqueado | Não há condição especial definida |

Para desbloquear 7, 11 ou 12 (ou a autoridade da empresa e o teste grátis): o dono informa o fato real (depoimento autorizado por escrito, data de fim da oferta, condição e para quem vale), e só então a peça é criada.

## 3. Quadro de peças (anúncios novos, acrescentados ao calendário existente)

Feed 1080x1350 às 19h (qua) ou 10h (sáb); stories 1080x1920 às 12h (ter/qui). Datas escolhidas sem conflito com as 75 peças já agendadas e fora do Natal, Ano-Novo e Carnaval.

| Peça | Formato | Gatilho principal | Apoio | Data | CTA (via WhatsApp) |
|---|---|---|---|---|---|
| S01 | Story | Identificação | Curiosidade | qui 17/12/2026 12h | Siga @security3c |
| A01 | Feed | Identificação | Praticidade | sáb 19/12/2026 10h | Pedir demonstração |
| A02 | Feed | Curiosidade | Identificação | sáb 09/01/2027 10h | Conhecer a plataforma |
| S02 | Story (enquete) | Curiosidade | Identificação | ter 12/01/2027 12h | Responda a enquete |
| A03 | Feed | Praticidade | Clareza | qua 13/01/2027 19h | Solicitar orçamento |
| A04 | Feed | Clareza (o que faz) | Praticidade | sáb 16/01/2027 10h | Solicitar orçamento |
| A05 | Feed | Clareza (mensalidade) | Redução de risco | qua 20/01/2027 19h | Pedir orçamento |
| S03 | Story | Reciprocidade | Clareza | qui 21/01/2027 12h | Salve este story |
| A06 | Feed | Demonstração | Praticidade | qua 27/01/2027 19h | Pedir demonstração |
| A07 | Feed | Reciprocidade | Identificação | sáb 30/01/2027 10h | Salvar e compartilhar |
| S04 | Story | Demonstração | Curiosidade | ter 02/02/2027 12h | Pedir demonstração |
| A08 | Feed | Autoridade (lei) | Reciprocidade | qua 03/02/2027 19h | Salvar este post |
| A09 | Feed | Novidade | Praticidade | qua 17/02/2027 19h | Conhecer a novidade |
| S05 | Story | Clareza (mensalidade) | Demonstração | qui 25/02/2027 12h | Pedir orçamento |
| A10 | Feed | Redução de risco | Clareza | sáb 27/02/2027 10h | Solicitar orçamento |

Distribuição: cada peça usa no máximo 2 gatilhos; nenhum gatilho aparece em todas.

## 4. Critérios de aceite de uma peça

- Gatilho registrado no quadro e fato da seção 2 conferido.
- Logo oficial no canto superior direito; paleta SECURITY3C (sem azul, ciano ou roxo); contraste mínimo 4,5:1.
- Contato sempre pelo WhatsApp da SECURITY3C: (35) 98839-6710 · https://wa.me/5535988396710 (na arte, na legenda e no destino do anúncio pago). `@security3c` aparece só como perfil, não como canal de contato.
- Imagem de sistema sempre com "dados de demonstração".
- Rótulo interno do gatilho fica só no quadro, nunca na arte publicada.

## 5. Arquivos

Peças, legendas e gerador na pasta do projeto `divulgacao/anuncios-gatilhos/` (`feed/`, `stories/`, `LEGENDAS-E-COMO-POSTAR.md`, `fonte/anuncios.py`).
