# ADR-0006: Login pelo servidor web (BFF) e MFA por nível de garantia

**Status:** aceito · 2026-11-28 · sprint S2 (E1.1, E1.2, E1.4, E1.7)

## Decisão

1. **Senha só no Keycloak.** A tela do app pede apenas e-mail ou CPF e envia como `login_hint`; senha e código do autenticador são digitados na página do Keycloak (tema próprio na E0.7). Não usamos o fluxo de senha direta (ROPC), descontinuado no OAuth 2.1.
2. **BFF no Next.js.** As rotas `/api/auth/*` fazem Authorization Code + PKCE (S256), conferem `state` e `nonce`, validam o `id_token` e gravam os tokens num cookie `httpOnly`, `SameSite=Lax`, cifrado (JWE `dir` + A256GCM). O JavaScript do navegador nunca vê tokens. O middleware renova o access token com o refresh token rotativo antes de expirar.
3. **MFA por nível (`acr`).** O fluxo `s3c-browser` do Keycloak tem dois níveis: `aal1` = senha, `aal2` = senha + TOTP. A API exige `aal2` quando algum papel do usuário no condomínio ativo está em `MFA_REQUIRED_ROLES` (superadmin, revendedor, administradora, síndico, conselho, portaria) e responde `403 MFA_REQUIRED`. O web então pede `acr_values=aal2` (step-up): quem ainda não tem autenticador é levado a configurar na hora.
4. **Condomínio ativo por cabeçalho.** O web guarda o condomínio escolhido em cookie e envia `X-Tenant-Id`; a API confere o vínculo em toda requisição (`app.resolve_identity`). Trocar de condomínio não exige novo token.
5. **Superadmin.** Tabela `app.platform_admins` (invisível para o usuário de banco da API). `resolve_identity` devolve ao superadmin todos os condomínios não cancelados com o papel `platform_admin`, que tem todas as permissões, incluindo `audit.read` (exclusiva dele).
6. **RBAC único.** Tabela papel → permissões em `@s3c/contracts/rbac`, usada pela API (`@RequirePermission`) e pelo web (o que mostrar).

## Consequências

- Proteção contra força bruta, bloqueio progressivo, recuperação de senha e MFA ficam centralizados no Keycloak.
- O nível `aal2` tem `loa-max-age = 0`: cada novo login de papel sensível pede o código.
- O cookie de sessão tem cerca de 3 KB. Se crescer (mais claims), a sessão passa para o Redis com um id opaco no cookie.
- Em produção, a URL do Keycloak vista pelo navegador e pelos servidores deve ser a mesma (emissor do token).
