# ADR 0017 — Auditoria do superadmin e LGPD (M14)

Status: aceita · Sprint S10

## Decisões
1. **A cadeia de hash já existia** (migração 0001: `audit.append`, SHA-256 do elo anterior + JSON canônico, uma cadeia por condomínio e uma global). Esta entrega só acrescenta a **leitura**, exclusiva do superadmin (`/platform/audit`, `@PlatformAdmin`, MFA): lista com filtros (ação por prefixo, condomínio, usuário, resultado, período), detalhe com hashes, estatísticas e exportação CSV (até 500 linhas, células que começam com `=`, `+`, `-`, `@` recebem apóstrofo contra injeção de fórmula).
2. **Verificação de integridade** (`verifyChainText`, testada): recalcula o hash de cada elo com o texto exato gravado e acusa conteúdo alterado, elo anterior trocado ou registro removido (buraco de sequência). A verificação e a exportação também são auditadas.
3. **Retenção**: a auditoria guarda 5 anos e nada a apaga nem altera (ninguém tem UPDATE/DELETE; o app nem lê). Não há rotina de expurgo: passados os 5 anos, a eliminação será decisão explícita do superadmin, fora desta entrega.
4. **Direitos do titular** (`data_subject_requests`, RLS por condomínio, sem DELETE): acesso, correção, anonimização, portabilidade, oposição e revogação de consentimento. Prazo de 15 dias (art. 19, II) com marcação de vencido; um pedido em andamento por pessoa e tipo. Qualquer papel com cadastro abre o pedido (`lgpd.request`); síndico e administrador respondem (`lgpd.manage`), com texto obrigatório. A cópia dos dados do próprio titular sai em JSON com o CPF só mascarado.
5. **Anonimização** (irreversível, só em pedido de anonimização atendido): zera nome, CPF, e-mail, telefone, nascimento, observações e o vínculo com o usuário, encerra a pessoa com motivo e marca `anonymized_at`. Não apaga a linha nem o histórico financeiro (obrigação legal, art. 16, I). **Bloqueia** se houver vínculo ativo com unidade ou cobrança em aberto (`anonymizationBlockers`, testada).
6. **ROPA** (art. 37) como constante testável em `@s3c/contracts` (`ROPA`): finalidade, base legal, dados, guarda e sensibilidade por atividade, exibida para o síndico na tela de pedidos.

## Fora desta entrega
Eliminação da conta no Keycloak e do cadastro global de usuário (a conta é global entre condomínios: depende de o titular não ter outros vínculos), anonimização de placas, pets e anexos, relatório de incidentes e comunicação à ANPD, consentimentos granulares, painéis de relatórios operacionais, expurgo após 5 anos.
