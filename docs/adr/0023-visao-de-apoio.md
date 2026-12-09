# ADR-0023 — Visão de apoio do superadmin (somente leitura)

**Status:** aceita (09/12/2026)

## Contexto
O superadmin já tem todas as permissões em todos os condomínios (papel `platform_admin`), mas não tem unidade, vínculo de morador nem tarefas. Telas como "Minha unidade", "Minhas cobranças" e "Minhas OS" apareciam vazias, e ele não conseguia reproduzir o que um morador ou o síndico enxerga.

## Decisão
- O superadmin escolhe um usuário com vínculo ativo no condomínio (`/apoio`) e passa a ver o sistema como ele.
- É **somente leitura**: com o cabeçalho `X-View-As`, a API recusa qualquer método diferente de GET/HEAD.
- Vale o que o usuário visto pode de verdade: papéis, unidades e permissão da rota são os dele.
- Só o superadmin ativo (`app.support_users` / `app.support_target`, SECURITY DEFINER); admins subordinados não têm.
- Início e fim da visão e toda auditoria feita durante ela gravam o superadmin como autor (`viewingAs` = usuário visto).
- Faixa fixa no topo avisa que a visão está ligada; trocar de condomínio encerra a visão.

## Consequências
Diagnóstico sem pedir senha de ninguém e sem alterar dados. O que exigir escrita (corrigir um dado) continua sendo feito como superadmin, fora da visão.
