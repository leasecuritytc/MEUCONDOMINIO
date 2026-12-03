# ADR 0015 — Manutenção, ordens de serviço e fornecedores (M06)

Status: aceita · Sprint S8

## Decisões
1. **Ativos, planos e OS**: ativo (elevador, bomba, SPDA…) → plano preventivo por ativo (a cada N semanas/meses/anos) → OS. Nada é apagado: ativo, plano, fornecedor e documento encerram-se com data e motivo; o histórico da OS é só de inserção.
2. **Recorrência pura e testada**: fim de mês não estoura (31/01 + 1 mês = 28/02) e a âncora do dia não deriva (31/01, 28/02, 31/03). A OS preventiva nasce N dias antes (padrão 15), gerada "preguiçosamente" ao ler a lista/painel, idempotente por `UNIQUE(plan_id, plan_due)`. Se o condomínio ficou meses sem abrir o sistema, as atrasadas nascem todas.
3. **Estados da OS** em uma máquina única (`WO_TRANSITIONS`, com teste): rascunho → cotação → aguardando aprovação → aprovada → agendada → em execução ⇄ em espera → concluída → aceita | recusada (volta a em execução); cancelar exige motivo.
4. **Aprovação por valor** (limites configuráveis, "acima de"): acima do 1º limite exige 3 cotações e a escolha de uma; acima do 2º, registro da aprovação do conselho; acima do teto da convenção, ata de assembleia. Só síndico, subsíndico e administrador aprovam (o gerente e o porteiro, não). O síndico já exige MFA no login.
5. **Fornecedor bloqueado**: documento próprio vencido impede nova OS sem liberação expressa do síndico, com motivo, registrada na OS e na auditoria. CPF de autônomo cifrado e mascarado.
6. **Garantia**: OS aceita guarda o prazo; nova corretiva no mesmo ativo dentro do prazo vem marcada "em garantia" e sugere o mesmo fornecedor.
7. **Ligação com chamados (M04)**: OS pode nascer de um chamado (não de reclamação entre vizinhos). Aceitar o serviço resolve o chamado e registra um evento visível ao autor, sem expor nada da OS (fornecedor, valor).
8. **Visão do morador**: `/maintenance/public` só traz manutenções agendadas ou em andamento de áreas comuns marcadas como públicas, sem fornecedor nem valores.
9. **Permissões**: `maintenance.manage` foi retirada do papel `service_provider`, que até aqui via cotações dos concorrentes. O app de campo do prestador terá permissão própria e estreita.

## Fora desta entrega
Fotos/anexos e assinatura do executante, check-in por QR code, modo offline do campo, OS preditiva por telemetria (M10/M11), credencial temporária do prestador (M10), publicação automática no mural (M03) e alertas 60/30/7 por canal (hoje só o semáforo na tela), despesa prevista/realizada no financeiro (não há módulo de despesas no M05), link com assembleia (M08).

## Adendo: OS atribuída (permissão `maintenance.assigned`)
O ponto 9 prometia uma permissão própria e estreita para o executante. Entrega (migração 0013, coluna `work_orders.assignee_user_id`):
- Papéis `service_provider` e `concierge` ganham `maintenance.assigned` (continuam sem `maintenance.manage`). Quem executa pode ser um prestador externo ou um colaborador do condomínio (zelador, manutenção própria), desde que tenha login; colaborador sem login segue sendo atribuído só como registro na gestão.
- A gestão atribui a OS a um membro com esses papéis (`POST work-orders/:id/assign`), com evento e auditoria. A OS pode ser reatribuída até ser aceita ou cancelada.
- O executante só enxerga as OS atribuídas a ele; OS alheia responde 404 (não revela que existe). Vê título, descrição, ativo, visita, checklist e andamento, e **nunca** valores, cotações, aprovação, fornecedores concorrentes nem o chamado de origem.
- Pode iniciar, pausar, retomar, marcar o checklist, registrar observações e concluir (com garantia). Concluída, só a gestão aceita ou recusa. Aprovar, agendar, cancelar e atribuir seguem exclusivos da gestão.
