import { describe, expect, it } from "vitest";
import { DocumentStatus } from "@/generated/prisma/enums";
import { SUNAT_GROUPS, SUNAT_STATUS, countByGroup, parseSunatGroup, statusesOf, sunatStatus } from "@/lib/sunat/status";

describe("estado de los comprobantes ante SUNAT", () => {
  it("todos los estados de la base tienen texto, explicación y grupo", () => {
    for (const status of Object.values(DocumentStatus)) {
      const s = SUNAT_STATUS[status];
      expect(s, status).toBeDefined();
      expect(s!.label.length).toBeGreaterThan(3);
      expect(s!.hint.length).toBeGreaterThan(5);
      expect(SUNAT_GROUPS.map((g) => g.key)).toContain(s!.group);
    }
  });
  it("lo pendiente nunca se presenta como borrador ni como aceptado", () => {
    for (const status of ["PENDIENTE", "ENVIANDO", "ERROR_REINTENTABLE"]) {
      const s = sunatStatus(status);
      expect(s).toMatchObject({ group: "por_confirmar", tone: "amber" });
      expect(`${s.label} ${s.hint}`.toLowerCase()).not.toContain("borrador");
      expect(s.label.startsWith("Aceptado")).toBe(false);
      expect(s.hint).toMatch(/Emitido/);
    }
  });
  it("solo los aceptados van en verde; el rechazado en rojo y fuera de los aceptados", () => {
    const green = Object.keys(SUNAT_STATUS).filter((k) => SUNAT_STATUS[k]!.tone === "green");
    expect(green.sort()).toEqual(["ACEPTADO", "ACEPTADO_CON_OBS"]);
    expect(sunatStatus("RECHAZADO")).toMatchObject({ tone: "red", group: "rechazado" });
  });
  it("cada estado pertenece a un solo grupo y los filtros los cubren todos", () => {
    const all = SUNAT_GROUPS.flatMap((g) => statusesOf(g.key));
    expect(all.sort()).toEqual(Object.values(DocumentStatus).sort());
  });
  it("suma conteos por grupo y valida el filtro de la dirección", () => {
    expect(countByGroup([{ status: "PENDIENTE", count: 2 }, { status: "ERROR_REINTENTABLE", count: 1 }, { status: "ACEPTADO", count: 5 }, { status: "ACEPTADO_CON_OBS", count: 1 }, { status: "RECHAZADO", count: 1 }]))
      .toEqual({ por_confirmar: 3, aceptado: 6, rechazado: 1, anulado: 0 });
    expect(parseSunatGroup("rechazado")).toBe("rechazado");
    expect(parseSunatGroup("otro")).toBeNull();
    expect(parseSunatGroup(undefined)).toBeNull();
  });
});
