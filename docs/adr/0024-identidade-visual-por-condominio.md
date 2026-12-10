# ADR-0024 — Identidade visual por condomínio

**Status:** proposta (10/12/2026)

## Contexto
O usuário pediu que cada condomínio contratante tenha o próprio logo e as próprias cores, editáveis depois da contratação, mas **só pelo desenvolvedor (superadmin)**, num painel CRUD. Síndico e moradores apenas veem o resultado. Nada do que já existe pode mudar de comportamento.

## Decisão
- **Dados:** tabela `app.tenant_branding` (migração 0023), uma linha por condomínio, com cor primária, secundária (faixa da marca) e de destaque em `#RRGGBB`, logo opcional (PNG, WebP ou SVG, até 512 KB, guardado em `bytea` com SHA-256), texto alternativo obrigatório quando há logo, `version` e `is_default`. RLS por condomínio.
- **Quem grava:** só o superadmin único. As rotas de escrita ficam em `/platform/branding` com `@PlatformAdmin()` **sem** `@PlatformScope` (não delegável, ADR-0022) e MFA. No banco, `s3c_app` só tem `SELECT`; `INSERT/UPDATE` são da conexão da plataforma. Sem `DELETE`: restaurar o padrão é um `UPDATE` auditado com motivo.
- **Quem lê:** todo o condomínio (`tenant.read`), em `GET /branding` e `GET /branding/logo`.
- **Validação:** contraste WCAG 2.2 conferido no front e na API: texto branco sobre a primária ≥ 4,5:1, texto claro sobre a faixa ≥ 4,5:1, destaque sobre branco ≥ 3:1. O tipo do logo é descoberto pelos bytes; SVG passa por lista de permissões (elementos de desenho e atributos de apresentação) e é **recusado**, não "limpo", se tiver script, evento `on*`, `foreignObject`, `<style>`, `<image>`, `href` externo, `javascript:`/`data:`, entidades/DOCTYPE ou CSS com `url()` externo/`@import`. O logo é servido com `nosniff` e CSP `sandbox` e exibido só por `<img>`.
- **Concorrência:** a gravação manda a `version` lida; se outra sessão gravou antes, a API responde 409.
- **Auditoria (M14):** `branding.update` e `branding.reset` na cadeia do condomínio, com cores antes/depois e o SHA-256 do logo (nunca os bytes).
- **Aplicação no front:** um componente de servidor sobrescreve só `--c-primary`, `--c-primary-hover` (derivada), `--c-accent` e `--c-brand` quando o condomínio ativo tem identidade própria. O componente de marca troca o logo da SECURITY3C pelo do condomínio. Sem identidade, ou sem sessão (login, convite), nada é renderizado e tudo fica como antes. Tema escuro, cores de estado (perigo, aviso, sucesso) e superfícies não mudam.

## Consequências
Cada cliente vê o sistema com a cara do seu condomínio, com a SECURITY3C no controle do que é aplicado e com registro de cada mudança. O logo no banco limita o tamanho (512 KB) mas evita mais uma pasta para backup. Telas públicas sem sessão (login e convite) continuam com a identidade da SECURITY3C.
