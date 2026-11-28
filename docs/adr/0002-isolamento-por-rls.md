# ADR-0002: Isolamento entre condomínios por Row-Level Security

**Status:** aceito · 2026-11-28

**Decisão:** todas as tabelas de negócio têm `tenant_id NOT NULL` e políticas RLS no PostgreSQL. A API conecta como `s3c_app` (sem BYPASSRLS) e define `app.tenant_id`/`app.user_id` com `set_config(..., true)` dentro de cada transação (`DbService.withTenant`). Sem contexto, nenhuma linha é retornada (falha fechada). Apenas o serviço do superadmin usa `s3c_platform` (BYPASSRLS).

**Por quê:** um filtro esquecido no código não pode vazar dados entre condomínios. O isolamento é garantido pelo banco e testado no CI (`packages/db/test/rls.test.ts`).

**Regra:** toda tabela nova precisa de política RLS e de um teste de isolamento (Definição de Pronto).
