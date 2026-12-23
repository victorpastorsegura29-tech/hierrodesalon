// Lee lo que contesta el servicio web libre del Catastro (JSON). No se fía de
// la forma: los campos faltan según el caso, los números llegan como texto y
// los errores vienen con HTTP 200, en dos formas distintas. Aquí no se
// pregunta nada; de eso se encarga consultar.ts.

import { interiorText, readableName, streetTypeName, titleCase } from "./direccion";
import { provinceFromCode } from "@/lib/documentos/codigo-postal";

export interface CadastralStreet {
  /** Tipo de vía del Catastro: «CL», «PZ»... */
  type: string;
  /** Nombre tal como lo tiene el Catastro: hay que devolvérselo igual. */
  name: string;
}

export interface CadastralUse {
  name: string;
  m2: number;
}

export interface CadastralUnit {
  /** 20 caracteres; 14 si es la finca entera. */
  reference: string;
  rustic: boolean;
  street: CadastralStreet | null;
  number: string;
  /** Polígono, parcela y paraje de una finca rústica. */
  plot: string;
  /** Escalera, planta y puerta; vacío si es el edificio entero. */
  interior: string;
  postalCode: string;
  /** Municipio con las palabras del Catastro (mayúsculas y sin tildes). */
  town: string;
  /** Provincia, con el nombre que usa la web. */
  province: string;
  /** «Residencial», «Oficinas»..., con las palabras del Catastro. */
  use: string;
  /** Superficie construida del inmueble, con su parte de zonas comunes. */
  builtM2: number | null;
  /** Parte de zonas comunes, si el Catastro la da aparte. */
  sharedM2: number | null;
  /** Reparto de lo construido por destino, sin las zonas comunes. */
  parts: ReadonlyArray<CadastralUse>;
  year: number | null;
}

export type CadastralAnswer<T> = { ok: true; value: T } | { ok: false; code: string; message: string };

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Baja por un camino de campos; si algo falta, objeto vacío. */
function at(value: unknown, ...path: string[]): Json {
  let current: unknown = value;
  for (const key of path) current = isObject(current) ? current[key] : undefined;
  return isObject(current) ? current : {};
}

/** Lista en un camino: el servicio da un objeto suelto o una lista según el caso. */
function list(value: unknown, ...path: string[]): Json[] {
  const key = path[path.length - 1];
  const found = at(value, ...path.slice(0, -1))[key];
  if (Array.isArray(found)) return found.filter(isObject);
  return isObject(found) ? [found] : [];
}

