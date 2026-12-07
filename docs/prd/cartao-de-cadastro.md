# PRD · Cartão de cadastro do condomínio

Versão 1.1 · 04/12/2026 · Produto MEUCONDOMINIO (SECURITY3C)

## 1. Resumo

O cartão de cadastro substitui o cadastro manual de um condomínio novo. O superadmin gera um link seguro, o síndico preenche a **ficha do imóvel** pelo celular, sem criar conta, e o superadmin revisa e aprova. A aprovação cria o condomínio em teste com estrutura, unidades, áreas comuns e o convite do síndico. Depois, um segundo link coleta moradores e veículos (etapa 2), e os dados alimentam a página do condomínio com fotos e vídeo (etapa 3).

A ficha trata **três tipos de condomínio**, cada um com perguntas, montagem da estrutura e validações próprias:

| Tipo           | O que é                                                                | Divisão                          | Unidade                |
| -------------- | ---------------------------------------------------------------------- | -------------------------------- | ---------------------- |
| **Vertical**   | Prédio ou torres de apartamentos                                       | Bloco ou torre (ou prédio único) | Apartamento, por andar |
| **Horizontal** | Casas em ruas ou vila                                                  | Rua                              | Casa                   |
| **Fechado**    | Condomínio ou loteamento fechado de lotes e casas, com muro e portaria | Quadra                           | Lote                   |

## 2. Objetivos e métricas

| Objetivo                        | Métrica                                                           | Meta           |
| ------------------------------- | ----------------------------------------------------------------- | -------------- |
| Reduzir o tempo de implantação  | Tempo entre gerar o link e aprovar                                | ≤ 3 dias úteis |
| Dados completos na primeira vez | Fichas aprovadas sem devolução                                    | ≥ 70%          |
| Facilidade para o síndico       | Fichas abertas que são enviadas                                   | ≥ 80%          |
| Estrutura correta               | Divergência entre total declarado na convenção e unidades geradas | 0 na aprovação |
| Base para vender serviços       | Fichas com planta ou croqui anexado                               | ≥ 60%          |

Fora do escopo desta versão: importação de planta em CAD, georreferenciamento de lotes, cálculo de fração ideal.

## 3. Personas e permissões

| Persona                                     | Faz                                                                                        | Não faz                                                   |
| ------------------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| **Superadmin** (único, a SECURITY3C)        | Gera, reenvia e revoga links; revisa; devolve com observação; recusa; aprova; baixa anexos | —                                                         |
| **Síndico** (sem conta, pelo link)          | Preenche, salva rascunho, anexa arquivos, envia                                            | Ver fichas de outros; alterar após envio, salvo devolução |
| **Admin e síndico do condomínio** (etapa 2) | Distribuem o link de moradores e aprovam cadastros                                         | Gerar link de ficha do imóvel                             |
| **Morador** (etapa 2)                       | Informa a própria unidade, pessoas e veículos                                              | Ver outros moradores                                      |

Rotas do superadmin exigem `@PlatformAdmin`. Rotas públicas aceitam apenas o token no cabeçalho `x-intake-token`.

## 4. Fluxo principal

1. Superadmin abre **Fichas do imóvel** e gera o link (nome de referência, contato, validade de 1 a 30 dias, padrão 7).
2. O sistema mostra o link uma única vez, com botões de copiar e WhatsApp. No banco fica só o hash SHA-256 do token (256 bits).
3. O síndico abre o link e passa por 7 etapas: Identificação → Endereço → Tipo e estrutura → Áreas comuns → Plantas e fotos → Síndico → Revisão e envio.
4. Cada alteração é salva sozinha (rascunho). O síndico pode fechar e voltar pelo mesmo link até a validade.
5. No envio, o síndico aceita o aviso de privacidade e declara que as informações são verdadeiras. A ficha fica bloqueada.
6. O superadmin vê a ficha com pendências e alertas, e escolhe: **Aprovar**, **Devolver** (com observação, reabre para o síndico) ou **Recusar** (com motivo).
7. Ao aprovar, numa única transação: contratante em teste, estrutura, unidades, áreas comuns, perfil do imóvel e convite do síndico (72 h), tudo auditado.

### Estados da ficha

`open` (aberta) → `submitted` (enviada) → `approved` (aprovada) ou `rejected` (recusada) ou `returned` (devolvida, volta a ser editável) · `revoked` (link revogado). Link vencido continua no estado em que estava, mas o acesso público responde "link vencido".

Estados de tela: carregando, rascunho salvo, salvando, erro de rede (mantém o que foi digitado e tenta de novo), link inválido, link vencido, ficha já enviada, sucesso.

## 5. Campos comuns aos três tipos

**Identificação:** razão social (obrigatória, como no CNPJ), nome fantasia, CNPJ (obrigatório, dígito verificador), e-mail e telefone do condomínio, ano de construção, construtora.

