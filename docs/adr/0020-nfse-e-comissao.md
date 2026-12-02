# ADR 0020 — NFS-e e comissão de revendedores (modo mock)

Status: aceita · Fase 2, item 3 (reverte a exclusão de escopo da ADR 0016)

## NFS-e da mensalidade
- Emitida pela conta SECURITY3C, pela porta `NfsePort` (`MockNfse`; `NFSE_MODE=mock` por padrão, proibido em produção; modo real ainda "não configurado": homologar com a prefeitura ou o Asaas na implantação).
- Momento configurável (`emitOn`): no pagamento (padrão) ou na emissão da fatura. Elegibilidade pura e testada (`nfseEligible`): até 3 tentativas automáticas; o superadmin reenvia manualmente.
- A referência da fatura é a chave de idempotência: emitir de novo devolve a mesma nota. ISS em centavos inteiros (`computeIss`).
- Falha não derruba o fluxo da fatura: fica em `nfse_error` (visível só ao superadmin; o síndico vê número e PDF).
- Fatura cancelada ou creditada cancela a nota; se o cancelamento falhar, fica o aviso para cancelar manualmente.

## Comissão de revendedores
- Revendedor (`resellers`), vínculo vigente por condomínio (`reseller_tenants`, um por vez, com percentual próprio) e comissão por fatura paga (`commission_entries`, única por fatura), em centavos inteiros sobre o valor efetivamente pago. Vale o vínculo vigente na data do pagamento.
- Repasse (`commission_transfers`): proposta → aprovação → execução. Mínimo de R$ 50,00 e teto de R$ 50.000,00 por repasse; um repasse em aberto por revendedor. Falha mantém as comissões presas ao repasse até cancelar (voltam a acumulado) ou tentar de novo. A execução usa a chave de idempotência `commission-transfer-<id>`; repasse "em processamento" há mais de 10 min pode ser retomado.
- Só o superadmin opera. **Step-up de MFA**: cadastrar revendedor, trocar chave Pix e aprovar repasse exigem autenticação completa (senha e segundo fator) nos últimos 5 minutos (`@FreshMfa`, claim `auth_time`; a web reautentica com `prompt=login`).
- O repasse existe só na `PayoutPort` da conta SECURITY3C (`PAYOUT_MODE=mock`, proibido em produção). O `AsaasPort` do condomínio continua sem transferência, saque ou conta bancária (invariante 4).
- Chave Pix cifrada, mascarada na tela e fora da auditoria e dos logs.
- Fatura creditada depois da comissão já repassada não gera estorno automático: fica para ajuste manual.

## Fora de escopo
Compensação automática (clawback) de comissão já repassada; feriados no calendário; NFS-e e repasse reais (por cliente, na implantação).
