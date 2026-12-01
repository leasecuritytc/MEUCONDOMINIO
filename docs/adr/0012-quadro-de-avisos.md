# ADR 0012 — Quadro de avisos (M03), entrega pelo mural

Status: aceita

## Contexto
O M03 prevê vários canais (mural, push, e-mail, WhatsApp via BSP, SMS), cascata de fallback, cotas e relatório. WhatsApp depende de contrato com BSP e de templates aprovados pela Meta, e push/e-mail dependem de provedores ainda não contratados.

## Decisões
- **Fase 1 = mural (`in_app`).** O modelo já guarda `channels` (CHECK com os cinco canais; `in_app` obrigatório), mas a API só aceita `in_app` (`ACTIVE_CHANNELS`). Habilitar outro canal na fase 2 é ligar um adapter, sem migração.
- **Público congelado.** Ao publicar, o público é resolvido (todos, por estrutura com descendentes, por vínculo, colaboradores por função e papéis) e gravado em `notice_recipients` na mesma transação. É a prova de alcance e de ciência. Pessoas repetidas contam uma vez. Quem não tem login entra na contagem, mas não vê o mural (`has_login`).
- **Aviso publicado não muda de público.** Edição altera só texto, categoria, fixação e expiração; cada mudança de texto guarda a versão anterior em `notice_versions` (imutável: sem UPDATE para a API). Outro público = novo aviso.
- **Ciência.** Abrir marca `opened_at`; "Li e estou ciente" marca `acknowledged_at` (exige abertura). Abrir não é auditado (é recibo de leitura, não ação de gestão); publicar, editar, agendar, arquivar e dar ciência são.
- **Fixados:** no máximo 3 vivos por condomínio, com trava consultiva por condomínio na transação.
- **Urgente** exige digitar URGENTE (validado na UI e na API).
- **Agendamento sem fila.** Avisos agendados vencidos são publicados na próxima leitura do mural ou da gestão (até 20 por leitura). Se o público estiver vazio no momento, o aviso volta a rascunho; se já expirou, é arquivado com motivo. Quando houver worker (fase 2), a mesma rotina roda por agenda.
- **Markdown seguro:** HTML bruto é rejeitado no contrato e a tela monta elementos React (links só http/https/mailto), sem `dangerouslySetInnerHTML`.
- **Nada é apagado:** arquivar guarda data e motivo; relatório continua disponível.

## Fora desta entrega
Push, e-mail, WhatsApp e SMS; cotas e custo (M13); preferências do usuário e horário de silêncio; anexos (aguardam armazenamento de objetos); comprovante em PDF; "reenviar para pendentes"; público por unidades específicas na tela (a API já aceita `units`).