function text(value: unknown): string {
  if (typeof value === "number") return String(value);
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

/** Número de un texto del Catastro («52949», «60,5»), o `null` si no lo es o no llega a cero. */
function positive(value: unknown): number | null {
  const number = Number(text(value).replace(",", "."));
  return Number.isFinite(number) && number > 0 ? number : null;
}

/** Contenido de la respuesta, que va dentro de un campo con el nombre de la consulta. */
function body(answer: unknown): Json {
  if (!isObject(answer)) return {};
  const [inner] = Object.values(answer);
  return isObject(inner) ? inner : {};
}

const UNREADABLE = { ok: false, code: "", message: "" } as const;

function serviceError(result: Json): { ok: false; code: string; message: string } | null {
  // En las consultas de inmuebles, lerr es la lista; en el callejero, la lista está en lerr.err
  const errors = [...(Array.isArray(result.lerr) ? list(result, "lerr") : []), ...list(result, "lerr", "err")];
  if (errors.length > 0) return { ok: false, code: text(errors[0].cod), message: text(errors[0].des) };
  return positive(at(result, "control").cuerr) !== null ? UNREADABLE : null;
}

export function readTowns(answer: unknown): CadastralAnswer<string[]> {
  const result = body(answer);
  const error = serviceError(result);
  if (error) return error;
  const towns = list(result, "municipiero", "muni").map((town) => text(town.nm)).filter(Boolean);
  return towns.length > 0 ? { ok: true, value: towns } : UNREADABLE;
}

export function readStreets(answer: unknown): CadastralAnswer<CadastralStreet[]> {
  const result = body(answer);
  const error = serviceError(result);
  if (error) return error;
  const streets = list(result, "callejero", "calle")
    .map((street) => ({ type: text(at(street, "dir").tv), name: text(at(street, "dir").nv) }))
    .filter((street) => street.name !== "");
  return streets.length > 0 ? { ok: true, value: streets } : UNREADABLE;
}

const PART_NAMES: Readonly<Record<string, string>> = { ALMACEN: "almacén", "ELEMENTOS COMUNES": "zonas comunes" };

function readUnit(property: Json, constructions: Json[]): CadastralUnit | null {
  // Suelto trae la referencia dentro de idbi; en una lista, directamente
  const rc = isObject(property.rc) ? property.rc : at(property, "idbi", "rc");
  const plotReference = text(rc.pc1) + text(rc.pc2);
  const reference = plotReference + text(rc.car) + text(rc.cc1) + text(rc.cc2);
  if (plotReference.length !== 14) return null;

  const place = at(property, "dt");
  const rural = at(place, "locs", "lors");
  const rustic = text(at(property, "idbi").cn) === "RU" || Object.keys(rural).length > 0;
  const urban = Object.keys(at(place, "locs", "lous", "lourb")).length > 0 ? at(place, "locs", "lous", "lourb") : at(rural, "lourb");
  const direction = at(urban, "dir");
  const interior = at(urban, "loint");
  const land = at(rural, "lorus");
  const polygon = text(at(land, "cpp").cpo);
  const parcel = text(at(land, "cpp").cpa);
  const number = text(direction.pnp);

  let sharedM2: number | null = null;
  const parts = new Map<string, number>();
  for (const construction of constructions) {
    const m2 = positive(at(construction, "dfcons").stl);
    const kind = text(construction.lcd).toUpperCase();
    if (m2 === null) continue;
    if (kind === "ELEMENTOS COMUNES") sharedM2 = (sharedM2 ?? 0) + m2;
    else {
      const name = PART_NAMES[kind] ?? kind.toLocaleLowerCase("es");
      parts.set(name, (parts.get(name) ?? 0) + m2);
    }
  }

  return {
    reference: reference.length === 20 ? reference : plotReference,
    rustic,
    street: text(direction.nv) !== "" ? { type: text(direction.tv), name: text(direction.nv) } : null,
    number: number === "" || number === "0" ? "" : number + text(direction.plp),
    plot: [polygon && `Polígono ${polygon}`, parcel && `parcela ${parcel}`, text(land.npa) && titleCase(text(land.npa))].filter(Boolean).join(", "),
    interior: interiorText({ block: text(interior.bq), stair: text(interior.es), floor: text(interior.pt), door: text(interior.pu) }),
    postalCode: /^\d{5}$/.test(text(urban.dp)) ? text(urban.dp) : "",
    town: text(place.nm),
    province: provinceFromCode(text(at(place, "loine").cp))?.name ?? titleCase(text(place.np)),
    use: text(at(property, "debi").luso),
    builtM2: positive(at(property, "debi").sfc),
    sharedM2,
    parts: [...parts].map(([name, m2]) => ({ name, m2 })),
    year: positive(at(property, "debi").ant),
  };
}

/** Los inmuebles de una dirección o de una referencia. */
export function readUnits(answer: unknown): CadastralAnswer<CadastralUnit[]> {
  const result = body(answer);
  const error = serviceError(result);
  if (error) return error;
  const constructions = [...list(result, "bico", "lcons"), ...list(result, "lcons")];
  const single = list(result, "bico", "bi").map((property) => readUnit(property, constructions));
  const several = list(result, "lrcdnp", "rcdnp").map((property) => readUnit(property, []));
  const units = [...single, ...several].filter((unit) => unit !== null);
  return units.length > 0 ? { ok: true, value: units } : UNREADABLE;
}

/** El edificio entero, a partir de sus inmuebles: su referencia es la de la finca. */
export function wholeBuilding(units: ReadonlyArray<CadastralUnit>): CadastralUnit | null {
  if (units.length < 2) return null;
  const [first] = units;
  const reference = first.reference.slice(0, 14);
  // Dos portales con el mismo número pueden ser fincas distintas
  if (units.some((unit) => unit.reference.slice(0, 14) !== reference)) return null;
  return { ...first, reference, interior: "", use: "", builtM2: null, sharedM2: null, parts: [], year: null };
}

export interface TypedNames {
  street?: string;
  streetType?: string | null;
  town?: string;
}

/** Dirección para el impreso: «Calle Gloria, 51» o «Polígono 18, parcela 39, El Tiradero». */
export function unitAddress(unit: CadastralUnit, typed: TypedNames = {}): string {
  if (unit.rustic && unit.plot !== "") return unit.plot;
  if (!unit.street) return "";
  const name = `${streetTypeName(unit.street.type, typed.streetType)} ${readableName(unit.street.name, typed.street)}`.trim();
  return [name, unit.number || "s/n", unit.interior].filter(Boolean).join(", ");
}
