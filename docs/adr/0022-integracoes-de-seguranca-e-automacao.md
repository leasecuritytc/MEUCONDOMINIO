# ADR 0022 — Integrações de segurança, controle de acesso e automação

Status: proposta (planejamento, sem código) · Fase 3 · módulos M09 (portaria), M10 (controle de acesso), M11 (automação e telemetria)

Pesquisa feita em 04/12/2026 nas páginas oficiais de cada fabricante (fontes no fim). Onde a documentação não é pública, o texto diz isso e trata a informação como hipótese a confirmar.

## 1. Contexto

O PRD já previa Hikvision via ISAPI com agente de borda e Tuya Cloud OpenAPI (ADR 0001: "integrações IoT em serviço próprio"). O usuário quer ir além da plataforma e entregar algo funcional no condomínio: CFTV, controle de acesso, alarme, interfonia e automação residencial, com Hikvision, JFL, Intelbras, HDL, Rossi e Tuya, aceitando sugestões.

Restrições que valem para tudo abaixo:

- **Isolamento por condomínio** (invariante 1): equipamento, credencial e evento sempre com `tenant_id`, RLS e FK composta.
- **Inadimplência nunca bloqueia** acesso físico, portaria, abertura de portas ou avisos urgentes (invariante 5). Nenhum caminho de abertura consulta `billingAllows` nem o status do morador no financeiro.
- **Biometria facial e imagens são dados sensíveis** (LGPD art. 11; invariante 6): cifradas, fora dos logs, com base legal e retenção definidas.
- **Um único superadmin** (ADR do PR #21): cadastro de equipamentos e chaves de integração é ato do superadmin ou de admin subordinado com escopo; o síndico só opera.
- **Auditoria** (invariante 3) em toda abertura remota, cadastro de credencial e mudança de configuração.
- Recursos pagos atrás de entitlements (M13).

## 2. Decisão

### 2.1 Arquitetura: nuvem + agente de borda

```
[ Equipamentos na LAN do condomínio ]
   Hikvision / Intelbras / Control iD (HTTP local)
   JFL / Intelbras AMT (alarme, TCP/receptora)
   HDL Buspro (gateway IP) · Rossi/PPA/Nice (relé ou Wi-Fi)
            │  LAN
   ┌────────▼─────────┐  saída HTTPS/WSS (sem porta aberta no condomínio)
   │  Agente de borda  │──────────────────────────────┐
   │ (mini PC/RPi/NUC) │  fila local + cache de credenciais
   └──────────────────┘                               │
                                                      ▼
   Tuya Cloud (openapi.tuyaus.com, Pulsar) ──► [ Serviço `integrations` (worker) ] ──► API NestJS / outbox
   Hik-Connect / Hik-Partner Pro OpenAPI ───►        adaptadores por fabricante
```

- **Serviço `integrations`** separado da API (ADR 0001), com um adaptador por fabricante atrás de portas comuns: `AccessControlPort`, `VideoPort`, `AlarmPort`, `IntercomPort`, `AutomationPort`. Igual ao Asaas: modo `mock` para dev/staging, proibido em produção.
- **Agente de borda** por condomínio para tudo que só fala na rede local (ISAPI, Control iD, Intelbras, HDL, centrais de alarme). Só faz conexões de saída para a nuvem (WebSocket com mTLS), então o condomínio não precisa de IP fixo nem porta aberta. Identidade do agente: certificado por agente, emitido no pareamento pelo superadmin, revogável.
- **Fonte da verdade é a plataforma**: pessoas, vínculos, janelas de acesso (`isWithinWindows`, ADR 0010) e suspensões (ADR 0010, `staff.service`) viram comandos idempotentes de sincronização (`credential.upsert`, `credential.revoke`). O equipamento decide a abertura **localmente** (modo standalone). Se a nuvem ou a internet caírem, a porta continua funcionando com a última lista sincronizada.
- **Eventos sobem** (acesso liberado/negado, porta forçada, alarme, campainha) por fila com `Idempotency-Key`, igual ao app de campo (ADR 0021).

### 2.2 Catálogo de marcas, categorias e forma de integração

Legenda de viabilidade: **A** = API documentada e acessível hoje; **B** = API existe mas exige programa de parceiro/NDA; **C** = sem API pública, só contato seco, protocolo de alarme ou engenharia reversa.

| Marca | Categoria | Forma de integração | Viab. | Observações |
|---|---|---|---|---|
| **Hikvision** | Controle de acesso facial (MinMoe), interfonia IP, CFTV (NVR/câmeras) | **ISAPI** (REST HTTP local) pelo agente de borda; **ISUP 5.0** (equipamento disca para a plataforma, sem IP fixo); **Hik-Connect Team OpenAPI** / **Hik-Partner Pro OpenAPI** (nuvem: dispositivos, eventos, pessoa e controle de acesso, interfonia, live view) | B | Documentação completa só no Technology Partner Program (TPP), exige cadastro com dados da empresa (CNPJ da SECURITY3C). ISAPI é o caminho mais maduro para condomínio. |
| **Intelbras** | Controle de acesso facial (SS 3530/5530/3540), interfonia (XPE, IP), CFTV (Defense IA, NVR), alarme (AMT 1016/2018/8000/9000) | Facial: **API REST local** do equipamento (integradores como Senior usam REST do fabricante; família compatível com protocolo HTTP da linha Dahua, a confirmar com a Intelbras). Alarme AMT: protocolo da receptora (**Contact ID** via IP) e software AMT Remoto; sem API pública para comando. CFTV: Defense IA tem integrações próprias. | B/C | Maior base instalada em condomínios no Brasil. Pedir documentação de integração ao canal de integradores Intelbras. |
| **Control iD** (sugestão) | Controle de acesso facial (iDFace), catracas (iDBlock), leitores (iDAccess) | **Access API REST** pública (login de sessão, usuários, faces, cartões, abertura remota, logs), modos *standalone/pro/enterprise*, **Monitor** (eventos assíncronos) e **Push** (o equipamento busca comandos no servidor, funciona sem porta aberta) | **A** | Fabricante brasileiro, documentação aberta, coleção Postman. É o caminho mais rápido para o MVP de controle de acesso. |
| **JFL** | Alarme (Active, SmartCloud), eletrificadores, PGM | Comunicação com **receptora de monitoramento** (Contact ID/IP), nuvem JFL pelos apps Active Mobile e JFL Home; não há API pública documentada | C | MVP: receber eventos como receptora IP (Contact ID) no agente de borda; comando (armar/desarmar) só com documentação da JFL. |
| **Tuya** | Fechaduras inteligentes, interruptores, sensores, câmeras Wi-Fi, campainhas | **Tuya Cloud OpenAPI** (data center Western America `openapi.tuyaus.com`, que atende o Brasil), Smart Lock Open APIs (senha temporária, abertura remota com ticket), **Message Service** (Pulsar, `pulsar+ssl://mqe.tuyaus.com:7285`) para eventos | **A** | Projeto cloud por SECURITY3C, contas dos condomínios vinculadas ao projeto. Serviços de nuvem com cota/assinatura no Tuya IoT Platform; conferir o plano antes de vender. |
| **HDL** | Automação residencial e predial (iluminação, cortinas, clima, cenas) | **Buspro** por gateway IP na LAN (integrações da comunidade: Home Assistant, Homey) ou **KNX** via KNXnet/IP; sem API cloud pública | C | Uso realista: cenas de áreas comuns (iluminação, irrigação) pelo agente de borda. Pedir SDK ao programa de parceiros HDL. |
| **Rossi** | Motores de portão (DZ Atto Wi-Fi, central WKXH90 Simply Connect) | App próprio com Alexa; **sem API pública** | C | Integração robusta: **relé** acionado pelo controlador de acesso ou pelo agente (contato seco na botoeira). Não depender do Wi-Fi do motor. |
| **PPA / Nice / Garen** (sugestão) | Motores de portão | Mesmo caso da Rossi (apps próprios, Nice tem MyNice) | C | Mesma solução por relé. |
| **Ajax** (sugestão) | Alarme sem fio profissional | Ajax Cloud Signaling / Translator para software de monitoramento (SIA, Contact ID) | B | Alternativa moderna à JFL quando o condomínio quiser alarme novo. |
| **Shelly** (sugestão) | Relés Wi-Fi, medição de energia | **API HTTP/RPC local documentada** e MQTT | **A** | Relé barato para portões, iluminação e bombas, sem nuvem de terceiros. |
| **Interfonia SIP** (sugestão) | Porteiro eletrônico IP (Hikvision, Intelbras, Fanvil, Akuvox) | **SIP** padrão para atendimento no app do morador | A/B | Caminho de longo prazo para "atender a portaria no celular". |

### 2.3 Ordem de prioridade para um MVP funcional

O critério é: valor visível para o síndico + viabilidade técnica hoje + risco baixo.

1. **Fase 3.1 — Portaria digital sem hardware novo (M09)**: visitantes e prestadores pré-autorizados pelo morador, QR code de uso único com janela, livro de portaria, encomendas. Já usa `isWithinWindows` e colaboradores (ADR 0010). Funciona antes de qualquer integração e é a base de dados que as integrações vão sincronizar.
2. **Fase 3.2 — Controle de acesso facial (M10)**, com **Control iD** primeiro (API aberta) e **Hikvision ISAPI** em seguida (documentação TPP): agente de borda, sincronização de pessoas/faces/janelas, abertura remota pelo app do porteiro e do morador, log de acessos. Revogação imediata ao encerrar vínculo ou suspender colaborador.
3. **Fase 3.3 — Fechaduras e dispositivos Tuya (M11)**: senha temporária para prestador vinculada à OS (ADR 0015/0021), abertura remota, eventos de bateria fraca virando OS preventiva.
4. **Fase 3.4 — Intelbras facial** (após receber documentação) e **portões por relé** (Rossi/PPA/Nice via controlador ou Shelly).
5. **Fase 3.5 — Alarme (JFL, Intelbras AMT)**: agente como receptora Contact ID, eventos no painel do síndico e aviso urgente pelos canais (ADR 0018).
6. **Fase 3.6 — CFTV**: só eventos e *snapshot* ligado a ocorrências; vídeo ao vivo e gravação continuam no NVR/app do fabricante (link profundo). Live view na plataforma só via Hik-Connect/VSaaS no futuro.
7. **Fase 3.7 — Automação HDL** de áreas comuns e interfonia SIP no app.

### 2.4 Modelo de dados (todas com `tenant_id NOT NULL`, RLS, FK composta, sem DELETE)

- `edge_agents` (id, tenant_id, nome, cert_fingerprint, status `pending|online|offline|revoked`, last_seen_at, versão, revoked_at, revoke_reason).
- `integration_accounts` (id, tenant_id, provider `tuya|hikconnect|...`, region, credencial cifrada por envelope (KMS), status). Chave nunca volta ao cliente nem vai a log (mesma regra do Asaas).
- `devices` (id, tenant_id, agent_id?, account_id?, provider, kind `access_reader|lock|gate_relay|alarm_panel|camera|nvr|intercom|automation`, modelo, serial, firmware, local `(tenant_id, structure_id)`, status, ended_at, end_reason).
- `access_points` (id, tenant_id, nome "Portão social", tipo `door|gate|turnstile|garage`, `fail_mode` `fail_secure|fail_safe`) e `access_point_devices` (N:N).
- `access_credentials` (id, tenant_id, person_id ou visitor_id, tipo `face|card|pin|qr|tuya_temp_password`, referência cifrada, valid_from, valid_until, status, ended_at, end_reason). Template facial **não** fica na plataforma: só a foto de cadastro cifrada no armazenamento de objetos, enviada ao equipamento e apagável pelo fluxo LGPD.
- `access_grants` (pessoa/vínculo → access_point, janelas `{weekdays,startTime,endTime}`), derivado de vínculos e colaboradores.
- `device_sync_jobs` (id, tenant_id, device_id, comando, payload_hash, idempotency_key, status `pending|sent|done|failed`, tentativas).
- `access_events` (id, tenant_id, access_point_id, device_id, pessoa?, resultado `granted|denied|forced|held_open`, método, occurred_at, snapshot_ref?) particionada por mês; retenção configurável (padrão 180 dias, eventos com ocorrência vinculada até 5 anos, alinhado aos logs).
- `alarm_events`, `automation_scenes` em fase posterior, mesmo padrão.

Contratos em `packages/contracts/src/integrations.ts` (tipos + Zod). Regras puras e testadas: `credentialIsActive(cred, now)`, `grantsFor(person, windows)`, `syncPlan(desired, current)` (diff idempotente).

### 2.5 Permissões (novas entradas em `rbac.ts`)

| Permissão | Quem | Para quê |
|---|---|---|
| `devices.manage` | superadmin e admin subordinado com escopo | Parear agente, cadastrar equipamentos e contas de integração |
| `access.read` | síndico, conselho, portaria | Ver pontos de acesso, status e log de eventos |
| `access.open` | portaria, síndico | Abrir porta/portão remotamente (com motivo) |
| `access.grant` | síndico, portaria | Autorizar visitante/prestador, emitir QR/senha temporária |
| `access.own` | morador titular | Abrir pontos permitidos à própria unidade, convidar visitantes da própria unidade |
| `alarm.read` / `alarm.arm` | síndico, portaria | Ver e armar/desarmar áreas comuns |
| `automation.operate` | síndico, zelador | Acionar cenas de áreas comuns |

Abertura remota exige MFA recente para síndico e portaria (papéis já em `MFA_REQUIRED_ROLES`). Toda abertura gera `AuditService.record('access.open', ...)` e `access_events` com quem pediu e o motivo. Dependentes não recebem `access.own` por padrão.

### 2.6 Entitlements (M13)

`integrations.access` (controle de acesso), `integrations.tuya`, `integrations.alarm`, `integrations.cftv_events`, `integrations.automation`, cobrados por ponto de acesso/dispositivo em `usage_counters`. **Exceção obrigatória:** se o contrato do condomínio ficar inadimplente, a sincronização e as aberturas **continuam funcionando**; só fica bloqueado cadastrar equipamento novo e recursos não essenciais (automação de conforto). Isto deve estar num teste de contrato.

### 2.7 O que cada marca exige (API, credenciais, contas) e o que o usuário providencia

Sim, tudo isto depende de API ou de algo equivalente (SDK, protocolo local ou relé). A tabela diz exatamente o quê, por marca.

| Marca | API/meio técnico | Conta de desenvolvedor / credencial | Precisa de agente de borda? | O que o usuário (SECURITY3C) providencia |
|---|---|---|---|---|
| **Control iD** | Access API REST local (Monitor + Push) | Nenhuma conta de fabricante; usuário/senha de cada equipamento | Sim (ou modo Push direto para a nuvem) | Equipamento de bancada; senha de admin de cada aparelho instalado |
| **Hikvision** | ISAPI (local), ISUP 5.0, Hik-Connect Team / Hik-Partner Pro OpenAPI | Cadastro no **Hikvision TPP** (OneHikID + dados da empresa) para baixar a documentação; AppKey/AppSecret da OpenAPI se usar nuvem | Sim para ISAPI; não para OpenAPI/ISUP | CNPJ e dados da empresa para o TPP; conta Hik-Partner Pro; usuário/senha de cada equipamento |
| **Intelbras** | API REST local do facial; protocolo de receptora nas centrais AMT | Pedido de documentação no canal de integradores/revendas Intelbras | Sim | Cadastro como integrador/revenda Intelbras (CNPJ); senha de cada equipamento |
| **JFL** | Receptora IP (Contact ID) para eventos; comando só com protocolo da JFL | Contato com o suporte técnico/comercial JFL pedindo protocolo de integração | Sim (agente atua como receptora) | Cadastro como revenda/monitoramento JFL; conta e senha de cada central |
| **Tuya** | Cloud OpenAPI + Message Service (Pulsar) | Conta no **Tuya IoT Platform**, projeto cloud no data center Western America, **Access ID e Access Secret**, assinatura dos serviços de API (cotas/plano) | Não | Criar a conta Tuya da SECURITY3C (posso guiar passo a passo); vincular a conta do app Smart Life/Tuya de cada condomínio ao projeto |
| **HDL** | Buspro via gateway IP ou KNXnet/IP | Pedido de SDK/protocolo ao programa de parceiros HDL | Sim | Cadastro de parceiro HDL; gateway IP no condomínio |
| **Rossi / PPA / Nice** | Sem API: relé com contato seco | Nenhuma | Sim, ou relé ligado ao controlador de acesso | Relé (ex.: Shelly) e instalador para ligar na botoeira do motor |
| **Shelly** | API HTTP/RPC local e MQTT documentadas | Nenhuma | Sim | Comprar os relés |
| **Ajax** | Cloud Signaling / Translator (SIA, Contact ID) | Conta PRO Ajax de empresa de monitoramento | Opcional | Cadastro como instalador/empresa PRO Ajax |

Itens comuns a todas as marcas, que dependem do usuário:

1. **CNPJ real da SECURITY3C** (pendência já aberta): exigido nos programas de parceiro Hikvision, Intelbras, JFL, HDL e Ajax.
2. **Agente de borda** por condomínio: um mini PC na rede local, ligado 24 h, com internet. A SECURITY3C compra e instala; o software é nosso.
3. **Credenciais de cada equipamento instalado** (usuário/senha de admin), cadastradas pelo superadmin no painel; ficam cifradas e nunca voltam à tela.
4. **Kit de bancada** para homologar cada marca antes de vender (item 3 dos próximos passos).

As chaves (Tuya Access Secret, AppSecret Hikvision, senhas de equipamentos) seguem a mesma regra do Asaas: guardadas cifradas, nunca devolvidas ao cliente nem registradas em log, e só o superadmin as cadastra.

## 3. Riscos e limites reais

- **Documentação fechada**: Hikvision (TPP), Intelbras, JFL e HDL exigem cadastro de parceiro. Ação: registrar a SECURITY3C nos programas, o que depende do CNPJ real (pendência já aberta).
- **Firmware variável**: o mesmo modelo responde diferente conforme versão. Ação: matriz de compatibilidade por modelo/firmware e testes com equipamento físico em bancada antes de vender cada marca.
- **Internet do condomínio**: decisão sempre local no equipamento; o agente guarda fila e reenvia. Abertura remota pelo app não funciona sem internet, e isso precisa estar claro no contrato.
- **Segurança física**: abertura remota é a função de maior risco. Rate limit por usuário, MFA recente, motivo obrigatório, alerta ao síndico em aberturas fora do padrão, nunca abrir a partir de evento de nuvem sem assinatura verificada. O agente não aceita conexão de entrada.
- **Tuya e nuvens de terceiros**: dependem de disponibilidade e de cotas/planos do fornecedor; latência maior que a local. Não usar Tuya como única forma de abrir porta principal.
- **Motores de portão (Rossi etc.)**: sem API; apps Wi-Fi não são confiáveis para uso coletivo. Usar relé com contato seco.
- **LGPD**: biometria facial exige base legal (consentimento específico ou outra base com análise do jurídico), RIPD (relatório de impacto), alternativa sem biometria (cartão, QR, PIN) para quem recusar, exclusão pelo fluxo LGPD propagada aos equipamentos, imagens de CFTV com retenção curta. Menores de idade: consentimento do responsável.
- **Responsabilidade civil**: falha de abertura ou abertura indevida pode gerar dano. Termo de uso específico e seguro de responsabilidade; o instalador homologado é parte do produto.
- **Custo de hardware**: agente de borda (mini PC ~R$ 600–1.200) e equipamentos ficam com o condomínio ou em comodato; precificar instalação e suporte como serviço da SECURITY3C.

## 4. Sugestões além das marcas citadas

1. **Control iD** como primeira marca de controle de acesso (API aberta, fabricante nacional, suporte em português).
2. **Shelly** para relés de portão, bombas e iluminação com API local.
3. **Ajax** para alarme sem fio moderno com sinalização em nuvem.
4. **Interfonia SIP** (Akuvox, Fanvil, Hikvision, Intelbras) para atender o porteiro no celular.
5. **Leitura de placas (LPR)** nas garagens com câmeras Hikvision/Intelbras que já fazem ANPR embarcado, liberando por placa cadastrada em `vehicles` (M02).
6. **Medição individual de água e gás** (telemetria) como serviço futuro ligado ao rateio do M05.

## 5. Próximos passos (cada um vira PR próprio, com gate)

1. Registrar a SECURITY3C no Hikvision TPP, no programa de integradores Intelbras e pedir documentação à JFL e HDL (depende do CNPJ).
2. Criar projeto no Tuya IoT Platform (data center Western America) e conferir plano de cotas.
3. Comprar kit de bancada: 1 iDFace Control iD, 1 facial Hikvision MinMoe, 1 facial Intelbras SS 3530, 1 fechadura Tuya, 1 relé Shelly, 1 mini PC.
4. PR de contratos e migrações (`devices`, `access_points`, `access_credentials`, `access_events`) com testes de RLS.
5. PR do M09 portaria digital (sem hardware).
6. PR do agente de borda + adaptador Control iD, depois Hikvision ISAPI.

## 6. Consequências

A plataforma passa a ter um serviço novo (`integrations`) e um componente instalado no condomínio (agente), o que exige processo de instalação, atualização remota do agente e monitoramento de status. Em troca, o produto deixa de ser só gestão e passa a operar portas, portões e alarmes, o que diferencia a SECURITY3C de concorrentes puramente administrativos.

## Fontes (consultadas em 04/12/2026)

- Hikvision — Open Capabilities (ISAPI, Device Gateway ISUP 5.0, HikCentral/Hik-Partner Pro/Hik-Connect Team OpenAPI): https://tpp.hikvision.com/tpp/OpenCapabilities
- Hikvision — Hik-Partner Pro OpenAPI: https://partner.hikvision.com/HPCIntegration
- Control iD — Access API: https://www.controlid.com.br/docs/access-api-en
- Tuya — Cloud API overview: https://developer.tuya.com/en/docs/cloud/api-overview
- Tuya — data centers por país (Brasil → Western America): https://raw.githubusercontent.com/tuya/tuya-home-assistant/main/docs/regions_dataCenters.md
- Tuya — Message Service (Pulsar): https://tuyaos.com/viewtopic.php?p=6701
- Tuya — fechaduras (senha temporária, abertura remota): https://developer.tuya.com/en/miniapp/solution-ai/ability/doorlock-solution/sdk-guide/temporary
- Intelbras — integração do SS Face via REST (documentação Senior): https://documentacao.senior.com.br/ronda-senior/6.10.4/integracoes-com-dispositivos/fabricantes/intelbras.htm
- Intelbras — centrais AMT monitoradas: https://www.intelbras.com/empresarial/alarmes/central-de-alarme/monitoradas
- JFL — manual Active 20 Ultra: https://jflalarmes.com.br/wp-content/uploads/2026/02/Active-20-Ultra.pdf
- HDL Buspro — integração da comunidade (Home Assistant): https://github.com/eyesoft/home_assistant_buspro
- Rossi — central WKXH90 Simply Connect (varejo, sem API pública): https://www.extra.com.br/kit-placa-central-wkxh90-simply-connect-para-portao-wifi-rossi/p/1568525796
