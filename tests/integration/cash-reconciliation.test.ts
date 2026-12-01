/** Conciliación de Yape y Plin, arqueo por denominaciones, turnos y reporte de cierres contra PostgreSQL real con RLS. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

Object.assign(process.env, {
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgresql://x@localhost/x",
  PLATFORM_DATABASE_URL: process.env.TEST_PLATFORM_DATABASE_URL ?? "postgresql://x@localhost/x",
});

const T = randomUUID(), T2 = randomUUID(), B = randomUUID(), B2 = randomUUID(), B3 = randomUUID(), P = randomUUID(), P2 = randomUUID();
const caps = { canOverridePrice: false, canDispenseRx: false, pharmacyEnabled: false };

describe("Conciliación de pagos y cierre de turno (PostgreSQL)", async () => {
  const { platformDb, runtimeDb } = await import("@/lib/db");
  const { createSale } = await import("@/lib/inventory/pos");
  const cash = await import("@/lib/pos/cash-closure");
  const { loadCashClosures } = await import("@/lib/pos/cash-report");
  const db = platformDb();
  const ruc = () => `20${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" }).format(new Date());
  /** Cada prueba usa su propio cajero: el turno de uno no afecta al de otro */
  const cashier = (tenant = T) => ({ tenantId: tenant, userId: randomUUID() });
  type Payment = { method: string; amount: string; reference?: string };
  const sale = (c: { tenantId: string; userId: string }, payments: Payment[], opts: { qty?: number; key?: string; branch?: string; series?: string; product?: string } = {}) => {
    const qty = opts.qty ?? Math.round(payments.reduce((a, p) => a + Number(p.amount), 0) / 10);
    return createSale(c, {
      idempotencyKey: opts.key ?? randomUUID(), branchId: opts.branch ?? (c.tenantId === T2 ? B3 : B), docType: "BOLETA", series: opts.series ?? "B001",
      customer: { docType: "NO_DOC", docNumber: "-", name: "CLIENTES VARIOS" },
      items: [{ productId: opts.product ?? (c.tenantId === T2 ? P2 : P), saleUnit: "UNIT", quantity: qty }], payments, paymentTerms: "Contado",
    } as never, caps);
  };
  const op = () => String(Math.floor(Math.random() * 9e7) + 1e7); // número de operación de 8 dígitos
  const paymentsOf = (documentId: string) => db.documentPayment.findMany({ where: { document_id: documentId } });
  const auditOf = (closureId: string) => db.$queryRawUnsafe<{ action: string; reason: string | null; actor_user_id: string; after: Record<string, any> }[]>(
    `SELECT action, reason, actor_user_id, after FROM audit_logs WHERE entity_type = 'cash_closure' AND entity_id = '${closureId}' ORDER BY id`);

  beforeAll(async () => {
    for (const id of [T, T2]) {
      await db.$executeRawUnsafe(`INSERT INTO tenants (id, slug, ruc, legal_name, business_lines, fiscal_address, ubigeo, department, province, district, contact_email, status)
        VALUES ('${id}', 'rec-${id.slice(0, 8)}', '${ruc()}', 'CAJA TEST', '{RETAIL}', 'Av 1', '150101', 'LIMA', 'LIMA', 'LIMA', 'c@t.pe', 'ACTIVE')`);
    }
    await db.$executeRawUnsafe(`INSERT INTO branches (id, tenant_id, sunat_code, name, address, ubigeo) VALUES ('${B}', '${T}', '0000', 'Principal', 'Av 1', '150101'), ('${B2}', '${T}', '0001', 'Sucursal 2', 'Av 2', '150101'), ('${B3}', '${T2}', '0000', 'Otra', 'Av 3', '150101')`);
    await db.$executeRawUnsafe(`INSERT INTO document_series (tenant_id, branch_id, doc_type, series) VALUES ('${T}', '${B}', 'BOLETA', 'B001'), ('${T}', '${B2}', 'BOLETA', 'B002'), ('${T2}', '${B3}', 'BOLETA', 'B001')`);
    await db.$executeRawUnsafe(`INSERT INTO products (id, tenant_id, sku, name, sale_price) VALUES ('${P}', '${T}', 'P1', 'Producto', 10), ('${P2}', '${T2}', 'P1', 'Producto', 10)`);
    for (const [tenant, branch, product] of [[T, B, P], [T, B2, P], [T2, B3, P2]]) {
      await db.$executeRawUnsafe(`INSERT INTO product_batches (tenant_id, branch_id, product_id, lot_code, expiry_date, stock, unit_cost) VALUES ('${tenant}', '${branch}', '${product}', 'L1', '2099-01-01', 100000, 1)`);
    }
  });
  afterAll(async () => { await runtimeDb().$disconnect(); await db.$disconnect(); });

  // ── Número de operación ────────────────────────────────────────────────────────

  it("Yape y Plin exigen un número de operación válido; el efectivo y la tarjeta no", async () => {
    const c = cashier();
    const docs = await db.document.count({ where: { tenant_id: T } });
    await expect(sale(c, [{ method: "YAPE", amount: "10.00" }])).rejects.toMatchObject({ code: "PAYMENT_REF_REQUIRED", message: expect.stringContaining("Yape") });
    await expect(sale(c, [{ method: "PLIN", amount: "10.00" }])).rejects.toMatchObject({ code: "PAYMENT_REF_REQUIRED", message: expect.stringContaining("Plin") });
    await expect(sale(c, [{ method: "YAPE", amount: "10.00", reference: "12" }])).rejects.toMatchObject({ code: "PAYMENT_REF_REQUIRED" });
    expect(await db.document.count({ where: { tenant_id: T } })).toBe(docs); // ninguna se emitió
    await expect(sale(c, [{ method: "EFECTIVO", amount: "10.00" }])).resolves.toBeTruthy();
    const card = await sale(c, [{ method: "TARJETA", amount: "10.00", reference: " VOUCHER 77 " }]);
    expect((await paymentsOf(card.documentId))[0]!.reference).toBe("VOUCHER 77"); // la tarjeta guarda lo que se escribe, sin exigirlo
  });

  it("guarda el número normalizado y rechaza el mismo número escrito de otra forma", async () => {
    const c = cashier();
    const first = await sale(c, [{ method: "YAPE", amount: "10.00", reference: "12 34-56.78" }]);
    expect((await paymentsOf(first.documentId))[0]!.reference).toBe("12345678");
    for (const again of ["12345678", "1234 5678", "12-34-56-78"]) {
      await expect(sale(c, [{ method: "YAPE", amount: "10.00", reference: again }])).rejects.toMatchObject({
        code: "DUPLICATE_PAYMENT_REF", message: expect.stringContaining(`B001-${first.number}`),
      });
    }
  });

  it("un rechazo por voucher repetido no vende, no mueve stock y no gasta correlativo", async () => {
    const c = cashier();
    const ref = op();
    await sale(c, [{ method: "PLIN", amount: "10.00", reference: ref }]);
    const stock = async () => (await db.productBatch.aggregate({ where: { product_id: P, branch_id: B }, _sum: { stock: true } }))._sum.stock!.toNumber();
    const before = [await stock(), await db.document.count({ where: { tenant_id: T } })];
    await expect(sale(c, [{ method: "PLIN", amount: "10.00", reference: ref }])).rejects.toMatchObject({ code: "DUPLICATE_PAYMENT_REF" });
    expect([await stock(), await db.document.count({ where: { tenant_id: T } })]).toEqual(before);
  });

  it("el mismo número vale en Yape y en Plin (billeteras distintas) y en otro negocio", async () => {
    const ref = op();
    await sale(cashier(), [{ method: "YAPE", amount: "10.00", reference: ref }]);
    await expect(sale(cashier(), [{ method: "PLIN", amount: "10.00", reference: ref }])).resolves.toBeTruthy();
    await expect(sale(cashier(T2), [{ method: "YAPE", amount: "10.00", reference: ref }])).resolves.toBeTruthy();
  });

  it("el mismo número dos veces en una venta se rechaza", async () => {
    const ref = op();
    await expect(sale(cashier(), [{ method: "YAPE", amount: "10.00", reference: ref }, { method: "YAPE", amount: "10.00", reference: ref }], { qty: 2 }))
      .rejects.toMatchObject({ code: "DUPLICATE_PAYMENT_REF", message: expect.stringContaining("dos veces") });
  });

  it("una venta anulada libera su número de operación", async () => {
    const c = cashier();
    const ref = op();
    const first = await sale(c, [{ method: "YAPE", amount: "10.00", reference: ref }]);
    await expect(sale(c, [{ method: "YAPE", amount: "10.00", reference: ref }])).rejects.toMatchObject({ code: "DUPLICATE_PAYMENT_REF" });
    await db.document.update({ where: { id: first.documentId }, data: { status: "ANULADO" } });
    await expect(sale(c, [{ method: "YAPE", amount: "10.00", reference: ref }])).resolves.toBeTruthy();
  });

  it("ventas simultáneas con el mismo voucher: solo una pasa", async () => {
    const ref = op();
    const results = await Promise.allSettled(Array.from({ length: 4 }, () => sale(cashier(), [{ method: "YAPE", amount: "10.00", reference: ref }])));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results.filter((r) => r.status === "rejected")) expect((r as PromiseRejectedResult).reason).toMatchObject({ code: "DUPLICATE_PAYMENT_REF" });
    expect(await db.documentPayment.count({ where: { tenant_id: T, method: "YAPE", reference: ref } })).toBe(1);
  });

  it("repetir la misma venta con su clave devuelve la original, no un error de voucher repetido", async () => {
    const c = cashier();
    const key = randomUUID(), ref = op();
    const a = await sale(c, [{ method: "YAPE", amount: "10.00", reference: ref }], { key });
    const b = await sale(c, [{ method: "YAPE", amount: "10.00", reference: ref }], { key });
    expect(b).toMatchObject({ replayed: true, documentId: a.documentId });
  });

  // ── Arqueo ─────────────────────────────────────────────────────────────────────

  it("el resumen del turno lista las operaciones de Yape y Plin del cajero, con las anteriores al número", async () => {
    const c = cashier(), other = cashier();
    const yape = await sale(c, [{ method: "YAPE", amount: "20.00", reference: "55550001" }]);
    await sale(c, [{ method: "PLIN", amount: "10.00", reference: "55550002" }]);
    await sale(c, [{ method: "EFECTIVO", amount: "30.00" }]);
    await sale(other, [{ method: "YAPE", amount: "10.00", reference: "55550003" }]); // otro cajero
    const cancelled = await sale(c, [{ method: "YAPE", amount: "10.00", reference: "55550004" }]);
    await db.document.update({ where: { id: cancelled.documentId }, data: { status: "ANULADO" } });
    // Venta anterior a exigir el número: sin referencia
    const legacy = randomUUID();
    await db.$executeRawUnsafe(`INSERT INTO documents (id, tenant_id, branch_id, doc_type, series, number, issue_date, issue_time, customer_doc_type, customer_doc_number, customer_name, op_gravadas, igv, total, status, created_by)
      VALUES ('${legacy}', '${T}', '${B}', 'BOLETA', 'B001', ${Math.floor(Math.random() * 1e8) + 1e6}, (now() AT TIME ZONE 'America/Lima')::date, '10:00:00', 'NO_DOC', '-', 'CLIENTES VARIOS', 5, 0, 5, 'ACEPTADO', '${c.userId}')`);
    await db.$executeRawUnsafe(`INSERT INTO document_payments (tenant_id, document_id, method, amount) VALUES ('${T}', '${legacy}', 'YAPE', 5)`);

    const s = await cash.getCashSummary(c, B);
    expect(s.operations.map((o) => [o.method, o.reference, o.amount])).toEqual([["YAPE", "55550001", "20.00"], ["PLIN", "55550002", "10.00"], ["YAPE", null, "5.00"]]);
    expect(s.operations[0]!.document).toBe(`B001-${yape.number}`);
    expect(Number(s.sales.YAPE)).toBe(25);
    expect((await cash.getCashSummary(c, B2)).operations).toEqual([]); // otra sucursal
  });

  it("el conteo por billetes y monedas debe sumar el efectivo contado, y queda en el cierre", async () => {
    const c = cashier();
    await sale(c, [{ method: "EFECTIVO", amount: "250.00" }]);
    const base = { branchId: B, opening: "0.50", counted: { EFECTIVO: "250.50", YAPE: "0", PLIN: "0", TARJETA: "0" } };
    await expect(cash.closeCash(c, { ...base, idempotencyKey: randomUUID(), denominations: { "100": 2, "50": 1 } })).rejects.toMatchObject({
      code: "DENOMINATION_MISMATCH", message: expect.stringContaining("250.00"),
    });
    expect(await db.cashClosure.count({ where: { user_id: c.userId } })).toBe(0);
    const r = await cash.closeCash(c, { ...base, idempotencyKey: randomUUID(), denominations: { "100": 2, "50": 1, "0.5": 1, "20": 0 } });
    expect(r).toMatchObject({ difference: "0.00", kind: "CUADRADO" });
    const stored = await db.cashClosure.findFirstOrThrow({ where: { user_id: c.userId } });
    const cashLine = (stored.breakdown as { method: string; denominations?: Record<string, number> }[]).find((l) => l.method === "EFECTIVO")!;
    expect(cashLine.denominations).toEqual({ "100": 2, "50": 1, "0.5": 1 }); // las cantidades en cero no se guardan
    expect((stored.breakdown as { denominations?: unknown }[]).filter((l) => l.denominations).length).toBe(1);
  });

  it("sin conteo por denominaciones el cierre funciona como antes", async () => {
    const c = cashier();
    await sale(c, [{ method: "EFECTIVO", amount: "40.00" }]);
    const r = await cash.closeCash(c, { idempotencyKey: randomUUID(), branchId: B, opening: 0, counted: { EFECTIVO: "40", YAPE: "0", PLIN: "0", TARJETA: "0" } });
    expect(r.kind).toBe("CUADRADO");
    const line = ((await db.cashClosure.findFirstOrThrow({ where: { user_id: c.userId } })).breakdown as { denominations?: unknown }[])[0]!;
    expect(line.denominations).toBeUndefined();
  });

  it("una diferencia en un medio exige explicación aunque el total cuadre, y deja sobrante y faltante en la auditoría", async () => {
    const c = cashier();
    await sale(c, [{ method: "EFECTIVO", amount: "50.00" }]);
    await sale(c, [{ method: "YAPE", amount: "20.00", reference: op() }]);
    const input = { idempotencyKey: randomUUID(), branchId: B, opening: 0, counted: { EFECTIVO: "55", YAPE: "15", PLIN: "0", TARJETA: "0" } };
    await expect(cash.closeCash(c, input)).rejects.toMatchObject({ code: "NOTES_REQUIRED", message: expect.stringContaining("YAPE -5.00") });
    expect(await db.cashClosure.count({ where: { user_id: c.userId } })).toBe(0);

    const r = await cash.closeCash(c, { ...input, notes: "Un cliente pagó S/ 5 en efectivo en vez de Yape" });
    expect(r).toMatchObject({ difference: "0.00", kind: "CUADRADO" });
    const log = await auditOf(r.closureId);
    expect(log.map((a) => a.action)).toEqual(["cash.close", "cash.difference"]);
    expect(log[1]).toMatchObject({ reason: "Un cliente pagó S/ 5 en efectivo en vez de Yape", actor_user_id: c.userId });
    expect(log[1]!.after).toMatchObject({
      branchId: B, kind: "CUADRADO", difference: "0.00",
      methods: [{ method: "EFECTIVO", kind: "SOBRANTE", difference: "5.00" }, { method: "YAPE", kind: "FALTANTE", difference: "-5.00" }],
    });
  });

  it("un faltante total se audita con la sucursal, el monto y el detalle por medio", async () => {
    const c = cashier();
    await sale(c, [{ method: "EFECTIVO", amount: "100.00" }]);
    const r = await cash.closeCash(c, { idempotencyKey: randomUUID(), branchId: B, opening: 0, notes: "Faltan S/ 12", counted: { EFECTIVO: "88", YAPE: "0", PLIN: "0", TARJETA: "0" } });
    expect(r).toMatchObject({ difference: "-12.00", kind: "FALTANTE" });
    const log = await auditOf(r.closureId);
    expect(log.map((a) => a.action)).toEqual(["cash.close", "cash.difference"]);
    for (const entry of log) expect(entry.after).toMatchObject({ branchId: B, kind: "FALTANTE", difference: "-12.00", expected: "100.00", counted: "88.00" });
    expect(log[0]!.after.byMethod[0]).toEqual({ method: "EFECTIVO", expected: "100.00", counted: "88.00", difference: "-12.00" });
  });

  it("un cierre que cuadra deja un solo registro de auditoría", async () => {
    const c = cashier();
    await sale(c, [{ method: "EFECTIVO", amount: "30.00" }]);
    const r = await cash.closeCash(c, { idempotencyKey: randomUUID(), branchId: B, opening: 0, counted: { EFECTIVO: "30", YAPE: "0", PLIN: "0", TARJETA: "0" } });
    expect((await auditOf(r.closureId)).map((a) => a.action)).toEqual(["cash.close"]);
  });

  it("repetir el cierre con su clave devuelve el mismo resultado y no duplica la auditoría", async () => {
    const c = cashier();
    await sale(c, [{ method: "EFECTIVO", amount: "30.00" }]);
    const input = { idempotencyKey: randomUUID(), branchId: B, opening: 0, notes: "Sobran S/ 2", counted: { EFECTIVO: "32", YAPE: "0", PLIN: "0", TARJETA: "0" } };
    const a = await cash.closeCash(c, input), b = await cash.closeCash(c, input);
    expect(b).toMatchObject({ replayed: true, closureId: a.closureId, kind: "SOBRANTE", difference: "2.00" });
    expect(await auditOf(a.closureId)).toHaveLength(2);
  });

  // ── Turnos ─────────────────────────────────────────────────────────────────────

  it("cada turno empieza donde terminó el anterior: nada se cuenta dos veces ni se pierde", async () => {
    const c = cashier();
    await sale(c, [{ method: "EFECTIVO", amount: "20.00" }]);
    await sale(c, [{ method: "YAPE", amount: "10.00", reference: "66660001" }]);
    const first = await cash.closeCash(c, { idempotencyKey: randomUUID(), branchId: B, opening: 0, counted: { EFECTIVO: "20", YAPE: "10", PLIN: "0", TARJETA: "0" } });
    expect(first.kind).toBe("CUADRADO");

    const between = await cash.getCashSummary(c, B);
    expect([between.documents, Number(between.sales.EFECTIVO), between.operations.length]).toEqual([0, 0, 0]);

    await sale(c, [{ method: "EFECTIVO", amount: "70.00" }]);
    await sale(c, [{ method: "PLIN", amount: "10.00", reference: "66660002" }]);
    const second = await cash.getCashSummary(c, B);
    expect([second.documents, Number(second.sales.EFECTIVO), Number(second.sales.YAPE), Number(second.sales.PLIN)]).toEqual([2, 70, 0, 10]);
    expect(second.operations.map((o) => o.reference)).toEqual(["66660002"]);

    await cash.closeCash(c, { idempotencyKey: randomUUID(), branchId: B, opening: 0, counted: { EFECTIVO: "70", YAPE: "0", PLIN: "10", TARJETA: "0" } });
    const [a, b] = await db.cashClosure.findMany({ where: { user_id: c.userId }, orderBy: { period_to: "asc" } });
    expect(b!.period_from.getTime()).toBe(a!.period_to.getTime()); // sin huecos ni solapes
    expect([a!.document_count, b!.document_count]).toEqual([2, 2]);
  });

  it("el turno de un cajero no depende del de otro, ni el de una sucursal del de otra", async () => {
    const a = cashier(), b = cashier();
    await sale(a, [{ method: "EFECTIVO", amount: "10.00" }]);
    await sale(b, [{ method: "EFECTIVO", amount: "90.00" }]);
    await sale(a, [{ method: "EFECTIVO", amount: "30.00" }], { branch: B2, series: "B002" });
    expect(Number((await cash.getCashSummary(a, B)).sales.EFECTIVO)).toBe(10);
    expect(Number((await cash.getCashSummary(a, B2)).sales.EFECTIVO)).toBe(30);
    await cash.closeCash(a, { idempotencyKey: randomUUID(), branchId: B, opening: 0, counted: { EFECTIVO: "10", YAPE: "0", PLIN: "0", TARJETA: "0" } });
    expect(Number((await cash.getCashSummary(a, B2)).sales.EFECTIVO)).toBe(30); // cerrar una sucursal no cierra la otra
    expect(Number((await cash.getCashSummary(b, B)).sales.EFECTIVO)).toBe(90);
  });

  it("rechaza conteos inválidos: negativos, de más y denominaciones inexistentes", async () => {
    const c = cashier();
    const base = { idempotencyKey: randomUUID(), branchId: B, opening: 0, counted: { EFECTIVO: "0", YAPE: "0", PLIN: "0", TARJETA: "0" } };
    await expect(cash.closeCash(c, { ...base, counted: { ...base.counted, EFECTIVO: "-5" } })).rejects.toThrow();
    await expect(cash.closeCash(c, { ...base, denominations: { "100": -1 } as never })).rejects.toThrow();
    await expect(cash.closeCash(c, { ...base, denominations: { "100": 1.5 } as never })).rejects.toThrow();
    await expect(cash.closeCash(c, { ...base, denominations: { "3": 1 } as never })).rejects.toThrow();
    expect(await db.cashClosure.count({ where: { user_id: c.userId } })).toBe(0);
  });

  // ── Reporte del dueño ──────────────────────────────────────────────────────────

  it("el reporte de cierres suma sobrantes y faltantes, cuenta las diferencias por medio y respeta sucursal y negocio", async () => {
    const empty = { tenantId: randomUUID(), userId: randomUUID() };
    expect(await loadCashClosures(empty, [], today, today)).toMatchObject({ rows: [], closures: 0, unbalanced: 0, shortage: "0", overage: "0" });

    const c = cashier(T2); // negocio propio: totales exactos
    const close = async (cashSold: string, counted: string, notes?: string, yapeSold?: string, yapeCounted = "0") => {
      const u = { tenantId: T2, userId: randomUUID() };
      await sale(u, [{ method: "EFECTIVO", amount: cashSold }]);
      if (yapeSold) await sale(u, [{ method: "YAPE", amount: yapeSold, reference: op() }]);
      return cash.closeCash(u, { idempotencyKey: randomUUID(), branchId: B3, opening: 0, notes, counted: { EFECTIVO: counted, YAPE: yapeCounted, PLIN: "0", TARJETA: "0" } });
    };
    void c;
    await close("100.00", "100"); // cuadrado
    await close("100.00", "90", "Faltan S/ 10"); // faltante 10
    await close("50.00", "55", "Sobran S/ 5"); // sobrante 5
    await close("50.00", "55", "Sobra en efectivo, falta en Yape", "20.00", "15"); // total cuadra: +5 efectivo, -5 Yape

    const r = await loadCashClosures({ tenantId: T2, userId: randomUUID() }, [], today, today);
    expect(r.closures).toBe(4);
    expect(r.unbalanced).toBe(3);
    expect(Number(r.shortage)).toBe(10);
    expect(Number(r.overage)).toBe(5);
    expect(r.rows.map((x) => x.kind).sort()).toEqual(["CUADRADO", "CUADRADO", "FALTANTE", "SOBRANTE"]);
    const mixed = r.rows.find((x) => x.notes?.includes("falta en Yape"))!;
    expect(mixed.kind).toBe("CUADRADO"); // el total cuadra, pero el reporte lo cuenta como con diferencia
    expect(mixed.lines.filter((l) => Number(l.difference) !== 0).map((l) => l.method)).toEqual(["EFECTIVO", "YAPE"]);
    expect(r.rows[0]).toMatchObject({ branch: "Otra", documents: expect.any(Number), cashier: null });

    expect((await loadCashClosures({ tenantId: T2, userId: randomUUID() }, [B3], today, today)).closures).toBe(4);
    expect((await loadCashClosures({ tenantId: T2, userId: randomUUID() }, [B], today, today)).closures).toBe(0); // sucursal que no es suya
    expect((await loadCashClosures({ tenantId: T, userId: randomUUID() }, [], today, today)).rows.every((x) => x.branch !== "Otra")).toBe(true); // otro negocio no ve estos cierres
    expect((await loadCashClosures({ tenantId: T2, userId: randomUUID() }, [], "2020-01-01", "2020-01-31")).closures).toBe(0);
  });
});
