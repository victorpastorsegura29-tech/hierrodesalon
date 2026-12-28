// Costes y margen de un presupuesto. Solo para el instalador: nada de esto
// sale en el PDF, en la hoja de cálculo ni en el mensaje al cliente.
//
// - Coste de cada partida: el que se escribe en el presupuesto o, si no, el
//   precio de compra del catálogo.
// - Mano de obra: horas previstas por lo que cuesta cada hora. Por eso las
//   partidas de mano de obra no piden un coste aparte: lo que se cobra por
//   ellas se compara con las horas.
// - El margen se da sobre lo que se cobra (sin IVA) y también sobre el coste,
//   porque el catálogo usa este último («compra más un tanto por ciento»).
//
// Lo que no tiene coste se dice: un margen calculado con costes que faltan
// sale mejor de lo que es.

import { canonicalPriceId, findArticle, type CatalogData, type Prices } from "./catalogo";
import { deliverableBudget, type Budget, type BudgetCosts, type BudgetLine } from "./presupuesto";
import { roundCents } from "./redondeo";

export interface LineCost {
  line: BudgetLine;
  /** Coste por unidad; null si no se sabe. */
  unitCost: number | null;
  /** De dónde sale. */
  from: "escrito" | "catalogo" | "sin-coste";
  /** Coste de la partida entera; null si no se sabe. */
  cost: number | null;
  /** Lo que queda de la partida; null si no se sabe el coste. */
  profit: number | null;
}

export interface Margin {
  /** Partidas que no son mano de obra, con su coste. */
  lines: LineCost[];
  /** Lo que se cobra por la mano de obra (partidas del capítulo o medidas en horas), sin IVA. */
  labourSale: number;
  /** Coste de las horas previstas; null si faltan las horas o el coste de la hora. */
  labourCost: number | null;
  materialCost: number;
  other: number;
  /** Lo que se cobra en total, sin IVA. */
  sale: number;
  totalCost: number;
  profit: number;
  /** Margen sobre lo que se cobra, en %; null si no se cobra nada. */
  marginOnSale: number | null;
  /** Lo mismo sobre el coste, en %; null si no hay costes. */
  marginOnCost: number | null;
  /** Partidas con importe a las que les falta el coste, y lo que se cobra por ellas. */
  withoutCost: { count: number; sale: number };
  /** Se cobra mano de obra y no se ha dicho lo que cuesta. */
  labourMissing: boolean;
  /** ¿Se ha escrito o se sabe algún coste? */
  hasCosts: boolean;
}

/** ¿Es mano de obra? (Su coste son las horas, no un precio de compra.) */
export const isLabour = (line: Pick<BudgetLine, "chapter" | "unit">): boolean => line.chapter === "labour" || line.unit === "h";

/** Precio de compra de una partida según el catálogo; null si no se sabe. */
export function catalogCost(line: Pick<BudgetLine, "id" | "catalogId" | "unit">, prices: Readonly<Prices>, catalog: CatalogData): number | null {
  if (line.catalogId) {
    const article = findArticle(line.catalogId, prices, catalog);
    // Lo que cuesta un rollo no es lo que cuesta un metro
    return article && article.unit === line.unit ? article.cost : null;
  }
  return catalog.costs[canonicalPriceId(line.id)] ?? null;
}

export function budgetMargin(budget: Budget, costs: BudgetCosts, prices: Readonly<Prices>, catalog: CatalogData): Margin {
  const { lines: all, subtotal: sale } = deliverableBudget(budget);
  const lines = all
    .filter((line) => !isLabour(line))
    .map((line): LineCost => {
      const written = costs.lines[line.id];
      const unitCost = written ?? catalogCost(line, prices, catalog);
      const cost = unitCost === null ? null : roundCents(unitCost * line.quantity);
      return {
        line,
        unitCost,
        from: written !== undefined ? "escrito" : unitCost !== null ? "catalogo" : "sin-coste",
        cost,
        profit: cost === null ? null : roundCents(line.amount - cost),
      };
    });
  const labourSale = roundCents(all.filter(isLabour).reduce((sum, line) => sum + line.amount, 0));
  const labourCost = costs.hours !== null && costs.hourCost !== null ? roundCents(costs.hours * costs.hourCost) : null;
  const materialCost = roundCents(lines.reduce((sum, item) => sum + (item.cost ?? 0), 0));
  const other = costs.other ?? 0;
  const totalCost = roundCents(materialCost + (labourCost ?? 0) + other);
  const profit = roundCents(sale - totalCost);
  const unknown = lines.filter((item) => item.cost === null && item.line.amount > 0);
  return {
    lines,
    labourSale,
    labourCost,
    materialCost,
    other,
    sale,
    totalCost,
    profit,
    marginOnSale: sale > 0 ? (profit / sale) * 100 : null,
    marginOnCost: totalCost > 0 ? (profit / totalCost) * 100 : null,
    withoutCost: { count: unknown.length, sale: roundCents(unknown.reduce((sum, item) => sum + item.line.amount, 0)) },
    labourMissing: labourSale > 0 && labourCost === null,
    hasCosts: lines.some((item) => item.cost !== null) || labourCost !== null || other > 0,
  };
}
