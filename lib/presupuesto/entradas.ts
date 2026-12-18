// Todo lo que se puede elegir al presupuestar, en una sola lista para buscar:
// los artículos propios, la lista básica y los de las tarifas importadas, cada
// uno con su precio de venta sin IVA ya calculado.

import {
  BASE_ARTICLES,
  basePrice,
  CATALOG_FAMILIES,
  ownPrice,
  searchText,
  type CatalogData,
  type CatalogFamily,
  type PriceOrigin,
  type Prices,
  type Searchable,
} from "./catalogo";
import { importedSale, netCost, type ImportedItem, type ImportedTariff, type TariffMeta } from "./importar/tarifa-importada";
import type { BudgetChapter, BudgetUnit } from "./presupuesto";

export type EntryKind = "own" | "base" | "imported";

export interface CatalogEntry extends Searchable {
  /** Clave única en la lista. */
  key: string;
  kind: EntryKind;
  /** Clave del artículo (propio o de la lista básica); en los importados, su referencia. */
  id: string;
  unit: BudgetUnit;
  family: CatalogFamily;
  chapter: BudgetChapter;
  /** Precio de venta sin IVA. */
  price: number;
  origin: PriceOrigin;
  /** Precio de compra, si se sabe. */
  cost: number | null;
  /** Tarifa de la que sale (los propios que salieron de una, y los importados). */
  source: string;
  imported?: { item: ImportedItem; tariff: TariffMeta };
}

/** Artículos propios y de la lista básica, con sus precios. */
export function ownEntries(prices: Readonly<Prices>, catalog: CatalogData): CatalogEntry[] {
  const own: CatalogEntry[] = catalog.items.map((item) => {
    const { price, origin, cost } = ownPrice(item, catalog.marginPercent);
    return {
      key: `own:${item.id}`,
      kind: "own",
      id: item.id,
      description: item.description,
      code: item.code,
      unit: item.unit,
      family: item.family,
      chapter: CATALOG_FAMILIES[item.family].chapter,
      price,
      origin,
      cost,
      source: item.source,
      haystack: searchText(`${item.description} ${item.code} ${item.source} ${CATALOG_FAMILIES[item.family].name}`),
    };
  });
  const base: CatalogEntry[] = BASE_ARTICLES.map((article) => {
    const { price, origin, cost } = basePrice(article.id, prices, catalog);
    return {
      key: `base:${article.id}`,
      kind: "base",
      id: article.id,
      description: article.description,
      code: "",
      unit: article.unit,
      family: article.family,
      chapter: article.chapter,
      price,
      origin,
      cost,
      source: "",
      haystack: searchText(`${article.description} ${CATALOG_FAMILIES[article.family].name}`),
    };
  });
  return [...own, ...base];
}

/** Artículos de las tarifas importadas, con el descuento de cada tarifa y el margen. */
export function importedEntries(tariffs: ReadonlyArray<ImportedTariff>, marginPercent: number): CatalogEntry[] {
  const entries: CatalogEntry[] = [];
  for (const tariff of tariffs) {
    const { items, ...meta } = tariff;
    items.forEach((item, index) => {
      entries.push({
        key: `imp:${tariff.id}:${index}`,
        kind: "imported",
        id: item.code,
        description: item.description,
        code: item.code,
        unit: item.unit,
        family: item.family,
        chapter: CATALOG_FAMILIES[item.family].chapter,
        price: importedSale(item, tariff.discountPercent, marginPercent),
        origin: "cost",
        cost: netCost(item, tariff.discountPercent),
        source: tariff.name,
        haystack: searchText(`${item.description} ${item.code} ${item.group} ${tariff.name}`),
        imported: { item, tariff: meta },
      });
    });
  }
  return entries;
}
