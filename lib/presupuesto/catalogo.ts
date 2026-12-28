// Catálogo de material del instalador: una lista básica que trae la
// herramienta (cable por sección, tubo, mecanismos, protecciones, cajas y
// mano de obra) más los artículos propios, escritos a mano o sacados de una
// tarifa importada. Cada artículo tiene un precio de venta sin IVA, que el
// instalador pone tal cual o que sale de su precio de compra más su margen.
//
// Los artículos de la lista básica que también salen al medir un plano usan
// la misma clave que la partida del presupuesto (cable:2.5, breaker:16...):
// así el precio que se pone aquí es el que llevan los presupuestos que salen
// del plano. Los precios de partida NO salen de ningún catálogo comercial: son
// orientativos (ver presupuesto.ts) y cada instalador pone los suyos.

import { parseTrader, type TraderDetails } from "./desistimiento";
import type { BudgetChapter, BudgetUnit } from "./presupuesto";
import { defaultPrice, MAX_CONDITIONS } from "./presupuesto";
import { roundCents } from "./redondeo";

export type Prices = Record<string, number>;

// ---------------------------------------------------------------------------
// Familias
// ---------------------------------------------------------------------------

export type CatalogFamily = "cable" | "conduit" | "mechanism" | "board" | "lighting" | "telecom" | "labour" | "other";

interface FamilyInfo {
  name: string;
  /** Capítulo del presupuesto en el que entra un artículo de esta familia. */
  chapter: BudgetChapter;
}

export const CATALOG_FAMILIES: Record<CatalogFamily, FamilyInfo> = {
  cable: { name: "Conductores", chapter: "wiring" },
  conduit: { name: "Tubos y canales", chapter: "wiring" },
  mechanism: { name: "Mecanismos y cajas", chapter: "mechanisms" },
  board: { name: "Cuadro y protecciones", chapter: "board" },
  lighting: { name: "Iluminación", chapter: "other" },
  telecom: { name: "Telecomunicaciones", chapter: "other" },
  labour: { name: "Mano de obra", chapter: "labour" },
  other: { name: "Otros", chapter: "other" },
};

export const CATALOG_FAMILY_ORDER: CatalogFamily[] = ["cable", "conduit", "mechanism", "board", "lighting", "telecom", "labour", "other"];

export const isCatalogFamily = (value: unknown): value is CatalogFamily => typeof value === "string" && Object.hasOwn(CATALOG_FAMILIES, value);

// ---------------------------------------------------------------------------
// Artículos
// ---------------------------------------------------------------------------

/** Artículo de la lista básica: su texto no se cambia y no se borra; solo se le pone precio. */
export interface BaseArticle {
  id: string;
  family: CatalogFamily;
  description: string;
  unit: BudgetUnit;
  /** Capítulo del presupuesto (el de la partida del plano, si la hay). */
  chapter: BudgetChapter;
}

/** Artículo propio del instalador. */
export interface OwnArticle {
  id: string;
  family: CatalogFamily;
  description: string;
  unit: BudgetUnit;
  /** Referencia del fabricante o del almacén. */
  code: string;
  /** Precio de compra sin IVA, ya con el descuento; null si no se sabe. */
  cost: number | null;
  /** Precio de venta sin IVA puesto a mano; null si sale de la compra y el margen. */
  price: number | null;
  /** Nombre de la tarifa importada de la que salió; vacío si se escribió a mano. */
  source: string;
  /** Fecha ISO del último cambio. */
  updatedAt: string;
}

