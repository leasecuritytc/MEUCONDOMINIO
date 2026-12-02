# ADR 0018 — Canais de aviso (push, e-mail, WhatsApp, SMS)

Status: aceita · Fase 2, item 1

## Decisão
- O mural continua obrigatório. Os demais canais são opcionais por aviso e saem de uma fila (`app.notice_deliveries`, uma linha por aviso × pessoa × canal).
- A decisão de enviar é pura e testada (`channelPlan` em `@s3c/contracts`), nesta ordem: contrato (entitlement `channel.whatsapp`/`channel.sms`) → contato cadastrado → preferência da pessoa. `false` explícito sempre vence. E-mail e push têm adesão padrão; SMS e WhatsApp exigem autorização (`DEFAULT_OPT_IN`). Aviso urgente alcança SMS/WhatsApp, salvo recusa explícita.
- Toda linha tem desfecho rastreável: `sent`, `failed` (até 3 tentativas, reenvio manual) ou `skipped` com motivo (`no_contact`, `opted_out`, `no_consent`, `no_entitlement`).
- Envio em lotes com `FOR UPDATE SKIP LOCKED`, depois do commit da publicação; falha de canal nunca desfaz o aviso nem o mural.
- Consumo de WhatsApp, SMS e e-mail alimenta `usage_counters` (M13).
- Preferências por pessoa (`person_contact_prefs`) valem para todos os vínculos do mesmo login no condomínio.
- Adaptador: `ChannelPort` com `MockChannels` (endereço contendo "falha" simula erro). `CHANNELS_MODE` diferente de `mock` ainda responde "não configurado"; o mock é proibido em produção. Provedores reais entram por cliente, como o Asaas.

## Invariantes
- Inadimplência não bloqueia avisos urgentes nem o mural (regra 5 do CLAUDE.md).
- Tabelas novas com `tenant_id`, RLS, FK composta e teste de isolamento; sem DELETE.
- Todas as ações auditadas (`notice.delivery.enqueue|dispatch|retry`, `contact_prefs.update`, `push.subscribe|unsubscribe`).
