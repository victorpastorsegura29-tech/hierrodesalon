// Provincia y comunidad autónoma a partir del código postal. Los dos primeros
// dígitos del código postal son el código de la provincia del INE (01 Álava
// … 52 Melilla), así que con el código postal ya se sabe la provincia y qué
// impreso de comunidad corresponde, sin escribirlos.
//
// Las comunidades sin impreso propio todavía (Castilla y León, Extremadura,
// Ceuta y Melilla) van al modelo general.

import type { RegionCode } from "./tipos";

export interface Province {
  /** Código de provincia del INE, con dos cifras. */
  code: string;
  /** Nombre corriente de la provincia, para el campo «Provincia». */
  name: string;
  /** Comunidad o ciudad autónoma. */
  community: string;
  /** Modelo de impreso que le toca en /documentos. */
  region: RegionCode;
}

/** Provincias por su código del INE (el mismo que las dos primeras cifras del código postal). */
const PROVINCES: ReadonlyArray<readonly [code: string, name: string, community: string, region: RegionCode]> = [
  ["01", "Álava", "País Vasco", "euskadi"],
  ["02", "Albacete", "Castilla-La Mancha", "castilla-la-mancha"],
  ["03", "Alicante", "Comunitat Valenciana", "valencia"],
  ["04", "Almería", "Andalucía", "andalucia"],
  ["05", "Ávila", "Castilla y León", "general"],
  ["06", "Badajoz", "Extremadura", "general"],
  ["07", "Illes Balears", "Illes Balears", "baleares"],
  ["08", "Barcelona", "Cataluña", "cataluna"],
  ["09", "Burgos", "Castilla y León", "general"],
  ["10", "Cáceres", "Extremadura", "general"],
  ["11", "Cádiz", "Andalucía", "andalucia"],
  ["12", "Castellón", "Comunitat Valenciana", "valencia"],
  ["13", "Ciudad Real", "Castilla-La Mancha", "castilla-la-mancha"],
  ["14", "Córdoba", "Andalucía", "andalucia"],
  ["15", "A Coruña", "Galicia", "galicia"],
  ["16", "Cuenca", "Castilla-La Mancha", "castilla-la-mancha"],
  ["17", "Girona", "Cataluña", "cataluna"],
  ["18", "Granada", "Andalucía", "andalucia"],
  ["19", "Guadalajara", "Castilla-La Mancha", "castilla-la-mancha"],
  ["20", "Gipuzkoa", "País Vasco", "euskadi"],
  ["21", "Huelva", "Andalucía", "andalucia"],
  ["22", "Huesca", "Aragón", "aragon"],
  ["23", "Jaén", "Andalucía", "andalucia"],
  ["24", "León", "Castilla y León", "general"],
  ["25", "Lleida", "Cataluña", "cataluna"],
  ["26", "La Rioja", "La Rioja", "la-rioja"],
  ["27", "Lugo", "Galicia", "galicia"],
  ["28", "Madrid", "Comunidad de Madrid", "madrid"],
  ["29", "Málaga", "Andalucía", "andalucia"],
  ["30", "Murcia", "Región de Murcia", "murcia"],
  ["31", "Navarra", "Navarra", "navarra"],
  ["32", "Ourense", "Galicia", "galicia"],
  ["33", "Asturias", "Asturias", "asturias"],
  ["34", "Palencia", "Castilla y León", "general"],
  ["35", "Las Palmas", "Canarias", "canarias"],
  ["36", "Pontevedra", "Galicia", "galicia"],
  ["37", "Salamanca", "Castilla y León", "general"],
  ["38", "Santa Cruz de Tenerife", "Canarias", "canarias"],
  ["39", "Cantabria", "Cantabria", "cantabria"],
  ["40", "Segovia", "Castilla y León", "general"],
  ["41", "Sevilla", "Andalucía", "andalucia"],
  ["42", "Soria", "Castilla y León", "general"],
  ["43", "Tarragona", "Cataluña", "cataluna"],
  ["44", "Teruel", "Aragón", "aragon"],
  ["45", "Toledo", "Castilla-La Mancha", "castilla-la-mancha"],
  ["46", "Valencia", "Comunitat Valenciana", "valencia"],
  ["47", "Valladolid", "Castilla y León", "general"],
  ["48", "Bizkaia", "País Vasco", "euskadi"],
  ["49", "Zamora", "Castilla y León", "general"],
  ["50", "Zaragoza", "Aragón", "aragon"],
  ["51", "Ceuta", "Ceuta", "general"],
  ["52", "Melilla", "Melilla", "general"],
];

const BY_CODE = new Map(PROVINCES.map(([code, name, community, region]) => [code, { code, name, community, region } satisfies Province]));

/** Nombres de todas las provincias, para saber si una provincia escrita la puso la web. */
const PROVINCE_NAMES = new Set(PROVINCES.map(([, name]) => name));

/** Provincia por su código del INE, con el cero delante o sin él («07» o «7»). */
export function provinceFromCode(code: string): Province | null {
  return BY_CODE.get(code.trim().padStart(2, "0")) ?? null;
}

/** Todas las provincias, por orden alfabético. */
export function allProvinces(): Province[] {
  return [...BY_CODE.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
}

/** Provincia por su nombre tal como lo escribe la web, o `null`. */
export function provinceFromName(name: string): Province | null {
  const wanted = name.trim().toLocaleLowerCase("es");
  return wanted === "" ? null : ([...BY_CODE.values()].find((province) => province.name.toLocaleLowerCase("es") === wanted) ?? null);
}

/** Provincia de un código postal de cinco cifras, o `null` si no lo es. */
export function provinceFromPostalCode(postalCode: string): Province | null {
  const code = postalCode.trim();
  if (!/^\d{5}$/.test(code)) return null;
  return BY_CODE.get(code.slice(0, 2)) ?? null;
}

/**
 * Provincia que hay que poner al cambiar el código postal: la del código si
 * el campo está vacío o tiene el nombre de una provincia (la puso la web con
 * otro código). Lo que se escribió a mano de otra forma se respeta: devuelve
 * `null` y no se cambia nada.
 */
export function provinceToFill(postalCode: string, currentProvince: string): string | null {
  const province = provinceFromPostalCode(postalCode);
  if (!province) return null;
  const current = currentProvince.trim();
  if (current === province.name) return null;
  return current === "" || PROVINCE_NAMES.has(current) ? province.name : null;
}
