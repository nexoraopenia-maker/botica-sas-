"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ActionResult } from "@/lib/result";
import type { SunatStatus } from "@/lib/settings/sunat";
import { SunatSettings } from "./sunat-settings";
import {
  addMemberAction, createBranchAction, createSeriesAction, saveAlertRuleAction, toggleSeriesAction, updateBranchAction, updateMemberAction,
} from "../actions";

export interface BranchView { id: string; sunatCode: string; name: string; address: string; ubigeo: string; phone: string; isActive: boolean }
export interface SeriesView { id: string; branchId: string; docType: DocType; series: string; lastNumber: number; isActive: boolean }
export interface AlertRuleView {
  kind: "BATCH_EXPIRY" | "LOW_STOCK" | "VACCINE_DUE" | "CERTIFICATE_EXPIRY";
  enabled: boolean;
  thresholds: number[];
  channels: ("IN_APP" | "EMAIL" | "WHATSAPP")[];
  recipientRoles: string[];
}
export interface MemberView {
  id: string; email: string; fullName: string; roleKey: string; roleName: string;
  status: "ACTIVE" | "INVITED" | "DISABLED"; branchIds: string[]; isSelf: boolean;
}
type DocType = "FACTURA" | "BOLETA" | "NOTA_CREDITO" | "NOTA_DEBITO";
type Tab = "branches" | "series" | "sunat" | "users" | "alerts";

const DOC_LABEL: Record<DocType, string> = { FACTURA: "Factura", BOLETA: "Boleta", NOTA_CREDITO: "Nota de crédito", NOTA_DEBITO: "Nota de débito" };
const DOC_HINT: Record<DocType, string> = { FACTURA: "F002", BOLETA: "B002", NOTA_CREDITO: "FC02 / BC02", NOTA_DEBITO: "FD02 / BD02" };
const ALERT_INFO: Record<AlertRuleView["kind"], { title: string; text: string; unit: string | null }> = {
  BATCH_EXPIRY: { title: "Vencimiento de lotes", text: "Avisa cuando un lote con stock entra en cada umbral de días antes de vencer (0 = vencido).", unit: "días antes del vencimiento" },
  LOW_STOCK: { title: "Stock mínimo", text: "Avisa (una vez por semana) cuando el stock vendible de un producto llega a su mínimo configurado.", unit: null },
  VACCINE_DUE: { title: "Recordatorios de vacunas", text: "Recuerda al propietario la próxima vacuna de su mascota.", unit: "días antes de la fecha (0 = el mismo día)" },
  CERTIFICATE_EXPIRY: { title: "Certificado digital", text: "Avisa antes de que venza el certificado con el que se firman los comprobantes.", unit: "días antes del vencimiento" },
};
const CHANNELS = [
  { key: "IN_APP", label: "En la app" },
  { key: "EMAIL", label: "Email" },
  { key: "WHATSAPP", label: "WhatsApp" },
] as const;

function useMutation() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const run = <T,>(fn: () => Promise<ActionResult<T>>, success: string, after?: () => void) =>
    start(async () => {
      setMsg(null);
      const res = await fn();
      if (!res.ok) {
        const field = res.error.fieldErrors ? Object.values(res.error.fieldErrors).flat()[0] : undefined;
        setMsg({ tone: "bad", text: field ?? res.error.message });
        return;
      }
      setMsg({ tone: "ok", text: success });
      after?.();
      router.refresh();
    });
  const banner = msg ? <p className={`set-msg ${msg.tone}`} role={msg.tone === "bad" ? "alert" : "status"}>{msg.text}</p> : null;
  return { pending, run, banner };
}

