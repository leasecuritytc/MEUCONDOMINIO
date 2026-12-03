# MEUCONDOMINIO

Plataforma SaaS da **SECURITY3C** para gestão de condomínios e empresas, com segurança integrada (Hikvision, Tuya) e cobrança pelo Asaas.

## Estrutura

```
apps/
  api/        API NestJS (autenticação OIDC, condomínio ativo, RLS, auditoria)
  web/        Next.js 14 + Tailwind (síndico, morador, superadmin)
  worker/     Filas BullMQ (notificações, Asaas, cobrança, retenção)
packages/
  contracts/  Tipos e schemas Zod compartilhados, validadores, rateio, cadeia de auditoria
  db/         Migrações SQL, papéis do banco, testes de isolamento
infra/        Docker Compose local (Postgres, Redis, Keycloak, Mailpit) e staging (infra/staging)
docs/adr/     Decisões de arquitetura
```

## Ambiente de teste (staging) com dados de demonstração

Um comando sobe tudo (banco, Keycloak, API, web e worker) com um condomínio preenchido:

```bash
docker compose -f infra/staging/docker-compose.yml up -d --build
```

Guia, credenciais de todos os perfis e roteiro de teste: [docs/staging](docs/staging/README.md).

## Rodando localmente

Pré-requisitos: Node 22, pnpm 10, Docker.

```bash
cp .env.example .env
ln -s ../../.env apps/web/.env.local   # o Next lê o .env da própria pasta
pnpm install
pnpm infra:up          # sobe Postgres, Redis, Keycloak e Mailpit
pnpm db:migrate        # aplica as migrações (usa DATABASE_ADMIN_URL)
pnpm db:seed           # condomínios e usuários de desenvolvimento
pnpm build && pnpm db:seed:demo   # opcional: dados de demonstração (os mesmos do staging)
pnpm test              # testes (inclui isolamento entre condomínios, se o banco estiver no ar)
pnpm dev               # API em :3001, web em :3000
```

- Keycloak: http://localhost:8080 (admin / admin_dev), realm `s3c`
- Usuários de desenvolvimento (entre em http://localhost:3000):

| Login | Senha | Perfil |
|---|---|---|
| `superadmin@s3c.local` | `Superadmin-dev-123` | Superadmin: vê todos os condomínios e a auditoria; MFA obrigatório |
| `529.982.247-25` (ou `sindica@s3c.local`) | `Sindica-dev-123` | Síndica de 2 condomínios (testa o seletor); MFA obrigatório |
| `morador@s3c.local` | `Morador-dev-123` | Proprietário em 1 condomínio; entra só com senha |
| `inquilina@s3c.local`, `zelador@s3c.local`, `prestador@s3c.local` | `Inquilina-dev-123`, `Zelador-dev-123`, `Prestador-dev-123` | Perfis extras usados pelos dados de demonstração (`pnpm db:seed:demo`) |

No primeiro acesso de quem exige MFA, o Keycloak pede para configurar o aplicativo autenticador (Google Authenticator, Microsoft Authenticator ou FreeOTP).
- E-mails de teste: http://localhost:8025

As senhas acima são apenas de desenvolvimento local. Em produção, todos os segredos vêm do gerenciador de segredos.

## Documentação

- [PRD e plano de execução](docs/prd.md)
- [Regras para codificação](CLAUDE.md)
- [ADRs](docs/adr)
