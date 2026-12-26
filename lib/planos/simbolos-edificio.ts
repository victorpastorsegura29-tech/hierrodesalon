// Símbolos que solo importan en un edificio: centralización de contadores,
// caja general de protección, recintos de telecomunicaciones, alumbrado de
// emergencia y el tipo de cada toma de telecomunicaciones.
//
// El lector de viviendas ya cuenta las tomas de telecomunicaciones como
// «telecom» y el alumbrado de emergencia como punto de luz. Aquí se mira el
// nombre del bloque (y sus atributos) para saber algo más de cada uno, sin
// cambiar lo que ya se lee en una vivienda suelta.
//
// Son criterios de la herramienta, no valores normativos.

import { normalizeName } from "./clasificar";

export type BuildingSymbolKind = "meters" | "cgp" | "riti" | "rits" | "ritu" | "secondaryRegister" | "antenna" | "entryChamber";

/** Nombres de otras instalaciones: una arqueta suya no es la de entrada de la ICT. */
const OTHER_UTILITIES = /\b(aguas?|saneamiento|fontaneria|pluviales|fecales|residuales|abastecimiento|riego|gas|electric\w*|bt|mt|baja tension|media tension|alumbrado|tierra)\b/;
/** Capas de agua, saneamiento y gas. Las de electricidad no cuentan: ahí sí puede estar dibujada la telecomunicación. */
const WET_UTILITY_LAYERS = /\b(aguas?|saneamiento|fontaneria|pluviales|fecales|residuales|abastecimiento|riego|gas)\b/;

interface BuildingSymbolRule {
  kind: BuildingSymbolKind;
  pattern: RegExp;
  /** Si el nombre o los atributos dicen esto, no es ese símbolo. */
  unless?: RegExp;
  /** Si la capa dice esto, tampoco. */
  unlessLayer?: RegExp;
}

const BUILDING_SYMBOL_RULES: ReadonlyArray<BuildingSymbolRule> = [
  { kind: "meters", pattern: /\b(contadores|centralizacion\w*|modulo de contadores|bateria de contadores)\b/ },
  { kind: "cgp", pattern: /\b(cgp|caja general (de )?proteccion|cpm|caja de proteccion y medida)\b/ },
  { kind: "ritu", pattern: /\b(ritu|recinto unico( de telecomunicaciones)?)\b/ },
  { kind: "rits", pattern: /\b(rits|recinto superior( de telecomunicaciones)?)\b/ },
  { kind: "riti", pattern: /\b(riti|recinto inferior( de telecomunicaciones)?)\b/ },
  { kind: "secondaryRegister", pattern: /\b(registro secundario|registros secundarios)\b/ },
  // El conjunto de captación: el mástil o la torreta de las antenas colectivas. El nombre tiene que hablar del mástil o
  // de un conjunto de antenas, porque un bloque que se lee así deja de contar como punto de la instalación: «ANTENA» a
  // secas es una toma de televisión; «TORRETA», una caja de enchufes de suelo, y «CAPTACIÓN», la de los paneles solares.
  {
    kind: "antenna",
    pattern:
      /\b(mastil(es)?|torretas? (de )?antenas?|antenas? (colectivas?|comunitarias?|terrestres?|parabolicas?|uhf|vhf|fm|dab)|(conjunto|sistema|grupo|soporte) de antenas?|captacion (de )?(rtv|tv|tdt|television|senales?))\b/,
    unless: /\b(tomas?|bases?|registros?|enchufes?|cajas?)\b/,
  },
  // La arqueta de entrada de la ICT, no la del agua, el saneamiento o la electricidad.
  { kind: "entryChamber", pattern: /\barquetas? (de )?(entrada|ict|telecomunicaciones|teleco)\b/, unless: OTHER_UTILITIES, unlessLayer: WET_UTILITY_LAYERS },
];

function textOf(name: string, layer: string, attributes: Record<string, string>): string[] {
  return [normalizeName(name), normalizeName(Object.values(attributes).join(" ")), normalizeName(layer)];
}

