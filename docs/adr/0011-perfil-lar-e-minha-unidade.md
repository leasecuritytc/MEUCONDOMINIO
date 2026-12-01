# ADR 0011 — Perfil do condomínio, composição do lar e Minha unidade

Status: aceita

## Contexto
O cadastro (M02) precisa se adaptar ao tipo de contratante (condomínio, flat, loteamento, empresarial), medir a qualidade do cadastro e permitir que o morador mantenha os dados da própria unidade.

## Decisões
- **Nomenclatura dinâmica:** `tenants.label_structure/label_unit` sobrescrevem o padrão por tipo (`defaultLabels`/`effectiveLabels`). Telas usam `pluralize`, `newWord` e `myWord`; contratante sem moradores (`hasResidents`) oculta o que não se aplica.
- **Composição do lar:** o número de moradores cadastrados é calculado a partir de ocupações com `is_resident`. O declarado nunca fica abaixo do cadastrado (a API corrige para cima; CHECK `units_declared_chk`).
- **Campanha de revisão:** `units.review_requested_at` / `last_review_at` e `tenants.review_campaign_at` alimentam o painel de cadastro (percentual revisado, unidades sem responsável financeiro).
- **Diretório (opt-in):** `people.directory_opt_in` (padrão falso) é só gravado; ainda não há consumidor.
- **Minha unidade:** permissões `own_unit.read/write` (morador e dono; dependente só leitura). O isolamento usa `ctx.unitIds` (de `memberships.unit_ids`); unidade alheia retorna 403. Delegação a veículos, pets e colaboradores da unidade, com auditoria e RLS existentes.

## Limitações conhecidas
- Sem convite de moradores a partir de Minha unidade (próximo).
- Lista de unidades limitada a 3000 registros por consulta.
- Migração 0006 segue a regra de não edição após mescla.
