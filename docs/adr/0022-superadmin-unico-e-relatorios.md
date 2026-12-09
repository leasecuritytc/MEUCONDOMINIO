# ADR 0022 — Superadmin único, admins subordinados e relatórios sob solicitação

Status: aceito · 03/12/2026 · diretriz do proprietário

## Contexto
O proprietário definiu (03/12/2026): existe **um único superadmin**, ele. Pode criar admins subordinados, com acessos criados por ele. Auditoria, dashboard, relatórios e informações documentadas (ex.: documentação para consultoria ou que o condomínio precise apresentar) são **só do superadmin**: o condomínio solicita, só o superadmin gera.
Até aqui `app.platform_admins` aceitava vários superadmins, todos com acesso total e a todos os condomínios.

## Decisão

### Superadmin único, garantido pelo banco
- `app.platform_admins` ganha `level` (`superadmin` | `admin`), `scopes`, `revoked_by`, `revoke_reason`.
- Índice único parcial `platform_admins_superadmin_unico`: no máximo **um** superadmin ativo.
- Gatilho `platform_admins_guard`: só o dono do schema (migração ou procedimento de transferência) cria, promove, rebaixa ou revoga o superadmin. A API da plataforma (`s3c_platform`) só mexe em admins subordinados. Nenhuma linha é apagada.
- Transferência (ex.: venda da empresa): `SELECT app.transfer_superadmin('<user_id>', '<motivo>')` executado por `s3c_admin` via psql. O anterior fica revogado com motivo. A API não tem permissão de executar.
- Migração de bases antigas com vários superadmins: fica o mais antigo; os demais viram admin **sem escopo** (nenhum acesso) até o superadmin decidir.
- `app.identity_profile` devolve `is_platform_admin` (= é o superadmin), `platform_level` e `platform_scopes`. `resolve_identity` continua dando acesso a todos os condomínios **só ao superadmin**.

### Admins subordinados com escopos
- Escopos delegáveis (`PLATFORM_SCOPES`): `tenants.read`, `tenants.provision`, `billing`, `commissions`, `incidents`.
- **Nunca delegáveis**: auditoria, gestão de admins, dashboard, relatórios e documentação, acesso aos condomínios. Admin subordinado não entra em condomínio.
- API: `@PlatformAdmin()` sozinho libera **só o superadmin** (falha fechada para rotas novas). `@PlatformScope('x')` libera também o admin que recebeu o escopo `x`. Regra única em `canPlatform()` (`@s3c/contracts/platform`), usada pela API e pelo web.
- Criação (`POST /platform/admins`, MFA recente): se o e-mail já tem conta, só concede. Se não, cria a conta no Keycloak com **senha provisória** (exibida uma única vez ao superadmin, nunca em log ou auditoria) e ações obrigatórias de trocar a senha e cadastrar o autenticador no primeiro login. Alterar escopos também exige MFA recente. Revogar exige motivo e derruba as sessões no Keycloak.
- Toda concessão, mudança de escopo e revogação vai para a auditoria (cadeia global).

### Relatórios e documentação sob solicitação
- `app.report_requests` (condomínio): o síndico/administradora (permissão nova `report.request`) solicita tipo, finalidade e período; acompanha a situação e pode cancelar enquanto não entrou em preparação. RLS por condomínio; a API do condomínio só altera a situação (GRANT por coluna).
- `app.report_documents` (superadmin): instantâneo **imutável** (só SELECT/INSERT para `s3c_platform`; nenhum acesso para `s3c_app`, nem no próprio condomínio), com SHA-256 do JSON canônico. Pode nascer de uma solicitação ou da iniciativa do superadmin (consultoria).
- Geração: os números são coletados numa transação **do próprio condomínio com RLS** (defesa em profundidade contra consulta sem filtro) e gravados na transação da plataforma com a auditoria. Só agregados; `findPiiKeys` barra campo pessoal antes de gravar.
- Tipos: consultoria completa, financeiro, chamados, manutenção, cadastro e ocupação, privacidade (LGPD). Dinheiro em centavos; percentuais em pontos-base inteiros.
- Entrega: fora da plataforma (e-mail, reunião, impressão em PDF pela página do documento). O condomínio vê só a situação e a nota de encerramento, **nunca o documento**. Marcar como entregue exige documento gerado.
- Dashboard consolidado de todos os condomínios (`/platform/reports/dashboard`): só superadmin.
- Auditoria do condomínio registra solicitar, gerar, abrir (cada leitura do documento), entregar/recusar e cancelar.

## Fora de escopo
Liberar o documento para download pelo condomínio, envio automático por e-mail, agendamento de relatórios periódicos, acesso de suporte de admin subordinado a um condomínio específico. O painel operacional de cadastro do síndico (PR #4/#7) não muda nesta decisão.

## Consequências
- O ator nas linhas de auditoria de plataforma continua com papel `platform_admin`; o nível (superadmin ou admin) se obtém pelo `userId` em `platform_admins`.
- Os testes de banco que precisam de superadmin usam `transfer_superadmin` e devolvem o posto ao final.
- Para trocar o superadmin é preciso acesso ao banco como `s3c_admin`, de propósito.