export function SettingsView(props: {
  initialTab: Tab;
  branches: BranchView[];
  series: SeriesView[];
  rules: AlertRuleView[];
  roles: { key: string; name: string }[];
  maxBranches: number;
  whatsappEnabled: boolean;
  /** null = el usuario no tiene permiso users.manage (la pestaña no se muestra) */
  members: MemberView[] | null;
  maxUsers: number;
  sunat: SunatStatus;
}) {
  const [tab, setTab] = useState<Tab>(props.initialTab);
  const select = (t: Tab) => {
    setTab(t);
    window.history.replaceState(null, "", `?tab=${t}`); // pestaña en la URL sin recargar
  };
  return (
    <>
      <div className="set-tabs" role="tablist" aria-label="Secciones de configuración">
        {([["branches", "Sucursales"], ["series", "Series de comprobantes"], ["sunat", "Facturación SUNAT"], ["users", "Usuarios"], ["alerts", "Alertas"]] as const)
          .filter(([k]) => k !== "users" || props.members !== null).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => select(k)}>{label}</button>
        ))}
      </div>
      {tab === "branches" && <Branches branches={props.branches} maxBranches={props.maxBranches} />}
      {tab === "series" && <Series branches={props.branches} series={props.series} />}
      {tab === "users" && props.members && (
        <Users members={props.members} roles={props.roles} branches={props.branches} maxUsers={props.maxUsers} />
      )}
      {tab === "sunat" && <SunatSettings status={props.sunat} />}
      {tab === "alerts" && <Alerts rules={props.rules} roles={props.roles} whatsappEnabled={props.whatsappEnabled} />}
    </>
  );
}

// ───────────────────────────── Sucursales ─────────────────────────────

function Branches({ branches, maxBranches }: { branches: BranchView[]; maxBranches: number }) {
  const { pending, run, banner } = useMutation();
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ sunatCode: "", name: "", address: "", ubigeo: "", phone: "" });
  const active = branches.filter((b) => b.isActive).length;
  const canAdd = active < maxBranches;

  return (
    <div className="app-stack">
      {banner}
      <section className="app-panel">
        <header className="app-panel-head">
          <h2>Sucursales ({active} de {maxBranches} activas en su plan)</h2>
        </header>
        <div className="set-list">
          {branches.map((b) => editing === b.id
            ? <BranchEditor key={b.id} branch={b} pending={pending} onCancel={() => setEditing(null)}
                onSave={(v) => run(() => updateBranchAction({ branchId: b.id, ...v, phone: v.phone || undefined }), "Sucursal actualizada.", () => setEditing(null))} />
            : (
              <div key={b.id} className="set-row">
                <div>
                  <strong>{b.name}</strong> <span className={`app-pill ${b.isActive ? "green" : "gray"}`}>{b.isActive ? "Activa" : "Inactiva"}</span>
                  <span className="app-sub">Establecimiento SUNAT {b.sunatCode} · {b.address} · Ubigeo {b.ubigeo}{b.phone ? ` · ${b.phone}` : ""}</span>
                </div>
                <button type="button" className="app-btn" onClick={() => setEditing(b.id)}>Editar</button>
              </div>
            ))}
        </div>
      </section>

      <section className="app-panel">
        <header className="app-panel-head"><h2>Nueva sucursal</h2></header>
        {!canAdd ? (
          <p className="app-muted set-pad">Alcanzó el límite de sucursales activas de su plan. Desactive una o contacte a soporte para ampliarlo.</p>
        ) : (
          <form className="set-form" onSubmit={(e) => {
            e.preventDefault();
            run(() => createBranchAction({ ...form, phone: form.phone || undefined }), "Sucursal creada. Agregue sus series en la pestaña «Series».",
              () => setForm({ sunatCode: "", name: "", address: "", ubigeo: "", phone: "" }));
          }}>
            <label className="set-field"><span>Código SUNAT *</span>
              <input required inputMode="numeric" maxLength={4} pattern="\d{4}" placeholder="0001" value={form.sunatCode}
                onChange={(e) => setForm({ ...form, sunatCode: e.target.value.replace(/\D/g, "") })} />
              <small>Código del establecimiento anexo registrado en SUNAT.</small>
            </label>
            <label className="set-field"><span>Nombre *</span>
              <input required value={form.name} placeholder="Sucursal Centro" onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label className="set-field wide"><span>Dirección *</span>
              <input required value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></label>
            <label className="set-field"><span>Ubigeo *</span>
              <input required inputMode="numeric" maxLength={6} pattern="\d{6}" placeholder="150101" value={form.ubigeo}
                onChange={(e) => setForm({ ...form, ubigeo: e.target.value.replace(/\D/g, "") })} /></label>
            <label className="set-field"><span>Teléfono</span>
              <input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
            <div className="set-actions"><button className="app-btn primary" disabled={pending}>{pending ? "Guardando…" : "Crear sucursal"}</button></div>
          </form>
        )}
      </section>
    </div>
  );
}

