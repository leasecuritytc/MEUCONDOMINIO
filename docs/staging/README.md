# Ambiente de teste (staging local)

Sobe o sistema completo na sua máquina, com um condomínio de demonstração já preenchido, para navegar antes do primeiro cliente.

- **O que sobe:** Postgres, Redis, Keycloak (login e MFA), Mailpit (e-mails de teste), API, web e worker.
- **Dados:** o Residencial Jardim das Flores com 2 torres, 32 apartamentos, 33 moradores, 3 colaboradores e uma terceirizada, avisos, chamados, uma competência de cobrança emitida pelo Asaas simulado, ativos, planos, ordens de serviço e o contrato da plataforma aguardando aceite.
- **Asaas:** só em modo simulado (`mock`). Nada sai para a internet; boletos e Pix são fictícios. A chave de sandbox entra só na implantação de cada cliente.

## Como subir

Pré-requisito: Docker Desktop (ou Docker Engine com Compose v2). Não precisa de Node instalado.

```bash
git clone https://github.com/leasecuritytc/MEUCONDOMINIO.git && cd MEUCONDOMINIO
docker compose -f infra/staging/docker-compose.yml up -d --build
```

A primeira vez leva de 3 a 6 minutos (baixa as imagens e compila o sistema). Quando terminar, abra **http://localhost:3000**.

| Endereço | O que é |
|---|---|
| http://localhost:3000 | Sistema (síndico, morador, superadmin) |
| http://localhost:8080 | Keycloak. Console de administração: `admin` / `admin_dev` |
| http://localhost:8025 | Mailpit: e-mails enviados pelo sistema (convites) |

Comandos úteis (também como `pnpm staging:*` se você tiver Node e pnpm):

```bash
docker compose -f infra/staging/docker-compose.yml ps          # situação dos serviços
docker compose -f infra/staging/docker-compose.yml logs -f api web
docker compose -f infra/staging/docker-compose.yml down        # para, mantendo os dados
docker compose -f infra/staging/docker-compose.yml down -v     # apaga tudo; o próximo "up" recria a demonstração
```

As portas 3000, 3001, 5432, 8025 e 8080 precisam estar livres (pare o `pnpm infra:up` de desenvolvimento antes).

## Credenciais de demonstração

Todas entram em http://localhost:3000. Quem tem **MFA obrigatório** configura o aplicativo autenticador (Google Authenticator, Microsoft Authenticator ou FreeOTP) no primeiro acesso: o Keycloak mostra um QR code, você lê com o celular e digita o código de 6 dígitos.

| Perfil | Login | Senha | MFA | Para testar |
|---|---|---|---|---|
| **Superadmin** (você) | `superadmin@s3c.local` | `Superadmin-dev-123` | Sim | Superadmin único: console, dashboard, relatórios, admins subordinados, billing, auditoria; entra em qualquer condomínio |
| Síndica | `sindica@s3c.local` (ou CPF `529.982.247-25`) | `Sindica-dev-123` | Sim | Gestão completa do Jardim das Flores; também é síndica do Vila Serena (seletor de condomínio) |
| Morador proprietário | `morador@s3c.local` | `Morador-dev-123` | Não | Torre A › 101: avisos, chamados, boleto, minha unidade, LGPD |
| Moradora inquilina | `inquilina@s3c.local` | `Inquilina-dev-123` | Não | Torre B › 202: é a unidade reclamada por barulho (sigilo do reclamante) |
| Zelador (portaria) | `zelador@s3c.local` | `Zelador-dev-123` | Sim | Central de chamados sem reclamações entre vizinhos; OS atribuída a ele |
| Prestador | `prestador@s3c.local` | `Prestador-dev-123` | Não | Só as OS atribuídas a ele, sem valores |

Essas senhas e chaves existem só neste ambiente de teste. Em produção os segredos vêm do gerenciador de segredos.

Dica: use uma janela anônima por perfil para ficar logado em dois ao mesmo tempo.

## Roteiro de teste e problemas conhecidos

- [Roteiro de teste por módulo](roteiro-de-teste.md)
- [Problemas encontrados](problemas.md)

## Rodar sem Docker para o sistema (modo desenvolvimento)

Com Node 22 e pnpm 10: `cp .env.example .env`, `pnpm install`, `pnpm infra:up`, `pnpm db:migrate`, `pnpm db:seed`, `pnpm build`, `pnpm db:seed:demo` e `pnpm dev`. O `db:seed:demo` cria a mesma demonstração (precisa dos usuários extras do Keycloak, já incluídos em `infra/keycloak/s3c-users-0.json`).

## Colocar na nuvem (o que falta)

O ambiente acima é local. Para um staging acessível pela internet faltam itens que dependem de você:

1. **Conta em um provedor** (ex.: uma VM na AWS, Google Cloud, Azure, DigitalOcean ou Hetzner com 4 GB de RAM já roda este compose).
2. **Domínio e DNS**, por exemplo `staging.seudominio.com.br` (web) e `auth.staging.seudominio.com.br` (Keycloak), com certificado TLS (Caddy ou Traefik resolvem automaticamente).
3. **Segredos reais** no lugar dos valores de teste: `SESSION_SECRET`, `CPF_HMAC_KEY`, `PII_ENC_KEY`, senhas do Postgres e o segredo do cliente `s3c-api-admin` no Keycloak.
4. **Ajustes de endereço:** `APP_URL`, `OIDC_ISSUER`, `KC_HOSTNAME` e o `redirectUris`/`webOrigins` do cliente `s3c-web` no realm passam a ser os endereços públicos `https://`.
5. **Keycloak em modo `start`** (não `start-dev`) com banco Postgres próprio, e Postgres com backup.

Com esses dados em mãos, a adaptação do compose para a nuvem é pequena.