/** Lo que el instalador guarda de su catálogo (sin la lista básica, que va en el código). */
export interface CatalogData {
  /** Margen sobre el precio de compra, en %. */
  marginPercent: number;
  /** Precio de compra de los artículos de la lista básica, por clave. */
  costs: Prices;
  items: OwnArticle[];
  /** Artículos propios borrados (clave → fecha), para que otro dispositivo no los vuelva a traer. */
  removed: Record<string, string>;
  /**
   * Material elegido para las partidas que salen del plano (clave de la
   * partida → artículo propio): con él salen la descripción y el precio en los
   * presupuestos siguientes.
   */
  links: Record<string, string>;
  /** Condiciones con las que empieza cada presupuesto nuevo; null si nunca se han guardado. */
  conditions: string | null;
  /** Lo que le cuesta al instalador cada hora de trabajo, para las cuentas del margen; null si no lo ha escrito. */
  hourCost: number | null;
  /**
   * Datos de la empresa para la hoja de desistimiento, si no están en la cuenta ni
   * en la memoria técnica; null si no se han escrito.
   */
  trader: TraderDetails | null;
}

export const DEFAULT_MARGIN_PERCENT = 0;
export const MAX_OWN_ARTICLES = 300;
const MAX_COSTS = 500;
const MAX_REMOVED = 1000;
/** Lo que se recuerda un borrado. */
const REMOVED_KEEP_DAYS = 180;

export const EMPTY_CATALOG: CatalogData = { marginPercent: DEFAULT_MARGIN_PERCENT, costs: {}, items: [], removed: {}, links: {}, conditions: null, hourCost: null, trader: null };
const MAX_LINKS = 200;

export function emptyCatalog(): CatalogData {
  return structuredClone(EMPTY_CATALOG);
}

const mm2 = (value: number) => `${String(value).replace(".", ",")} mm²`;

/** Secciones (mm²), diámetros (mm) e intensidades (A) que trae la lista básica: las mismas que tienen precio de partida. */
const CABLE_SECTIONS = [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50];
const CONDUIT_DIAMETERS = [16, 20, 25, 32, 40, 50, 63];
const BREAKER_RATINGS = [6, 10, 16, 20, 25, 32, 40, 50, 63];
const MAIN_RATINGS = [25, 32, 40, 50, 63];
const BOARD_MODULES = [12, 24, 36, 48, 72];