/** Símbolo de edificio que es un bloque, o `null`. Lo dicen el nombre o los atributos; la capa solo puede descartarlo. */
export function classifyBuildingSymbol(name: string, layer: string, attributes: Record<string, string> = {}): BuildingSymbolKind | null {
  const [byName, byAttributes, byLayer] = textOf(name, layer, attributes);
  for (const text of [byName, byAttributes]) {
    for (const rule of BUILDING_SYMBOL_RULES) {
      if (!rule.pattern.test(text)) continue;
      if (rule.unless?.test(byName) || rule.unless?.test(byAttributes) || rule.unlessLayer?.test(byLayer)) continue;
      return rule.kind;
    }
  }
  return null;
}

/** `true` si un punto de luz es de alumbrado de emergencia. */
export function isEmergencySymbol(name: string, layer: string, attributes: Record<string, string> = {}): boolean {
  return textOf(name, layer, attributes).some((text) => /\b(emergencia\w*|emerg|bae|evacuacion|senalizacion|antipanico|autonomo)\b/.test(text));
}

/** Un cuadro dibujado que en realidad es la centralización de contadores («CUADRO DE CONTADORES»). */
export function isMetersPanel(name: string, layer: string, attributes: Record<string, string> = {}): boolean {
  const [byName, byAttributes] = textOf(name, layer, attributes);
  return /\b(contadores|centralizacion\w*)\b/.test(byName) || /\b(contadores|centralizacion\w*)\b/.test(byAttributes);
}

// ---------------------------------------------------------------------------
// Telecomunicaciones
// ---------------------------------------------------------------------------

/**
 * Servicio de una toma de telecomunicaciones:
 *  - data: pares trenzados (RJ45: teléfono y datos)
 *  - rtv: coaxial de radio y televisión
 *  - tba: coaxial de telecomunicaciones de banda ancha (cable)
 *  - fiber: fibra óptica
 *  - configurable: toma configurable junto al registro de terminación de red
 *  - generic: toma de telecomunicaciones sin más datos
 */
export type TelecomService = "data" | "rtv" | "tba" | "fiber" | "configurable" | "generic";

export const TELECOM_SERVICE_NAMES: Record<TelecomService, string> = {
  data: "Pares trenzados (RJ45)",
  rtv: "Coaxial de radio y televisión (RTV)",
  tba: "Coaxial de banda ancha (TBA)",
  fiber: "Fibra óptica",
  configurable: "Toma configurable",
  generic: "Toma sin identificar",
};

/** Lo que es un símbolo de telecomunicaciones: el registro de terminación de red o una toma con sus servicios. */
export type TelecomSymbol = { kind: "pau" } | { kind: "outlet"; services: TelecomService[] };

/** Lee un símbolo de telecomunicaciones por su nombre y sus atributos. */
export function classifyTelecomSymbol(name: string, layer: string, attributes: Record<string, string> = {}): TelecomSymbol {
  const [byName, byAttributes, byLayer] = textOf(name, layer, attributes);
  const text = `${byName} ${byAttributes}`.trim();
  if (/\b(pau|rtr|registro (de )?terminacion( de red)?|punto de acceso (al )?usuario)\b/.test(text)) return { kind: "pau" };
  const services: TelecomService[] = [];
  const double = /\b(doble|2 x|x 2|dos)\b/.test(text);
  // La toma configurable junto al PAU es un registro aparte, aunque lleve una RJ45.
  if (/\bconfigurable\b/.test(text)) return { kind: "outlet", services: ["configurable"] };
  if (/\b(fibra\w*|fo|optica|ftth|onu)\b/.test(text)) services.push("fiber");
  if (/\b(tba|catv|acceso via radio|banda ancha)\b/.test(text)) services.push("tba");
  if (/\b(rtv|tv|television|antena|sat|tdt|fm)\b/.test(text) || (/\bcoaxial\b/.test(text) && !services.includes("tba"))) services.push("rtv");
  if (/\b(rj ?45|rj ?11|datos|data|voz|telefon\w*|tlf|tf|ethernet|utp|pares|bat|red)\b/.test(text)) {
    services.push("data");
    if (double) services.push("data");
  }
  if (services.length === 0) {
    // Solo la capa: «TELEFONO», «TV»...
    if (/\b(tv|antena)\b/.test(byLayer)) services.push("rtv");
    else if (/\b(datos|telefon\w*|voz)\b/.test(byLayer)) services.push("data");
    else services.push("generic");
  }
  return { kind: "outlet", services };
}