function BranchEditor({ branch, pending, onSave, onCancel }: {
  branch: BranchView; pending: boolean;
  onSave: (v: { name: string; address: string; ubigeo: string; phone: string; isActive: boolean }) => void; onCancel: () => void;
}) {
  const [v, setV] = useState({ name: branch.name, address: branch.address, ubigeo: branch.ubigeo, phone: branch.phone, isActive: branch.isActive });
  return (
    <form className="set-form set-edit" onSubmit={(e) => { e.preventDefault(); onSave(v); }}>
      <label className="set-field"><span>Código SUNAT</span><input value={branch.sunatCode} disabled />
        <small>No se modifica: identifica al establecimiento en los comprobantes emitidos.</small></label>
      <label className="set-field"><span>Nombre *</span><input required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
      <label className="set-field wide"><span>Dirección *</span><input required value={v.address} onChange={(e) => setV({ ...v, address: e.target.value })} /></label>
      <label className="set-field"><span>Ubigeo *</span><input required maxLength={6} pattern="\d{6}" value={v.ubigeo} onChange={(e) => setV({ ...v, ubigeo: e.target.value.replace(/\D/g, "") })} /></label>
      <label className="set-field"><span>Teléfono</span><input value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></label>
      <label className="set-check"><input type="checkbox" checked={v.isActive} onChange={(e) => setV({ ...v, isActive: e.target.checked })} /> Sucursal activa</label>
      <div className="set-actions">
        <button type="button" className="app-btn" onClick={onCancel} disabled={pending}>Cancelar</button>
        <button className="app-btn primary" disabled={pending}>{pending ? "Guardando…" : "Guardar"}</button>
      </div>
    </form>
  );
}

// ───────────────────────────── Series ─────────────────────────────

function Series({ branches, series }: { branches: BranchView[]; series: SeriesView[] }) {
  const { pending, run, banner } = useMutation();
  const [form, setForm] = useState<{ branchId: string; docType: DocType; series: string }>({ branchId: branches[0]?.id ?? "", docType: "BOLETA", series: "" });

  return (
    <div className="app-stack">
      {banner}
      {branches.map((b) => {
        const rows = series.filter((s) => s.branchId === b.id);
        return (
          <section key={b.id} className="app-panel">
            <header className="app-panel-head"><h2>{b.name} <span className="app-sub" style={{ display: "inline" }}>· establecimiento {b.sunatCode}</span></h2></header>
            {rows.length === 0 ? <p className="app-muted set-pad">Sin series. Cree al menos una de boleta y una de factura para vender desde esta sucursal.</p> : (
              <div className="app-table-wrap"><table className="app-table stack">
                <thead><tr><th>Serie</th><th>Tipo</th><th className="num">Último número</th><th>Estado</th><th aria-label="Acciones" /></tr></thead>
                <tbody>{rows.map((s) => (
                  <tr key={s.id}>
                    <td data-label="Serie"><strong>{s.series}</strong></td>
                    <td data-label="Tipo">{DOC_LABEL[s.docType]}</td>
                    <td data-label="Último número" className="num">{s.lastNumber}</td>
                    <td data-label="Estado"><span className={`app-pill ${s.isActive ? "green" : "gray"}`}>{s.isActive ? "Activa" : "Inactiva"}</span></td>
                    <td data-label="">
                      <button type="button" className="app-btn" disabled={pending}
                        onClick={() => run(() => toggleSeriesAction({ seriesId: s.id, isActive: !s.isActive }), s.isActive ? `Serie ${s.series} desactivada.` : `Serie ${s.series} activada.`)}>
                        {s.isActive ? "Desactivar" : "Activar"}
                      </button>
                    </td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </section>
        );
      })}

      <section className="app-panel">
        <header className="app-panel-head"><h2>Nueva serie</h2></header>
        <form className="set-form" onSubmit={(e) => {
          e.preventDefault();
          run(() => createSeriesAction(form), `Serie ${form.series.toUpperCase()} creada.`, () => setForm({ ...form, series: "" }));
        }}>
          <label className="set-field"><span>Sucursal *</span>
            <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })}>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.sunatCode})</option>)}
            </select></label>
          <label className="set-field"><span>Tipo de comprobante *</span>
            <select value={form.docType} onChange={(e) => setForm({ ...form, docType: e.target.value as DocType })}>
              {(Object.keys(DOC_LABEL) as DocType[]).map((d) => <option key={d} value={d}>{DOC_LABEL[d]}</option>)}
            </select></label>
          <label className="set-field"><span>Serie *</span>
            <input required maxLength={4} placeholder={DOC_HINT[form.docType]} value={form.series}
              onChange={(e) => setForm({ ...form, series: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} />
            <small>4 caracteres. Factura y sus notas inician con F; boleta y sus notas con B.</small></label>
          <div className="set-actions"><button className="app-btn primary" disabled={pending || form.series.length !== 4}>{pending ? "Guardando…" : "Crear serie"}</button></div>
        </form>
        <p className="app-muted set-pad">El correlativo empieza en 1 y avanza solo con cada comprobante; no se puede editar para evitar huecos o duplicados ante SUNAT.</p>
      </section>
    </div>
  );
}

