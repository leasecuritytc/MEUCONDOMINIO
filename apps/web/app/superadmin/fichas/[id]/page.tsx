import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import {
  CONCIERGE_LABELS,
  INFRA_CATALOG,
  INTAKE_FILE_KIND_LABELS,
  INTAKE_GROUP_KIND_LABELS,
  INTAKE_STATUS_LABELS,
  PROPERTY_KIND_LABELS,
  HOUSE_STYLE_LABELS,
  UNIT_KIND_LABELS,
  amenityLabel,
  intakeGroupUnits,
  intakeGroupSummary,
  type IntakeDetail,
} from "@s3c/contracts";
import { IntakeActions } from "@/components/intake/admin";
import { PageHeader } from "@/components/shell/page-header";
import { apiGet } from "@/lib/api";

export const metadata: Metadata = { title: "Ficha do imóvel — MEUCONDOMINIO" };
export const dynamic = "force-dynamic";

const fmt = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("pt-BR", {
        dateStyle: "short",
        timeStyle: "short",
        timeZone: "America/Sao_Paulo",
      })
    : "—";
const size = (b: number) =>
  b >= 1048576
    ? `${(b / 1048576).toFixed(1)} MB`
    : `${Math.round(b / 1024)} KB`;

/** Revisão da ficha pelo superadmin: dados, anexos, pendências e decisão. */
export default async function IntakeDetailPage({
  params,
}: {
  params: { id: string };
}) {
  if (!/^[0-9a-f-]{36}$/.test(params.id)) notFound();
  const res = await apiGet<IntakeDetail>(`/platform/intakes/${params.id}`);
  if (!res.ok) {
    if (res.error?.code === "MFA_REQUIRED")
      redirect(
        `/api/auth/login?aal=2&returnTo=/superadmin/fichas/${params.id}`,
      );
    if (res.status === 404) notFound();
    redirect("/superadmin/fichas");
  }
  const i = res.data;
  const d = i.data;
  const id = d.identification ?? {};
  const ad = d.address ?? {};
  const pr = d.profile ?? {};
  const sy = d.syndic ?? {};
  const st = i.expired ? "expired" : i.status;

  return (
    <main className="mx-auto min-h-dvh w-full max-w-5xl px-4 py-8">
      <PageHeader
        title={id.legalName || i.label}
        subtitle={`${INTAKE_STATUS_LABELS[st]} · ${i.progress}% preenchido`}
        back="/superadmin/fichas"
      />

      <div className="mb-6 grid gap-3 text-sm sm:grid-cols-4">
        <Stat label="Criada" value={fmt(i.createdAt)} />
        <Stat label="Aberta pelo síndico" value={fmt(i.firstOpenedAt)} />
        <Stat label="Último rascunho" value={fmt(i.lastSavedAt)} />
        <Stat
          label={i.submittedAt ? "Enviada" : "Link vale até"}
          value={fmt(i.submittedAt ?? i.expiresAt)}
        />
      </div>

      {i.reviewNote && (
        <p className="mb-4 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
          <strong>Última observação da revisão:</strong> {i.reviewNote}
        </p>
      )}

      {i.status === "submitted" &&
        (i.issues.length > 0 || i.warnings.length > 0) && (
          <div className="mb-4 space-y-2">
            {i.issues.length > 0 && (
              <div
                role="alert"
                className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
              >
                <strong>Pendências que impedem a aprovação:</strong>
                <ul className="ml-5 list-disc">
                  {i.issues.map((x) => (
                    <li key={x.path + x.message}>
                      {x.path}: {x.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {i.warnings.length > 0 && (
              <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
                <strong>Atenção:</strong> {i.warnings.join(" ")}
              </div>
            )}
          </div>
        )}

      <div className="mb-8">
        <IntakeActions
          id={i.id}
          status={i.status}
          expired={i.expired}
          canApprove={i.issues.length === 0}
        />
        {i.tenantId && (
          <p className="mt-2 text-sm text-success">
            Condomínio criado a partir desta ficha.
          </p>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Identificação">
          <Row k="Nome (CNPJ)" v={id.legalName} />
          <Row k="Nome no dia a dia" v={id.tradeName} />
          <Row k="CNPJ" v={id.cnpj} />
          <Row k="E-mail" v={id.email} />
          <Row k="Telefone" v={id.phone} />
          <Row
            k="Construção"
            v={[id.builtYear, id.builder].filter(Boolean).join(" · ")}
          />
        </Card>
        <Card title="Endereço">
          <Row
            k="Logradouro"
            v={[ad.street, ad.number, ad.complement].filter(Boolean).join(", ")}
          />
          <Row k="Bairro" v={ad.neighborhood} />
          <Row k="Cidade" v={[ad.city, ad.uf].filter(Boolean).join(" / ")} />
          <Row k="CEP" v={ad.cep} />
          <Row k="Referência" v={ad.reference} />
        </Card>
        <Card title="Perfil">
          <Row
            k="Tipo"
            v={pr.kind ? PROPERTY_KIND_LABELS[pr.kind].label : undefined}
          />
          <Row
            k="Muro e portão"
            v={
              pr.kind === "closed"
                ? "Sim"
                : pr.gated === undefined
                  ? undefined
                  : pr.gated
                    ? "Sim"
                    : "Não"
            }
          />
          <Row
            k="Tipo das casas"
            v={pr.houseStyle ? HOUSE_STYLE_LABELS[pr.houseStyle] : undefined}
          />
          <Row k="Lotes com casa" v={pr.builtLots?.toString()} />
          <Row k="Ruas internas" v={pr.internalStreets?.toString()} />
          <Row
            k="Perímetro do muro"
            v={
              pr.perimeterM
                ? `${pr.perimeterM.toLocaleString("pt-BR")} m`
                : undefined
            }
          />
          <Row
            k="Associação de moradores"
            v={
              pr.association === undefined
                ? undefined
                : pr.association
                  ? "Sim"
                  : "Não"
            }
          />
          <Row
            k="Portaria"
            v={pr.concierge ? CONCIERGE_LABELS[pr.concierge] : undefined}
          />
          <Row k="Vagas" v={pr.parkingSpots?.toString()} />
          {pr.kind === "vertical" && (
            <Row k="Elevadores" v={pr.elevators?.toString()} />
          )}
          <Row k="Vagas de visitantes" v={pr.visitorSpots?.toString()} />
          <Row k="Entradas ou portarias" v={pr.accesses?.toString()} />
          <Row k="Total na convenção" v={pr.declaredUnits?.toString()} />
          <Row
            k="Área total"
            v={
              pr.totalAreaM2
                ? `${pr.totalAreaM2.toLocaleString("pt-BR")} m²`
                : undefined
            }
          />
          <Row k="Observações" v={pr.notes} />
        </Card>
        <Card title="Síndico">
          <Row k="Nome" v={sy.name} />
          <Row k="E-mail" v={sy.email} />
          <Row k="Celular" v={sy.phone} />
          <Row
            k="Mandato até"
            v={
              sy.mandateEnd
                ? new Date(`${sy.mandateEnd}T12:00:00`).toLocaleDateString(
                    "pt-BR",
                  )
                : undefined
            }
          />
          <Row k="Profissional" v={sy.isProfessional ? "Sim" : "Não"} />
        </Card>
        <Card title={`Estrutura · ${i.totalUnits} unidades`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <caption className="sr-only">Estrutura por grupo</caption>
              <thead className="text-ink-muted">
                <tr>
                  <th scope="col" className="py-1 pr-2 font-medium">
                    Grupo
                  </th>
                  <th scope="col" className="py-1 pr-2 text-right font-medium">
                    Andares
                  </th>
                  <th scope="col" className="py-1 pr-2 text-right font-medium">
                    Por andar
                  </th>
                  <th scope="col" className="py-1 text-right font-medium">
                    Unid.
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-muted/10">
                {(d.groups ?? []).map((g, n) => {
                  const s = intakeGroupSummary(g);
                  const u = intakeGroupUnits(g);
                  const extra = [
                    g.topFloorUnits
                      ? `último andar com ${g.topFloorUnits}`
                      : "",
                    g.basementLevels ? `${g.basementLevels} subsolo(s)` : "",
                    g.elevators ? `${g.elevators} elevador(es)` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <tr key={n}>
                      <td className="py-2 pr-2">
                        <span className="font-medium">
                          {g.name || INTAKE_GROUP_KIND_LABELS[g.kind ?? "none"]}
                        </span>
                        <span className="block text-ink-muted">
                          {g.unitKind ? UNIT_KIND_LABELS[g.unitKind] : ""}
                          {u.length
                            ? ` · ${u[0]!.code} a ${u[u.length - 1]!.code}`
                            : ""}
                          {extra ? ` · ${extra}` : ""}
                        </span>
                      </td>
                      <td className="py-2 pr-2 text-right tabular-nums">
                        {s.floors ?? "—"}
                      </td>
                      <td className="py-2 pr-2 text-right tabular-nums">
                        {s.unitsPerFloor ?? "—"}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {s.units}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Áreas comuns e infraestrutura">
          <ul className="mb-3 space-y-1">
            {(d.amenities ?? []).map((a, n) => (
              <li key={n}>
                <span className="font-medium">
                  {a.key === "other" ? a.name : amenityLabel(a.key ?? "")}
                </span>
                <span className="text-ink-muted">
                  {(a.quantity ?? 1) > 1 ? ` · ${a.quantity}x` : ""}
                  {a.capacity ? ` · ${a.capacity} pessoas` : ""}
                  {a.hours ? ` · ${a.hours}` : ""}
                  {a.bookable ? " · com reserva" : ""}
                </span>
              </li>
            ))}
            {(d.amenities ?? []).length === 0 && (
              <li className="text-ink-muted">Nenhuma área informada</li>
            )}
          </ul>
          <p className="text-ink-muted">
            {INFRA_CATALOG.filter((x) => d.infrastructure?.includes(x.key))
              .map((x) => x.label)
              .join(" · ") || "Sem infraestrutura marcada"}
          </p>
        </Card>
      </div>

      <section className="mt-6" aria-labelledby="anexos">
        <h2 id="anexos" className="mb-3 text-lg font-semibold">
          Plantas, croquis e fotos ({i.files.length})
        </h2>
        {i.files.length === 0 ? (
          <p className="text-sm text-ink-muted">Nenhum anexo.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {i.files.map((f) => {
              const href = `/api/superadmin/fichas/${i.id}/arquivos/${f.id}`;
              return (
                <li
                  key={f.id}
                  className="overflow-hidden rounded-xl bg-surface shadow-sm"
                >
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener"
                    className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    {f.mime.startsWith("image/") ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={href}
                        alt={`${INTAKE_FILE_KIND_LABELS[f.kind]}: ${f.name}`}
                        className="h-40 w-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <span className="flex h-40 items-center justify-center bg-surface-muted text-2xl font-bold text-ink-muted">
                        PDF
                      </span>
                    )}
                    <span className="block p-3 text-sm">
                      <span className="block truncate font-medium">
                        {f.name}
                      </span>
                      <span className="text-ink-muted">
                        {INTAKE_FILE_KIND_LABELS[f.kind]} · {size(f.sizeBytes)}
                      </span>
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface p-3 shadow-sm">
      <p className="text-ink-muted">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl bg-surface p-4 text-sm shadow-sm">
      <h2 className="mb-2 font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Row({ k, v }: { k: string; v: string | undefined | null }) {
  return (
    <p className="flex justify-between gap-4 py-0.5">
      <span className="text-ink-muted">{k}</span>
      <span className="text-right">{v || "—"}</span>
    </p>
  );
}
