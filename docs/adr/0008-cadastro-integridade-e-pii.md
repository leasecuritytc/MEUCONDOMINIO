# ADR-0008: Cadastro do condomínio — integridade entre condomínios e dados pessoais

**Status:** aceito · 2026-11-28 · sprint S3 (E2.1, E2.2, E2.3)

## Decisão

1. **Chaves estrangeiras compostas `(tenant_id, id)`** em todas as relações do cadastro. A checagem de chave estrangeira do PostgreSQL ignora a RLS; sem a chave composta, quem soubesse o id de uma unidade de outro condomínio conseguiria referenciá-la.
2. **Nada é apagado.** A API não tem `DELETE` nas tabelas do cadastro; estrutura, unidades, vínculos, veículos e pets são encerrados com data e motivo. Encerrar unidade exige encerrar antes os vínculos; veículos e pets são encerrados junto.
3. **CPF cifrado na aplicação** (AES-256-GCM, chave `PII_ENC_KEY`, em produção chave de dados do KMS), com HMAC para evitar duplicidade e busca exata, e versão mascarada (`***.982.247-**`) para a tela. O CPF completo nunca volta para o navegador nem entra na auditoria.
4. **Responsável financeiro único por unidade**, garantido por índice único parcial; trocar o responsável é uma ação auditada.
5. **Gerador em lote idempotente:** o mesmo cálculo (`generateUnitCodes`) mostra a prévia na tela e grava na API; códigos existentes no mesmo local são mantidos (`ON CONFLICT DO NOTHING`).
6. **Valores decimais como texto** (área, fração ideal) do formulário ao banco (`numeric`), sem `float`.

## Consequências

- A fração ideal já fica pronta para o rateio do M05.
- Unidades acima do contratado geram aviso, não bloqueio; o ajuste comercial é feito no M13.
