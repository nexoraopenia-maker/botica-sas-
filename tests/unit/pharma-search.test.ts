import { describe, expect, it } from "vitest";
import { countAlternatives, findAlternatives, findSubstitutes, isOutOfStock, matchesSearch, outOfStockSearchTarget, type PharmaProduct } from "@/lib/pharmacy/substitutes";
import { computeLine, computeTotals } from "@/lib/sunat/totals";

const base: PharmaProduct = {
  id: "x", name: "", sku: "", barcode: null, dci: null, concentration: null, pharmaceuticalForm: null, laboratory: null, therapeuticAction: null,
  pharmaceuticalKind: null, salePrice: "1.00", available: "10", tracksBatches: true, isService: false,
};
const p = (o: Partial<PharmaProduct>): PharmaProduct => ({ ...base, ...o });

const panadol = p({ id: "1", name: "Panadol 500 mg", sku: "PAN", dci: "Paracetamol", concentration: "500 mg", pharmaceuticalForm: "Tableta", therapeuticAction: "Analgésico, antipirético", laboratory: "GSK", pharmaceuticalKind: "BRAND", salePrice: "1.50" });
const generico = p({ id: "2", name: "Paracetamol MK 500mg", sku: "PMK", dci: "PARACETAMOL", concentration: "500MG", pharmaceuticalForm: "tableta", pharmaceuticalKind: "GENERIC", salePrice: "0.30" });
const otro = p({ id: "3", name: "Paracetamol 1 g", sku: "P1G", dci: "Paracetamol", concentration: "1 g", pharmaceuticalForm: "Tableta", pharmaceuticalKind: "GENERIC", salePrice: "0.60" });
const agotado = p({ id: "4", name: "Paracetamol Genfar", sku: "PGF", dci: "Paracetamol", concentration: "500 mg", pharmaceuticalForm: "Tableta", pharmaceuticalKind: "GENERIC", salePrice: "0.20", available: "0" });
const ibuprofeno = p({ id: "5", name: "Ibuprofeno 400", sku: "IBU", dci: "Ibuprofeno", concentration: "400 mg", pharmaceuticalForm: "Tableta", therapeuticAction: "Antiinflamatorio, analgésico", salePrice: "0.40" });

describe("búsqueda farmacológica", () => {
  it("encuentra por nombre, principio activo, acción terapéutica y laboratorio, sin tildes", () => {
    expect(matchesSearch(panadol, "panadol")).toBe(true);
    expect(matchesSearch(panadol, "PARACETAMOL")).toBe(true);
    expect(matchesSearch(panadol, "analgesico")).toBe(true);
    expect(matchesSearch(panadol, "antipiretico")).toBe(true);
    expect(matchesSearch(panadol, "gsk")).toBe(true);
    expect(matchesSearch(ibuprofeno, "antiinflamatorio")).toBe(true);
    expect(matchesSearch(ibuprofeno, "antibiotico")).toBe(false);
  });
  it("combina palabras en cualquier orden", () => {
    expect(matchesSearch(panadol, "analgesico paracetamol")).toBe(true);
    expect(matchesSearch(panadol, "analgesico ibuprofeno")).toBe(false);
  });
  it("búsqueda vacía muestra todo", () => {
    expect(matchesSearch(panadol, "   ")).toBe(true);
  });
});

describe("genéricos y sustitutos", () => {
  const catalogo = [panadol, generico, otro, agotado, ibuprofeno];
  it("mismo principio activo, concentración y forma, con stock, y el más barato primero", () => {
    const r = findSubstitutes(panadol, catalogo);
    expect(r.map((s) => s.product.id)).toEqual(["2"]);
    expect(r[0]!.saving).toBe(1.2);
  });
  it("tolera mayúsculas y espacios en la concentración", () => {
    expect(findSubstitutes(panadol, [generico]).map((s) => s.product.id)).toEqual(["2"]);
  });
  it("no sugiere otra concentración, otro principio activo ni productos agotados", () => {
    const ids = findSubstitutes(panadol, catalogo).map((s) => s.product.id);
    expect(ids).not.toContain("3");
    expect(ids).not.toContain("4");
    expect(ids).not.toContain("5");
  });
  it("sin DCI no hay sustitutos", () => {
    expect(findSubstitutes(p({ id: "9", name: "Curita" }), catalogo)).toEqual([]);
  });
  it("genéricos antes que marcas, aunque la marca sea más barata", () => {
    const marca = p({ ...panadol, id: "6", name: "Otra marca", salePrice: "0.10" });
    expect(findSubstitutes(panadol, [marca, generico]).map((s) => s.product.id)).toEqual(["2", "6"]);
  });
});

