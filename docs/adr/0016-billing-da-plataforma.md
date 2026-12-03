# ADR 0016 — Billing da plataforma (M13)

Status: aceita · Sprint S9

## Decisões
1. **Quem paga e quem recebe**: o condomínio (CNPJ) paga a SECURITY3C, pela conta Asaas da SECURITY3C, configurada uma vez pelo superadmin (chave cifrada, 4 últimos caracteres visíveis, webhook com token por hash). É separado do M05 (moradores → condomínio) e reutiliza a mesma porta `AsaasPort` (sem transferência, saque ou alteração de conta).
2. **Catálogo global** (sem `tenant_id`, invisível ao `s3c_app`): plano, add-on fixo, add-on medido, serviço recorrente, serviço pontual e locação. Item encerrado exige motivo; nada é apagado.
3. **Contrato versionado e imutável**: cada mudança cria uma nova versão com **cópia** dos itens e preços do catálogo no dia; só um contrato vigente por condomínio (índice parcial). O síndico faz o aceite eletrônico (só ele escreve em `accepted_by/at`, por GRANT de coluna).
4. **Cálculo da fatura** (função pura, testada): `max(mínimo do plano, unidades × preço)` + add-ons fixos + excedente medido do ciclo anterior + serviços recorrentes + parcela de serviço pontual (`allocate`, soma exata) − desconto em pontos-base (não incide sobre parcela única). Unidades cobradas = `max(contratadas, ativas)`; acima de 5% da contratada gera alerta comercial, sem bloquear nada. Total = soma das linhas.
5. **Ciclo idempotente**: uma fatura mensal viva por condomínio e ciclo (índice único parcial) e `external_reference` único; reexecutar não duplica nem reemite. Falha no Asaas deixa a fatura em rascunho com o motivo. Fatura emitida não muda: cancela-se com motivo (ou credita, se paga).
6. **Upgrade** no meio do ciclo gera fatura **complementar** pró-rata (diferença mensal × dias restantes, arredondada para baixo); downgrade vale no próximo ciclo.
7. **Inadimplência** (por dias da fatura mais antiga em atraso, política por contrato, padrão 15/30/60): `past_due` → `restricted` (gestão em leitura, sem novas competências) → `suspended` (só regularizar e exportar). Carência do superadmin (até 90 dias, com motivo) segura em `past_due`. Pagar reabre sozinho (webhook reavalia). **Acesso físico, portaria, abertura de portas e avisos urgentes nunca são bloqueados** (teste de regra pura; nenhuma rota de acesso consulta a assinatura). Nesta fatia só `FinanceService.createPeriod` aplica o bloqueio; os demais módulos de escrita ficam para quando houver mais de um módulo pago.
8. **Webhook** público em `/webhooks/asaas-plataforma` (token comparado por hash em tempo constante, evento idempotente por `event_id`, estado nunca regride: pago não volta a atrasado).
9. **Direitos** (módulos e canais) saem do contrato por união ordenada dos itens (`entitlementsFor`); o enforcement por funcionalidade (feature flags) entra com os módulos pagos.
10. **Teste não suja o painel**: o teste de isolamento apaga o que cria.

## Fora desta entrega
Repasse de comissão a revendedor (aprovação do superadmin + MFA de step-up), emissão real de NFS-e (o status fica `pending`; o código de serviço e o momento da emissão já são configuráveis), fila com limite de taxa, conciliação diária, avisos de cobrança pelo M03, rotina agendada (hoje a reavaliação roda ao abrir "Minha assinatura", no webhook e no botão do superadmin), medição automática de consumo (há endpoint para registrar), homologação do cliente HTTP com sandbox real (feita por cliente, na implantação).
