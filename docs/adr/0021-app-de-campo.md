# ADR 0021 — App de campo para prestador e zelador

Status: aceito · Fase 2, item 4

## Contexto
Prestadores e zeladores com a permissão restrita `maintenance.assigned` (ADR do M06) precisam trabalhar nas OS atribuídas em lugares sem sinal (subsolo, casa de máquinas), sem ver valores nem dados de outros chamados.

## Decisão
- **PWA** em `/campo` (manifest + service worker com escopo `/campo`). O SW guarda o shell, os assets estáticos e, ao abrir com sinal, pré-aquece HTML e assets das telas. Uma única tela de detalhe (`/campo/os?id=`) para o shell caber em cache.
- **Dados no aparelho (IndexedDB):** lista e detalhes das OS atribuídas (até 30), válidos por 24 h, fila de ações e lista de ações recusadas. Tudo é apagado ao sair (`clearAll(true)`) e quando muda o dono do aparelho. Nenhum token fica no navegador.
- **Fila offline com `Idempotency-Key`:** cada ação (iniciar, pausar, retomar, checklist, observação, concluir, chegada, saída) leva uma chave uuid; a API registra em `app.field_actions` (`pending`/`done`/`failed`) e repete a resposta sem duplicar. A fila reenvia em ordem ao voltar o sinal. Erro 4xx do servidor não fica na fila: vai para "recusadas" e é mostrado ao executante; 5xx e falha de rede mantêm na fila.
- **Visitas:** chegada e saída guardam só o horário informado pelo aparelho (limitado por `VISIT_MAX_AGE_MS`), sem geolocalização. Concluir a OS fecha a visita aberta. Cada marcação gera evento e auditoria.
- **Estado local otimista** por `applyFieldAction`, função pura nos contratos, testada.
- Isolamento: `work_order_visits` e `field_actions` com `tenant_id`, RLS, FK composta e teste em `packages/db/test/campo.test.ts`.

## Fora de escopo
Fotos e anexos (falta armazenamento de objetos), push de novas OS (depende do canal push em produção), geolocalização, estorno de comissão.

## Consequências
Dados com até 24 h de idade podem aparecer no aparelho, sempre sinalizados como "dados guardados às HH:MM". Ações conflitantes feitas offline podem ser recusadas na volta do sinal e ficam visíveis até serem dispensadas.
