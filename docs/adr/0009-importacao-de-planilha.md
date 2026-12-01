# ADR 0009 — Importação de planilha do cadastro (E2.4)

**Status:** aceito · **Data:** 2026-12-01

## Contexto
O síndico precisa trazer o cadastro existente (unidades, moradores, vínculos) de uma planilha, com prévia, erros por linha e dois modos de gravação (PRD M02: até 5.000 linhas, "tudo ou nada" ou "importar só as válidas", idempotente).

## Decisão
- **Leitura no navegador.** CSV com leitor próprio (`parseCSV`, detecta `;`, `,` ou tabulação, aceita BOM e aspas); XLSX com `read-excel-file` carregado sob demanda. A API recebe só a tabela de textos (`{ header, rows, mode }`), nunca o arquivo: nada de ZIP/XML sendo aberto no servidor.
- **Validação única.** `parseImportTable` (em `@s3c/contracts`) roda no front e na API. A API repete tudo e decide contra o banco; o front só mostra.
- **Duas rotas com o mesmo cálculo:** `POST /registry/import/preview` (não grava) e `POST /registry/import` (grava). A gravação é uma transação só, com `pg_advisory_xact_lock` por condomínio.
- **Idempotência:** estrutura pelo caminho; unidade por (estrutura, código); pessoa por CPF (hash), depois e-mail, depois nome dentro da unidade; vínculo por (unidade, pessoa, tipo). Registros existentes não são alterados.
- **Regras extras da importação:** CPF obrigatório para responsável financeiro; a importação não troca o responsável financeiro já definido (erro na linha); níveis de estrutura que faltam são criados com o tipo deduzido do nome ("Torre A" → torre, padrão bloco).
- **Auditoria:** um evento por estrutura, unidade, pessoa e vínculo criados (`source: "import"`, sem CPF) e um resumo `registry.import` com os totais.
- **Síncrono.** 5.000 linhas gravam em cerca de 6 s no ambiente local, então a importação roda na própria requisição. O corpo JSON da API passou a aceitar até 8 MB.

## Consequências
- Convites aos importados ficam para quando o envio de e-mail (M14) existir; hoje o convite é feito pela tela de convites.
- Se o volume crescer (administradoras com dezenas de milhares de linhas), mover a gravação para o worker (BullMQ) mantendo as mesmas funções.