function buildBaseArticles(): BaseArticle[] {
  const list: BaseArticle[] = [];
  const add = (id: string, family: CatalogFamily, description: string, unit: BudgetUnit, chapter: BudgetChapter = CATALOG_FAMILIES[family].chapter) =>
    list.push({ id, family, description, unit, chapter });

  for (const section of CABLE_SECTIONS) add(`cable:${section}`, "cable", `Conductor H07V-K de ${mm2(section)}`, "m");
  for (const section of CABLE_SECTIONS) add(`di-cable:${section}`, "cable", `Conductor ES07Z1-K (AS) de ${mm2(section)}`, "m");
  add("base-bare-copper-35", "cable", "Conductor de cobre desnudo de 35 mm² (tierra)", "m");
  add("base-hose-3g2.5", "cable", "Manguera RV-K 0,6/1 kV 3G2,5 mm²", "m");

  for (const diameter of CONDUIT_DIAMETERS) add(`conduit:${diameter}`, "conduit", `Tubo corrugado de ${diameter} mm`, "m");
  for (const diameter of [20, 25, 32]) add(`base-rigid-conduit:${diameter}`, "conduit", `Tubo rígido de PVC de ${diameter} mm`, "m");

  add("mech-light", "mechanism", "Punto de luz (caja, borne y portalámparas)", "ud");
  add("mech-switch", "mechanism", "Interruptor o conmutador", "ud");
  add("base-cross-switch", "mechanism", "Conmutador de cruce", "ud");
  add("base-push-button", "mechanism", "Pulsador (timbre o luz)", "ud");
  add("mech-socket", "mechanism", "Base de enchufe 16 A 2P+T", "ud");
  add("base-usb-socket", "mechanism", "Base de enchufe 16 A 2P+T con cargador USB", "ud");
  add("mech-cooker", "mechanism", "Base de enchufe 25 A 2P+T (cocina y horno)", "ud");
  add("mech-hvac", "mechanism", "Caja de conexión de calefacción o aire acondicionado", "ud");
  add("mech-automation", "mechanism", "Punto de domótica o seguridad", "ud");
  add("box-mechanism", "mechanism", "Caja de mecanismo empotrada", "ud");
  add("box-junction", "mechanism", "Caja de registro", "ud");

  for (const rating of MAIN_RATINGS) add(`main:${rating}`, "board", `Interruptor general automático (IGA) de ${rating} A`, "ud");
  add("rcd", "board", "Interruptor diferencial 2P 40 A 30 mA", "ud");
  add("rcd:63", "board", "Interruptor diferencial 2P 63 A 30 mA", "ud");
  add("base-rcd-si", "board", "Interruptor diferencial 2P 40 A 30 mA superinmunizado", "ud");
  add("base-rcd-4p", "board", "Interruptor diferencial 4P 40 A 30 mA", "ud");
  for (const rating of BREAKER_RATINGS) add(`breaker:${rating}`, "board", `Interruptor automático 1P+N de ${rating} A`, "ud");
  add("base-surge", "board", "Protector contra sobretensiones transitorias y permanentes", "ud");
  for (const modules of BOARD_MODULES) add(`board-box:${modules}`, "board", `Caja de cuadro de empotrar de ${modules} módulos`, "ud");
  add("base-earth-rod", "board", "Pica de tierra de acero cobreado de 2 m", "ud");

  add("base-downlight", "lighting", "Downlight LED empotrable", "ud");
  add("base-led-batten", "lighting", "Pantalla LED estanca", "ud");

  add("mech-telecom", "telecom", "Toma de telecomunicaciones (TV, teléfono o datos)", "ud", "mechanisms");
  add("base-rj45", "telecom", "Toma de datos RJ45 categoría 6", "ud", "mechanisms");
  add("base-tv-socket", "telecom", "Toma de TV-R/SAT", "ud", "mechanisms");
  add("base-coax", "telecom", "Cable coaxial de TV", "m", "wiring");
  add("base-utp", "telecom", "Cable de datos U/UTP categoría 6", "m", "wiring");

  add("labour-point", "labour", "Montaje y conexión de mecanismos y puntos de luz", "ud");
  add("labour-conduit", "labour", "Tendido de tubo y cableado de los circuitos", "m");
  add("labour-board", "labour", "Montaje del cuadro", "ud");
  add("labour-board-circuit", "labour", "Conexión de cada circuito en el cuadro", "ud");
  add("labour-link", "labour", "Tendido de la derivación individual", "m");
  add("base-hour-officer", "labour", "Hora de oficial electricista", "h");
  add("base-hour-helper", "labour", "Hora de ayudante", "h");

  add("paperwork", "other", "Memoria técnica, certificado y tramitación", "ud");
  add("base-travel", "other", "Desplazamiento", "ud");
  return list;
}

export const BASE_ARTICLES: ReadonlyArray<BaseArticle> = buildBaseArticles();
const BASE_BY_ID = new Map(BASE_ARTICLES.map((article) => [article.id, article]));

export function baseArticle(id: string): BaseArticle | undefined {
  return BASE_BY_ID.get(id);
}

/**
 * Clave del catálogo que da precio a una partida del plano. El conductor de
 * protección y el hilo de mando de la derivación son el mismo cable que la
 * fase (ES07Z1-K de esa sección), y su tubo, el mismo tubo de los circuitos.
 */
export function canonicalPriceId(lineId: string): string {
  const at = lineId.lastIndexOf(":");
  if (at < 0) return lineId;
  const kind = lineId.slice(0, at);
  const size = lineId.slice(at + 1);
  if (kind === "di-protection" || kind === "di-control") return `di-cable:${size}`;
  if (kind === "di-conduit") return `conduit:${size}`;
  return lineId;
}

/** En qué se mide una partida del plano: cable, tubo y tendidos, en metros; lo demás, por unidades. */
export function planLineUnit(lineId: string): BudgetUnit {
  const base = BASE_BY_ID.get(canonicalPriceId(lineId));
  if (base) return base.unit;
  // Secciones y diámetros que no trae la lista básica
  return /^(cable|conduit|di-[a-z]+):/.test(lineId) ? "m" : "ud";
}

