// T2 · Registros de toma mínimos por vivienda, local u oficina (ICT, RD 346/2011).
//
// Vivienda: a partir del número de estancias (sin contar baños ni trasteros)
// devuelve los registros de toma de cada red: pares trenzados, coaxial de TBA
// (banda ancha por cable) y coaxial de RTV (radio y televisión), más el
// registro configurable junto al PAU.
// Local u oficina: depende solo de si la distribución en planta está definida.
//
// Las reglas salen de /lib/normativa/ict.ts.

import { z } from "zod";
import { DWELLING_OUTLET_RULES, PREMISES_OUTLET_RULES } from "@/lib/normativa/ict";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import type { CalcResult, CalcStep, CalcWarning } from "./tipos";

// ---------------------------------------------------------------------------
// Datos de entrada
// ---------------------------------------------------------------------------

export const outletsInputSchema = z.discriminatedUnion("propertyType", [
  z.object({
    propertyType: z.literal("dwelling"),
    /** Estancias de la vivienda, sin contar baños ni trasteros. */
    rooms: z.number().int().min(1).finite(),
  }),
  z.object({
    propertyType: z.literal("premises"),
    /** ¿Está definida la distribución en planta del local? */
    layoutDefined: z.boolean(),
  }),
  z.object({
    propertyType: z.literal("office"),
    layoutDefined: z.boolean(),
  }),
]);

export type OutletsInput = z.infer<typeof outletsInputSchema>;
export type PropertyType = OutletsInput["propertyType"];

export const PROPERTY_TYPE_NAMES: Record<PropertyType, string> = {
  dwelling: "Vivienda",
  premises: "Local",
  office: "Oficina",
};

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

export interface OutletsResult extends CalcResult {
  propertyType: PropertyType;
  /** Estancias (solo en viviendas). */
  rooms: number | null;
  /** Estancias principales y resto de estancias (solo en viviendas). */
  mainRooms: number;
  otherRooms: number;
  /** Registros para tomas de cable de pares trenzados. */
  twistedPairRegisters: number;
  /** Registros para toma de coaxial de servicios de TBA (banda ancha por cable). */
  tbaRegisters: number;
  /** Registros para toma de coaxial de servicios de RTV. */
  rtvRegisters: number;
  /** Registros de toma configurables junto al PAU. */
  configurableRegisters: number;
  /** Registros de toma en total (igual que `value`). */
  totalRegisters: number;
}

/** El cálculo siempre tiene resultado; se mantiene la forma `outcome` por coherencia con E2. */
export type OutletsOutcome = { ok: true; result: OutletsResult };

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

const plural = (count: number, singular: string, pluralForm: string) => (count === 1 ? singular : pluralForm);

