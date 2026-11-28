# ADR-0007: Convites de uso único, provisionamento pelo superadmin e sessões

**Status:** aceito · 2026-11-28 · sprint S2 (E1.3, E1.5, E1.6)

## Decisão

1. **Convite = credencial de uso único.** Token de 256 bits aleatórios no link (`/convite/<token>`), válido por 72 h. No banco fica só o SHA-256. Novo convite para o mesmo e-mail no mesmo condomínio revoga o anterior.
2. **Aceite atômico no banco.** `app.accept_invitation` (SECURITY DEFINER) trava o convite, confere validade e e-mail, cria ou reaproveita o usuário, cria ou amplia o vínculo e marca o convite como usado, tudo numa transação com o aceite dos termos (`app.consents`) e a auditoria.
3. **Conta no Keycloak criada pela API** com uma conta de serviço restrita (`s3c-api-admin`: gerenciar usuários do realm). Usuário = CPF (se informado) ou e-mail; e-mail já verificado pelo convite; papéis com MFA recebem a ação obrigatória de configurar TOTP. Se o banco falhar, a conta do Keycloak é apagada (compensação).
4. **Quem já tem conta** aceita logado; o convite só vale para a conta com o mesmo e-mail.
5. **Quem convida quem** fica em `canInviteRole` (`@s3c/contracts`), usado pela API e pelo formulário.
6. **Provisionamento (E1.5)** só em rotas `@PlatformAdmin` (superadmin ativo + `aal2`), com o usuário de banco da plataforma. Contratante nasce em `trial`; o convite do síndico sai na mesma transação; auditoria na cadeia global e na do condomínio.
7. **Sessões (E1.6)** vêm da API de administração do Keycloak; o usuário só encerra as próprias. Ações de conta vão para a cadeia de auditoria global.

## Consequências

- Enquanto o motor de notificações (S5) não existe, o link do convite é mostrado para quem convidou copiar e enviar.
- As rotas públicas de convite ainda não têm limite de requisições; entra com o gateway/WAF na E9. O token de 256 bits torna adivinhação inviável.
- O segredo da conta de serviço do Keycloak e a chave do HMAC de CPF vêm do gerenciador de segredos em produção.
