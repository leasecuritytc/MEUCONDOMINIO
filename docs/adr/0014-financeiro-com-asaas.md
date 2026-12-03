# ADR 0014 — Financeiro com Asaas (M05)

Status: aceita · Sprint S7

## Contexto
Cada condomínio cobra os moradores pela **própria conta Asaas** (BYOA, via API). A SECURITY3C não toca no dinheiro do condomínio. A conta SECURITY3C (mensalidade da plataforma + NFS-e) é outro fluxo e fica fora deste módulo.

## Decisões
1. **Porta mínima `AsaasPort`**: validar chave, registrar webhook, criar cliente, criar/cancelar cobrança e dar baixa em dinheiro. Não existe transferência, saque nem alteração de conta bancária; `asaas.test.ts` varre a porta e os dois adaptadores contra uma lista fechada (invariante 4).
2. **Três adaptadores por modo**: `mock` (sem rede, ids derivados do `externalReference`, só fora de produção), `sandbox` e `production` (HTTP v3). O adaptador HTTP **ainda não foi homologado**: depende da chave de sandbox do usuário.
3. **Chave de API**: cifrada (`encryptPII`), só os 4 últimos caracteres visíveis, nunca em resposta, log ou auditoria. Ao conectar, o CNPJ da conta Asaas precisa ser o do condomínio.
4. **Dinheiro em centavos inteiros** (bigint). O rateio usa `allocate` (maior resto), agora com frações ideais de até 8 casas (`numeric(12,8)`); a soma das parcelas é sempre o total e a aprovação confere isso.
5. **Competência** `draft → approved → issuing → issued → closed`. Aprovar cria as cobranças na fila numa transação; emitir envia em lotes de 100, repetível e idempotente (`externalReference` único por condomínio). Só fecha sem cobrança em aberto.
6. **Cobrança emitida é imutável**: corrigir é cancelar (também no Asaas) e emitir outra. Uma cobrança viva por unidade em cada competência (índice parcial).
7. **Webhook** público em `/webhooks/asaas/:tenantId`: token comparado por hash em tempo constante; evento processado uma vez (`UNIQUE(tenant_id, event_id)`); máquina de estados que nunca regride (pago não volta a atrasado; só estorna). Respostas 401 não dizem se o condomínio existe.
8. **Baixa manual** exige motivo (≥10 caracteres), avisa o Asaas (`receiveInCash`) e fica na auditoria.
9. **Multas do M04**: a multa mantida (`pending_billing`) vira cobrança com um clique; a tela mostra só unidade, valor e responsável financeiro, nunca o autor da reclamação.
10. **Inadimplência é só informação**: nunca bloqueia acesso físico, portaria, portas nem avisos urgentes (invariante 5), e a tela diz isso.
11. **Multa ≤ 2% e juros ≤ 1% ao mês** (CC art. 1.336 §1º) são validados no contrato e no banco (CHECK).

## Fora desta entrega
Homologação com o sandbox real, fila com limite de taxa (BullMQ), conciliação diária, régua de cobrança pelo M03, acordos/parcelamento, despesas e prestação de contas, formulário de cobrança avulsa na tela (a API já existe) e NFS-e da conta SECURITY3C.
