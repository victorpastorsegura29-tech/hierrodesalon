// Pasa un inmueble del Catastro al emplazamiento de la memoria. Rellena lo que
// está en blanco y no cambia lo escrito, salvo que se pida: quien escribe
// «Calle de Alcalá» no quiere «Calle Alcala».

import { formatCompact } from "@/lib/formato";
import type { Site } from "@/lib/documentos/tipos";
import { plain, readAddress, readableName, sameName } from "./direccion";
import { cleanReference } from "./referencia";
import { unitAddress, type CadastralUnit, type TypedNames } from "./leer";

export type SiteField = "cadastralRef" | "address" | "postalCode" | "town" | "province" | "use" | "surfaceM2";

export const FIELD_NAMES: Readonly<Record<SiteField, string>> = {
  cadastralRef: "referencia catastral",
  address: "emplazamiento",
  postalCode: "código postal",
  town: "localidad",
  province: "provincia",
  use: "uso",
  surfaceM2: "superficie",
};

export type SitePatch = Partial<Pick<Site, SiteField>>;

/** Uso con las palabras de un impreso. */
export function readableUse(use: string): string {
  const names: Record<string, string> = { RESIDENCIAL: "Vivienda", "OCIO Y HOSTELERIA": "Ocio y hostelería", "ALMACEN-ESTACIONAMIENTO": "Almacén-estacionamiento", ESPECTACULOS: "Espectáculos" };
  return names[plain(use)] ?? use;
}

/** Superficie construida del inmueble sin las zonas comunes, y solo la de la vivienda si es una vivienda con anejos. */
export function ownSurface(unit: CadastralUnit, dwelling: boolean): number | null {
  const home = dwelling ? unit.parts.find((part) => part.name === "vivienda") : undefined;
  if (home) return home.m2;
  if (unit.builtM2 === null) return null;
  return unit.sharedM2 !== null && unit.sharedM2 < unit.builtM2 ? Math.round((unit.builtM2 - unit.sharedM2) * 100) / 100 : unit.builtM2;
}

/** «308 m² construidos (vivienda 109, almacén 187, otros usos 12)». */
export function surfaceText(unit: CadastralUnit): string {
  if (unit.builtM2 === null) return "";
  const pieces = unit.parts.length > 1 || unit.sharedM2 !== null ? [...unit.parts, ...(unit.sharedM2 !== null ? [{ name: "zonas comunes", m2: unit.sharedM2 }] : [])] : [];
  const detail = pieces.map((piece) => `${piece.name} ${formatCompact(piece.m2)}`).join(", ");
  return `${formatCompact(unit.builtM2)} m² construidos${detail ? ` (${detail})` : ""}`;
}

/** Lo que el Catastro pondría en cada casilla. */
export function unitValues(unit: CadastralUnit, typed: TypedNames = {}, surfaceM2: number | null = null): SitePatch {
  const values: SitePatch = {
    cadastralRef: unit.reference,
    address: unitAddress(unit, typed),
    postalCode: unit.postalCode,
    town: readableName(unit.town, typed.town),
    province: unit.province,
    use: readableUse(unit.use),
  };
  for (const key of Object.keys(values) as (keyof typeof values)[]) if (!values[key]) delete values[key];
  if (surfaceM2 !== null) values.surfaceM2 = surfaceM2;
  return values;
}

/** Si lo escrito ya dice lo mismo, aunque con otras palabras. */
function sameValue(field: SiteField, written: string, official: string): boolean {
  if (field === "cadastralRef") return cleanReference(written) === official;
  if (field === "address") {
    const [a, b] = [readAddress(written), readAddress(official)];
    const otherType = a.type !== null && b.type !== null && a.type !== b.type;
    return a.number === b.number && !otherType && sameName(a.name, b.name);
  }
  return sameName(written, official);
}

export interface FillPlan {
  /** Casillas en blanco, que se rellenan. */
  fill: SitePatch;
  /** Casillas con otra cosa escrita, que solo se cambian si se pide. */
  differ: SitePatch;
}

/** Reparte los datos entre lo que está en blanco y lo que ya dice otra cosa. */
export function planFill(site: Site, values: SitePatch): FillPlan {
  const plan: FillPlan = { fill: {}, differ: {} };
  for (const field of Object.keys(values) as SiteField[]) {
    const official = values[field];
    if (official === undefined || official === null) continue;
    const written = String(site[field] ?? "").trim();
    if (written === "") Object.assign(plan.fill, { [field]: official });
    else if (!sameValue(field, written, String(official))) Object.assign(plan.differ, { [field]: official });
  }
  return plan;
}

/** «la calle, el número y la provincia». */
export function joinNames(names: ReadonlyArray<string>): string {
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}` : (names[0] ?? "");
}

/** Nombres de las casillas de un cambio, para decir qué se ha tocado: «emplazamiento, localidad y uso». */
export function patchNames(patch: SitePatch): string {
  const order = Object.keys(FIELD_NAMES) as SiteField[];
  return joinNames(order.filter((field) => patch[field] !== undefined).map((field) => FIELD_NAMES[field]));
}

export interface AppliedPatch {
  before: SitePatch;
  after: SitePatch;
}

/** Aplica el cambio sobre el emplazamiento y guarda cómo estaba, para deshacerlo. */
export function applyPatch(site: Site, patch: SitePatch): AppliedPatch {
  const before = Object.fromEntries((Object.keys(patch) as SiteField[]).map((field) => [field, site[field]])) as SitePatch;
  Object.assign(site, patch);
  return { before, after: { ...patch } };
}

/** Deshace un cambio, sin pisar lo que se haya escrito después. */
export function undoPatch(site: Site, { before, after }: AppliedPatch): void {
  for (const field of Object.keys(after) as SiteField[]) if (site[field] === after[field]) Object.assign(site, { [field]: before[field] });
}