/** Nombre de una partida del plano fuera del presupuesto (en «Tu catálogo», junto al material elegido para ella). */
export function planLineName(lineId: string): string {
  const at = lineId.lastIndexOf(":");
  const kind = at < 0 ? lineId : lineId.slice(0, at);
  const size = Number(lineId.slice(at + 1));
  if (kind === "di-protection" && Number.isFinite(size)) return `Conductor de protección de la derivación individual de ${mm2(size)}`;
  if (kind === "di-control" && Number.isFinite(size)) return `Hilo de mando de la derivación individual de ${mm2(size)}`;
  if (kind === "di-conduit" && Number.isFinite(size)) return `Tubo de ${size} mm de la derivación individual`;
  if (kind === "di-cable" && Number.isFinite(size)) return `Conductor ES07Z1-K (AS) de la derivación individual de ${mm2(size)}`;
  return BASE_BY_ID.get(lineId)?.description ?? lineId;
}

/** Partidas del plano que toman el precio de otra clave (ver `canonicalPriceId`). */
const ALIAS_IDS: string[] = [
  ...CABLE_SECTIONS.flatMap((section) => [`di-protection:${section}`, `di-control:${section}`]),
  ...CONDUIT_DIAMETERS.map((diameter) => `di-conduit:${diameter}`),
];

// ---------------------------------------------------------------------------
// Precios
// ---------------------------------------------------------------------------

/** Precio de venta que sale de una compra con el margen, redondeado a céntimos (como sale en el PDF). */
export function saleFromCost(cost: number, marginPercent: number): number {
  return roundCents(cost * (1 + marginPercent / 100));
}

export type PriceOrigin =
  /** Precio de venta puesto por el instalador. */
  | "own"
  /** Sale de su precio de compra y su margen. */
  | "cost"
  /** Precio de partida de la herramienta, orientativo. */
  | "default"
  /** Sin precio todavía. */
  | "none";

export interface ArticlePrice {
  /** Precio de venta sin IVA. */
  price: number;
  origin: PriceOrigin;
  /** Precio de compra, si se sabe. */
  cost: number | null;
}

/** Precio de un artículo de la lista básica con los precios del instalador. */
export function basePrice(id: string, prices: Readonly<Prices>, catalog: CatalogData): ArticlePrice {
  const cost = catalog.costs[id] ?? null;
  const own = prices[id];
  if (own !== undefined) return { price: own, origin: "own", cost };
  if (cost !== null) return { price: saleFromCost(cost, catalog.marginPercent), origin: "cost", cost };
  const fallback = defaultPrice(id);
  return fallback > 0 ? { price: fallback, origin: "default", cost: null } : { price: 0, origin: "none", cost: null };
}

/** Precio de un artículo propio. */
export function ownPrice(article: Pick<OwnArticle, "cost" | "price">, marginPercent: number): ArticlePrice {
  if (article.price !== null) return { price: article.price, origin: "own", cost: article.cost };
  if (article.cost !== null) return { price: saleFromCost(article.cost, marginPercent), origin: "cost", cost: article.cost };
  return { price: 0, origin: "none", cost: null };
}

/**
 * Precios de venta con los que empieza cada presupuesto nuevo: los puestos a
 * mano y los que salen de la compra y el margen, también para las partidas
 * del plano que comparten precio (protección, hilo de mando y tubo de la
 * derivación). Lo que no está aquí usa el precio de partida.
 */
export function catalogPrices(prices: Readonly<Prices>, catalog: CatalogData): Prices {
  const result: Prices = { ...prices };
  for (const [id, cost] of Object.entries(catalog.costs)) {
    if (result[id] === undefined) result[id] = saleFromCost(cost, catalog.marginPercent);
  }
  for (const alias of ALIAS_IDS) {
    const canonical = canonicalPriceId(alias);
    if (result[alias] === undefined && result[canonical] !== undefined) result[alias] = result[canonical];
  }
  return result;
}

