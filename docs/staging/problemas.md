# Problemas encontrados na preparação do staging

Levantados em 02/12/2026 ao subir a pilha completa (PRs #1 a #14) e percorrer as telas de 6 perfis no navegador.

## Corrigidos neste PR

| # | Problema | Correção |
|---|---|---|
| C1 | **`pnpm infra:up` falhava inteiro:** a imagem `minio/minio:RELEASE.2024-12-18T13-15-44Z` não existe mais no Docker Hub ("pull access denied"). Nenhum código usa o MinIO ainda | MinIO tirado do compose de desenvolvimento; volta com a sprint de anexos, com imagem atual |
| C2 | **API e web não funcionavam em contêiner:** o emissor do token (`localhost:8080`) era usado também para o servidor buscar chaves e trocar o código, e dentro do contêiner `localhost` não é o Keycloak | Variável opcional `OIDC_INTERNAL_URL` para chamadas servidor→servidor (API e web). Sem ela, tudo segue como antes |
| C3 | `pnpm db:migrate` e `pnpm db:seed` não liam o `.env`, ao contrário do que o README indicava | Os scripts passam a ler o `.env` da raiz quando existir |
| C4 | Imagem do Keycloak só no quay.io, que nem toda rede libera | Compose usa a mesma imagem oficial pelo Docker Hub (`keycloak/keycloak:26.0.7`) |

## Abertos (para corrigir antes do primeiro cliente)

| # | Gravidade | Onde | Problema | Sugestão |
|---|---|---|---|---|
| P1 | Média | Várias telas | **Horário sem fuso:** 11 pontos formatam data com `toLocaleString('pt-BR')` sem `timeZone`. Em servidor com relógio em UTC (padrão na nuvem) mostram 3 horas a mais. Ex.: "Minhas OS" mostrava visita às 12:11 quando o correto era 09:11; a auditoria do superadmin também. Arquivos: `app/minhas-os/page.tsx`, `app/minhas-os/[id]/page.tsx`, `app/superadmin/auditoria/page.tsx`, `app/superadmin/billing/[tenantId]/page.tsx`, `app/assinatura/page.tsx`, `components/household/household-panel.tsx`, `components/registry/unit-sheet.tsx`, `components/registry/import-wizard.tsx` | Um formatador único com `timeZone: 'America/Sao_Paulo'` (já existe em `sessions-list.tsx`). No staging foi contornado com `TZ=America/Sao_Paulo` nos contêineres |
| P2 | Média | Manutenção | **OS aprovada e atribuída some para quem foi atribuído:** a síndica consegue atribuir uma OS aprovada (ainda sem agenda), mas "Minhas OS" só lista a partir de "agendada". O zelador ou prestador não vê o que recebeu | Listar também `approved` em `assignedList`, ou só permitir atribuir depois de agendar |
| P3 | Baixa | Minhas OS (prestador) | O histórico mostra códigos internos ("assigned", "status_changed") e horários com segundos | Traduzir os tipos de evento ("Atribuída", "Mudou de situação") e formatar sem segundos |
| P4 | Baixa | Build | O build do web baixa a fonte Inter do Google Fonts (`next/font/google`). Sem acesso a `fonts.googleapis.com` (rede corporativa, CI isolado) o build falha | Servir a fonte localmente (`next/font/local`) |

## Pendências que dependem de você

- **Hospedar o staging na nuvem:** precisa de conta em um provedor, um domínio e os segredos reais (detalhes em [README.md](README.md#colocar-na-nuvem-o-que-falta)).
- **CNPJ real da SECURITY3C** para a conta Asaas da plataforma (o staging usa um CNPJ fictício em modo simulado).
- **Chave de sandbox do Asaas por cliente:** fica para a implantação de cada condomínio, como decidido.
