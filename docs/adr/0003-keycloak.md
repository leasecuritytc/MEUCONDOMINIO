# ADR-0003: Keycloak como provedor de identidade (OIDC)

**Status:** aceito · 2026-11-28

**Decisão:** Keycloak auto-hospedado, fluxo Authorization Code com PKCE para web e mobile, MFA TOTP/WebAuthn, tokens de acesso de 10 min e refresh rotativo. A API valida tokens via JWKS (`jose`) e resolve os vínculos do usuário pela função `app.resolve_identity`.

**Por quê:** milhares de moradores não pagantes tornam caro o preço por usuário ativo de IdPs gerenciados. O acesso fica encapsulado, permitindo troca futura.