describe("alternativas en el mostrador", () => {
  const jarabe = p({ id: "7", name: "Paracetamol jarabe", dci: "Paracetamol", concentration: "120 mg/5 ml", pharmaceuticalForm: "Jarabe", pharmaceuticalKind: "GENERIC", salePrice: "5.00" });
  const sinDatos = p({ id: "8", name: "Paracetamol sin datos", dci: "Paracetamol", pharmaceuticalKind: "GENERIC", salePrice: "0.10" });
  const catalogo = [panadol, generico, otro, agotado, jarabe, sinDatos, ibuprofeno];

  it("separa los equivalentes de los de otra concentración o forma, sin agotados ni otros principios activos", () => {
    const r = findAlternatives(panadol, catalogo);
    expect(r.equivalents.map((s) => s.product.id)).toEqual(["2"]);
    expect(r.sameIngredient.map((s) => s.product.id).sort()).toEqual(["3", "7", "8"]);
  });
  it("no anuncia ahorro entre dosis o formas distintas", () => {
    expect(findAlternatives(panadol, catalogo).sameIngredient.every((s) => s.saving === 0)).toBe(true);
  });
  it("sin concentración o forma registradas nunca es equivalente, aunque a ambos les falte", () => {
    const otroSinDatos = p({ ...sinDatos, id: "9" });
    expect(findAlternatives(sinDatos, [otroSinDatos, panadol]).equivalents).toEqual([]);
    expect(findAlternatives(sinDatos, [otroSinDatos]).sameIngredient.map((s) => s.product.id)).toEqual(["9"]);
    expect(findAlternatives(panadol, [p({ ...generico, pharmaceuticalForm: null })]).equivalents).toEqual([]);
  });
  it("un genérico también ofrece alternativas, incluida la marca", () => {
    expect(findAlternatives(generico, [panadol]).equivalents.map((s) => [s.product.id, s.saving])).toEqual([["1", -1.2]]);
  });
  it("agotado es sin stock vendible; un servicio o sin control de lotes nunca se agota", () => {
    expect(isOutOfStock(agotado)).toBe(true);
    expect(isOutOfStock(panadol)).toBe(false);
    expect(isOutOfStock({ ...agotado, isService: true })).toBe(false);
    expect(isOutOfStock({ ...agotado, tracksBatches: false })).toBe(false);
  });
  it("cuenta las alternativas con stock de cada producto, también para el agotado", () => {
    const n = countAlternatives(catalogo);
    expect(n.get("4")).toBe(5); // el agotado ve a los otros cinco de paracetamol con stock
    expect(n.get("1")).toBe(4); // no se cuenta a sí mismo ni al agotado
    expect(n.has("5")).toBe(false); // ibuprofeno está solo
  });
  it("sugiere solo al buscar y cuando todo lo encontrado está agotado", () => {
    expect(outOfStockSearchTarget([agotado], "genfar")?.id).toBe("4");
    expect(outOfStockSearchTarget([agotado, panadol], "para")).toBeNull(); // hay algo que vender
    expect(outOfStockSearchTarget([agotado], "  ")).toBeNull();
    expect(outOfStockSearchTarget([], "x")).toBeNull();
    expect(outOfStockSearchTarget([{ ...agotado, dci: null }], "genfar")).toBeNull();
  });
});

describe("ICBPER en el desglose", () => {
  it("la bolsa suma S/ 0.50 al total y aparece aparte del IGV", () => {
    const bolsa = computeLine({ quantity: 2, unitPrice: "0.00", affectation: "10", icbperUnits: 2 });
    const pastilla = computeLine({ quantity: 1, unitPrice: "11.80", affectation: "10" });
    const t = computeTotals([pastilla, bolsa]);
    expect(t.icbper.toFixed(2)).toBe("1.00");
    expect(t.igv.toFixed(2)).toBe("1.80");
    expect(t.opGravadas.toFixed(2)).toBe("10.00");
    expect(t.total.toFixed(2)).toBe("12.80");
  });
  it("una bolsa con precio paga IGV sobre el precio y ICBPER aparte", () => {
    const l = computeLine({ quantity: 1, unitPrice: "0.59", affectation: "10", icbperUnits: 1 });
    expect(l.icbper.toFixed(2)).toBe("0.50");
    expect(l.lineTotal.toFixed(2)).toBe("1.09");
    expect(l.igv.toFixed(2)).toBe("0.09");
  });
});
