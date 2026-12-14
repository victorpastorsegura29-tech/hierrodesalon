// T2 · Registros de toma mínimos por vivienda, local u oficina (ICT, RD 346/2011).
//
// Vivienda: a partir del número de estancias (sin contar baños ni trasteros)
// devuelve los registros de toma de cada red: pares trenzados, coaxial de TBA
// (banda ancha por cable), coaxial de RTV (radio y televisión) y fibra óptica,
// más el registro configurable junto al PAU.
// Local u oficina: depende de si la distribución en planta está definida y,
// si lo está, del número de estancias.
//
// Las reglas salen de /lib/normativa/ict.ts.

import { z } from "zod";
import { DWELLING_OUTLET_RULES, PREMISES_OUTLET_RULES } from "@/lib/normativa/ict";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import type { CalcResult, CalcStep, CalcWarning } from "./tipos";

// ---------------------------------------------------------------------------
// Datos de entrada
// ---------------------------------------------------------------------------

/** Estancias, sin contar baños ni trasteros. */
const rooms = z.number().int().min(1).finite();

/** Local u oficina: si la distribución está definida, hace falta el número de estancias. */
const premisesSchema = <T extends "premises" | "office">(propertyType: T) =>
  z.discriminatedUnion("layoutDefined", [
    z.object({ propertyType: z.literal(propertyType), layoutDefined: z.literal(true), rooms }),
    z.object({ propertyType: z.literal(propertyType), layoutDefined: z.literal(false) }),
  ]);

export const outletsInputSchema = z.union([
  z.object({ propertyType: z.literal("dwelling"), rooms }),
  premisesSchema("premises"),
  premisesSchema("office"),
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
  /** Registros para toma de fibra óptica. */
  fiberRegisters: number;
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
  const fiberRegisters = rules.fiber;
  const configurableRegisters = rules.configurableNearPau;
  const totalRegisters = twistedPairRegisters + tbaRegisters + rtvRegisters + fiberRegisters + configurableRegisters;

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
      title: "Registro de fibra óptica",
      formula: "en una de las estancias principales, preferiblemente el salón",
      substitution: `${fiberRegisters}`,
      result: `${fiberRegisters} ${plural(fiberRegisters, "registro", "registros")}`,
    },
    {
      title: "Registros de toma en total",
      formula: "pares + TBA + RTV + fibra + configurable junto al PAU",
      substitution: `${twistedPairRegisters} + ${tbaRegisters} + ${rtvRegisters} + ${fiberRegisters} + ${configurableRegisters}`,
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
    fiberRegisters,
    configurableRegisters,
    totalRegisters,
  };
}

function premisesOutlets(propertyType: "premises" | "office", roomCount: number | null): OutletsResult {
  const rule = PREMISES_OUTLET_RULES.withLayout;
  const layoutDefined = roomCount !== null;
  const twistedPairRegisters = layoutDefined ? roomCount * rule.twistedPairPerRoom : 0;
  const tbaRegisters = layoutDefined ? rule.tba : 0;
  const rtvRegisters = layoutDefined ? rule.rtv : 0;
  const totalRegisters = twistedPairRegisters + tbaRegisters + rtvRegisters;
  const name = PROPERTY_TYPE_NAMES[propertyType].toLowerCase();

  const steps: CalcStep[] = layoutDefined
    ? [
        {
          title: "Registros de pares trenzados",
          formula: `${rule.twistedPairPerRoom} por estancia, con base doble`,
          substitution: `${rule.twistedPairPerRoom} × ${roomCount}`,
          result: `${twistedPairRegisters} ${plural(twistedPairRegisters, "registro", "registros")}`,
        },
        {
          title: "Registros de coaxial",
          formula: "TBA + RTV",
          substitution: `${rule.tba} + ${rule.rtv}`,
          result: `${tbaRegisters + rtvRegisters} registros`,
        },
        {
          title: "Registros de toma en total",
          formula: "pares + TBA + RTV",
          substitution: `${twistedPairRegisters} + ${tbaRegisters} + ${rtvRegisters}`,
          result: `${totalRegisters} registros`,
        },
      ]
    : [
        {
          title: "Distribución en planta sin definir",
          formula: "no se instala red interior de usuario",
          substitution: "—",
          result: "0 registros",
        },
      ];

  const warnings: CalcWarning[] = [];
  if (!layoutDefined) {
    warnings.push({
      code: "layout-undefined",
      message: `Sin la distribución definida no se instala red interior en el ${name}: la diseña y la ejecuta la propiedad cuando defina las estancias. La ICT llega hasta el registro de terminación de red.`,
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
    rooms: roomCount,
    mainRooms: 0,
    otherRooms: 0,
    twistedPairRegisters,
    tbaRegisters,
    rtvRegisters,
    fiberRegisters: 0,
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
      : premisesOutlets(input.propertyType, input.layoutDefined ? input.rooms : null);
  return { ok: true, result };
}
