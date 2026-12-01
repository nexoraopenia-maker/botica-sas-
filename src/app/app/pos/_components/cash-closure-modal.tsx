"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { cashSummaryAction, closeCashAction } from "@/app/app/pos/actions";
import type { CashSummary, CloseCashResult } from "@/lib/pos/cash-closure";
import { DENOMINATIONS, DENOMINATION_LABEL, type Denomination } from "@/lib/pos/denominations";

const METHODS = [
  { key: "EFECTIVO", label: "Efectivo" }, { key: "YAPE", label: "Yape" }, { key: "PLIN", label: "Plin" }, { key: "TARJETA", label: "Tarjetas" },
] as const;
type Method = (typeof METHODS)[number]["key"];
const OTHER: Record<string, string> = { TRANSFERENCIA: "Transferencia", CREDITO: "Crédito", MONEDERO: "Monedero" };
const KIND: Record<string, { label: string; tone: string }> = { CUADRADO: { label: "Cuadrado", tone: "green" }, SOBRANTE: { label: "Sobrante", tone: "amber" }, FALTANTE: { label: "Faltante", tone: "red" } };

const num = (v: string) => Number(v.replace(",", ".")) || 0;
const cents = (n: number) => Math.round(n * 100) / 100;
const money = (n: number) => `S/ ${n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const time = (iso: string) => new Date(iso).toLocaleString("es-PE", { timeZone: "America/Lima", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const kindOf = (diff: number) => (Math.abs(diff) < 0.005 ? "CUADRADO" : diff > 0 ? "SOBRANTE" : "FALTANTE");

/** Arqueo por medio de pago: esperado (servidor) contra contado, con conteo de billetes y monedas y reporte de diferencias al cerrar. */
export function CashClosureModal({ branchId, onClose }: { branchId: string; onClose: () => void }) {
  const [summary, setSummary] = useState<CashSummary | null>(null);
  const [opening, setOpening] = useState("0");
  const [counted, setCounted] = useState<Record<Method, string>>({ EFECTIVO: "", YAPE: "", PLIN: "", TARJETA: "" });
  const [bills, setBills] = useState<Record<Denomination, string>>(() => Object.fromEntries(DENOMINATIONS.map((d) => [d, ""])) as Record<Denomination, string>);
  const [byBills, setByBills] = useState(false);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<CloseCashResult | null>(null);
  const [pending, start] = useTransition();
  const key = useRef<string>(crypto.randomUUID());

  useEffect(() => {
    void cashSummaryAction(branchId).then((r) => (r.ok ? setSummary(r.data) : setError(r.error.message)));
  }, [branchId]);

  const qty = (d: Denomination) => Number(bills[d].replace(/\D/g, "")) || 0;
  const billsTotal = cents(DENOMINATIONS.reduce((a, d) => a + Number(d) * qty(d), 0));
  /** Con conteo por billetes y monedas, el efectivo contado es su suma */
  const countedOf = (m: Method) => (m === "EFECTIVO" && byBills ? billsTotal.toFixed(2) : counted[m]);
  const refunded = (m: Method) => num(summary?.refunds[m] ?? "0");
  const expected = (m: Method) => num(summary?.sales[m] ?? "0") - refunded(m) + (m === "EFECTIVO" ? num(opening) : 0);
  const refundList = METHODS.filter((m) => refunded(m.key) > 0);
  const diff = (m: Method) => cents(num(countedOf(m)) - expected(m));
  const totalDiff = cents(METHODS.reduce((a, m) => a + diff(m.key), 0));
  const complete = METHODS.every((m) => countedOf(m.key).trim() !== "");
  const differing = METHODS.filter((m) => Math.abs(diff(m.key)) >= 0.005 && countedOf(m.key).trim() !== "");
  const missingRef = summary?.operations.filter((o) => !o.reference).length ?? 0;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!complete) return setError("Ingrese lo contado en los cuatro medios de pago (0 si no hubo).");
    if (differing.length > 0 && !notes.trim()) return setError(`Hay diferencias en ${differing.map((m) => m.label).join(", ")}: explique el motivo en las observaciones.`);
    start(async () => {
      const denominations = byBills ? Object.fromEntries(DENOMINATIONS.filter((d) => qty(d) > 0).map((d) => [d, qty(d)])) : undefined;
      const res = await closeCashAction({
        idempotencyKey: key.current, branchId, opening, notes: notes.trim() || undefined, denominations,
        counted: { EFECTIVO: countedOf("EFECTIVO"), YAPE: counted.YAPE, PLIN: counted.PLIN, TARJETA: counted.TARJETA },
      });
      if (res.ok) setDone(res.data);
      else setError(res.error.fieldErrors ? Object.values(res.error.fieldErrors).flat()[0] ?? res.error.message : res.error.message);
    });
  }

  return (
    <div className="pos-overlay" role="dialog" aria-modal="true" aria-labelledby="closure-title">
      <div className="pos-modal closure-modal">
        <h2 id="closure-title">Cierre de caja</h2>
        {done ? (
          <>
            <p className={`set-msg ${done.kind === "CUADRADO" ? "ok" : "bad"}`} role="status">
              {done.kind === "CUADRADO" ? "Cierre registrado: la caja cuadra." : `Cierre registrado con ${done.kind === "SOBRANTE" ? "un sobrante" : "un faltante"} de ${money(Math.abs(Number(done.difference)))}. Queda en la auditoría de la sucursal.`}
            </p>
            <h3 className="closure-sub">Reporte de diferencias</h3>
            <div className="app-table-wrap"><table className="app-table closure-table">
              <thead><tr><th>Medio</th><th className="num">Esperado</th><th className="num">Contado</th><th className="num">Diferencia</th><th>Resultado</th></tr></thead>
              <tbody>{done.lines.map((l) => {
                const k = KIND[kindOf(Number(l.difference))]!;
                return (
                  <tr key={l.method}>
                    <td>{METHODS.find((m) => m.key === l.method)?.label}</td>
                    <td className="num">{money(Number(l.expected))}</td><td className="num">{money(Number(l.counted))}</td>
                    <td className={`num ${k.tone !== "green" ? "closure-bad" : ""}`}>{money(Number(l.difference))}</td>
                    <td><span className={`app-pill ${k.tone}`}>{k.label}</span></td>
                  </tr>
                );
              })}</tbody>
              <tfoot><tr><th>Total</th><th className="num">{money(Number(done.expectedTotal))}</th><th className="num">{money(Number(done.countedTotal))}</th>
                <th className={`num ${done.kind !== "CUADRADO" ? "closure-bad" : ""}`}>{money(Number(done.difference))}</th><th><span className={`app-pill ${KIND[done.kind]!.tone}`}>{KIND[done.kind]!.label}</span></th></tr></tfoot>
            </table></div>
            <div className="rx-actions" style={{ marginTop: 16 }}><button type="button" className="app-btn primary" onClick={onClose} autoFocus>Listo</button></div>
          </>
        ) : !summary ? (
          error ? <><p className="set-msg bad" role="alert">{error}</p><div className="rx-actions" style={{ marginTop: 16 }}><button type="button" className="app-btn" onClick={onClose}>Cerrar</button></div></> : <p className="app-muted">Calculando lo esperado…</p>
        ) : (
          <form onSubmit={submit}>
            <p className="app-muted">Turno desde {time(summary.from)} · {summary.documents} comprobante{summary.documents === 1 ? "" : "s"}</p>
            <label className="set-field closure-opening"><span>Fondo inicial en efectivo</span>
              <input inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} /></label>
            <div className="app-table-wrap"><table className="app-table closure-table">
              <thead><tr><th>Medio</th><th className="num">Esperado</th><th className="num">Contado *</th><th className="num">Diferencia</th></tr></thead>
              <tbody>{METHODS.map((m) => {
                const locked = m.key === "EFECTIVO" && byBills;
                return (
                  <tr key={m.key}>
                    <td>{m.label}</td>
                    <td className="num">{money(expected(m.key))}</td>
                    <td className="num"><input inputMode="decimal" required readOnly={locked} aria-label={`Contado en ${m.label}`} value={countedOf(m.key)}
                      title={locked ? "Es la suma del conteo de billetes y monedas" : undefined} onChange={(e) => setCounted((c) => ({ ...c, [m.key]: e.target.value }))} /></td>
                    <td className={`num ${countedOf(m.key) && Math.abs(diff(m.key)) >= 0.005 ? "closure-bad" : ""}`}>{countedOf(m.key) ? money(diff(m.key)) : "—"}</td>
                  </tr>
                );
              })}</tbody>
              <tfoot><tr><th colSpan={3}>Diferencia / Descuadre</th><th className={`num ${totalDiff !== 0 ? "closure-bad" : ""}`}>{complete ? money(totalDiff) : "—"}</th></tr></tfoot>
            </table></div>

            <div className="closure-bills">
              <button type="button" className="app-btn" aria-expanded={byBills} onClick={() => setByBills((v) => !v)}>{byBills ? "Contar el efectivo a mano" : "Contar billetes y monedas"}</button>
              {byBills && (
                <div className="app-table-wrap"><table className="app-table closure-table">
                  <thead><tr><th>Denominación</th><th className="num">Cantidad</th><th className="num">Subtotal</th></tr></thead>
                  <tbody>{DENOMINATIONS.map((d) => (
                    <tr key={d}>
                      <td>{DENOMINATION_LABEL[d]}</td>
                      <td className="num"><input inputMode="numeric" aria-label={`Cantidad de ${DENOMINATION_LABEL[d]}`} value={bills[d]} placeholder="0" onChange={(e) => setBills((b) => ({ ...b, [d]: e.target.value.replace(/\D/g, "") }))} /></td>
                      <td className="num">{money(cents(Number(d) * qty(d)))}</td>
                    </tr>
                  ))}</tbody>
                  <tfoot><tr><th colSpan={2}>Total en efectivo contado</th><th className="num">{money(billsTotal)}</th></tr></tfoot>
                </table></div>
              )}
            </div>

            {refundList.length > 0 && (
              <p className="app-muted">Descontado por notas de crédito: {refundList.map((m) => `${m.label} ${money(refunded(m.key))}`).join(" · ")}</p>
            )}
            {summary.others.length > 0 && (
              <p className="app-muted">No se arquean: {summary.others.map((o) => `${OTHER[o.method] ?? o.method} ${money(Number(o.total))}`).join(" · ")}</p>
            )}
            {summary.operations.length > 0 && (
              <details className="closure-ops">
                <summary>Operaciones de Yape y Plin del turno ({summary.operations.length}){missingRef > 0 ? ` · ${missingRef} sin número` : ""}</summary>
                <p className="app-muted">Cotéjelas con el historial de la app de cada billetera: el total contado debe coincidir con la suma de sus operaciones.</p>
                <div className="app-table-wrap"><table className="app-table closure-table">
                  <thead><tr><th>Medio</th><th>N.º de operación</th><th>Comprobante</th><th className="num">Monto</th></tr></thead>
                  <tbody>{summary.operations.map((o, i) => (
                    <tr key={`${o.document}-${o.reference}-${i}`}>
                      <td>{o.method === "YAPE" ? "Yape" : "Plin"}</td>
                      <td>{o.reference ?? <span className="closure-bad">Sin número</span>}</td>
                      <td>{o.document}</td><td className="num">{money(Number(o.amount))}</td>
                    </tr>
                  ))}</tbody>
                </table></div>
              </details>
            )}
            <label className="set-field" style={{ marginTop: 12 }}><span>Observaciones{differing.length > 0 ? " *" : ""}</span>
              <input value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} placeholder="Motivo de la diferencia, si la hay" /></label>
            {error && <p className="set-msg bad" role="alert" style={{ marginTop: 12 }}>{error}</p>}
            <div className="rx-actions" style={{ marginTop: 16 }}>
              <button type="button" className="app-btn" onClick={onClose}>Cancelar</button>
              <button type="submit" className="app-btn primary" disabled={pending}>{pending ? "Registrando…" : "Registrar cierre"}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