function dwellingOutlets(rooms: number): OutletsResult {
  const rules = DWELLING_OUTLET_RULES;
  const mainRooms = Math.min(rooms, rules.mainRooms);
  const otherRooms = Math.max(rooms - rules.mainRooms, 0);

  const twistedPairRegisters = mainRooms * rules.perMainRoom.twistedPair + otherRooms * rules.perOtherRoom.twistedPair;
  const tbaRegisters = mainRooms * rules.perMainRoom.tba + otherRooms * rules.perOtherRoom.tba;
  const rtvByRooms = mainRooms * rules.perMainRoom.rtv + otherRooms * rules.perOtherRoom.rtv;
  const rtvRegisters = Math.max(rtvByRooms, rules.rtvMinimum);
  const configurableRegisters = rules.configurableNearPau;
  const totalRegisters = twistedPairRegisters + tbaRegisters + rtvRegisters + configurableRegisters;

  const steps: CalcStep[] = [
    {
      title: "Estancias principales y resto",
      formula: `principales = mín(estancias; ${rules.mainRooms}) · resto = estancias − principales`,
      substitution: `principales = mín(${rooms}; ${rules.mainRooms}) · resto = ${rooms} − ${mainRooms}`,
      result: `${mainRooms} principales y ${otherRooms} más`,
    },
    {
      title: "Registros de pares trenzados",
      formula: `${rules.perMainRoom.twistedPair} × principales + ${rules.perOtherRoom.twistedPair} × resto`,
      substitution: `${rules.perMainRoom.twistedPair} × ${mainRooms} + ${rules.perOtherRoom.twistedPair} × ${otherRooms}`,
      result: `${twistedPairRegisters} registros`,
    },
    {
      title: "Registros de coaxial para TBA (banda ancha)",
      formula: `${rules.perMainRoom.tba} × principales`,
      substitution: `${rules.perMainRoom.tba} × ${mainRooms}`,
      result: `${tbaRegisters} ${plural(tbaRegisters, "registro", "registros")}`,
    },
    {
      title: "Registros de coaxial para RTV",
      formula: `máx(${rules.perMainRoom.rtv} × principales + ${rules.perOtherRoom.rtv} × resto; ${rules.rtvMinimum})`,
      substitution: `máx(${mainRooms} + ${otherRooms}; ${rules.rtvMinimum})`,
      result: `${rtvRegisters} registros`,
    },
    {
      title: "Registros de toma en total",
      formula: "pares + TBA + RTV + configurable junto al PAU",
      substitution: `${twistedPairRegisters} + ${tbaRegisters} + ${rtvRegisters} + ${configurableRegisters}`,
      result: `${totalRegisters} registros`,
    },
  ];

  const warnings: CalcWarning[] = [];
  if (rooms < rules.mainRooms) {
    warnings.push({
      code: "single-room",
      message: `El reglamento cuenta con ${rules.mainRooms} estancias principales y pide al menos ${rules.rtvMinimum} tomas de RTV. Con una sola estancia, las dos tomas de RTV pueden ir en la misma; el reparto lo decide el proyecto.`,
    });
  }
  if (rooms > 15) {
    warnings.push({
      code: "rooms-very-many",
      message: `${rooms} estancias es muy poco habitual. Recuerda que no se cuentan los baños ni los trasteros.`,
    });
  }

  return {
    label: "Registros de toma",
    value: totalRegisters,
    unit: plural(totalRegisters, "registro", "registros"),
    decimals: 0,
    status: "informativo",
    steps,
    warnings,
    normativeVersion: NORMATIVE_VERSION,
    propertyType: "dwelling",
    rooms,
    mainRooms,
    otherRooms,
    twistedPairRegisters,
    tbaRegisters,
    rtvRegisters,
    configurableRegisters,
    totalRegisters,
  };
}

function premisesOutlets(propertyType: "premises" | "office", layoutDefined: boolean): OutletsResult {
  const rule = layoutDefined ? PREMISES_OUTLET_RULES.withLayout : PREMISES_OUTLET_RULES.withoutLayout;
  const totalRegisters = rule.twistedPair + rule.tba + rule.rtv;
  const name = PROPERTY_TYPE_NAMES[propertyType].toLowerCase();

  const steps: CalcStep[] = [
    {
      title: layoutDefined ? "Distribución en planta definida" : "Distribución en planta sin definir",
      formula: layoutDefined ? "un registro para cada tipo de cable: pares + TBA + RTV" : "no se instalan registros de toma",
      substitution: layoutDefined ? `${rule.twistedPair} + ${rule.tba} + ${rule.rtv}` : "—",
      result: `${totalRegisters} ${plural(totalRegisters, "registro", "registros")}`,
    },
  ];

  const warnings: CalcWarning[] = [];
  if (!layoutDefined) {
    warnings.push({
      code: "layout-undefined",
      message: `Sin la distribución definida, los registros de toma del ${name} los diseña e instala la propiedad cuando la defina. La ICT llega hasta el registro de terminación de red.`,
    });
  }

  return {
    label: "Registros de toma",
    value: totalRegisters,
    unit: plural(totalRegisters, "registro", "registros"),
    decimals: 0,
    status: "informativo",
    steps,
    warnings,
    normativeVersion: NORMATIVE_VERSION,
    propertyType,
    rooms: null,
    mainRooms: 0,
    otherRooms: 0,
    twistedPairRegisters: rule.twistedPair,
    tbaRegisters: rule.tba,
    rtvRegisters: rule.rtv,
    configurableRegisters: 0,
    totalRegisters,
  };
}

/**
 * Calcula los registros de toma mínimos.
 * Los datos deben haber pasado antes por `outletsInputSchema`.
 */
export function calculateOutlets(input: OutletsInput): OutletsOutcome {
  const result =
    input.propertyType === "dwelling"
      ? dwellingOutlets(input.rooms)
      : premisesOutlets(input.propertyType, input.layoutDefined);
  return { ok: true, result };
}