/** Material de una partida del plano en un presupuesto: el artículo elegido y su texto. */
export interface LineMaterial {
  catalogId: string;
  description: string;
  code?: string;
}

/** Un artículo del catálogo (propio o de la lista básica) con su texto y su precio de venta. */
export interface CatalogArticle extends LineMaterial {
  price: number;
  origin: PriceOrigin;
  /** Precio de compra, si se sabe. */
  cost: number | null;
  unit: BudgetUnit;
}

/** Artículo del catálogo por su clave (propio o de la lista básica), si existe. */
export function findArticle(id: string, prices: Readonly<Prices>, catalog: CatalogData): CatalogArticle | undefined {
  const own = catalog.items.find((item) => item.id === id);
  if (own) {
    const { price, origin, cost } = ownPrice(own, catalog.marginPercent);
    return { catalogId: own.id, description: own.description, ...(own.code ? { code: own.code } : {}), price, origin, cost, unit: own.unit };
  }
  const base = BASE_BY_ID.get(id);
  if (!base) return undefined;
  const { price, origin, cost } = basePrice(id, prices, catalog);
  return { catalogId: id, description: base.description, price, origin, cost, unit: base.unit };
}

/** Material elegido para una partida del plano, si sigue en el catálogo. */
export function linkedArticle(lineId: string, prices: Readonly<Prices>, catalog: CatalogData): CatalogArticle | undefined {
  const articleId = catalog.links[lineId];
  return articleId ? findArticle(articleId, prices, catalog) : undefined;
}

export function lineMaterial(article: LineMaterial): LineMaterial {
  return article.code ? { catalogId: article.catalogId, description: article.description, code: article.code } : { catalogId: article.catalogId, description: article.description };
}

/**
 * Con qué empieza un presupuesto nuevo: los precios del catálogo, las
 * condiciones guardadas y, si sale de un plano, el material que el instalador
 * ya eligió para sus partidas, con su precio.
 */
export function catalogStart(prices: Readonly<Prices>, catalog: CatalogData): { prices: Prices; materials: Record<string, LineMaterial>; conditions: string } {
  const start = catalogPrices(prices, catalog);
  const materials: Record<string, LineMaterial> = {};
  for (const lineId of Object.keys(catalog.links)) {
    const article = linkedArticle(lineId, prices, catalog);
    if (!article) continue;
    materials[lineId] = lineMaterial(article);
    // El precio de un rollo no vale para una partida en metros
    if (article.origin !== "none" && article.unit === planLineUnit(lineId)) start[lineId] = article.price;
  }
  return { prices: start, materials, conditions: catalog.conditions ?? "" };
}

/** ¿El precio de esta partida del plano sale de una compra (y no hay que fijarlo al cambiarlo en un presupuesto)? */
export function isCostPriced(lineId: string, prices: Readonly<Prices>, catalog: CatalogData): boolean {
  const id = canonicalPriceId(lineId);
  return prices[id] === undefined && catalog.costs[id] !== undefined;
}

// ---------------------------------------------------------------------------
// Validación de lo guardado o de lo que llega de la cuenta
// ---------------------------------------------------------------------------

const cut = (value: string, max: number) => (value.length > max ? value.slice(0, max) : value);
const money = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 && value < 1e7 ? value : null);
const UNITS: BudgetUnit[] = ["ud", "m", "h", "m2", "kg"];

