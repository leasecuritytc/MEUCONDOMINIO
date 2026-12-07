# MEUCONDOMINIO — regras para quem codifica (pessoas e IA)

Produto: SaaS multi-condomínio da SECURITY3C. Especificação completa no PRD (link em `docs/prd.md`).
Idioma de UI, mensagens, commits e documentação: **português do Brasil**.

## Invariantes que nunca podem ser quebrados

1. **Isolamento por condomínio:** toda tabela de negócio tem `tenant_id NOT NULL` + política RLS, e relações entre tabelas usam chave estrangeira composta `(tenant_id, id)`. A API acessa o banco só via `DbService.withTenant`. Toda tabela nova exige teste de isolamento em `packages/db/test`.
2. **Dinheiro em centavos inteiros** (`Cents` de `@s3c/contracts`). Nunca `float`. Rateios com `allocate()` (soma exata).
3. **Auditoria:** toda ação de criar/alterar/encerrar chama `AuditService.record` na mesma transação. A API nunca lê `audit.audit_log`; leitura é exclusiva do superadmin.
4. **Asaas (conta do condomínio):** o adapter não pode ter transferência, saque ou alteração de conta bancária. A chave de API nunca é devolvida ao cliente nem registrada em log.
5. **Inadimplência nunca bloqueia** acesso físico, portaria, abertura de portas ou avisos urgentes.
6. **Dados sensíveis** (CPF, biometria, saúde, chaves): cifrados, mascarados na UI e fora dos logs.
7. **Nada é apagado de verdade** em pessoas, vínculos, cobranças e chamados: encerra-se com data e motivo. Exclusão física só pelo fluxo LGPD.
8. **Superadmin único** (ADR-0022): só um ativo, garantido pelo banco. Admins subordinados recebem escopos do superadmin; auditoria, dashboard, relatórios/documentação e acesso aos condomínios nunca são delegáveis. Rota `@PlatformAdmin()` sem `@PlatformScope` é só do superadmin.

## Convenções

- Contratos (tipos + schemas Zod) ficam em `packages/contracts` e são usados no front e no back.
- Migrações SQL numeradas em `packages/db/migrations`, nunca editadas depois de mescladas.
- UI: Tailwind com os tokens do design system, mobile-first, WCAG 2.2 AA (rótulos explícitos, foco visível, alvos de 44 px, nada só por cor).
- Recursos pagos atrás de entitlements do contrato (M13).
- Toda rota de condomínio declara `@RequirePermission(...)` (tabela em `packages/contracts/src/rbac.ts`). Rotas sem condomínio usam `@NoTenant()`.
- Senha e código MFA só no Keycloak; tokens só no servidor web (cookie cifrado). Nunca guardar token em `localStorage`.

## Comandos

- `pnpm infra:up` · `pnpm db:migrate` · `pnpm db:seed` · `pnpm dev` · `pnpm typecheck` · `pnpm test` · `pnpm build`

## Definição de pronto

PR revisado e CI verde · contratos atualizados · teste de RLS para tabela nova · auditoria nas ações · acessibilidade conferida · feature flag quando pago.
