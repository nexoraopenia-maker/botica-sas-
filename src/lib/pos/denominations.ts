/** Billetes y monedas de curso legal que se cuentan en caja (soles). Sin dependencias: también lo usa la caja en el navegador. */

/** La clave es el valor en soles, de mayor a menor. */
export const DENOMINATIONS = ["200", "100", "50", "20", "10", "5", "2", "1", "0.5", "0.2", "0.1", "0.05"] as const;
export type Denomination = (typeof DENOMINATIONS)[number];

export const DENOMINATION_LABEL: Record<Denomination, string> = {
  "200": "Billete S/ 200", "100": "Billete S/ 100", "50": "Billete S/ 50", "20": "Billete S/ 20", "10": "Billete S/ 10",
  "5": "Moneda S/ 5", "2": "Moneda S/ 2", "1": "Moneda S/ 1", "0.5": "Moneda S/ 0.50", "0.2": "Moneda S/ 0.20", "0.1": "Moneda S/ 0.10", "0.05": "Moneda S/ 0.05",
};
