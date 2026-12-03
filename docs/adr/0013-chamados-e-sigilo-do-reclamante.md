# ADR 0013 — Chamados (M04) e sigilo do reclamante

Status: aceita

## Contexto
O M04 cobre ocorrências, reclamações, sugestões e solicitações. A decisão do proprietário para reclamação entre vizinhos é: visível só para a gestão, reclamado notificado sem saber quem reclamou, tudo supervisionado e decidido pelo síndico.

## Decisões
- **Projeção por papel, decidida no servidor.** `GET /tickets/:id` devolve `{ role, view }`: autor, gestão ou reclamado. Nenhum endpoint devolve a linha crua.
- **Sigilo por construção.** A visão do reclamado é montada campo a campo por `projectRespondent` (contracts), sem acesso a `reporter_*`, título ou descrição originais. Há teste de contrato com fonte contaminada e a lista `RESPONDENT_FORBIDDEN_KEYS`. O reclamado só enxerga o chamado depois que existe uma sanção para a unidade dele.
- **O autor não vê a sanção.** Eventos de sanção são internos; o autor recebe "Em tratativa pela administração" e o desfecho "Tratada pela administração". `waiting_respondent` aparece para ele como "Em andamento".
- **Quem supervisiona.** Reclamação contra unidade só é lida, triada, sancionada e decidida por `SUPERVISOR_ROLES` (síndico, subsíndico, gestão, administradora). A portaria vê e trata os demais tipos, não esse.
- **Sanção escalonada** (aviso amigável, advertência, multa), sempre pelo síndico. Prazo de defesa de 5 dias úteis (fins de semana pulados; feriados ficam para o calendário). Decidir exige defesa recebida ou prazo vencido. Multa mantida fica `pending_billing` para o financeiro (M05) consumir; não há lançamento ainda.
- **Reincidência** = outros chamados não arquivados contra a mesma unidade e categoria em 12 meses.
- **SLA** por prioridade (4 h, 24 h, 72 h, 7 dias) desde a abertura; recalculado na triagem. Reabrir até 7 dias após resolvido reinicia o prazo e limpa a avaliação (guardada no histórico).
- **Sugestão anônima:** nem a gestão vê o autor pela API; o autor continua vendo o próprio chamado. O vínculo existe no banco (acessível só ao superadmin).
- **Histórico imutável:** mensagens e eventos sem UPDATE/DELETE; chamados e sanções sem DELETE. Toda ação de gestão é auditada (sem texto das mensagens).
- **Limite** de 10 chamados por dia por usuário.

## Fora desta entrega
Anexos (foto, áudio, vídeo; aguardam armazenamento de objetos); notificações por canal (o reclamado vê na aba Chamados; o motor do M03 ainda só tem o mural); kanban e arrastar; configuração de categorias e SLA; votação de sugestões e promoção a pauta (M08); conversão em ordem de serviço (M06); reclamação contra síndico/conselho encaminhada ao conselho fiscal; reatribuição de responsável pela tela (a triagem já assume); MFA extra na decisão de multa.
