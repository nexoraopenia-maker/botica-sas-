"use client";

import { useEffect, useRef } from "react";
import type { PosProduct } from "@/lib/inventory/pos-catalog";
import { isOutOfStock, type Alternatives, type Substitute } from "@/lib/pharmacy/substitutes";

const money = (n: number) => `S/ ${n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dose = (p: PosProduct) => [p.concentration, p.pharmaceuticalForm].filter(Boolean).join(" · ");
const KIND = { GENERIC: "Genérico", BRAND: "Marca" } as const;

/** Genéricos y sustitutos del mismo principio activo, con su tipo y stock, para resolver en el mostrador. */
export function AlternativesPanel({ product, alternatives, inCart, canDispense, onSwap, onAdd, onClose }: {
  product: PosProduct;
  alternatives: Alternatives<PosProduct>;
  /** El medicamento original ya está en la venta: elegir un equivalente lo reemplaza */
  inCart: boolean;
  canDispense: boolean;
  onSwap: (to: PosProduct) => void;
  onAdd: (to: PosProduct) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Se abre desde una tarjeta que puede estar muy abajo en el catálogo
  useEffect(() => { ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [product.id]);
  const { equivalents, sameIngredient } = alternatives;
  const out = isOutOfStock(product);

  const row = ({ product: s, saving }: Substitute<PosProduct>, showDose: boolean, action: React.ReactNode) => (
    <div key={s.id} className="pos-sub">
      <div className="pos-sub-info">
        <strong>{s.name}</strong>
        <span>
          <span className={`app-pill ${s.pharmaceuticalKind === "GENERIC" ? "green" : s.pharmaceuticalKind === "BRAND" ? "blue" : "gray"}`}>{s.pharmaceuticalKind ? KIND[s.pharmaceuticalKind] : "Sin tipo"}</span>
          {showDose && <span className="pos-sub-dose">{dose(s) || "Sin concentración registrada"}</span>}
          {s.laboratory && <span>{s.laboratory}</span>}
          <span className="pos-sub-price">{money(Number(s.salePrice))}</span>
          <span>{s.tracksBatches && !s.isService ? `Stock ${Number(s.available)}` : "Disponible"}</span>
          {saving > 0 && <span className="pos-sub-save">Ahorra {money(saving)} c/u</span>}
          {s.requiresRx && <span className="app-pill red">Receta</span>}
        </span>
      </div>
      {action}
    </div>
  );

  return (
    <div ref={ref} className="pos-subs" role="region" aria-label={`Alternativas a ${product.name}`}>
      <div className="pos-subs-head">
        <div>
          <strong>Alternativas a {product.name}</strong>
          {out && <span className="app-pill red">Agotado</span>}
          <small>Principio activo: {product.dci}{dose(product) ? ` · ${dose(product)}` : ""}</small>
        </div>
        <button type="button" className="pos-link" onClick={onClose} aria-label="Ocultar alternativas">Ocultar</button>
      </div>

      {equivalents.length === 0 && sameIngredient.length === 0 && <p className="pos-sub-empty">No hay otro producto con stock de este principio activo.</p>}

      {equivalents.length > 0 && (
        <>
          <p className="pos-sub-title">Equivalentes: misma concentración y forma</p>
          {equivalents.map((s) => row(s, false, (
            <button type="button" className="app-btn primary" onClick={() => onSwap(s.product)}>{inCart ? "Cambiar" : "Agregar"}</button>
          )))}
        </>
      )}

      {sameIngredient.length > 0 && (
        <>
          <p className="pos-sub-title warn">Mismo principio activo, otra concentración o presentación{canDispense ? ": verifique la dosis" : ": consulte al químico farmacéutico"}</p>
          {sameIngredient.map((s) => row(s, true, canDispense ? <button type="button" className="app-btn" onClick={() => onAdd(s.product)}>Agregar</button> : null))}
        </>
      )}
    </div>
  );
}
