import type { Metadata } from 'next';
import Link from 'next/link';

/**
 * Landing page pública de venda do Meu Condomínio (SECURITY3C).
 * Rota nova e independente: não altera a raiz do site (que segue levando ao login) nem a apps/landing estática.
 * Cores fixas da identidade SECURITY3C (verde-floresta, dourado e creme), sem depender do tema do sistema.
 * Regra de conteúdo: só descreve o que o sistema já faz; sem preços, números de clientes ou depoimentos inventados.
 */

export const metadata: Metadata = {
  title: 'Meu Condomínio · Gestão de condomínio por SECURITY3C',
  description:
    'Avisos, chamados com sigilo, cobranças pelo Asaas, manutenção e app de campo offline num só lugar, com LGPD e auditoria. Meu Condomínio, por SECURITY3C.',
  openGraph: {
    title: 'Meu Condomínio · SECURITY3C',
    description: 'Chega de gerir o condomínio pelo grupo de WhatsApp.',
    images: ['/ilustracoes/condominio-ilustrativo-capa.webp'],
    locale: 'pt_BR',
    type: 'website',
  },
};

/** WhatsApp comercial da SECURITY3C: (35) 98839-6710. Abre a conversa com uma mensagem pronta. */
const WHATSAPP = '5535988396710';
const CONTATO = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent('Olá! Vim pelo site e quero um orçamento do Meu Condomínio.')}`;

const NAV = [
  { href: '#modulos', label: 'O que faz' },
  { href: '#transparencia', label: 'Transparência' },
  { href: '#perfis', label: 'Para quem' },
  { href: '#seguranca', label: 'Segurança' },
  { href: '#planos', label: 'Planos' },
  { href: '#duvidas', label: 'Dúvidas' },
];

const DORES = [
  { t: 'Os avisos se perdem', d: 'O comunicado importante some no meio de dezenas de mensagens, e ninguém sabe quem viu.' },
  { t: 'A cobrança vai para o privado', d: 'Boleto, 2ª via e atraso viram conversa individual, sem padrão e sem comprovação.' },
  { t: 'Reclamar expõe o morador', d: 'Quem reclama do vizinho no grupo vira alvo. Muitos preferem ficar calados.' },
  { t: 'Nada fica registrado', d: 'Quando o síndico muda, a história do condomínio vai embora junto com o celular dele.' },
];

const MODULOS: { icon: IconName; t: string; d: string }[] = [
  { icon: 'megafone', t: 'Avisos', d: 'Mural de comunicados do condomínio, com o histórico guardado e aviso por e-mail, push, WhatsApp ou SMS quando o canal estiver ativo.' },
  { icon: 'balao', t: 'Chamados com sigilo', d: 'Ocorrências, reclamações e sugestões com acompanhamento de status. O nome de quem reclama fica protegido.' },
  { icon: 'moeda', t: 'Financeiro com Asaas', d: 'Boletos e Pix emitidos pela conta do próprio condomínio no Asaas, 2ª via para o morador e visão de inadimplência.' },
  { icon: 'chave', t: 'Manutenção', d: 'Ativos, manutenções preventivas com checklist, ordens de serviço e fornecedores, tudo com prazo e responsável.' },
  { icon: 'celular', t: 'App de campo offline', d: 'Zelador e prestador recebem só as ordens de serviço deles e registram o trabalho mesmo sem internet. Tudo sincroniza depois.' },
  { icon: 'pessoas', t: 'Cadastro completo', d: 'Torres, unidades, moradores, veículos, pets e colaboradores, com importação da planilha que você já tem.' },
  { icon: 'escudo', t: 'LGPD', d: 'Pedidos do titular, cópia dos dados, registro de incidentes e trilha de auditoria guardada por 5 anos.' },
];

const TRANSPARENCIA = [
  { t: 'Cada chamado tem status', d: 'O morador vê em que pé está o pedido dele, sem precisar perguntar ao síndico.' },
  { t: 'Cobrança com comprovação', d: 'Cada boleto e cada Pix ficam registrados, com o histórico de pagamentos da unidade.' },
  { t: 'Manutenção com histórico', d: 'O que foi feito, quando, por quem e por qual fornecedor fica guardado para o próximo síndico.' },
  { t: 'Quem fez o quê, registrado', d: 'Toda ação importante entra na trilha de auditoria, que não pode ser apagada.' },
];

const PERFIS = [
  { t: 'Síndico', d: 'Gestão completa do condomínio: cobranças, chamados, manutenção, equipe e avisos, num painel só.' },
  { t: 'Administradora', d: 'Vários condomínios com a mesma ferramenta, cada um com os dados separados e o acesso controlado.' },
  { t: 'Morador', d: 'Boletos, avisos, chamados e dados da unidade num só lugar, com login individual.' },
  { t: 'Zelador e prestador', d: 'Só as ordens de serviço atribuídas a eles, sem acesso a valores, num app que funciona sem internet.' },
];

const SEGURANCA = [
  ['Cada condomínio isolado.', 'Os dados de um condomínio nunca aparecem em outro.'],
  ['Verificação em duas etapas', 'para quem administra, com aplicativo autenticador.'],
  ['Dados pessoais protegidos.', 'CPF e outros dados sensíveis cifrados e mascarados na tela.'],
  ['Tudo auditado.', 'Quem fez o quê fica registrado, e os registros são guardados por 5 anos.'],
  ['Cobrança sem risco para o caixa.', 'O sistema só cria e cancela cobranças: não faz transferência nem saque.'],
  ['Inadimplência não bloqueia', 'a portaria, as portas nem os avisos urgentes.'],
];

const PASSOS = [
  ['Conversa e orçamento', 'Entendemos o tamanho e a rotina do condomínio e enviamos a proposta.'],
  ['Estrutura cadastrada', 'Cadastramos o condomínio, as torres e as unidades, com a sua identidade visual se quiser.'],
  ['Importação da planilha', 'Você envia a planilha de moradores, e o sistema mostra os erros por linha antes de gravar.'],
  ['Moradores convidados', 'Cada morador recebe o convite e passa a ter o próprio acesso.'],
];

const DUVIDAS = [
  ['Preciso instalar alguma coisa?', 'Não. O sistema funciona no navegador do computador e do celular. O app de campo pode ser adicionado à tela inicial do celular e funciona sem internet.'],
  ['O dinheiro passa pela SECURITY3C?', 'Não. As cobranças são emitidas na conta do próprio condomínio no Asaas, e o valor cai direto nela. O sistema não faz transferências nem saques.'],
  ['Quem reclama fica exposto?', 'Não. Nos chamados com sigilo, o nome de quem abriu fica protegido e só aparece para quem tem permissão.'],
  ['Já tenho uma planilha de moradores. Perco o trabalho?', 'Não. A planilha é importada (CSV ou Excel), e o sistema aponta o que precisa ser corrigido antes de gravar.'],
  ['E a LGPD?', 'O sistema registra os pedidos do titular, gera a cópia dos dados, registra incidentes e guarda a trilha de auditoria por 5 anos.'],
  ['O condomínio pode ter a própria marca?', 'Sim. Cada condomínio pode ter logo e cores próprias, configurados pela SECURITY3C.'],
];

export default function ConhecaPage() {
  return (
    <div className="bg-[#F7F1E1] text-[#16201a] [scroll-behavior:smooth] motion-reduce:[scroll-behavior:auto]">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-[#CCA053] focus:px-4 focus:py-2 focus:font-semibold focus:text-[#030805]"
      >
        Ir para o conteúdo
      </a>

      <Topo />

      <main id="conteudo">
        {/* Hero */}
        <section id="inicio" className="relative overflow-hidden bg-[linear-gradient(180deg,#030805,#0B2E1B)] text-[#F7F1E1]">
          <div aria-hidden className="pointer-events-none absolute -right-40 -top-40 h-[520px] w-[820px] rounded-full bg-[#CCA053]/20 blur-3xl" />
          <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.05fr_1fr] md:py-20">
            <div className="min-w-0">
              <p className="mb-4 text-xs font-semibold uppercase tracking-[0.16em] text-[#CCA053]">Gestão de condomínio por SECURITY3C</p>
              <h1 className="mb-5 text-balance text-[32px] font-bold leading-tight sm:text-5xl">
                Chega de gerir o condomínio <span className="font-serif italic text-[#F3D589]">pelo grupo de WhatsApp.</span>
              </h1>
              <p className="mb-7 max-w-[54ch] text-lg text-[#F7F1E1]/85">
                Avisos, chamados, cobranças e manutenção num só lugar, com registro de tudo. O síndico decide com informação, e o morador acompanha sem precisar perguntar.
              </p>
              <div className="flex flex-wrap gap-3">
                <BotaoOuro href={CONTATO} externo>Solicitar orçamento</BotaoOuro>
                <a href="#modulos" className="inline-flex min-h-[48px] items-center rounded-lg border-2 border-[#F7F1E1]/50 px-6 font-semibold hover:border-[#F7F1E1] hover:bg-[#F7F1E1]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CCA053] focus-visible:ring-offset-2 focus-visible:ring-offset-[#030805]">
                  Ver o que o sistema faz
                </a>
              </div>
              <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-[#F7F1E1]/80">
                <li className="flex items-center gap-2"><Check /> Funciona no celular</li>
                <li className="flex items-center gap-2"><Check /> Dados isolados por condomínio</li>
                <li className="flex items-center gap-2"><Check /> Adequado à LGPD</li>
              </ul>
            </div>
            <figure className="m-0 min-w-0">
              <Navegador>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/landing/tela-painel.jpg" alt="Painel do síndico do Meu Condomínio, com atalhos para Avisos, Chamados, Financeiro, Cadastro e Manutenção" width={780} height={670} className="block h-auto w-full" />
              </Navegador>
              <figcaption className="mt-2 text-[13px] text-[#F7F1E1]/70">Painel do síndico, com dados de demonstração.</figcaption>
            </figure>
          </div>
        </section>

        {/* Dores */}
        <section aria-labelledby="t-dores" className="border-b border-[#e3dccb] bg-white py-16 md:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 id="t-dores" className="mb-8 max-w-3xl text-balance text-3xl font-bold sm:text-4xl">Quatro sinais de que o WhatsApp já não dá conta</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {DORES.map((x, i) => (
                <article key={x.t} className="rounded-xl border border-[#e3dccb] bg-[#F7F1E1]/50 p-5">
                  <span aria-hidden className="mb-3 inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#EF4444]/10 text-sm font-bold text-[#B91C1C]">{i + 1}</span>
                  <h3 className="mb-1 text-lg font-semibold">{x.t}</h3>
                  <p className="text-[#4f5b53]">{x.d}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Módulos */}
        <section id="modulos" aria-labelledby="t-modulos" className="scroll-mt-20 py-16 md:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <Titulo id="t-modulos" eyebrow="O que o sistema faz" lead="Cada área resolve uma tarefa que hoje está espalhada entre planilha, papel e mensagem.">
              Tudo o que o condomínio precisa, num só lugar
            </Titulo>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {MODULOS.map((m) => (
                <article key={m.t} className="rounded-xl border border-[#e3dccb] bg-white p-6 shadow-sm">
                  <span aria-hidden className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-lg bg-[#0B2E1B] text-[#CCA053]">
                    <Icone nome={m.icon} />
                  </span>
                  <h3 className="mb-1 text-lg font-semibold">{m.t}</h3>
                  <p className="text-[#4f5b53]">{m.d}</p>
                </article>
              ))}
              <article className="flex flex-col justify-center rounded-xl bg-[#0B2E1B] p-6 text-[#F7F1E1]">
                <h3 className="mb-2 text-lg font-semibold text-[#F3D589]">Quer ver funcionando?</h3>
                <p className="mb-4 text-[#F7F1E1]/85">Mostramos o sistema com dados de demonstração, na sua realidade.</p>
                <div><BotaoOuro href={CONTATO} externo>Pedir demonstração</BotaoOuro></div>
              </article>
            </div>
            <figure className="m-0 mt-10">
              <Navegador>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/landing/tela-financeiro.jpg" alt="Resumo financeiro do síndico: cobranças em aberto, em atraso e recebidas no mês" width={900} height={300} loading="lazy" className="block h-auto w-full" />
              </Navegador>
              <figcaption className="mt-2 text-[13px] text-[#4f5b53]">Financeiro do síndico, com dados de demonstração.</figcaption>
            </figure>
          </div>
        </section>

        {/* Transparência */}
        <section id="transparencia" aria-labelledby="t-transp" className="scroll-mt-20 bg-[#0B2E1B] py-16 text-[#F7F1E1] md:py-20">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 md:grid-cols-2">
            <div className="min-w-0">
              <p className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-[#CCA053]">Transparência</p>
              <h2 id="t-transp" className="mb-4 text-balance text-3xl font-bold sm:text-4xl">
                Menos desconfiança, <span className="font-serif italic text-[#F3D589]">menos discussão na assembleia.</span>
              </h2>
              <p className="mb-8 text-lg text-[#F7F1E1]/85">Quando tudo fica registrado, o síndico não precisa provar o que fez. A informação já está lá.</p>
              <ul className="grid gap-5 sm:grid-cols-2">
                {TRANSPARENCIA.map((x) => (
                  <li key={x.t}>
                    <h3 className="mb-1 flex items-center gap-2 font-semibold text-[#F3D589]"><Check /> {x.t}</h3>
                    <p className="text-[#F7F1E1]/80">{x.d}</p>
                  </li>
                ))}
              </ul>
            </div>
            <figure className="relative m-0 min-w-0 overflow-hidden rounded-2xl border border-[#CCA053]/40">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/ilustracoes/condominio-entardecer.webp" alt="Ilustração de um condomínio residencial ao entardecer" width={1600} height={900} loading="lazy" className="block h-auto w-full" />
              <figcaption className="absolute bottom-3 left-3 rounded-full bg-[#030805]/80 px-3 py-1 text-xs text-[#F7F1E1]">Imagem ilustrativa</figcaption>
            </figure>
          </div>
        </section>

        {/* Perfis */}
        <section id="perfis" aria-labelledby="t-perfis" className="scroll-mt-20 border-b border-[#e3dccb] bg-white py-16 md:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <Titulo id="t-perfis" eyebrow="Para quem" lead="Cada pessoa vê só o que precisa, com o próprio login.">
              Uma experiência para cada pessoa do condomínio
            </Titulo>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {PERFIS.map((p) => (
                <article key={p.t} className="rounded-xl border-t-4 border-[#CCA053] bg-[#F7F1E1]/60 p-6">
                  <h3 className="mb-1 text-lg font-semibold">{p.t}</h3>
                  <p className="text-[#4f5b53]">{p.d}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Segurança */}
        <section id="seguranca" aria-labelledby="t-seg" className="scroll-mt-20 py-16 md:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <Titulo id="t-seg" eyebrow="Segurança e LGPD" lead="Feito por uma empresa de segurança, com proteção pensada desde o primeiro dia.">
              Os dados do condomínio bem guardados
            </Titulo>
            <ul className="grid gap-x-8 gap-y-4 md:grid-cols-2">
              {SEGURANCA.map(([b, r]) => (
                <li key={b} className="flex gap-3 rounded-lg bg-white p-4 shadow-sm">
                  <span className="mt-1 shrink-0 text-[#936826]"><Check /></span>
                  <p><b>{b}</b> {r}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Planos */}
        <section id="planos" aria-labelledby="t-planos" className="scroll-mt-20 border-y border-[#e3dccb] bg-white py-16 md:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <Titulo id="t-planos" eyebrow="Planos" lead="O valor é calculado pelo número de unidades do condomínio. Você paga pelo tamanho que tem.">
              Um plano do tamanho do seu condomínio
            </Titulo>
            <div className="grid gap-6 md:grid-cols-2">
              <article className="flex flex-col rounded-2xl border-2 border-[#CCA053] bg-[#F7F1E1]/50 p-7">
                <p className="mb-1 text-xs font-semibold uppercase tracking-[0.16em] text-[#936826]">Para o condomínio</p>
                <h3 className="mb-2 text-2xl font-bold">Condomínio</h3>
                <p className="mb-5 text-[#4f5b53]">Para síndicos que querem organizar a gestão de um condomínio.</p>
                <ul className="mb-7 space-y-2">
                  {['Todos os módulos: avisos, chamados, financeiro, manutenção e cadastro', 'App de campo para zelador e prestador', 'Acesso para todos os moradores', 'LGPD e auditoria inclusas', 'Implantação com importação da planilha'].map((x) => (
                    <li key={x} className="flex gap-2"><span className="mt-1 shrink-0 text-[#936826]"><Check /></span>{x}</li>
                  ))}
                </ul>
                <div className="mt-auto"><BotaoOuro href={CONTATO} externo>Solicitar orçamento</BotaoOuro></div>
              </article>
              <article className="flex flex-col rounded-2xl bg-[#0B2E1B] p-7 text-[#F7F1E1]">
                <p className="mb-1 text-xs font-semibold uppercase tracking-[0.16em] text-[#CCA053]">Para quem cuida de vários</p>
                <h3 className="mb-2 text-2xl font-bold">Administradora</h3>
                <p className="mb-5 text-[#F7F1E1]/80">Para administradoras e síndicos profissionais com mais de um condomínio.</p>
                <ul className="mb-7 space-y-2">
                  {['Tudo do plano Condomínio, em cada condomínio', 'Dados de cada condomínio separados', 'Troca rápida entre condomínios', 'Logo e cores próprias por condomínio', 'Condições pelo volume de unidades'].map((x) => (
                    <li key={x} className="flex gap-2"><span className="mt-1 shrink-0 text-[#CCA053]"><Check /></span>{x}</li>
                  ))}
                </ul>
                <div className="mt-auto"><BotaoOuro href={CONTATO} externo>Falar com a SECURITY3C</BotaoOuro></div>
              </article>
            </div>
            <p className="mt-6 text-sm text-[#4f5b53]">A mensalidade da plataforma é cobrada pela SECURITY3C. As cobranças dos moradores são emitidas na conta do próprio condomínio no Asaas, com as tarifas do Asaas.</p>
          </div>
        </section>

        {/* Implantação */}
        <section aria-labelledby="t-impl" className="py-16 md:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <Titulo id="t-impl" eyebrow="Implantação" lead="Do primeiro contato ao condomínio funcionando. Comece com o que você já tem.">
              Implantação em 4 passos
            </Titulo>
            <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {PASSOS.map(([t, d], i) => (
                <li key={t} className="rounded-xl bg-white p-6 shadow-sm">
                  <span aria-hidden className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#CCA053] font-bold text-[#030805]">{i + 1}</span>
                  <h3 className="mb-1 font-semibold">{t}</h3>
                  <p className="text-[#4f5b53]">{d}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Dúvidas */}
        <section id="duvidas" aria-labelledby="t-duvidas" className="scroll-mt-20 border-t border-[#e3dccb] bg-white py-16 md:py-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <h2 id="t-duvidas" className="mb-8 text-3xl font-bold sm:text-4xl">Dúvidas frequentes</h2>
            <div className="divide-y divide-[#e3dccb] border-y border-[#e3dccb]">
              {DUVIDAS.map(([q, a]) => (
                <details key={q} className="group py-1">
                  <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 py-3 text-lg font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CCA053] [&::-webkit-details-marker]:hidden">
                    {q}
                    <span aria-hidden className="shrink-0 text-2xl text-[#936826] transition-transform group-open:rotate-45">+</span>
                  </summary>
                  <p className="pb-4 text-[#4f5b53]">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* CTA final */}
        <section id="contato" aria-labelledby="t-contato" className="scroll-mt-20 bg-[linear-gradient(180deg,#0B2E1B,#030805)] py-16 text-center text-[#F7F1E1] md:py-20">
          <div className="mx-auto flex max-w-2xl flex-col items-center px-4 sm:px-6">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/security3c-logo.png" alt="" width={96} height={112} className="mb-6 h-auto w-20" />
            <h2 id="t-contato" className="mb-4 text-balance text-3xl font-bold sm:text-4xl">Fale com a SECURITY3C e solicite um orçamento</h2>
            <p className="mb-7 text-lg text-[#F7F1E1]/85">Conte quantas unidades o condomínio tem, e mostramos como o Meu Condomínio funcionaria na sua realidade.</p>
            <BotaoOuro href={CONTATO} externo>Chamar no WhatsApp</BotaoOuro>
            <p className="mt-4 text-sm text-[#F7F1E1]/75">WhatsApp: <span className="whitespace-nowrap font-semibold text-[#F7F1E1]">(35) 98839-6710</span></p>
          </div>
        </section>
      </main>

      <footer className="bg-[#030805] py-8 text-sm text-[#F7F1E1]/75">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span>© SECURITY3C. Meu Condomínio.</span>
          <nav aria-label="Rodapé" className="flex flex-wrap gap-x-6 gap-y-2">
            <Link href="/termos" className="py-2 hover:text-[#F3D589]">Termos de Uso</Link>
            <Link href="/privacidade" className="py-2 hover:text-[#F3D589]">Política de Privacidade</Link>
            <Link href="/login" className="py-2 hover:text-[#F3D589]">Entrar no sistema</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

function Topo() {
  const link = 'rounded px-1 py-2 text-sm text-[#F7F1E1]/85 hover:text-[#F3D589] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CCA053]';
  return (
    <header className="sticky top-0 z-50 border-b border-[#CCA053]/25 bg-[#030805]/95 backdrop-blur">
      <div className="mx-auto flex min-h-[64px] max-w-6xl items-center gap-4 px-4 sm:px-6">
        <a href="#inicio" className="flex items-center gap-3 font-semibold text-[#F7F1E1]" aria-label="Meu Condomínio, por SECURITY3C, início da página">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/security3c-logo.png" alt="" width={36} height={42} className="h-10 w-auto" />
          <span className="whitespace-nowrap">Meu Condomínio</span>
        </a>
        <nav aria-label="Principal" className="ml-auto hidden gap-5 lg:flex">
          {NAV.map((n) => <a key={n.href} href={n.href} className={link}>{n.label}</a>)}
        </nav>
        <Link href="/login" className={`ml-auto hidden sm:inline lg:ml-0 ${link}`}>Entrar</Link>
        <a href={CONTATO} target="_blank" rel="noopener noreferrer" className="ml-auto hidden min-h-[44px] items-center rounded-lg bg-[#CCA053] px-4 text-sm font-bold text-[#030805] hover:bg-[#F3D589] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F3D589] sm:ml-0 sm:inline-flex">
          Solicitar orçamento
        </a>
        <details className="relative ml-auto sm:ml-0 lg:hidden">
          <summary className="flex min-h-[44px] min-w-[44px] cursor-pointer list-none items-center justify-center rounded-lg border border-[#F7F1E1]/30 text-[#F7F1E1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CCA053] [&::-webkit-details-marker]:hidden" aria-label="Abrir menu">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </summary>
          <nav aria-label="Menu" className="absolute right-0 mt-2 flex w-60 flex-col rounded-xl border border-[#CCA053]/30 bg-[#030805] p-2 shadow-xl">
            {NAV.map((n) => <a key={n.href} href={n.href} className="rounded-lg px-3 py-3 text-[#F7F1E1] hover:bg-[#0B2E1B]">{n.label}</a>)}
            <Link href="/login" className="rounded-lg px-3 py-3 text-[#F7F1E1] hover:bg-[#0B2E1B]">Entrar no sistema</Link>
            <a href={CONTATO} target="_blank" rel="noopener noreferrer" className="mt-1 rounded-lg bg-[#CCA053] px-3 py-3 text-center font-bold text-[#030805]">Solicitar orçamento</a>
          </nav>
        </details>
      </div>
    </header>
  );
}

function Titulo({ id, eyebrow, lead, children }: { id: string; eyebrow: string; lead: string; children: React.ReactNode }) {
  return (
    <div className="mb-10 max-w-3xl">
      <p className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-[#936826]">{eyebrow}</p>
      <h2 id={id} className="mb-3 text-balance text-3xl font-bold sm:text-4xl">{children}</h2>
      <p className="text-lg text-[#4f5b53]">{lead}</p>
    </div>
  );
}

function BotaoOuro({ href, externo, children }: { href: string; externo?: boolean; children: React.ReactNode }) {
  return (
    <a
      href={href}
      {...(externo ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      className="inline-flex min-h-[48px] items-center justify-center rounded-lg border-2 border-[#CCA053] bg-[#CCA053] px-6 font-bold text-[#030805] hover:border-[#F3D589] hover:bg-[#F3D589] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F3D589] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B2E1B]"
    >
      {children}
    </a>
  );
}

function Navegador({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl border border-[#CCA053]/40 bg-white shadow-[0_24px_60px_rgba(0,0,0,.35)]">
      <div aria-hidden className="flex gap-1.5 bg-[#e9e6dd] px-3 py-2.5">
        <i className="h-2.5 w-2.5 rounded-full bg-[#bdb7a6]" /><i className="h-2.5 w-2.5 rounded-full bg-[#bdb7a6]" /><i className="h-2.5 w-2.5 rounded-full bg-[#bdb7a6]" />
      </div>
      {children}
    </div>
  );
}

function Check() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

type IconName = 'megafone' | 'balao' | 'moeda' | 'chave' | 'celular' | 'pessoas' | 'escudo';

const PATHS: Record<IconName, string> = {
  megafone: 'M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1Zm12-3a5 5 0 0 1 0 8m2.5-10.5a8.5 8.5 0 0 1 0 13',
  balao: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Zm-12 0h.01M12 12h.01M15 12h.01',
  moeda: 'M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  chave: 'M14.7 6.3a4 4 0 0 0 5 5L22 14l-3 3-2.3-2.3-5.4 5.4a2.1 2.1 0 0 1-3-3l5.4-5.4L9.4 9.4l3-3 2.3 2.3Z',
  celular: 'M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Zm4 17h2',
  pessoas: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm13 10v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  escudo: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Zm-3-10 2 2 4-4',
};

function Icone({ nome }: { nome: IconName }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[nome]} />
    </svg>
  );
}