export function parseOwnArticle(value: unknown): OwnArticle | null {
  if (value === null || typeof value !== "object") return null;
  const item = value as Partial<Record<keyof OwnArticle, unknown>>;
  if (typeof item.id !== "string" || !/^own-[A-Za-z0-9_-]{1,40}$/.test(item.id)) return null;
  if (typeof item.description !== "string" || item.description.trim() === "") return null;
  const updatedAt = typeof item.updatedAt === "string" && Number.isFinite(Date.parse(item.updatedAt)) ? new Date(item.updatedAt).toISOString() : null;
  if (updatedAt === null) return null;
  return {
    id: item.id,
    family: isCatalogFamily(item.family) ? item.family : "other",
    description: cut(item.description.trim(), 160),
    unit: UNITS.includes(item.unit as BudgetUnit) ? (item.unit as BudgetUnit) : "ud",
    code: typeof item.code === "string" ? cut(item.code.trim(), 40) : "",
    cost: money(item.cost),
    price: money(item.price),
    source: typeof item.source === "string" ? cut(item.source.trim(), 60) : "",
    updatedAt,
  };
}

function parseMoneyRecord(value: unknown, max: number): Prices {
  const result: Prices = {};
  if (value === null || typeof value !== "object" || Array.isArray(value)) return result;
  let count = 0;
  for (const [id, amount] of Object.entries(value)) {
    if (count >= max) break;
    const parsed = money(amount);
    if (id.length === 0 || id.length > 80 || parsed === null) continue;
    result[id] = parsed;
    count += 1;
  }
  return result;
}

/** Lee un catálogo de cualquier sitio: se queda solo con lo que vale. */
export function parseCatalog(value: unknown, now = Date.now()): CatalogData {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return emptyCatalog();
  const data = value as Partial<Record<keyof CatalogData, unknown>>;
  const margin = typeof data.marginPercent === "number" && Number.isFinite(data.marginPercent) && data.marginPercent >= 0 && data.marginPercent <= 1000 ? data.marginPercent : DEFAULT_MARGIN_PERCENT;
  const removed: Record<string, string> = {};
  if (data.removed !== null && typeof data.removed === "object" && !Array.isArray(data.removed)) {
    const oldest = now - REMOVED_KEEP_DAYS * 86_400_000;
    const entries = Object.entries(data.removed as Record<string, unknown>)
      .filter((entry): entry is [string, string] => typeof entry[1] === "string" && Number.isFinite(Date.parse(entry[1])) && Date.parse(entry[1]) >= oldest && entry[0].length <= 80)
      .sort((a, b) => Date.parse(b[1]) - Date.parse(a[1]))
      .slice(0, MAX_REMOVED);
    for (const [id, at] of entries) removed[id] = new Date(at).toISOString();
  }
  const seen = new Set<string>();
  const items: OwnArticle[] = [];
  if (Array.isArray(data.items)) {
    for (const raw of data.items) {
      const item = parseOwnArticle(raw);
      if (!item || seen.has(item.id) || (removed[item.id] !== undefined && removed[item.id] >= item.updatedAt)) continue;
      seen.add(item.id);
      items.push(item);
      if (items.length >= MAX_OWN_ARTICLES) break;
    }
  }
  const links: Record<string, string> = {};
  if (data.links !== null && typeof data.links === "object" && !Array.isArray(data.links)) {
    for (const [lineId, articleId] of Object.entries(data.links as Record<string, unknown>)) {
      if (Object.keys(links).length >= MAX_LINKS) break;
      if (lineId.length > 0 && lineId.length <= 80 && typeof articleId === "string" && (seen.has(articleId) || BASE_BY_ID.has(articleId))) links[lineId] = articleId;
    }
  }
  return {
    marginPercent: margin,
    costs: parseMoneyRecord(data.costs, MAX_COSTS),
    items,
    removed,
    links,
    conditions: typeof data.conditions === "string" ? data.conditions.slice(0, MAX_CONDITIONS) : null,
    hourCost: money(data.hourCost),
    trader: parseTrader(data.trader),
  };
}

/** ¿El catálogo tiene algo del instalador? */
export function hasCatalogContent(catalog: CatalogData): boolean {
  return (
    catalog.marginPercent !== DEFAULT_MARGIN_PERCENT ||
    Object.keys(catalog.costs).length > 0 ||
    catalog.items.length > 0 ||
    Object.keys(catalog.removed).length > 0 ||
    Object.keys(catalog.links).length > 0 ||
    catalog.conditions !== null ||
    catalog.hourCost !== null ||
    catalog.trader !== null
  );
}

