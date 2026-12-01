/** Búsqueda farmacológica y sustitutos en la caja. Sin dependencias de servidor: corre en el navegador. */

export interface PharmaProduct {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  dci: string | null;
  concentration: string | null;
  pharmaceuticalForm: string | null;
  laboratory: string | null;
  therapeuticAction: string | null;
  pharmaceuticalKind: "GENERIC" | "BRAND" | null;
  salePrice: string;
  available: string;
  tracksBatches: boolean;
  isService: boolean;
}

/** Minúsculas sin tildes ni espacios repetidos: "Paracetamol  500 MG" = "paracetamol 500 mg". */
export const searchKey = (s: string | null | undefined): string =>
  (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Concentración comparable: "500mg", "500 MG" y "500 mg." son la misma. */
const doseKey = (s: string | null | undefined): string => searchKey(s).replace(/[\s.]/g, "");

/** Coincide por nombre, código, principio activo (DCI), acción terapéutica o laboratorio. Todas las palabras deben aparecer. */
export function matchesSearch(p: PharmaProduct, query: string): boolean {
  const words = searchKey(query).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  const hay = searchKey([p.name, p.sku, p.barcode, p.dci, p.therapeuticAction, p.laboratory].filter(Boolean).join(" "));
  return words.every((w) => hay.includes(w));
}

export interface Substitute<T extends PharmaProduct> {
  product: T;
  /** Cuánto más barato es por unidad (positivo = ahorro) */
  saving: number;
}

/** Sin stock vendible: los servicios y lo que no se controla por lotes nunca se agotan. */
export const isOutOfStock = (p: Pick<PharmaProduct, "isService" | "tracksBatches" | "available">): boolean => !p.isService && p.tracksBatches && Number(p.available) <= 0;

/** Mismo principio activo, concentración y forma. Sin concentración o forma registradas no se puede afirmar: no es equivalente. */
function isEquivalent(a: PharmaProduct, b: PharmaProduct): boolean {
  const dose = doseKey(a.concentration), form = searchKey(a.pharmaceuticalForm);
  return !!dose && !!form && doseKey(b.concentration) === dose && searchKey(b.pharmaceuticalForm) === form;
}

/** Genéricos primero, luego el más barato. */
const genericsFirst = <T extends PharmaProduct>(a: Substitute<T>, b: Substitute<T>): number =>
  Number(b.product.pharmaceuticalKind === "GENERIC") - Number(a.product.pharmaceuticalKind === "GENERIC") || Number(a.product.salePrice) - Number(b.product.salePrice);

export interface Alternatives<T extends PharmaProduct> {
  /** Intercambiables en mostrador: mismo principio activo, concentración y forma */
  equivalents: Substitute<T>[];
  /** Mismo principio activo pero otra concentración o forma (o sin esos datos): lo decide el químico farmacéutico */
  sameIngredient: Substitute<T>[];
}

/**
 * Alternativas con stock del mismo principio activo (DCI). No se sugiere por acción terapéutica: cambiar de principio
 * activo es decisión del prescriptor.
 */
export function findAlternatives<T extends PharmaProduct>(product: T, catalog: readonly T[], limit = 5): Alternatives<T> {
  const dci = searchKey(product.dci);
  if (!dci) return { equivalents: [], sameIngredient: [] };
  const price = Number(product.salePrice);
  const equivalents: Substitute<T>[] = [], sameIngredient: Substitute<T>[] = [];
  for (const p of catalog) {
    if (p.id === product.id || searchKey(p.dci) !== dci || isOutOfStock(p)) continue;
    if (isEquivalent(product, p)) equivalents.push({ product: p, saving: Math.round((price - Number(p.salePrice)) * 100) / 100 });
    // Entre dosis o formas distintas el precio por unidad no es comparable: no se anuncia ahorro
    else sameIngredient.push({ product: p, saving: 0 });
  }
  return { equivalents: equivalents.sort(genericsFirst).slice(0, limit), sameIngredient: sameIngredient.sort(genericsFirst).slice(0, limit) };
}

/** Equivalentes farmacéuticos con stock. */
export const findSubstitutes = <T extends PharmaProduct>(product: T, catalog: readonly T[], limit = 5): Substitute<T>[] => findAlternatives(product, catalog, limit).equivalents;

/** Cuántas alternativas con stock tiene cada producto (solo los que tienen alguna). Agrupa por DCI para no comparar todo contra todo. */
export function countAlternatives<T extends PharmaProduct>(catalog: readonly T[]): Map<string, number> {
  const groups = new Map<string, T[]>();
  for (const p of catalog) {
    const dci = searchKey(p.dci);
    if (dci) groups.set(dci, [...(groups.get(dci) ?? []), p]);
  }
  const counts = new Map<string, number>();
  for (const group of groups.values()) {
    const inStock = group.filter((p) => !isOutOfStock(p));
    for (const p of group) {
      const n = inStock.length - (isOutOfStock(p) ? 0 : 1);
      if (n > 0) counts.set(p.id, n);
    }
  }
  return counts;
}

/**
 * Producto para el que conviene mostrar las alternativas sin que el cajero lo pida: busca algo y todo lo que encuentra
 * está agotado. null = no mostrar nada solo.
 */
export function outOfStockSearchTarget<T extends PharmaProduct>(results: readonly T[], query: string): T | null {
  if (!query.trim() || results.length === 0 || !results.every(isOutOfStock)) return null;
  return results.find((p) => !!searchKey(p.dci)) ?? null;
}
