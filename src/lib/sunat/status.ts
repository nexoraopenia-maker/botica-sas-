/**
 * Cómo se le explica al dueño del negocio el estado de un comprobante ante SUNAT. Un solo lugar para el panel, la lista
 * de comprobantes y los avisos. No hay borradores: todo comprobante de la lista ya fue emitido y numerado; lo que puede
 * faltar es la respuesta de SUNAT. Sin dependencias de servidor.
 */
export type SunatGroup = "por_confirmar" | "aceptado" | "rechazado" | "anulado";

export interface SunatStatus { label: string; tone: "green" | "amber" | "red" | "gray"; group: SunatGroup; hint: string }

export const SUNAT_STATUS: Record<string, SunatStatus> = {
  PENDIENTE: { label: "Por enviar a SUNAT", tone: "amber", group: "por_confirmar", hint: "Emitido. Falta enviarlo a SUNAT." },
  ENVIANDO: { label: "Enviando a SUNAT", tone: "amber", group: "por_confirmar", hint: "Emitido. Esperando la respuesta de SUNAT." },
  ERROR_REINTENTABLE: { label: "Sin respuesta de SUNAT", tone: "amber", group: "por_confirmar", hint: "Emitido. El envío no se completó: vuelva a enviarlo." },
  ANULACION_PENDIENTE: { label: "Anulación en trámite", tone: "amber", group: "por_confirmar", hint: "La anulación espera la respuesta de SUNAT." },
  ACEPTADO: { label: "Aceptado por SUNAT", tone: "green", group: "aceptado", hint: "SUNAT lo recibió y lo aceptó." },
  ACEPTADO_CON_OBS: { label: "Aceptado con observaciones", tone: "green", group: "aceptado", hint: "Es válido; SUNAT dejó una observación." },
  RECHAZADO: { label: "Rechazado por SUNAT", tone: "red", group: "rechazado", hint: "No es válido ante SUNAT: revise el motivo." },
  ANULADO: { label: "Anulado", tone: "gray", group: "anulado", hint: "Comprobante anulado." },
};

export const sunatStatus = (status: string): SunatStatus => SUNAT_STATUS[status] ?? { label: status, tone: "gray", group: "por_confirmar", hint: "" };

export const SUNAT_GROUPS: { key: SunatGroup; label: string }[] = [
  { key: "por_confirmar", label: "Por confirmar" },
  { key: "aceptado", label: "Aceptados" },
  { key: "rechazado", label: "Rechazados" },
  { key: "anulado", label: "Anulados" },
];

export const parseSunatGroup = (value: string | undefined): SunatGroup | null => SUNAT_GROUPS.find((g) => g.key === value)?.key ?? null;

export const statusesOf = (group: SunatGroup): string[] => Object.entries(SUNAT_STATUS).filter(([, s]) => s.group === group).map(([status]) => status);

/** Suma los conteos por estado en los grupos que ve el usuario. */
export function countByGroup(rows: readonly { status: string; count: number }[]): Record<SunatGroup, number> {
  const totals: Record<SunatGroup, number> = { por_confirmar: 0, aceptado: 0, rechazado: 0, anulado: 0 };
  for (const r of rows) totals[sunatStatus(r.status).group] += r.count;
  return totals;
}
