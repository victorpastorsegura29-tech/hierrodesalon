// Consultas al servicio web libre del Catastro, hechas por el navegador de
// quien pulsa «Buscar»: el servicio admite peticiones desde otra web y limita
// las consultas por conexión, así que no pasan por ningún servidor nuestro.
// Solo se envía lo que se busca (la dirección o la referencia), y nunca se
// repite sola una consulta que falla.

import { CADASTRE_PROVINCES, plain, sameName, significantWords, streetQuery } from "./direccion";
import { readStreets, readTowns, readUnits, type CadastralAnswer, type CadastralStreet, type CadastralUnit } from "./leer";

export const CADASTRE_URL = "https://ovc.catastro.meh.es/OVCServWeb/OVCWcfCallejero/COVCCallejero.svc/json/";
/** Sede Electrónica del Catastro, para buscar a mano. */
export const CADASTRE_SITE = "https://www.sedecatastro.gob.es/";
const TIMEOUT_MS = 15_000;

export type CadastralProblem = "offline" | "timeout" | "unreachable" | "limit" | "service" | "not-found" | "malformed";

export const PROBLEM_TEXT: Readonly<Record<CadastralProblem, string>> = {
  offline: "No tienes conexión. Escribe los datos a mano, o vuelve a buscar cuando tengas cobertura.",
  timeout: "El Catastro tarda demasiado en contestar. Prueba dentro de un rato.",
  unreachable: "No se ha podido preguntar al Catastro: su servicio está parado o tu conexión lo bloquea. Prueba dentro de un rato.",
  limit: "El Catastro ha dejado de contestar a tu conexión por hacerle muchas consultas seguidas. Prueba más tarde o con otra conexión.",
  service: "El Catastro ha contestado algo que no se entiende. Prueba dentro de un rato.",
  "not-found": "El Catastro no tiene ningún inmueble con esos datos. Prueba con otro número de la misma calle o con la referencia.",
  malformed: "El Catastro dice que esa referencia está mal escrita. Repásala entera, también las dos letras del final.",
};

export type Outcome<T> = { ok: true; value: T } | { ok: false; problem: CadastralProblem };

/** Códigos de error del servicio vistos al probarlo (23-dic-2026). */
const CODE = { malformed: "4", noProperty: "5", noStreet: "10", noTown: "22", noNumber: "43" } as const;

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export interface Options {
  fetcher?: Fetcher;
  /** Para dejar de esperar si se cierra el buscador. */
  signal?: AbortSignal;
}

export function cadastreUrl(operation: string, params: Readonly<Record<string, string>>): string {
  const query = Object.entries(params)
    .map(([key, value]) => `${key}=${encodeURIComponent(value).replace(/'/g, "%27")}`)
    .join("&");
  return `${CADASTRE_URL}${operation}?${query}`;
}

async function ask(operation: string, params: Readonly<Record<string, string>>, { fetcher = fetch, signal }: Options): Promise<Outcome<unknown>> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return { ok: false, problem: "offline" };
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(stop, TIMEOUT_MS);
  signal?.addEventListener("abort", stop);
  try {
    // Sin cookies ni página de origen: al Catastro solo le llega la búsqueda
    const response = await fetcher(cadastreUrl(operation, params), { signal: controller.signal, credentials: "omit", referrerPolicy: "no-referrer" });
    if (response.status === 403 || response.status === 429) return { ok: false, problem: "limit" };
    if (!response.ok) return { ok: false, problem: "unreachable" };
    try {
      return { ok: true, value: JSON.parse(await response.text()) as unknown };
    } catch (error) {
      if (controller.signal.aborted) throw error;
      return { ok: false, problem: "service" };
    }
  } catch {
    return { ok: false, problem: controller.signal.aborted ? "timeout" : "unreachable" };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

function problemOf(answer: Extract<CadastralAnswer<unknown>, { ok: false }>): CadastralProblem {
  if (answer.code === CODE.malformed) return "malformed";
  if (answer.code === CODE.noProperty || answer.code === CODE.noNumber || answer.code === CODE.noStreet || answer.code === CODE.noTown) return "not-found";
  return "service";
}

function units(answer: Outcome<unknown>): Outcome<CadastralUnit[]> {
  if (!answer.ok) return answer;
  const read = readUnits(answer.value);
  return read.ok ? read : { ok: false, problem: problemOf(read) };
}

/** Todos los inmuebles de una referencia: uno con 20 caracteres, los de la finca con 14. */
export async function findByReference(reference: string, options: Options = {}): Promise<Outcome<CadastralUnit[]>> {
  return units(await ask("Consulta_DNPRC", { RefCat: reference }, options));
}

export interface AddressSearch {
  /** Código de la provincia del INE. */
  provinceCode: string;
  town: string;
  street: string;
  /** Tipo de vía escrito, para elegir entre la calle y la plaza del mismo nombre. */
  streetType: string | null;
}

export type StreetSearch =
  | { ok: true; kind: "streets"; streets: CadastralStreet[]; exact: CadastralStreet | null }
  /** El municipio no está escrito como lo tiene el Catastro: estos se le parecen. */
  | { ok: true; kind: "towns"; towns: string[] }
  | { ok: true; kind: "no-street" }
  | { ok: true; kind: "no-town" }
  | { ok: false; problem: CadastralProblem };

/**
 * De las vías que se parecen, la que se ha escrito. Si hay una calle y una
 * plaza con el mismo nombre y no se ha dicho cuál, `null`: que elija.
 */
export function exactStreet(streets: ReadonlyArray<CadastralStreet>, street: string, streetType: string | null): CadastralStreet | null {
  const same = streets.filter((candidate) => sameName(candidate.name, street));
  const typed = streetType ? same.filter((candidate) => candidate.type === streetType) : same;
  if (typed.length === 1) return typed[0];
  return null;
}

/** Busca la vía en el municipio y, si el municipio no existe con ese nombre, los que se le parecen. */
export async function findStreets(search: AddressSearch, options: Options = {}): Promise<StreetSearch> {
  const province = CADASTRE_PROVINCES[search.provinceCode] ?? "";
  const answer = await ask("ObtenerCallejero", { Provincia: province, Municipio: plain(search.town), TipoVia: "", NomVia: streetQuery(search.street) }, options);
  if (!answer.ok) return answer;
  const read = readStreets(answer.value);
  if (read.ok) return { ok: true, kind: "streets", streets: read.value, exact: exactStreet(read.value, search.street, search.streetType) };
  if (read.code === CODE.noStreet) return { ok: true, kind: "no-street" };
  if (read.code !== CODE.noTown) return { ok: false, problem: problemOf(read) };

  // La palabra más larga es la que mejor distingue un municipio de otro
  const [longest = ""] = significantWords(search.town).sort((a, b) => b.length - a.length);
  const similar = await ask("ObtenerMunicipios", { Provincia: province, Municipio: longest }, options);
  if (!similar.ok) return similar;
  const towns = readTowns(similar.value);
  return towns.ok ? { ok: true, kind: "towns", towns: towns.value } : { ok: true, kind: "no-town" };
}

/** Los inmuebles de un número de una vía, con el nombre de la vía tal como lo dio el Catastro. */
export async function findByNumber(search: AddressSearch, street: CadastralStreet, number: string, options: Options = {}): Promise<Outcome<CadastralUnit[]>> {
  const params = { Provincia: CADASTRE_PROVINCES[search.provinceCode] ?? "", Municipio: plain(search.town), Sigla: street.type, Calle: street.name, Numero: number, Bloque: "", Escalera: "", Planta: "", Puerta: "" };
  return units(await ask("Consulta_DNPLOC", params, options));
}
