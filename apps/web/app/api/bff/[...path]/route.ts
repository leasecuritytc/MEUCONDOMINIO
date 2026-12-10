import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/lib/env';
import { SESSION_COOKIE, TENANT_COOKIE, VIEW_AS_COOKIE, parseViewAs } from '@/lib/session';
import { routeSession, type RouteSession } from '@/lib/session-refresh';

export const dynamic = 'force-dynamic';

/**
 * Proxy do navegador para a API. Só caminhos da lista; acrescenta o token da sessão e o
 * condomínio ativo. Rotas "public/..." vão sem token (aceite de convite).
 * Escritas exigem a mesma origem (proteção extra contra CSRF, além do SameSite=Lax).
 */
const ALLOWED = [/^media(\/[0-9a-f-]{36}(\/archive)?)?$/, /^residents\/(settings|links|registrations)$/, /^residents\/links\/[0-9a-f-]{36}\/revoke$/, /^residents\/registrations\/[0-9a-f-]{36}\/(approve|reject)$/, /^platform\/tenants\/[0-9a-f-]{36}\/resident-signup$/, /^platform\/intakes(\/[0-9a-f-]{36}(\/(reissue|revoke|return|reject|approve))?)?$/, /^platform\/commissions\/(resellers|transfers|accrue)$/, /^platform\/commissions\/resellers\/[0-9a-f-]{36}\/(pix|end|tenants)$/, /^platform\/commissions\/links\/[0-9a-f-]{36}\/end$/, /^platform\/commissions\/transfers\/[0-9a-f-]{36}\/(approve|cancel)$/, /^platform\/billing\/nfse\/run$/, /^platform\/billing\/invoices\/[0-9a-f-]{36}\/nfse$/, /^lgpd\/incidents(\/[0-9a-f-]{36}(\/(assess|note|anpd|subjects|close|report))?)?$/, /^platform\/incidents$/, /^notices\/(preferences|push-subscription|push-subscription\/revoke)$/, /^notices\/[0-9a-f-]{36}\/(deliveries|deliveries\/retry)$/, /^maintenance\/assigned(\/[0-9a-f-]{36}(\/(start|hold|resume|checklist|notes|complete|arrive|leave))?)?$/, /^platform\/audit(\/(stats|export|verify|\d{1,18}))?$/, /^lgpd\/(requests(\/mine)?|me\/export)$/, /^lgpd\/requests\/[0-9a-f-]{36}\/(start|resolve)$/, /^subscription(\/(invoices|accept))?$/, /^platform\/billing\/(overview|asaas|catalog|invoices|run|evaluate)$/, /^platform\/billing\/catalog\/[a-z0-9_]{2,40}\/retire$/, /^platform\/billing\/tenants\/[0-9a-f-]{36}\/(contracts|grace|cancel|usage)$/, /^platform\/billing\/invoices\/[0-9a-f-]{36}\/(issue|cancel)$/, /^maintenance\/(public|kpis|templates|settings|assets|plans|suppliers|documents|work-orders)$/, /^maintenance\/(assets|plans|suppliers|documents)\/[0-9a-f-]{36}\/end$/, /^maintenance\/work-orders\/[0-9a-f-]{36}(\/(assign|assignees|start-quotes|quotes|select-quote|submit|back-to-quotes|approve|schedule|start|hold|resume|checklist|complete|accept|reject|cancel))?$/, /^finance\/(overview|settings|connection|connection\/disconnect|periods|charges|fines|delinquency|me\/charges)$/, /^finance\/periods\/[0-9a-f-]{36}\/(preview|approve|issue|close)$/, /^finance\/charges\/[0-9a-f-]{36}\/(issue|cancel|manual-payment)$/, /^finance\/fines\/[0-9a-f-]{36}\/bill$/, /^tickets(\/(units|respondent|manage|kpis))?$/, /^tickets\/[0-9a-f-]{36}(\/(messages|triage|assign|status|rate|reopen|sanctions))?$/, /^sanctions\/[0-9a-f-]{36}\/(defense|decide)$/, /^notices(\/(manage|preview-audience))?$/, /^notices\/manage\/[0-9a-f-]{36}$/, /^notices\/[0-9a-f-]{36}(\/(ack|publish|schedule|unschedule|archive))?$/, /^invitations(\/[0-9a-f-]{36}\/revoke|\/accept-existing)?$/, /^public\/invitations\/(preview|accept)$/, /^platform\/tenants$/, /^me\/sessions(\/[\w-]+|\/end-others)?$/, /^registry\/import(\/preview)?$/, /^me\/(profile|directory-opt-in)$/, /^me\/units(\/[0-9a-f-]{36}(\/(household|confirm-review|vehicles|pets|staff)(\/[0-9a-f-]{36}(\/(end|suspend|reactivate))?)?)?)?$/, /^tenant\/profile$/, /^registry\/(dashboard|review-request)$/, /^registry\/units\/[0-9a-f-]{36}\/(household|review-request)$/, /^staff(\/[0-9a-f-]{36}(\/(suspend|reactivate|end|documents))?)?$/, /^staff-documents\/[0-9a-f-]{36}\/end$/, /^service-companies(\/[0-9a-f-]{36}(\/end)?)?$/, /^registry\/(structures|units|people|occupancies|vehicles|pets)(\/bulk|\/[0-9a-f-]{36}(\/(end|occupancies|vehicles|pets|financial-responsible))?)?$/];

async function handle(req: NextRequest, { params }: { params: { path: string[] } }) {
  const path = params.path.join('/');
  if (!ALLOWED.some((re) => re.test(path))) return NextResponse.json({ code: 'NOT_FOUND', message: 'Não encontrado' }, { status: 404 });
  if (req.method !== 'GET' && req.headers.get('origin') !== env.appUrl()) return new NextResponse(null, { status: 403 });

  let auth: RouteSession | null = null;
  const headers: Record<string, string> = { 'user-agent': req.headers.get('user-agent') ?? '' };
  const idem = req.headers.get('idempotency-key');
  if (idem && /^[0-9a-f-]{36}$/i.test(idem)) headers['idempotency-key'] = idem;
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) headers['x-forwarded-for'] = fwd;
  if (!path.startsWith('public/')) {
    // O BFF não passa pelo middleware: renova aqui também, senão a tela aberta há mais de 10 min
    // (vida do access token) recebia 401 na primeira ação e mandava o usuário ao login.
    auth = await routeSession(req.cookies.get(SESSION_COOKIE)?.value);
    if (!auth) return NextResponse.json({ code: 'INVALID_CREDENTIALS', message: 'Sessão expirada' }, { status: 401 });
    headers.authorization = `Bearer ${auth.session.accessToken}`;
    const tenant = req.cookies.get(TENANT_COOKIE)?.value;
    if (tenant) headers['x-tenant-id'] = tenant;
    const viewAs = parseViewAs(req.cookies.get(VIEW_AS_COOKIE)?.value);
    if (viewAs && !path.startsWith('support/')) headers['x-view-as'] = viewAs.id;
  }
  let body: string | undefined;
  if (req.method === 'POST' || req.method === 'PATCH') {
    body = await req.text();
    headers['content-type'] = 'application/json';
  }
  const res = await fetch(`${env.apiUrl()}/${path}${req.nextUrl.search}`, { method: req.method, headers, body, cache: 'no-store' });
  const out = new NextResponse(res.status === 204 ? null : await res.text(), {
    status: res.status,
    headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' },
  });
  return auth ? auth.finish(out) : out;
}

export { handle as GET, handle as POST, handle as DELETE, handle as PATCH };