/**
 * Junta dos catálogos cambiados por separado: el margen, los precios de
 * compra, las condiciones, el coste por hora y los datos de la empresa de la
 * más nueva; de los artículos propios, la versión más reciente de cada uno, sin los que se hayan
 * borrado después.
 */
export function mergeCatalogs(older: CatalogData, newer: CatalogData): CatalogData {
  const removed: Record<string, string> = { ...older.removed };
  for (const [id, at] of Object.entries(newer.removed)) if (removed[id] === undefined || at > removed[id]) removed[id] = at;
  const byId = new Map<string, OwnArticle>();
  for (const item of [...older.items, ...newer.items]) {
    const current = byId.get(item.id);
    if (!current || item.updatedAt >= current.updatedAt) byId.set(item.id, item);
  }
  // Primero los de la más nueva, en su orden; después los que solo tenía la otra
  const order = [...newer.items, ...older.items].map((item) => item.id);
  const items = [...new Set(order)].map((id) => byId.get(id)!).filter((item) => removed[item.id] === undefined || removed[item.id] < item.updatedAt);
  return parseCatalog({ marginPercent: newer.marginPercent, costs: { ...older.costs, ...newer.costs }, items, removed, links: { ...older.links, ...newer.links }, conditions: newer.conditions ?? older.conditions, hourCost: newer.hourCost ?? older.hourCost, trader: newer.trader ?? older.trader });
}

/** Texto estable de un catálogo, para saber si dos son iguales. */
export function catalogKey(catalog: CatalogData): string {
  const sorted = (record: Record<string, unknown>) => Object.keys(record).sort().map((key) => [key, record[key]]);
  return JSON.stringify([catalog.marginPercent, sorted(catalog.costs), [...catalog.items].sort((a, b) => (a.id < b.id ? -1 : 1)), sorted(catalog.removed), sorted(catalog.links), catalog.conditions, catalog.hourCost, catalog.trader]);
}