**Endereço:** CEP (preenche o resto automaticamente), logradouro, número (ou s/n), complemento, bairro, cidade, UF, ponto de referência.

**Perfil geral:** tipo de portaria (obrigatório: própria, terceirizada, remota, híbrida ou sem portaria), entradas ou portarias, vagas de visitantes, área total do terreno em m², total de unidades segundo a convenção (conferido com a lista gerada), observações.

**Áreas comuns:** catálogo com 27 áreas em 4 grupos (lazer, esporte, social, apoio) e "outra área" com nome livre; cada área tem quantidade e se exige reserva. Ex.: piscina adulto, academia, quadra poliesportiva, salão de festas, salão de jogos, sauna, churrasqueira, espaço pet, coworking, sala de encomendas.

**Infraestrutura e segurança:** 14 itens (elevadores, gerador, cisterna, gás encanado, energia solar, carregador de carro elétrico, CFTV, controle de acesso, portão automático, cerca elétrica, interfone, sistema de incêndio, para-raios, acessibilidade). Serve para a SECURITY3C dimensionar serviços.

**Plantas e fotos:** até 12 arquivos de até 15 MB, tipos planta baixa, croqui, foto e documento; PDF, PNG, JPEG ou WEBP, conferidos pelo conteúdo do arquivo e não só pela extensão. Remover um anexo o encerra com data, sem apagar.

**Síndico:** nome, e-mail, celular, fim do mandato (data futura), se é síndico profissional.

## 6. Campos por tipo

### 6.1 Vertical

Perguntas do perfil:

- Tem muro e portão com controle de entrada? (obrigatória)
- Elevadores no total, vagas de garagem no total (opcionais)

Estrutura, por bloco ou torre (cada bloco pode ser diferente):

- Nome (Bloco A, Torre 1) ou "sem divisão" para prédio único
- Primeiro e último andar com apartamentos
- Apartamentos por andar
- Dígitos do número do apartamento (2 → 101, 3 → 1001)
- Cobertura: quantidade diferente no último andar (opcional)
- Subsolos de garagem e elevadores do bloco (opcionais)

Montagem rápida: "Quantos blocos?", "Andares", "Apartamentos por andar", "Tem apartamentos no térreo?", nomes por letra ou número. Depois cada bloco pode ser ajustado.

Exemplo: Residencial Solar, 3 blocos. Bloco A com 12 andares × 4 e cobertura com 2 (46 apartamentos, 2 subsolos, 2 elevadores); Bloco B com 12 × 4 (48); Bloco C com 8 × 4 (32). Total 126, igual ao declarado na convenção.

### 6.2 Horizontal

Perguntas do perfil:

- Tem muro e portão com controle de entrada? (obrigatória)
- Tipo das casas: térreas, sobrados ou os dois (opcional)
- Vagas de garagem no total (opcional)

Estrutura, por rua (cada rua pode ter numeração diferente):

- Nome da rua (Rua 1, Rua das Acácias)
- Primeira e última casa, prefixo opcional ("Casa "), zeros à esquerda
- Opção de numeração contínua no condomínio todo

Exemplo: Vila das Flores, 3 ruas. Rua 1 com casas 1 a 20, Rua 2 com 1 a 18, Rua 3 com 1 a 12. Total 50 casas, sobrados, 1 portaria.

### 6.3 Fechado

O muro e a portaria são parte do tipo, então a ficha não pergunta se é fechado.

Perguntas do perfil:

- Lotes com casa construída (o restante conta como vazio ou em obra)
- Ruas internas
- Perímetro do muro em metros (ajuda a planejar câmeras e cerca)
- Tem associação de moradores além do condomínio

Estrutura, por quadra:

- Nome da quadra (Quadra A, Quadra 1)
- Primeiro e último lote, prefixo ("Lote "), numeração contínua opcional

Exemplo: Reserva do Bosque, 6 quadras de 30 lotes = 180 lotes, 112 com casa, 9 ruas internas, perímetro de 3.200 m, associação de moradores, 2 portarias.

## 7. Regras de validação

| Regra                                                                   | Mensagem                                                   |
| ----------------------------------------------------------------------- | ---------------------------------------------------------- |
| CNPJ com dígito verificador válido e único entre contratantes           | "CNPJ inválido" / "Já existe um contratante com este CNPJ" |
| Tipo obrigatório                                                        | "Escolha o tipo do condomínio"                             |
| Vertical e horizontal: muro e portão obrigatório                        | "Informe se há muro e portão com controle de entrada"      |
| Último andar não pode ser menor que o primeiro                          | "O último andar não pode ser menor que o primeiro"         |
| Ao menos uma divisão e ao menos uma unidade                             | "Nenhuma unidade gerada. Confira andares e números."       |
| Até 2.000 unidades por divisão e 10.000 no condomínio; até 100 divisões | Mensagem com o limite                                      |
| Nomes de divisão não se repetem; "sem divisão" só uma vez               | "Nome repetido"                                            |
| Área comum repetida                                                     | "Área repetida; use a quantidade"                          |
| Mandato no futuro                                                       | "O mandato precisa terminar no futuro"                     |

