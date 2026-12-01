import Link from "next/link";
import { requireTenant } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { D } from "@/lib/money";
import { platformDb, withTenant } from "@/lib/db";
import { SUNAT_GROUPS, countByGroup, parseSunatGroup, statusesOf, sunatStatus } from "@/lib/sunat/status";
import { EmptyState, PageHeader, Panel, soles } from "../_components/ui";
import { SendToSunatButton } from "./send-button";

export const maxDuration = 60;

const DOC: Record<string, string> = { FACTURA: "Factura", BOLETA: "Boleta", NOTA_CREDITO: "Nota de crédito", NOTA_DEBITO: "Nota de débito" };
export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ nc?: string; estado?: string }> }) {
  const { nc, estado } = await searchParams;
  const group = parseSunatGroup(estado);
  const ctx = await requireTenant({ permission: "documents.read" });
  const canCredit = hasPermission(ctx.permissions, "documents.credit_note");
  const [{ docs, byStatus }, tenant] = await Promise.all([
    withTenant({ tenantId: ctx.tenantId, userId: ctx.userId }, async (tx) => ({
      docs: await tx.document.findMany({
        where: { deleted_at: null, ...(group ? { status: { in: statusesOf(group) as never[] } } : {}) },
        orderBy: { created_at: "desc" }, take: 100,
        include: { notes: { where: { doc_type: "NOTA_CREDITO" }, select: { series: true, number: true, total: true, status: true } }, refDocument: { select: { series: true, number: true } } },
      }),
      byStatus: await tx.document.groupBy({ by: ["status"], where: { deleted_at: null }, _count: { _all: true } }),
    })),
    platformDb().tenant.findUniqueOrThrow({ where: { id: ctx.tenantId }, select: { sunat_env: true } }),
  ]);
  const counts = countByGroup(byStatus.map((s) => ({ status: s.status, count: s._count._all })));
  const total = Object.values(counts).reduce((a, n) => a + n, 0);
  return (
    <>
      <PageHeader title="Comprobantes" subtitle="Boletas, facturas y notas emitidas, con su estado ante SUNAT" />
      {tenant.sunat_env === "BETA" && (
        <p className="set-msg warn" role="note" style={{ marginBottom: 16 }}>
          <strong>Ambiente de pruebas de SUNAT:</strong> los comprobantes se envían al servidor de pruebas y no tienen validez tributaria.
        </p>
      )}
      {nc && /^[A-Z0-9]{4}-\d+$/.test(nc) && (
        <p className="set-msg ok" role="status" style={{ marginBottom: 16 }}>Nota de crédito {nc} emitida. Se está enviando a SUNAT: su estado aparecerá aquí en unos segundos.</p>
      )}
      <div className="set-tabs" role="tablist" aria-label="Estado ante SUNAT">
        <Link href="/app/documents" role="tab" aria-selected={!group} className={group ? "" : "on"}>Todos · {total}</Link>
        {SUNAT_GROUPS.map((g) => (
          <Link key={g.key} href={`/app/documents?estado=${g.key}`} role="tab" aria-selected={group === g.key} className={group === g.key ? "on" : ""}>{g.label} · {counts[g.key]}</Link>
        ))}
      </div>
      {counts.por_confirmar > 0 && (!group || group === "por_confirmar") && (
        <p className="app-muted doc-legend">
          <strong>«Por confirmar» no es un borrador:</strong> el comprobante ya se emitió con su número y el cliente puede tenerlo; falta la respuesta de SUNAT. Use «Enviar a SUNAT» para completarlo.
        </p>
      )}
      <Panel>
        {docs.length === 0 ? (
          <EmptyState icon="receipt" title={group ? "Nada en este estado" : "Sin comprobantes"}
            text={group ? "No hay comprobantes con este estado ante SUNAT." : "Cuando registre ventas, aquí verá cada comprobante y su estado ante SUNAT."} />
        ) : (
          <div className="app-table-wrap"><table className="app-table stack">
            <thead><tr><th>Comprobante</th><th>Fecha</th><th>Cliente</th><th className="num">IGV</th><th className="num">Total</th><th>SUNAT</th><th aria-label="Acciones" /></tr></thead>
            <tbody>{docs.map((d) => {
              const st = sunatStatus(d.status);
              const credited = d.notes.reduce((a, n) => a.plus(n.total), D(0));
              const canIssueNote = canCredit && (ctx.branchIds.length === 0 || ctx.branchIds.includes(d.branch_id)) && (d.doc_type === "FACTURA" || d.doc_type === "BOLETA") && ["ACEPTADO", "ACEPTADO_CON_OBS"].includes(d.status) && credited.lt(d.total);
              return (
                <tr key={d.id}>
                  <td data-label="Comprobante"><strong>{d.series}-{d.number}</strong><span className="app-sub">{DOC[d.doc_type]}{d.refDocument ? ` de ${d.refDocument.series}-${d.refDocument.number}` : ""}</span>{d.notes.map((n) => <span key={`${n.series}-${n.number}`} className="app-sub">Nota {n.series}-{n.number}{n.status === "RECHAZADO" ? " (rechazada)" : ""}</span>)}</td>
                  <td data-label="Fecha">{d.issue_date.toISOString().slice(0, 10)} {d.issue_time.slice(0, 5)}</td>
                  <td data-label="Cliente">{d.customer_name}<span className="app-sub">{d.customer_doc_type === "NO_DOC" ? "Sin documento" : d.customer_doc_number}</span></td>
                  <td data-label="IGV" className="num">{soles(d.igv)}</td>
                  <td data-label="Total" className="num"><strong>{soles(d.total)}</strong></td>
                  <td data-label="SUNAT">
                    <div className="doc-status">
                      <span className={`app-pill ${st.tone}`}>{st.label}</span>
                      <span className="app-sub doc-sunat-desc">{d.sunat_description ? `${d.sunat_code ? `${d.sunat_code} · ` : ""}${d.sunat_description}` : st.hint}</span>
                    </div>
                  </td>
                  <td data-label="">
                    {["PENDIENTE", "ERROR_REINTENTABLE", "ENVIANDO"].includes(d.status) && <SendToSunatButton documentId={d.id} />}
                    {canIssueNote && <Link href={`/app/documents/${d.id}/credit-note`} className="app-btn">Nota de crédito</Link>}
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
