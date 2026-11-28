# ADR-0005: Auditoria imutável, exclusiva do superadmin

**Status:** aceito · 2026-11-28

**Decisão:** auditoria em `audit.audit_log`, escrita **somente** pela função `audit.append` (SECURITY DEFINER), que serializa por cadeia e calcula `hash = SHA-256(prev_hash || json_canônico)`. A API (`s3c_app`) só executa a função: não lê, não altera, não apaga. Apenas `s3c_platform` (serviço do superadmin) tem SELECT. Ninguém tem UPDATE/DELETE. Retenção de 5 anos, com expurgo também auditado. A auditoria é gravada na mesma transação da ação: se falhar, a ação é desfeita.

**Verificação:** `verifyChain` em `@s3c/contracts/audit` recalcula a cadeia e aponta o primeiro registro adulterado. O cálculo em SQL e em TypeScript é idêntico e testado.

**LGPD:** apesar de exclusiva, a auditoria pode ser exportada pelo superadmin quando o condomínio (controlador), o titular ou a ANPD solicitarem formalmente.
