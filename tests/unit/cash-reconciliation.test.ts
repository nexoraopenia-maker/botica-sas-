import { describe, expect, it } from "vitest";
import { computeClosure, denominationsTotal, differenceKind, linesWithDifference } from "@/lib/pos/cash-closure-calc";
import { DENOMINATIONS, DENOMINATION_LABEL } from "@/lib/pos/denominations";
import { normalizeReference, referenceProblem, requiresReference } from "@/lib/pos/payment-reference";

describe("número de operación de Yape y Plin", () => {
  it("lo exigen Yape y Plin, no el efectivo ni la tarjeta", () => {
    expect(requiresReference("YAPE")).toBe(true);
    expect(requiresReference("PLIN")).toBe(true);
    for (const m of ["EFECTIVO", "TARJETA", "TRANSFERENCIA", "MONEDERO", "CREDITO"]) expect(requiresReference(m)).toBe(false);
  });
  it("normaliza: mayúsculas y sin espacios, guiones ni puntos", () => {
    expect(normalizeReference(" 12 34-56.78 ")).toBe("12345678");
    expect(normalizeReference("ab-12")).toBe("AB12");
    expect(normalizeReference(null)).toBe("");
    expect(normalizeReference("12 34 56")).toBe(normalizeReference("123456"));
  });
  it("pide el número y lo valida solo cuando el medio lo exige", () => {
    expect(referenceProblem("YAPE", "")).toMatch(/Ingrese el número de operación de Yape/);
    expect(referenceProblem("PLIN", undefined)).toMatch(/Plin/);
    expect(referenceProblem("YAPE", "   ")).not.toBeNull();
    expect(referenceProblem("YAPE", "123")).toMatch(/entre 4 y 30/);
    expect(referenceProblem("YAPE", "x".repeat(31))).toMatch(/entre 4 y 30/);
    expect(referenceProblem("PLIN", "12#45")).toMatch(/entre 4 y 30/);
    expect(referenceProblem("YAPE", "12345678")).toBeNull();
    expect(referenceProblem("PLIN", "ab-1234")).toBeNull();
    expect(referenceProblem("EFECTIVO", "")).toBeNull();
    expect(referenceProblem("TARJETA", undefined)).toBeNull();
  });
});

describe("conteo por billetes y monedas", () => {
  it("las denominaciones van de mayor a menor y todas tienen nombre", () => {
    const values = DENOMINATIONS.map(Number);
    expect([...values].sort((a, b) => b - a)).toEqual(values);
    for (const d of DENOMINATIONS) expect(DENOMINATION_LABEL[d]).toBeTruthy();
  });
  it("suma billetes y monedas sin errores de coma flotante", () => {
    expect(denominationsTotal({ "100": 2, "50": 1, "0.5": 1 }).toFixed(2)).toBe("250.50");
    expect(denominationsTotal({ "0.1": 3 }).toFixed(2)).toBe("0.30");
    expect(denominationsTotal({ "0.2": 3, "0.05": 1 }).toFixed(2)).toBe("0.65");
    expect(denominationsTotal({ "200": 1, "100": 1, "50": 1, "20": 1, "10": 1, "5": 1, "2": 1, "1": 1, "0.5": 1, "0.2": 1, "0.1": 1, "0.05": 1 }).toFixed(2)).toBe("388.85");
  });
  it("sin nada contado suma cero", () => {
    expect(denominationsTotal({}).toFixed(2)).toBe("0.00");
    expect(denominationsTotal({ "10": 0 }).toFixed(2)).toBe("0.00");
  });
});

describe("sobrante y faltante", () => {
  it("contado menos esperado: positivo es sobrante, negativo es faltante", () => {
    expect(differenceKind("0.00")).toBe("CUADRADO");
    expect(differenceKind("5.00")).toBe("SOBRANTE");
    expect(differenceKind("-0.50")).toBe("FALTANTE");
    expect(differenceKind(0)).toBe("CUADRADO");
  });
  const sales = { EFECTIVO: "50", YAPE: "20", PLIN: "0", TARJETA: "0" };
  it("un faltante en Yape no se compensa con un sobrante en efectivo", () => {
    const r = computeClosure(0, sales, { EFECTIVO: "55", YAPE: "15", PLIN: "0", TARJETA: "0" });
    expect(r.difference).toBe("0.00"); // el total cuadra...
    expect(linesWithDifference(r.lines).map((l) => [l.method, l.difference])).toEqual([["EFECTIVO", "5.00"], ["YAPE", "-5.00"]]); // ...pero hay dos diferencias
  });
  it("sin diferencias no marca ninguna línea", () => {
    expect(linesWithDifference(computeClosure(10, sales, { EFECTIVO: "60", YAPE: "20", PLIN: "0", TARJETA: "0" }).lines)).toEqual([]);
  });
  it("el fondo inicial solo cuenta en efectivo y las devoluciones bajan lo esperado", () => {
    const r = computeClosure(100, sales, { EFECTIVO: "130", YAPE: "20", PLIN: "0", TARJETA: "0" }, { EFECTIVO: "20" });
    expect(r.lines[0]).toMatchObject({ expected: "130.00", counted: "130.00", difference: "0.00", refunds: "20.00" });
  });
});
