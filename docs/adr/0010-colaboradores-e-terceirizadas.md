# ADR 0010 — Colaboradores e empresas terceirizadas (E2.7 e E2.8)

**Status:** aceito · **Data:** 2026-12-01

## Contexto
O condomínio precisa controlar quem trabalha nele (equipe própria, funcionários das unidades e prestadores eventuais), com janela de acesso, validade, documentos que vencem e empresas terceirizadas cujo fim de contrato precisa cortar o acesso de todos os seus funcionários.

## Decisão
- **Colaborador = pessoa + vínculo.** A pessoa fica em `app.people` (mesmo CPF cifrado e mascarado dos moradores); o vínculo em `app.staff_assignments` com escopo (`tenant_staff`, `unit_staff`, `service_provider`), função, tipo de contratação, janelas de acesso (`jsonb`), validade e status. Uma pessoa pode ser moradora e colaboradora.
- **Janelas de acesso** são uma lista de `{ weekdays, startTime, endTime }`. Fim antes do início vira a noite. A regra fica em `isWithinWindows` (`@s3c/contracts`), que o controle de acesso (M10) e a portaria (M09) vão usar.
- **Integridade no banco:** terceirizado exige empresa; da unidade exige unidade (e só ele tem unidade); ao menos uma janela; um vínculo vivo por pessoa, escopo e unidade; chaves compostas `(tenant_id, id)`; RLS e sem DELETE.
- **Suspender, reativar e encerrar** valem na hora. Encerrar exige motivo e nada é apagado.
- **Encerrar empresa** encerra em cascata, na mesma transação, todos os vínculos vivos dela, com auditoria por colaborador e um resumo da empresa.
- **Concorrência otimista** na edição do vínculo (`version`; 409 se outra pessoa salvou antes).
- **Documentos** guardam tipo, observação e validade; alerta a 30 dias do vencimento (`documentState`). O arquivo entra quando houver armazenamento de objetos.
- **Permissões:** `staff.read` (gestão, conselho, portaria) e `staff.write` (gestão).

## Fora deste PR
- Escalas e turnos (vão junto da portaria, M09).
- Áreas permitidas por colaborador e sincronização com equipamentos (M10).
- Titular da unidade cadastrando a própria diarista ("Minha unidade", próximo PR).
- Aviso automático de documento vencendo (depende de notificações, M03/M14).
