import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/lib/env';

export const dynamic = 'force-dynamic';

/**
 * Proxy da ficha pública do imóvel (sem sessão). O token chega no cabeçalho x-intake-token
 * e segue no mesmo cabeçalho para a API; nunca vai para a URL da API nem para logs de acesso.
 * Escritas exigem a mesma origem. Anexos seguem como bytes crus (até 15 MB).
 */
const ROUTES: { re: RegExp; methods: string[] }[] = [
  { re: /^current$/, methods: ['GET'] },
  { re: /^(draft|submit)$/, methods: ['POST'] },
  { re: /^files$/, methods: ['POST'] },
  { re: /^files\/[0-9a-f-]{36}$/, methods: ['DELETE'] },
];

async function handle(req: NextRequest, { params }: { params: { op: string[] } }) {
  const op = params.op.join('/');
  const route = ROUTES.find((r) => r.re.test(op));
  if (!route || !route.methods.includes(req.method)) return NextResponse.json({ code: 'NOT_FOUND', message: 'Não encontrado' }, { status: 404 });
  if (req.method !== 'GET' && req.headers.get('origin') !== env.appUrl()) return new NextResponse(null, { status: 403 });
  const token = req.headers.get('x-intake-token') ?? '';
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return NextResponse.json({ code: 'INTAKE_INVALID', message: 'Link inválido' }, { status: 404 });

  const headers: Record<string, string> = { 'x-intake-token': token, 'user-agent': req.headers.get('user-agent') ?? '' };
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) headers['x-forwarded-for'] = fwd;

  let body: BodyInit | undefined;
  let search = '';
  if (op === 'files') {
    const kind = req.nextUrl.searchParams.get('kind') ?? '';
    if (!/^[a-z_]{3,20}$/.test(kind)) return NextResponse.json({ code: 'VALIDATION', message: 'Tipo de anexo inválido' }, { status: 400 });
    const len = Number(req.headers.get('content-length') ?? '0');
    if (len > 15 * 1024 * 1024) return NextResponse.json({ code: 'VALIDATION', message: 'Arquivo maior que 15 MB' }, { status: 413 });
    search = `?kind=${kind}`;
    headers['content-type'] = 'application/octet-stream';
    headers['x-file-name'] = (req.headers.get('x-file-name') ?? 'arquivo').slice(0, 600);
    body = Buffer.from(await req.arrayBuffer());
  } else if (req.method === 'POST') {
    headers['content-type'] = 'application/json';
    body = await req.text();
  }

  const res = await fetch(`${env.apiUrl()}/public/intakes/${op}${search}`, { method: req.method, headers, body, cache: 'no-store' });
  return new NextResponse(res.status === 204 ? null : await res.text(), {
    status: res.status,
    headers: { 'content-type': res.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store' },
  });
}

export { handle as GET, handle as POST, handle as DELETE };
