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
- ~~O nível `aal2` tem `loa-max-age = 0`: cada novo login de papel sensível pede o código.~~ Revisto em 10/12/2026 (abaixo).

## Revisão 10/12/2026: sessão sem "relogin" repetido

O superadmin (e qualquer papel com MFA) era mandado de volta ao login várias vezes na mesma jornada. Causas e correção:

1. **Corrida no refresh token rotativo.** Com `revokeRefreshToken` e `refreshTokenMaxReuse = 0`, requisições simultâneas (RSC, prefetch, BFF) com o mesmo refresh token: só a primeira renovava, as outras recebiam `invalid_grant` e o middleware apagava a sessão. Agora a renovação é única por refresh token (`lib/session-refresh.ts`), começa 2 min antes de expirar e, se falhar com o access token ainda válido, segue com ele.
2. **BFF e rotas `/api` sem renovação.** Só as páginas passavam pelo middleware; uma tela aberta por mais de 10 min (vida do access token) recebia 401 na primeira ação. BFF, mídia, identidade, apoio, seleção de condomínio e anexos de ficha agora renovam e regravam o cookie.
3. **Volta silenciosa.** Quando a sessão local se perde, o web volta por `/api/auth/login` (com `aal=2` se a sessão era aal2) em vez da tela de login: com a sessão SSO viva, o Keycloak devolve o usuário sem pedir nada.
4. **`aal2` lembrado na sessão.** `loa-max-age` do nível 2 passou de 0 para 12 h: o código do autenticador é pedido no login e não a cada novo pedido de `aal2` dentro da mesma sessão SSO.
5. **Tempos de sessão.** Inatividade de 30 min para 2 h; duração máxima de 12 h (igual ao cookie). Access token continua com 10 min e refresh token rotativo.

**Continua igual (segurança):** MFA obrigatório no login dos papéis sensíveis; `@FreshMfa` exige senha + código dos últimos 5 min (`prompt=login`, `max_age=0`, que ignora o nível lembrado); sair encerra a sessão no Keycloak; tokens só no servidor.

**Trade-off:** um computador destravado com a aba aberta fica logado por até 2 h sem uso (antes, 30 min). Para o VPS já instalado, aplicar com `sudo bash infra/vps/sessao.sh`.
- O cookie de sessão tem cerca de 3 KB. Se crescer (mais claims), a sessão passa para o Redis com um id opaco no cookie.
- Em produção, a URL do Keycloak vista pelo navegador e pelos servidores deve ser a mesma (emissor do token).
