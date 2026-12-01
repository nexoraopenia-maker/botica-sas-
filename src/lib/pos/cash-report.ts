import "server-only";
import { Prisma, withTenant, type TenantDbContext } from "@/lib/db";
import { differenceKind, type ClosureLine, type DifferenceKind } from "./cash-closure-calc";

export interface ClosureRow {
  id: string; closed_at: Date; period_from: Date; branch: string; cashier: string | null; documents: number;
  expected: string; counted: string; difference: string; kind: DifferenceKind; notes: string | null; lines: ClosureLine[];
}
export interface CashReport {
  rows: ClosureRow[];
  closures: number;
  /** Cierres con diferencia en el total o en algún medio */
  unbalanced: number;
  /** Suma de los faltantes y de los sobrantes de los totales de cada cierre (en positivo) */
  shortage: string;
  overage: string;
}

interface Raw {
  id: string; created_at: Date; period_from: Date; branch: string; cashier: string | null; document_count: number;
  expected_total: string; counted_total: string; difference: string; notes: string | null; breakdown: ClosureLine[];
}

const branchSql = (branchIds: readonly string[]) => (branchIds.length ? Prisma.sql`AND c.branch_id = ANY(${[...branchIds]}::uuid[])` : Prisma.empty);

/** Cierres de caja del periodo (fechas de Lima, ambas inclusive), con sus sobrantes y faltantes. */
export async function loadCashClosures(ctx: TenantDbContext, branchIds: readonly string[], from: string, to: string): Promise<CashReport> {
  return withTenant(ctx, async (tx) => {
    const window = Prisma.sql`c.created_at >= (${from}::date)::timestamp AT TIME ZONE 'America/Lima' AND c.created_at < (${to}::date + 1)::timestamp AT TIME ZONE 'America/Lima'`;
    const [rows, [totals]] = await Promise.all([
      tx.$queryRaw<Raw[]>`
        SELECT c.id, c.created_at, c.period_from, b.name AS branch, coalesce(u.full_name, u.email) AS cashier, c.document_count,
               c.expected_total::text, c.counted_total::text, c.difference::text, c.notes, c.breakdown
          FROM cash_closures c JOIN branches b ON b.id = c.branch_id LEFT JOIN users u ON u.id = c.user_id
         WHERE ${window} ${branchSql(branchIds)}
         ORDER BY c.created_at DESC, c.id DESC LIMIT 300`,
      tx.$queryRaw<{ closures: number; unbalanced: number; shortage: string; overage: string }[]>`
        SELECT count(*)::int AS closures,
               count(*) FILTER (WHERE c.difference <> 0 OR EXISTS (SELECT 1 FROM jsonb_array_elements(c.breakdown::jsonb) l WHERE (l->>'difference')::numeric <> 0))::int AS unbalanced,
               coalesce(sum(-c.difference) FILTER (WHERE c.difference < 0), 0)::text AS shortage,
               coalesce(sum(c.difference) FILTER (WHERE c.difference > 0), 0)::text AS overage
          FROM cash_closures c WHERE ${window} ${branchSql(branchIds)}`,
    ]);
    return {
      rows: rows.map((r) => ({
        id: r.id, closed_at: r.created_at, period_from: r.period_from, branch: r.branch, cashier: r.cashier, documents: r.document_count,
        expected: r.expected_total, counted: r.counted_total, difference: r.difference, kind: differenceKind(r.difference), notes: r.notes, lines: r.breakdown,
      })),
      closures: totals?.closures ?? 0, unbalanced: totals?.unbalanced ?? 0, shortage: totals?.shortage ?? "0", overage: totals?.overage ?? "0",
    };
  });
}