export function newOwnArticleId(): string {
  return `own-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

// ---------------------------------------------------------------------------
// Búsqueda
// ---------------------------------------------------------------------------

/**
 * Texto para buscar: sin tildes, en minúsculas, con «2,5» igual que «2.5»,
 * «mm2» igual que «mm²» y «30mA» igual que «30 mA».
 */
export function searchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/²/g, "2")
    .replace(/(\d),(\d)/g, "$1.$2")
    .replace(/(\d)([a-zñ])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
}

/** Algo que se puede buscar: descripción, referencia y el resto de textos que ayudan a encontrarlo. */
export interface Searchable {
  /** Texto ya preparado con `searchText`. */
  haystack: string;
  description: string;
  code: string;
}

/**
 * Busca por palabras: tienen que estar todas, en cualquier orden. Sale antes
 * lo que coincide con la referencia exacta y lo que empieza por la primera
 * palabra; a igualdad, la descripción más corta.
 */
export function searchArticles<T extends Searchable>(items: ReadonlyArray<T>, query: string, limit = 40): T[] {
  const words = searchText(query).split(" ").filter(Boolean);
  if (words.length === 0) return items.slice(0, limit);
  const exact = searchText(query);
  const scored: Array<{ item: T; score: number }> = [];
  for (const item of items) {
    if (!words.every((word) => item.haystack.includes(word))) continue;
    const description = searchText(item.description);
    let score = description.length / 1000;
    if (item.code !== "" && searchText(item.code) === exact) score -= 10;
    if (description.startsWith(words[0])) score -= 2;
    else if (description.includes(` ${words[0]}`)) score -= 1;
    scored.push({ item, score });
  }
  scored.sort((a, b) => a.score - b.score);
  return scored.slice(0, limit).map((entry) => entry.item);
}

// ---------------------------------------------------------------------------
// Lo que llega de una tarifa: unidad y familia
// ---------------------------------------------------------------------------

/** Unidad del presupuesto a partir de la de una tarifa. Lo que no es metro, hora, m² ni kilo cuenta por unidades. */
export function unitFromText(value: string): BudgetUnit {
  const text = searchText(value).replace(/[.\s]/g, "");
  if (/^(m|ml|mt|mts|mtr|mtrs|metro|metros|metrolineal|metroslineales)$/.test(text)) return "m";
  if (/^(m2|mt2|metro2|metroscuadrados|metrocuadrado)$/.test(text)) return "m2";
  if (/^(h|hr|hrs|hora|horas)$/.test(text)) return "h";
  if (/^(kg|kgs|kilo|kilos|kilogramo|kilogramos)$/.test(text)) return "kg";
  return "ud";
}

/**
 * Unidad con lote de una tarifa: «100M», «1.000 ud» o «KM» dicen que el precio
 * es el de esa cantidad. `null` si no lo dice: un «rollo» puede traer los
 * metros que sea, y «C» o «M» a secas no son siempre cien y mil.
 */
export function unitLot(value: string): { unit: BudgetUnit; per: number } | null {
  const text = searchText(value).replace(/[.\s]/g, "");
  if (text === "km") return { unit: "m", per: 1000 };
  if (/^(mu|mud|muds|millar|millares)$/.test(text)) return { unit: "ud", per: 1000 };
  if (/^(ciento|cientos)$/.test(text)) return { unit: "ud", per: 100 };
  const lot = /^(?:c\/|por|x)?(\d{2,6})(m|ml|mt|mts|metros|u|ud|uds|un|unid|unidades|pza|pzas|piezas)$/.exec(text);
  const per = lot ? Number(lot[1]) : 0;
  if (!lot || per < 2) return null;
  return { unit: unitFromText(lot[2]), per };
}

// Palabras de cada familia, de la más concreta a la más general (un
// «interruptor automático» es una protección antes que un mecanismo). Valen en
// singular y en plural.
const FAMILY_WORDS: Array<[CatalogFamily, string]> = [
  ["labour", "mano de obra|hora de|oficial|ayudante|peon"],
  [
    "board",
    "automatico|magnetotermico|diferencial|interruptor general|iga|pia|sobretension|limitador|contactor|cuadro|envolvente|caja de distribucion|carril din|pica|toma de tierra|fusible|seccionador|telerruptor|reloj|programador horario|proteccion",
  ],
  ["telecom", "coaxial|utp|ftp|rj ?45|cat\\.? ?[56]a?|categoria [56]|antena|amplificador|derivador|repartidor|toma de tv|toma tv|toma r\\/?tv|fibra optica|sat|telecomunicacion|teleco"],
  ["cable", "cable|conductor|manguera|h ?07 ?v|h ?07 ?z|es ?07 ?z|rz ?1|rv-?k|vv-?k|hilo"],
  ["conduit", "tubo|corrugado|canal|canaleta|bandeja|rejiband|moldura|curva|manguito|canalizacion"],
  ["lighting", "luminaria|downlight|lampara|bombilla|led|panel|pantalla|foco|proyector|aplique|plafon|tira|emergencia|iluminacion"],
  ["mechanism", "interruptor|conmutador|cruzamiento|pulsador|base|enchufe|schuko|toma|marco|tecla|tapa|embellecedor|mecanismo|regulador|detector|caja|registro|portalamparas|borne|regleta|wago"],
];
const FAMILY_RULES: Array<[CatalogFamily, RegExp]> = FAMILY_WORDS.map(([family, words]) => [family, new RegExp(`\\b(?:${words})(?:e?s)?\\b`)]);

/** Familia probable de un artículo por su descripción (y la familia que traiga la tarifa, si trae). */
export function guessFamily(description: string, hint = ""): CatalogFamily {
  const text = ` ${searchText(`${hint} ${description}`)} `;
  for (const [family, pattern] of FAMILY_RULES) if (pattern.test(text)) return family;
  return "other";
}
