import Link from "next/link";
import { requirePage } from "@/lib/auth/session";
import { loadCashClosures } from "@/lib/pos/cash-report";
import { limaNow } from "@/lib/time";
import { EmptyState, PageHeader, Panel, StatCard, soles } from "../../_components/ui";

export const metadata = { title: "Cierres de caja" };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const METHOD: Record<string, string> = { EFECTIVO: "Efectivo", YAPE: "Yape", PLIN: "Plin", TARJETA: "Tarjetas" };
const KIND: Record<string, [string, string]> = { CUADRADO: ["Cuadrado", "green"], SOBRANTE: ["Sobrante", "amber"], FALTANTE: ["Faltante", "red"] };
const when = (d: Date) => d.toLocaleString("es-PE", { timeZone: "America/Lima", dateStyle: "short", timeStyle: "short" });
const daysAgo = (today: string, n: number) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

export default async function CashReportPage({ searchParams }: { searchParams: Promise<{ desde?: string; hasta?: string }> }) {
  const params = await searchParams;
  const ctx = await requirePage({ permission: "reports.read" });
  const today = limaNow().date;
  const to = params.hasta && DATE.test(params.hasta) ? params.hasta : today;
  const from = params.desde && DATE.test(params.desde) ? params.desde : daysAgo(today, 30);
  const r = await loadCashClosures({ tenantId: ctx.tenantId, userId: ctx.userId }, ctx.branchIds, from <= to ? from : to, to);

  return (
    <>
      <PageHeader title="Cierres de caja" subtitle="Arqueos de cada turno, con sus sobrantes y faltantes por medio de pago"
        actions={<Link href="/app/reports" className="app-btn">← Reportes</Link>} />
      <div className="app-stats">
        <StatCard label="Cierres" value={String(r.closures)} hint={`${from} al ${to}`} icon="receipt" />
        <StatCard label="Con diferencia" value={String(r.unbalanced)} hint={r.unbalanced ? "Revise las observaciones" : "Todos cuadraron"} icon="alert" tone={r.unbalanced ? "amber" : "green"} />
        <StatCard label="Faltantes" value={soles(r.shortage)} hint="Suma de los totales" icon="trend" tone={Number(r.shortage) ? "red" : "green"} />
        <StatCard label="Sobrantes" value={soles(r.overage)} hint="Suma de los totales" icon="trend" tone={Number(r.overage) ? "amber" : "green"} />
      </div>
      <Panel title="Periodo">
        <form method="get" className="set-form">
          <label className="set-field"><span>Desde</span><input type="date" name="desde" defaultValue={from} required /></label>
          <label className="set-field"><span>Hasta</span><input type="date" name="hasta" defaultValue={to} required /></label>
          <div className="set-field"><span>&nbsp;</span><div className="rx-actions" style={{ justifyContent: "flex-start" }}><button type="submit" className="app-btn">Ver</button></div></div>
        </form>
      </Panel>
      <div style={{ height: 16 }} />
      <Panel>
        {r.rows.length === 0 ? (
          <EmptyState icon="receipt" title="Sin cierres en el periodo" text="Cuando un cajero cierre su turno desde la caja, el arqueo aparecerá aquí." />
        ) : (
          <div className="app-table-wrap"><table className="app-table stack">
            <thead><tr><th>Cierre</th><th>Sucursal / Cajero</th><th className="num">Esperado</th><th className="num">Contado</th><th className="num">Diferencia</th><th>Resultado</th></tr></thead>
            <tbody>{r.rows.map((c) => {
              const [label, tone] = KIND[c.kind]!;
              const byMethod = c.lines.filter((l) => Number(l.difference) !== 0);
              return (
                <tr key={c.id}>
                  <td data-label="Cierre">{when(c.closed_at)}<span className="app-sub">Turno desde {when(c.period_from)} · {c.documents} comprobante{c.documents === 1 ? "" : "s"}</span></td>
                  <td data-label="Sucursal / Cajero"><strong>{c.branch}</strong><span className="app-sub">{c.cashier ?? "—"}</span></td>
                  <td data-label="Esperado" className="num">{soles(c.expected)}</td>
                  <td data-label="Contado" className="num">{soles(c.counted)}</td>
                  <td data-label="Diferencia" className={`num ${c.kind !== "CUADRADO" ? "closure-bad" : ""}`}>{soles(c.difference)}</td>
                  <td data-label="Resultado">
                    <span className={`app-pill ${tone}`}>{label}</span>
                    {byMethod.length > 0 && <span className="app-sub">{byMethod.map((l) => `${METHOD[l.method] ?? l.method} ${Number(l.difference) > 0 ? "+" : ""}${l.difference}`).join(" · ")}</span>}
                    {c.notes && <span className="app-sub">«{c.notes}»</span>}
                  </td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </Panel>
    </>
  );
}
