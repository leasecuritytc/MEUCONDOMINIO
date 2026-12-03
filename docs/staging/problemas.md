# Problemas encontrados na preparação do staging

Levantados em 02/12/2026 ao subir a pilha completa (PRs #1 a #14) e percorrer as telas de 6 perfis no navegador.

## Corrigidos neste PR

| # | Problema | Correção |
|---|---|---|
| C1 | **`pnpm infra:up` falhava inteiro:** a imagem `minio/minio:RELEASE.2024-12-18T13-15-44Z` não existe mais no Docker Hub ("pull access denied"). Nenhum código usa o MinIO ainda | MinIO tirado do compose de desenvolvimento; volta com a sprint de anexos, com imagem atual |
| C2 | **API e web não funcionavam em contêiner:** o emissor do token (`localhost:8080`) era usado também para o servidor buscar chaves e trocar o código, e dentro do contêiner `localhost` não é o Keycloak | Variável opcional `OIDC_INTERNAL_URL` para chamadas servidor→servidor (API e web). Sem ela, tudo segue como antes |
| C3 | `pnpm db:migrate` e `pnpm db:seed` não liam o `.env`, ao contrário do que o README indicava | Os scripts passam a ler o `.env` da raiz quando existir |
| C4 | Imagem do Keycloak só no quay.io, que nem toda rede libera | Compose usa a mesma imagem oficial pelo Docker Hub (`keycloak/keycloak:26.0.7`) |
| C5 | **Horário sem fuso:** 11 pontos do web formatavam data sem `timeZone`; com o servidor em UTC (padrão na nuvem) mostravam 3 horas a mais (ex.: visita às 12:11 em vez de 09:11; auditoria do superadmin) | Formatadores únicos `formatDateTimeBR`, `formatDateBR` e `formatDayBR` em `@s3c/contracts`, sempre em `America/Sao_Paulo`, com teste. Conferido com o servidor do web em UTC |
| C6 | **OS aprovada e atribuída sumia para quem recebeu:** "Minhas OS" só listava a partir de "agendada" | A lista inclui OS aprovada, com o aviso de que a administração ainda vai marcar a visita (dá para registrar observações) |
| C7 | Histórico da OS mostrava códigos internos ("assigned", "status_changed") e horários com segundos | `describeWorkOrderEvent` traduz cada evento ("Atribuída ao responsável", "Situação: Agendada", "Observação: …"), usado na tela do prestador e na da gestão, com teste |
| C8 | O build do web baixava a fonte Inter do Google Fonts e falhava sem esse acesso | Fonte servida do próprio app (`next/font/local` + `@fontsource-variable/inter`, licença OFL). A imagem Docker agora compila sem acesso ao Google |

## Abertos

Nenhum problema aberto encontrado nesta rodada. Os achados do seu teste pelo [roteiro](roteiro-de-teste.md) entram aqui.

## Pendências que dependem de você

- **Hospedar o staging na nuvem:** precisa de conta em um provedor, um domínio e os segredos reais (detalhes em [README.md](README.md#colocar-na-nuvem-o-que-falta)).
- **CNPJ real da SECURITY3C** para a conta Asaas da plataforma (o staging usa um CNPJ fictício em modo simulado).
- **Chave de sandbox do Asaas por cliente:** fica para a implantação de cada condomínio, como decidido.
