# ADR 0019 — Incidentes de segurança e relatório à ANPD

Status: aceita · Fase 2, item 2 (reverte a exclusão de escopo da ADR 0017)

## Decisão
- O condomínio (controlador) registra o incidente (`security_incidents`) e conduz: registrado → avaliado → comunicado → encerrado. Linha do tempo só de inclusão (`security_incident_events`). Nada é apagado; encerra-se com data e motivo.
- Permissão: `lgpd.manage` (síndico e administrador). O superadmin vê os incidentes em aberto de todos os condomínios (`/platform/incidents`).
- O sistema sugere o risco (`suggestRisk`: dados financeiros, credenciais, saúde, biometria, crianças, 100+ titulares), mas quem decide é o controlador, com justificativa obrigatória.
- Risco relevante: prazo de 3 dias úteis contados da ciência (Res. CD/ANPD 15/2024), até 23:59 de Brasília; fins de semana não contam, feriados não são considerados. Comunicação fora do prazo exige motivo do atraso. Encerrar exige comunicação à ANPD e aviso aos titulares.
- O relatório é um rascunho no roteiro do formulário da ANPD (controlador, encarregado, natureza, dados, titulares, medidas). Não há envio automático: o encarregado envia pelo formulário oficial e registra o protocolo aqui.
- A auditoria recebe só estados e identificadores, nunca o texto livre do incidente.

## Fora de escopo
Calendário de feriados; envio automático à ANPD; modelo de comunicado aos titulares.
