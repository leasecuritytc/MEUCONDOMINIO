# ADR-0004: Asaas em dois fluxos independentes

**Status:** aceito · 2026-11-28

**Decisão:** "tudo pelo Asaas", em dois fluxos que nunca se misturam:

1. **Moradores → condomínio (M05):** cada condomínio tem conta Asaas própria, no próprio CNPJ, e conecta a plataforma pela chave de API. A plataforma emite e concilia cobranças pela API. O adapter só expõe uma lista fechada de operações; **transferências, saques e alteração de conta bancária não existem no código**. A chave é cifrada (KMS) e nunca volta ao navegador. O CNPJ da conta Asaas deve ser igual ao do condomínio.
2. **Condomínio → SECURITY3C (M13):** mensalidade da plataforma cobrada pela conta Asaas da SECURITY3C, com NFS-e pelo emissor do Asaas. Transferência só para repasse de comissão a revendedores, com aprovação do superadmin e MFA.

**Por quê:** a SECURITY3C nunca custodia dinheiro de terceiros (sem enquadramento como instituição de pagamento) e o condomínio mantém controle total da própria conta.