// ───────────────────────────── Alertas ─────────────────────────────

function Alerts({ rules, roles, whatsappEnabled }: { rules: AlertRuleView[]; roles: { key: string; name: string }[]; whatsappEnabled: boolean }) {
  return (
    <div className="app-stack">
      {rules.map((r) => <AlertRuleEditor key={r.kind} rule={r} roles={roles} whatsappEnabled={whatsappEnabled} />)}
    </div>
  );
}

function AlertRuleEditor({ rule, roles, whatsappEnabled }: { rule: AlertRuleView; roles: { key: string; name: string }[]; whatsappEnabled: boolean }) {
  const { pending, run, banner } = useMutation();
  const info = ALERT_INFO[rule.kind];
  const [enabled, setEnabled] = useState(rule.enabled);
  const [thresholds, setThresholds] = useState(rule.thresholds.join(", "));
  // Sin módulo WhatsApp, ese canal no se puede guardar: se descarta del valor inicial
  const [channels, setChannels] = useState(rule.channels.filter((c) => c !== "WHATSAPP" || whatsappEnabled));
  const [recipients, setRecipients] = useState(rule.recipientRoles);
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const parsed = thresholds.split(/[,\s]+/).filter(Boolean).map(Number);
  const invalid = parsed.some((n) => !Number.isInteger(n) || n < 0 || n > 365);
  const isVaccine = rule.kind === "VACCINE_DUE";

  return (
    <section className="app-panel">
      <header className="app-panel-head">
        <div><h2>{info.title}</h2><span className="app-sub">{info.text}</span></div>
        <label className="set-switch">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          <span>{enabled ? "Activa" : "Desactivada"}</span>
        </label>
      </header>
      <form className="set-form" onSubmit={(e) => {
        e.preventDefault();
        run(() => saveAlertRuleAction({ kind: rule.kind, enabled, thresholds: info.unit ? parsed : [], channels, recipientRoles: isVaccine ? [] : recipients }), "Alerta guardada.");
      }}>
        {banner && <div className="wide">{banner}</div>}
        {info.unit && (
          <label className="set-field wide"><span>Umbrales ({info.unit})</span>
            <input value={thresholds} onChange={(e) => setThresholds(e.target.value)} placeholder="90, 60, 30, 15, 7, 0" aria-invalid={invalid} />
            {invalid ? <small className="bad">Use números enteros entre 0 y 365 separados por comas.</small> : <small>Separados por comas.</small>}
          </label>
        )}
        <fieldset className="set-field wide"><legend>Canales</legend>
          <div className="set-chips">
            {CHANNELS.filter((c) => c.key !== "WHATSAPP" || whatsappEnabled || isVaccine).map((c) => {
              const disabled = c.key === "WHATSAPP" && !whatsappEnabled;
              return (
                <label key={c.key} className={`set-chip${channels.includes(c.key) ? " on" : ""}${disabled ? " off" : ""}`}
                  title={disabled ? "Requiere el módulo WhatsApp" : undefined}>
                  <input type="checkbox" checked={channels.includes(c.key)} disabled={disabled} onChange={() => setChannels(toggle(channels, c.key))} />
                  {c.label}
                </label>
              );
            })}
          </div>
          {isVaccine && <small>Se envía al propietario de la mascota (según sus datos de contacto y consentimiento).</small>}
        </fieldset>
        {!isVaccine && (
          <fieldset className="set-field wide"><legend>Quién recibe la alerta</legend>
            <div className="set-chips">
              {roles.map((r) => (
                <label key={r.key} className={`set-chip${recipients.includes(r.key) ? " on" : ""}`}>
                  <input type="checkbox" checked={recipients.includes(r.key)} onChange={() => setRecipients(toggle(recipients, r.key))} />
                  {r.name}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div className="set-actions"><button className="app-btn primary" disabled={pending || invalid || channels.length === 0}>{pending ? "Guardando…" : "Guardar"}</button></div>
      </form>
    </section>
  );
}

// ───────────────────────────── Usuarios ─────────────────────────────

const STATUS_LABEL: Record<MemberView["status"], [string, string]> = {
  ACTIVE: ["Activo", "green"], INVITED: ["Invitación pendiente", "amber"], DISABLED: ["Desactivado", "gray"],
};

function Users({ members, roles, branches, maxUsers }: {
  members: MemberView[]; roles: { key: string; name: string }[]; branches: BranchView[]; maxUsers: number;
}) {
  const { pending, run, banner } = useMutation();
  const [editing, setEditing] = useState<string | null>(null);
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);
  const defaultRole = roles.find((r) => r.key === "cashier")?.key ?? roles[0]?.key ?? "";
  const empty = { email: "", fullName: "", roleKey: defaultRole, branchIds: [] as string[], mode: "temp_password" as "invite" | "temp_password" };
  const [form, setForm] = useState(empty);
  const seats = members.filter((m) => m.status !== "DISABLED").length;
  const branchName = (id: string) => branches.find((b) => b.id === id)?.name ?? "—";

  return (
    <div className="app-stack">
      {banner}
      {created && (
        <div className="set-secret" role="status">
          <strong>Usuario creado.</strong> Entréguele estos datos de forma privada; la contraseña no se volverá a mostrar.
          <dl>
            <div><dt>Correo</dt><dd>{created.email}</dd></div>
            <div><dt>Contraseña temporal</dt><dd><code>{created.password}</code></dd></div>
          </dl>
          <div className="set-actions">
            <button type="button" className="app-btn" onClick={() => void navigator.clipboard?.writeText(`Correo: ${created.email}\nContraseña: ${created.password}`)}>Copiar</button>
            <button type="button" className="app-btn" onClick={() => setCreated(null)}>Listo</button>
          </div>
        </div>
      )}

      <section className="app-panel">
        <header className="app-panel-head"><h2>Personal ({seats} de {maxUsers} usuarios de su plan)</h2></header>
        <div className="set-list">
          {members.map((m) => editing === m.id
            ? <MemberEditor key={m.id} member={m} roles={roles} branches={branches} pending={pending} onCancel={() => setEditing(null)}
                onSave={(v) => run(() => updateMemberAction({ memberId: m.id, ...v }), "Usuario actualizado.", () => setEditing(null))} />
            : (
              <div key={m.id} className="set-row">
                <div className="set-member">
                  <span className="app-avatar" aria-hidden>{m.fullName.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("")}</span>
                  <div>
                    <strong>{m.fullName}</strong>{m.isSelf && <span className="app-pill blue" style={{ marginLeft: 6 }}>Usted</span>}
                    <span className="app-sub">{m.email} · {m.roleName} · {m.branchIds.length ? m.branchIds.map(branchName).join(", ") : "Todas las sucursales"}</span>
                  </div>
                </div>
                <div className="row-actions">
                  <span className={`app-pill ${STATUS_LABEL[m.status][1]}`}>{STATUS_LABEL[m.status][0]}</span>
                  <button type="button" className="app-btn" onClick={() => setEditing(m.id)}>Editar</button>
                </div>
              </div>
            ))}
        </div>
      </section>

      <section className="app-panel">
        <header className="app-panel-head"><h2>Agregar usuario</h2></header>
        {seats >= maxUsers ? (
          <p className="app-muted set-pad">Alcanzó el límite de usuarios de su plan. Desactive un usuario o contacte a soporte para ampliarlo.</p>
        ) : (
          <form className="set-form" onSubmit={(e) => {
            e.preventDefault();
            const snapshot = form;
            run(async () => {
              const res = await addMemberAction(snapshot);
              if (res.ok && res.data.tempPassword) setCreated({ email: snapshot.email.trim().toLowerCase(), password: res.data.tempPassword });
              return res;
            }, snapshot.mode === "invite" ? `Invitación enviada a ${snapshot.email}.` : "Usuario registrado.", () => setForm(empty));
          }}>
            <label className="set-field"><span>Nombre completo *</span>
              <input required minLength={3} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} placeholder="Ana Torres" /></label>
            <label className="set-field"><span>Correo *</span>
              <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="ana@su-negocio.pe" autoComplete="off" /></label>
            <label className="set-field"><span>Rol *</span>
              <select value={form.roleKey} onChange={(e) => setForm({ ...form, roleKey: e.target.value })}>
                {roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
              </select></label>
            <BranchPicker branches={branches} value={form.branchIds} onChange={(branchIds) => setForm({ ...form, branchIds })} />
            <fieldset className="set-field wide"><legend>Acceso</legend>
              <div className="set-chips">
                <label className={`set-chip${form.mode === "temp_password" ? " on" : ""}`}>
                  <input type="radio" name="mode" checked={form.mode === "temp_password"} onChange={() => setForm({ ...form, mode: "temp_password" })} />
                  Crear con contraseña temporal
                </label>
                <label className={`set-chip${form.mode === "invite" ? " on" : ""}`}>
                  <input type="radio" name="mode" checked={form.mode === "invite"} onChange={() => setForm({ ...form, mode: "invite" })} />
                  Enviar invitación por correo
                </label>
              </div>
              <small>{form.mode === "temp_password"
                ? "Se genera una contraseña que usted le entrega al usuario. No se envía ningún correo."
                : "El usuario recibe un correo para crear su propia contraseña (el correo debe existir)."}</small>
            </fieldset>
            <div className="set-actions"><button className="app-btn primary" disabled={pending}>{pending ? "Guardando…" : "Agregar usuario"}</button></div>
          </form>
        )}
      </section>
    </div>
  );
}

function BranchPicker({ branches, value, onChange }: { branches: BranchView[]; value: string[]; onChange: (v: string[]) => void }) {
  if (branches.length <= 1) return null;
  return (
    <fieldset className="set-field wide"><legend>Sucursales</legend>
      <div className="set-chips">
        <label className={`set-chip${value.length === 0 ? " on" : ""}`}>
          <input type="checkbox" checked={value.length === 0} onChange={() => onChange([])} /> Todas
        </label>
        {branches.filter((b) => b.isActive).map((b) => (
          <label key={b.id} className={`set-chip${value.includes(b.id) ? " on" : ""}`}>
            <input type="checkbox" checked={value.includes(b.id)}
              onChange={() => onChange(value.includes(b.id) ? value.filter((x) => x !== b.id) : [...value, b.id])} />
            {b.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function MemberEditor({ member, roles, branches, pending, onSave, onCancel }: {
  member: MemberView; roles: { key: string; name: string }[]; branches: BranchView[]; pending: boolean;
  onSave: (v: { roleKey: string; branchIds: string[]; status: "ACTIVE" | "DISABLED" }) => void; onCancel: () => void;
}) {
  const [v, setV] = useState({ roleKey: member.roleKey, branchIds: member.branchIds, status: member.status === "DISABLED" ? "DISABLED" as const : "ACTIVE" as const });
  return (
    <form className="set-form set-edit" onSubmit={(e) => { e.preventDefault(); onSave(v); }}>
      <label className="set-field"><span>Usuario</span><input value={`${member.fullName} · ${member.email}`} disabled /></label>
      <label className="set-field"><span>Rol</span>
        <select value={v.roleKey} onChange={(e) => setV({ ...v, roleKey: e.target.value })}>
          {roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
        </select></label>
      <BranchPicker branches={branches} value={v.branchIds} onChange={(branchIds) => setV({ ...v, branchIds })} />
      <label className="set-check"><input type="checkbox" checked={v.status === "ACTIVE"} disabled={member.isSelf}
        onChange={(e) => setV({ ...v, status: e.target.checked ? "ACTIVE" : "DISABLED" })} /> Acceso activo{member.isSelf ? " (no puede desactivarse a sí mismo)" : ""}</label>
      <div className="set-actions">
        <button type="button" className="app-btn" onClick={onCancel} disabled={pending}>Cancelar</button>
        <button className="app-btn primary" disabled={pending}>{pending ? "Guardando…" : "Guardar"}</button>
      </div>
    </form>
  );
}
