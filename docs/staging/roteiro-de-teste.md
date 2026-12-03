# Roteiro de teste por módulo

Ambiente: [staging local](README.md), dados de demonstração recém-criados (`down -v` e `up` para recomeçar).
Marque cada linha como ✅ (ok), ❌ (falhou) ou ⚠ (funciona, mas com ressalva) e anote o que viu.

Os resultados esperados seguem as regras do PRD. Já foram conferidos automaticamente no navegador, neste ambiente, os itens 1.1, 1.2, 1.3, 1.7, 2.1, 2.2, 2.7, 2.9, 2.11, 2.12, 3.1, 3.2, 4.1, 4.2, 4.4, 4.9, 5.1, 5.3, 5.6, 5.7, 6.1, 6.2, 6.7, 6.8, 13.1, 13.2, 13.6 e 14.1. Os demais são para você conferir.

Legenda dos perfis: **SA** superadmin · **SÍN** síndica · **MOR** morador (Torre A › 101) · **INQ** inquilina (Torre B › 202) · **ZEL** zelador · **PRE** prestador.

## M01 · Acesso, MFA, perfis e sessões

| # | Perfil | Passos | Resultado esperado |
|---|---|---|---|
| 1.1 | MOR | Entrar com `morador@s3c.local` | Vai direto para o início do Jardim das Flores, sem pedir código. Menu de morador (sem Cadastro, Financeiro, Manutenção) |
| 1.2 | SÍN | Entrar com o CPF `529.982.247-25` | Keycloak pede para configurar o autenticador; depois do código, mostra o seletor com 2 condomínios |
| 1.3 | SÍN | Sair e entrar de novo | Agora pede só o código de 6 dígitos |
| 1.4 | MOR | Errar a senha 5 vezes | Conta bloqueada temporariamente (até 15 min) |
| 1.5 | SÍN | Em "Trocar condomínio", ir ao Vila Serena | Troca de contexto; o Vila Serena está vazio (nenhum dado do Jardim aparece) |
| 1.6 | MOR | Abrir `/financeiro` digitando o endereço | Volta para o início: morador não tem acesso |
| 1.7 | MOR | "Sessões": ver os dispositivos e encerrar os outros | Lista a sessão atual com IP e horário de Brasília |
| 1.8 | SÍN | "Convites": convidar `novo@exemplo.com` como Proprietário(a) | Convite aparece na lista; o e-mail chega no Mailpit (http://localhost:8025) |
| 1.9 | SA | Console › "Novo contratante": cadastrar um condomínio em 3 etapas | Contratante criado e convite do síndico enviado ao Mailpit |

## M02 · Cadastro (estrutura, unidades, moradores, veículos, pets, colaboradores)

| # | Perfil | Passos | Resultado esperado |
|---|---|---|---|
| 2.1 | SÍN | Cadastro | 32 apartamentos, todos com responsável financeiro; filtro por Torre A/B funciona |
| 2.2 | SÍN | Abrir Torre A › 101 | Bruno (proprietário, responsável financeiro) e Marina (dependente); 1 carro BRA2E19; cachorro Thor. CPF sempre mascarado |
| 2.3 | SÍN | Adicionar morador com CPF inválido | Mensagem "CPF inválido" e nada é gravado |
| 2.4 | SÍN | Encerrar um veículo informando o motivo | Some da lista ativa, mas não é apagado (aparece ao incluir encerrados) |
| 2.5 | SÍN | Estrutura › gerar unidades de novo na Torre A (1 a 4, 4 por andar) | Nenhuma duplicada: "unidades que já existem são mantidas" |
| 2.6 | SÍN | Importar planilha (CSV/XLSX) com 3 linhas, uma com CPF errado | Prévia mostra o erro na linha certa; as válidas entram |
| 2.7 | SÍN | Painel de cadastro | 32 apartamentos de 120 contratados, 33 moradores, 3 colaboradores ativos |
| 2.8 | SÍN | Perfil e nomes: trocar "Torre" por "Bloco" | As telas passam a dizer "Bloco" |
| 2.9 | SÍN | Colaboradores | Diego (zelador, CLT), Lúcia (limpeza, terceirizada Brilho) e Rosa (diarista da 101, ter e qui) |
| 2.10 | SÍN | Encerrar a empresa Brilho | Lúcia é encerrada junto, com o mesmo motivo |
| 2.11 | MOR | Minha unidade | Vê só a 101; pode declarar quantas pessoas moram (mínimo 2), adicionar veículo e confirmar o cadastro |
| 2.12 | INQ | Minha unidade | Vê a 202 com Henrique como proprietário que não mora lá |

## M03 · Avisos (mural)

| # | Perfil | Passos | Resultado esperado |
|---|---|---|---|
| 3.1 | MOR | Avisos | 4 publicados; "Assembleia" fixado no topo e pedindo ciência; "Portão" marcado como urgente |
| 3.2 | MOR | Abrir a assembleia e clicar "Li e estou ciente" | Some o pedido de ciência; no relatório da síndica conta 1 leitura |
| 3.3 | INQ | Avisos | Vê também "Regras para mudanças na Torre B" (aviso só para a Torre B); o MOR não vê esse |
| 3.4 | SÍN | Gestão de avisos › rascunho "Festa de fim de ano" › publicar | Vai para o mural de todos |
| 3.5 | SÍN | Novo aviso urgente | Pede para digitar URGENTE antes de publicar |
| 3.6 | SÍN | Agendar um aviso para daqui a 10 minutos | Fica "Agendado"; menos de 5 minutos é recusado |
| 3.7 | SÍN | Novo aviso escolhendo WhatsApp/e-mail | Canal indisponível (fase 2); o mural é sempre usado |
| 3.8 | SÍN | Relatório do aviso da assembleia | Quem leu, quem deu ciência e quem falta, por unidade |

## M04 · Chamados (ocorrências, reclamações, sugestões)

| # | Perfil | Passos | Resultado esperado |
|---|---|---|---|
| 4.1 | MOR | Chamados | #1 elevador (em andamento, com resposta da síndica), #2 barulho contra a 202, #3 sugestão anônima |
| 4.2 | MOR | Abrir chamado: Ocorrência › Hidráulica | Recebe número de protocolo e o chamado entra "Aguardando triagem" |
| 4.3 | MOR | Reclamação contra uma unidade escolhendo a própria 101 | Recusado: não pode reclamar da própria unidade |
| 4.4 | SÍN | Central de chamados | KPIs, prazo (SLA) por cor e filtros; #2 mostra "contra Torre B › 202" |
| 4.5 | SÍN | Triar o #2 (aceitar, prioridade média) e aplicar uma advertência | Gera prazo de defesa de 5 dias úteis |
| 4.6 | INQ | Chamados (depois do 4.5) | Vê a advertência contra a 202 e pode apresentar defesa. **Não vê quem reclamou** |
| 4.7 | SÍN | Decidir a defesa (manter ou revogar) | Decisão registrada; multa mantida aparece em Financeiro › "Multas a lançar" |
| 4.8 | SÍN | Abrir o #3 | Sugestão anônima: o nome do autor não aparece |
| 4.9 | ZEL | Central de chamados | Vê #1 e #3, mas **não** a reclamação entre vizinhos (#2) |
| 4.10 | INQ | Chamado #4 (resolvido): avaliar com nota e reabrir | Avaliação gravada; reabrir só até 7 dias após resolvido |

## M05 · Financeiro (Asaas simulado)

| # | Perfil | Passos | Resultado esperado |
|---|---|---|---|
| 5.1 | SÍN | Financeiro | Conta Asaas "Conectada (Teste (simulado))", CNPJ do condomínio. Em aberto R$ 20.150,00, recebido R$ 650,00 |
| 5.2 | SÍN | Regras: multa 3% | Recusado: máximo de 2% (Código Civil). Juros acima de 1% também |
| 5.3 | SÍN | Competências › 2026-12 | 32 cobranças de R$ 650,00 (rateio igualitário de R$ 20.800,00), 1 paga (Torre A › 102, baixa manual) |
| 5.4 | SÍN | Criar competência do mês seguinte, conferir rateio, aprovar e emitir | Soma das cobranças é exatamente o total; cada unidade recebe boleto e Pix simulados |
| 5.5 | SÍN | Cancelar uma cobrança com motivo | Fica cancelada (não apagada) |
| 5.6 | MOR | Minhas cobranças | Taxa de 2026-12 da 101: abrir boleto, copiar linha digitável e Pix (fictícios) |
| 5.7 | INQ | Minhas cobranças | Cobrança da 202 vai para ela (responsável financeira), não para o proprietário |
| 5.8 | SÍN | Inadimplência | Zero por enquanto; aviso de que inadimplência nunca bloqueia portaria nem avisos urgentes |
| 5.9 | SÍN | Desconectar o Asaas e conectar de novo com `mock_11222333000181` | Reconecta; chave com outro CNPJ é recusada |

## M06 · Manutenção

| # | Perfil | Passos | Resultado esperado |
|---|---|---|---|
| 6.1 | SÍN | Manutenção | KPIs; 1 documento vencendo em 60 dias (AVCB) |
| 6.2 | SÍN | Ordens de serviço | OS 1 elevador (em cotação, ligada ao chamado #1), OS 2 portão (agendada, prestador), OS 3 lâmpadas (aprovada, atribuída ao zelador), OS 4 e 5 preventivas geradas pelos planos |
| 6.3 | SÍN | OS 1: escolher a cotação de R$ 3.800,00, enviar para aprovação e aprovar | Acima de R$ 2.000 exige 2 cotações (já tem); abaixo de R$ 10.000 a síndica aprova sozinha |
| 6.4 | SÍN | Nova OS de R$ 15.000 | Pede registro do conselho para aprovar |
| 6.5 | PRE | Minhas OS › OS 2 | Vê só a OS dele, **sem valores**; histórico em português e horário de Brasília; inicia, marca checklist, registra observação e conclui |
| 6.6 | SÍN | OS 2 concluída: aceitar com nota 5 | Nota aparece no fornecedor Faísca |
| 6.7 | ZEL | Minhas OS | Vê a OS 3 (lâmpadas) como Aprovada, com o aviso de que a visita ainda será agendada; pode registrar observação |
| 6.8 | MOR | Manutenções programadas | Vê as manutenções de áreas comuns visíveis ao morador (portão), sem valores |
| 6.9 | SÍN | Conformidade: cadastrar laudo do SPDA vencido | Aparece como vencido no topo e nos KPIs |

## M13 · Billing da plataforma (SECURITY3C)

| # | Perfil | Passos | Resultado esperado |
|---|---|---|---|
| 13.1 | SA | Console › Receita e faturas | Jardim das Flores em período de testes, R$ 708,00/mês (120 × R$ 5,90), contrato aguardando aceite |
| 13.2 | SÍN | Minha assinatura › Aceitar o contrato | "Aceito por Ana Síndica"; no console do SA o contrato fica aceito |
| 13.3 | SA | Catálogo: criar um add-on fixo | Aparece para usar em novas versões de contrato |
| 13.4 | SA | Contrato do condomínio: nova versão com 10% de desconto | Versão 2 vigente, pede novo aceite do síndico |
| 13.5 | SA | Ciclo de cobrança: gerar e emitir faturas do mês | Faturas geradas e emitidas na conta Asaas simulada da SECURITY3C, conforme o contrato e o período de testes |
| 13.6 | SA | Conta Asaas da SECURITY3C | Conectada em modo simulado com CNPJ fictício `31.415.926/0001-71`; trocar pelo real só na implantação |

## M14 · Auditoria e LGPD

| # | Perfil | Passos | Resultado esperado |
|---|---|---|---|
| 14.1 | SA | Console › Auditoria | Todas as ações da demonstração e do seu teste, com papel e IP, em horário de Brasília |
| 14.2 | SA | "Verificar a integridade da cadeia" | Cadeia íntegra |
| 14.3 | SA | Exportar CSV | Baixa até 500 registros filtrados |
| 14.4 | SÍN | Tentar abrir `/superadmin/auditoria` | Sem acesso: auditoria é só do superadmin |
| 14.5 | MOR | Meus dados e privacidade › Baixar uma cópia dos meus dados | Baixa um arquivo com os dados dele (CPF mascarado) |
| 14.6 | SÍN | Pedidos dos titulares › pedido do Bruno › iniciar e responder | Fica atendido dentro do prazo de 15 dias |

## Fechamento

- Rode `docker compose -f infra/staging/docker-compose.yml down -v` e `up -d` para voltar ao estado inicial.
- Anote os ❌ e ⚠ e mande no projeto; cada um vira correção antes do primeiro cliente.
