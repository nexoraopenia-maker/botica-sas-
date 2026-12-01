import Link from "next/link";
import { requireTenant } from "@/lib/auth/session";
import { D } from "@/lib/money";
import { loadControlledReport } from "@/lib/reports/digemid";
import { limaNow } from "@/lib/time";
import { EmptyState, PageHeader, Panel } from "../../_components/ui";

export const metadata = { title: "Libro de controlados" };

const SHOWN = 300;

export default async function ControlledPage() {
  const ctx = await requireTenant({ permission: "pharmacy.controlled_log", module: "PHARMACY" });
  const rows = await loadControlledReport({ tenantId: ctx.tenantId, userId: ctx.userId }, "2000-01-01", limaNow().date);
  return (
    <>
      <PageHeader title="Libro de controlados" subtitle="Psicotrópicos y estupefacientes: cada ingreso y salida queda con su lote y su saldo, y no se puede borrar"
        actions={<Link href="/app/reports/digemid?tab=controlados" className="app-btn">Exportar para DIGEMID</Link>} />
      <Panel>
        {rows.length === 0 ? (
          <EmptyState icon="book" title="Sin movimientos" text="Las compras, ventas, devoluciones y mermas de productos controlados se registran aquí solas; el saldo nunca puede quedar negativo." />
        ) : (
          <div className="app-table-wrap"><table className="app-table stack">
            <thead><tr><th>Fecha</th><th>Medicamento</th><th>Lote</th><th>Movimiento</th><th className="num">Cantidad</th><th className="num">Saldo</th><th>Receta</th><th>Comprobante / detalle</th></tr></thead>
            <tbody>{rows.slice(0, SHOWN).map((r, i) => (
              <tr key={`${r.occurredAt}-${i}`}>
                <td data-label="Fecha">{r.occurredAt}</td>
                <td data-label="Medicamento"><strong>{r.product}</strong>{(r.dci || r.list) && <span className="app-sub">{[r.dci, r.list].filter(Boolean).join(" · ")}</span>}</td>
                <td data-label="Lote">{r.lot ?? "—"}{r.expiry && <span className="app-sub">Vence {r.expiry}</span>}</td>
                <td data-label="Movimiento"><span className={`app-pill ${r.movement === "Ingreso" ? "green" : r.movement === "Salida" ? "amber" : "gray"}`}>{r.movement}</span></td>
                <td data-label="Cantidad" className="num">{D(r.quantity).toString()}</td>
                <td data-label="Saldo" className="num"><strong>{D(r.balance).toString()}</strong></td>
                <td data-label="Receta">{r.prescriber ? <>{r.prescriber}<span className="app-sub">Col. {r.prescriberCmp}{r.patient ? ` · ${r.patient}` : ""}</span></> : "—"}</td>
                <td data-label="Comprobante / detalle">{r.document ?? r.purchase ?? "—"}{r.counterparty && <span className="app-sub">{r.counterparty}</span>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        {rows.length > SHOWN && <p className="app-muted set-pad">Se muestran los {SHOWN} movimientos más recientes. El periodo completo se exporta desde Reportes DIGEMID.</p>}
      </Panel>
    </>
  );
}