Alertas que não bloqueiam o envio, mostrados ao superadmin: total gerado diferente do declarado na convenção; no fechado, lotes com casa maior que o total de lotes; sem planta ou croqui; sem fotos.

## 8. Dados e segurança

- `app.property_intakes` e `app.property_intake_files` são tabelas da plataforma, com RLS ligada e sem política para o papel da aplicação; o acesso público passa por funções `SECURITY DEFINER` que recebem só o hash do token.
- Na aprovação, `app.tenants.property` guarda o perfil (tipo, perguntas do tipo e resumo da estrutura) e `app.common_areas` recebe as áreas, com `tenant_id` e RLS.
- Tudo passa por `AuditService.record` na mesma transação (cadeia global e cadeia do condomínio). Leitura da auditoria só pelo superadmin.
- Nada é apagado: links são revogados, anexos encerrados, fichas recusadas guardam o motivo.
- Arquivos ficam no volume `uploads` do servidor (incluído no backup) e só o superadmin baixa.

## 9. LGPD

- A ficha do imóvel tem dados do condomínio (pessoa jurídica) e do síndico (nome, e-mail, celular). Base legal: execução de contrato e procedimentos preliminares.
- Aviso de privacidade versionado e aceite registrado com data, IP e navegador.
- A etapa 2 (moradores e veículos) terá aceite próprio de cada morador, CPF opcional e cifrado, placa mascarada na listagem.
- Retenção conforme a política da plataforma (5 anos para registros de auditoria); fichas recusadas podem ser eliminadas pelo fluxo LGPD.

## 10. Acessibilidade e experiência

Mobile-first, rótulos explícitos, foco visível, alvos de 44 px, erros ligados ao campo, nada indicado só por cor, barra de progresso com etapa atual, quadro da estrutura com total por divisão.

## 11. Etapas de entrega

| Etapa | Entrega                                                                                                    | Situação               |
| ----- | ---------------------------------------------------------------------------------------------------------- | ---------------------- |
| 1     | Ficha do imóvel por link com 3 tipos, revisão e aprovação                                                  | Mesclada (PR #24)      |
| 2     | Link de moradores: unidade, pessoas, telefone, veículos, aceite LGPD, aprovação pelo síndico, QR por bloco | Entregue, ver seção 12 |
| 3     | Página do condomínio com fotos, vídeo e identidade do condomínio (white-label pelo superadmin)             | Após etapa 2           |

## 12. Etapa 2: link de cadastro dos moradores

**Fluxo.** O superadmin libera o recurso na ficha aprovada ("Liberar para o síndico"). O síndico ou a administração (permissão `people.write`) abre Cadastro, Link dos moradores e gera um link geral ou restrito a um bloco, com validade de 1 a 90 dias (padrão 30), mensagem pronta para o WhatsApp e QR em PNG para a portaria ou o elevador. O endereço só aparece na criação (o banco guarda o hash). O morador abre o link, escolhe bloco e unidade, informa quem mora e os veículos e envia. O cadastro fica pendente até a aprovação, que cria pessoas, vínculos e veículos numa única transação auditada.

**Campos do morador.** Unidade (lista do link; no link de bloco, só as unidades daquele bloco). Pessoas (até 10): nome completo, vínculo (proprietário, inquilino, morador, dependente), celular (obrigatório na primeira pessoa), e-mail, responsável pelo pagamento. Veículos (até 6): tipo, placa (Mercosul ou antiga; bicicleta sem placa), marca, modelo, cor. Aceite da Política de Privacidade e declaração de veracidade. **CPF não é pedido** (minimização); a administração completa depois, se precisar.

**Regras.** Pelo menos um proprietário ou inquilino; um só responsável pelo pagamento e nunca um dependente; placa válida e sem repetição; no máximo 3 cadastros pendentes por unidade; link revogado, vencido ou com o recurso bloqueado não abre. Na aprovação: nome já vinculado à unidade não é duplicado; o responsável pelo pagamento substitui o anterior (aviso antes); placa já cadastrada no condomínio bloqueia a aprovação com mensagem clara.

**Segurança.** Tabelas `app.resident_links` e `app.resident_registrations` com `tenant_id`, RLS e chaves compostas; acesso público só pela função `app.resident_link_by_token` (hash SHA-256); token no cabeçalho `x-resident-token`, fora da URL da API; placas mascaradas nas listas; nada é apagado (link revogado e cadastro recusado guardam data e motivo).
