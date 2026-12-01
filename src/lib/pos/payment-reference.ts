/** Número de operación de los pagos digitales. Sin dependencias de servidor: también lo valida la caja en el navegador. */

const LABEL = { YAPE: "Yape", PLIN: "Plin" } as const;

/** Medios cuyo comprobante de pago es un número de operación que se puede repetir o falsificar. */
export const REFERENCE_METHODS = ["YAPE", "PLIN"] as const;
export type ReferenceMethod = (typeof REFERENCE_METHODS)[number];

export const requiresReference = (method: string): method is ReferenceMethod => (REFERENCE_METHODS as readonly string[]).includes(method);
export const referenceLabel = (method: ReferenceMethod): string => LABEL[method];

/** Mayúsculas y sin espacios, guiones ni puntos: «12 34-56» y «123456» son el mismo número de operación. */
export const normalizeReference = (raw: string | null | undefined): string => (raw ?? "").toUpperCase().replace(/[\s.-]/g, "");

const REFERENCE_RE = /^[A-Z0-9]{4,30}$/;

/** Motivo por el que el número de operación no sirve, o null si es válido (o el medio no lo exige). */
export function referenceProblem(method: string, raw: string | null | undefined): string | null {
  if (!requiresReference(method)) return null;
  const ref = normalizeReference(raw);
  if (!ref) return `Ingrese el número de operación de ${LABEL[method]}.`;
  if (!REFERENCE_RE.test(ref)) return "El número de operación debe tener entre 4 y 30 letras o números.";
  return null;
}
