import type { Metadata } from 'next';
import { REPORT_KIND_LABELS, formatDateTimeBR, formatReportValue, type ReportDocumentView } from '@s3c/contracts';
import { PrintButton } from '@/components/reports/forms';
import { PageHeader } from '@/components/shell/page-header';
import { platformGet, requireSuperadmin } from '@/lib/platform-guard';

export const metadata: Metadata = { title: 'Documento — MEUCONDOMINIO', referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

const day = (d: string) => d.split('-').reverse().join('/');
const fmtCnpj = (c: string) => c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');

/** Documento gerado, pronto para imprimir ou salvar em PDF. Só o superadmin abre; cada abertura é auditada. */
export default async function ReportDocumentPage({ params }: { params: { id: string } }) {
  await requireSuperadmin();
  const doc = await platformGet<ReportDocumentView>(`/platform/reports/documents/${encodeURIComponent(params.id)}`, `/superadmin/relatorios/${params.id}`);
  const c = doc.content;
  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl space-y-6 px-4 py-8 print:max-w-none print:p-0">
      <div className="print:hidden">
        <PageHeader title="Documento gerado" subtitle="Confidencial: uso exclusivo da SECURITY3C" back="/superadmin/relatorios" />
        <PrintButton />
      </div>
      <article className="space-y-6 rounded-xl bg-surface p-6 print:rounded-none print:p-0">
        <header className="space-y-1 border-b border-ink-muted/20 pb-4">
          <p className="text-sm font-semibold tracking-wide text-primary">SECURITY3C · Relatório {REPORT_KIND_LABELS[c.kind].title}</p>
          <h2 className="text-2xl font-semibold">{c.tenant.legalName}</h2>
          <p className="text-sm text-ink-muted">
            CNPJ {fmtCnpj(c.tenant.cnpj)} · período {day(c.period.from)} a {day(c.period.to)} · gerado em {formatDateTimeBR(c.generatedAt)} por {c.generatedBy}
          </p>
          {c.purpose && <p className="text-sm">Finalidade informada pelo condomínio: {c.purpose}</p>}
        </header>
        {c.sections.map((s) => (
          <section key={s.key} aria-labelledby={`sec-${s.key}`} className="space-y-3 break-inside-avoid">
            <h3 id={`sec-${s.key}`} className="text-lg font-semibold">{s.title}</h3>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
              {s.metrics.map((m) => (
                <div key={m.key} className="flex items-baseline justify-between gap-3 border-b border-ink-muted/10 py-1">
                  <dt className="text-sm text-ink-muted">{m.label}</dt>
                  <dd className="font-medium tabular-nums">{formatReportValue(m.value, m.unit)}</dd>
                </div>
              ))}
            </dl>
            {s.tables
              .filter((t) => t.rows.length > 0)
              .map((t) => (
                <div key={t.caption} className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <caption className="mb-1 text-left text-sm font-medium">{t.caption}</caption>
                    <thead className="border-b border-ink-muted/15 text-ink-muted">
                      <tr>
                        {t.columns.map((col, i) => (
                          <th key={col} scope="col" className={`p-2 font-medium ${t.units[i] === 'text' ? '' : 'text-right'}`}>
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-muted/10">
                      {t.rows.map((row, ri) => (
                        <tr key={ri}>
                          {row.map((v, i) => (
                            <td key={i} className={`p-2 ${t.units[i] === 'text' ? '' : 'text-right tabular-nums'}`}>
                              {formatReportValue(v, t.units[i] ?? 'text')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
          </section>
        ))}
        <footer className="space-y-1 border-t border-ink-muted/20 pt-4 text-xs text-ink-muted">
          {c.notes.map((n) => (
            <p key={n}>{n}</p>
          ))}
          <p className="break-all">Hash SHA-256 do conteúdo: {doc.contentSha256}</p>
        </footer>
      </article>
    </main>
  );
}
