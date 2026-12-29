// Reconocer qué es cada cosa del plano a partir de su nombre.
//
// En un DXF nada dice «esto es un muro» o «esto es un enchufe»: solo hay capas
// y bloques con el nombre que les puso quien dibujó ("MUROS", "A-WALL",
// "ENCHUFE_16A", "TC", "PUNTO DE LUZ"...). Este archivo es el diccionario que
// traduce esos nombres. No hay nombres obligatorios: lo que no se reconoce se
// devuelve como «desconocido» para que la persona lo asigne a mano.
//
// Son criterios de la herramienta, no valores normativos.

import type { DwellingCircuitCode } from "@/lib/normativa/rebt";
import { findLibraryBlock } from "./bloques";

// ---------------------------------------------------------------------------
// Normalización de nombres
// ---------------------------------------------------------------------------

/**
 * Deja un nombre en minúsculas, sin acentos y con las palabras separadas por
 * un espacio: "E-ILUMINACIÓN_Pl.Baja" → "e iluminacion pl baja".
 * También separa letras y números pegados: "TC16A" → "tc 16 a".
 */
export function normalizeName(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    // Mayúscula en mitad de palabra: "PuntoLuz" → "Punto Luz".
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/([a-z])(\d)/g, "$1 $2")
    .replace(/(\d)([a-z])/g, "$1 $2")
    .trim();
}

// ---------------------------------------------------------------------------
// Capas
// ---------------------------------------------------------------------------

export type LayerRole =
  | "wall" // muros y tabiques
  | "opening" // puertas y ventanas
  | "electrical" // instalación eléctrica
  | "furniture" // mobiliario, sanitarios, pavimentos...
  | "ignore" // cotas, textos, tramas, ejes...
  | "other"; // sin reconocer

/** Se prueban en este orden: gana la primera que coincide. */
const LAYER_RULES: ReadonlyArray<{ role: LayerRole; pattern: RegExp }> = [
  {
    role: "ignore",
    pattern:
      /\b(a?cotas?|acotacion\w*|dim\w*|textos?|text|rotul\w*|tramas?|sombr\w*|hatch\w*|patt\w*|rellenos?|ejes?|axis|grid|rejilla|defpoints|marcos?|cajetin\w*|titulos?|title\w*|viewport\w*|leyendas?|legend\w*|norte|secci[o]n\w*|alzados?|referenc\w*|auxiliar\w*|aux|nubes?|revisi[o]n\w*|superficies?|areas?|anota\w*|annot\w*|notas?|simbologia)\b/,
  },
  {
    role: "furniture",
    pattern:
      /\b(mobil\w*|muebles?|furn\w*|sanitar\w*|aparatos?|equipam\w*|electrodom\w*|fontan\w*|plumb\w*|saneam\w*|jardin\w*|vegeta\w*|vehic\w*|coches?|personas?|decor\w*|pavim\w*|solad\w*|suelos?|floor\w*|alicat\w*|tile\w*|techos?|ceiling\w*|cubiertas?|roof\w*|escaleras?|stair\w*)\b/,
  },
  {
    role: "electrical",
    pattern:
      /\b(elec\w*|alumbr\w*|ilumin\w*|lumin\w*|fuerza|enchuf\w*|tomas?|mecanism\w*|luz|luces|light\w*|lite|power|powr|circuit\w*|ie|bt|telecom\w*|ict|tv|datos|cuadros?|instalaci[o]n\w*|inst)\b/,
  },
  {
    role: "opening",
    pattern: /\b(puertas?|doors?|carpint\w*|ventan\w*|windows?|glaz\w*|vidri\w*|crist\w*|huecos?|openings?|port[ae]s|finestr\w*|ateak?|leiho\w*)\b/,
  },
  {
    role: "wall",
    pattern:
      /\b(mur\w*|pared\w*|paret\w*|envan\w*|horma[ks]?|trenkada\w*|tabi\w*|walls?|cerram\w*|fachad\w*|albanil\w*|partic\w*|medianer\w*|ladrill\w*|fabrica|distribuc\w*|arquitect\w*|arq|estruct\w*|pilar\w*|plantas?|constru\w*|obra)\b/,
  },
];

/** Para qué sirve una capa, según su nombre. */
export function classifyLayer(name: string): LayerRole {
  const normalized = normalizeName(name);
  for (const rule of LAYER_RULES) if (rule.pattern.test(normalized)) return rule.role;
  return "other";
}

/** Bloques que son puertas o ventanas aunque estén en otra capa. */
const OPENING_BLOCK = /\b(puertas?|doors?|ventan\w*|windows?|balconera\w*|corredera\w*)\b/;

export function isOpeningBlock(name: string): boolean {
  return OPENING_BLOCK.test(normalizeName(name));
}

// ---------------------------------------------------------------------------
// Símbolos eléctricos
// ---------------------------------------------------------------------------

export type PointKind =
  | "panel" // cuadro general de mando y protección
  | "light" // punto de luz
  | "switch" // interruptor, conmutador, pulsador...
  | "socket" // base de 16 A de uso general (C2, o C5 si cae en baño o cocina)
  | "wetSocket" // base de 16 A marcada expresamente como de baño o cocina (C5)
  | "cooker" // cocina y horno (C3)
  | "washer" // lavadora, lavavajillas y termo (C4)
  | "heating" // calefacción eléctrica (C8)
  | "airConditioning" // aire acondicionado (C9)
  | "dryer" // secadora (C10)
  | "automation" // domótica y seguridad (C11)
  | "telecom" // tomas de TV, teléfono y datos: se cuentan, pero no se cablean aquí
  | "ev" // recarga de vehículo eléctrico (ITC-BT-52): se cuenta, pero no se calcula
  | "ignored"; // cajas de registro, tomas de tierra, timbres...

export const POINT_KIND_NAMES: Record<PointKind, string> = {
  panel: "Cuadro general",
  light: "Punto de luz",
  switch: "Interruptor o conmutador",
  socket: "Base de enchufe 16 A",
  wetSocket: "Base de enchufe de baño o cocina",
  cooker: "Cocina y horno",
  washer: "Lavadora, lavavajillas o termo",
  heating: "Calefacción eléctrica",
  airConditioning: "Aire acondicionado",
  dryer: "Secadora",
  automation: "Domótica o seguridad",
  telecom: "Toma de telecomunicaciones",
  ev: "Recarga de vehículo eléctrico",
  ignored: "No se cablea",
};

interface SymbolRule {
  kind: PointKind;
  pattern: RegExp;
  /**
   * `true` si el nombre es inequívocamente eléctrico ("enchufe", "luminaria").
   * Los demás ("horno", "lavadora", "tv") podrían ser un mueble dibujado en
   * planta, así que solo valen dentro de una capa eléctrica o junto a una
   * palabra eléctrica ("toma horno").
   */
  strong: boolean;
}

/** Se prueban en este orden: gana la primera que coincide. */
const SYMBOL_RULES: ReadonlyArray<SymbolRule> = [
  // Cosas que llevan palabras de enchufe o de luz pero no son puntos de circuito.
  { kind: "ignored", strong: true, pattern: /\b(tierra|pica|earth|ground|termostato\w*|thermostat\w*|timbre|zumbador|videoportero|portero|telefonillo|intercom)\b/ },
  { kind: "panel", strong: true, pattern: /\b(cgmp|cgd|icp|cuadros?|subcuadro|quadre|consumer unit|distribution board)\b/ },
  { kind: "panel", strong: false, pattern: /\b(panel|db)\b/ },
  { kind: "ignored", strong: false, pattern: /\b(cajas?|registro|cgp|derivacion|empalme|junction)\b/ },
  {
    kind: "telecom",
    strong: true,
    pattern: /\b(rtv|rj ?45|rj ?11|coaxial|ethernet|pau|rtr|tba|catv|ftth|ptro|toma (de )?(tv|television|telefono|datos|antena|red|fibra( optica)?|tba|rtv))\b/,
  },
  { kind: "telecom", strong: false, pattern: /\b(tv|television|antena|telefon\w*|datos|data|tf|tlf|fibra|internet|ict|sat|voz)\b/ },
  { kind: "ev", strong: false, pattern: /\b(vehiculo\w*|ve|recarga|irve|wallbox|ev|charger)\b/ },
  // Una base de 16 A «de cocina» es una toma de encimera (C5), no la toma de la cocina (C3).
  { kind: "wetSocket", strong: false, pattern: /\b16 ?a\b.*\bcocina|\bcocina\b.*\b16 ?a\b/ },
  { kind: "washer", strong: false, pattern: /\b(lavadora\w*|lavavaj\w*|lavaplat\w*|termo|calentador\w*|washing|washer|dishwash\w*|water heater|20 ?a)\b/ },
  { kind: "dryer", strong: false, pattern: /\b(secadora\w*|dryer)\b/ },
  { kind: "cooker", strong: false, pattern: /\b(cocina\w*|horno\w*|vitro\w*|induccion|placa|encimera|cooker|oven|hob|25 ?a)\b/ },
  { kind: "heating", strong: false, pattern: /\b(calefac\w*|radiador\w*|emisor\w*|acumulador\w*|heating|heater|suelo radiante)\b/ },
  { kind: "airConditioning", strong: false, pattern: /\b(aire|climat\w*|a ?a|ac|split|bomba de calor|fancoil|fan coil|air con\w*|hvac|clima)\b/ },
  { kind: "automation", strong: false, pattern: /\b(domot\w*|automat\w*|alarma\w*|knx|sensor\w*|seguridad)\b/ },
  // Un punto de luz conmutado es un punto de luz, no un conmutador.
  { kind: "light", strong: true, pattern: /\b(punto\w* (de )?(luz|alumbrado)|punto ?luz|luminaria\w*|plafon\w*|downlight\w*|fluoresc\w*|ojo de buey|light ?point|lighting)\b/ },
  { kind: "switch", strong: true, pattern: /\b(interrupt\w*|conmut\w*|cruzamiento\w*|pulsador\w*|dimmer\w*|light ?switch)\b/ },
  { kind: "switch", strong: false, pattern: /\b(cruce|regulador\w*|switch\w*|int|conm|puls|detector\w*)\b/ },
  { kind: "wetSocket", strong: true, pattern: /\b((enchuf\w*|toma\w*|base\w*|tc) (de )?(bano\w*|bao|aseo\w*|humed\w*))\b/ },
  { kind: "socket", strong: true, pattern: /\b(enchuf\w*|schuko|toma\w* (de )?corriente|tomacorriente\w*|base\w* (de )?(enchufe|16)|socket\w*|outlet\w*|receptacle\w*)\b/ },
  { kind: "socket", strong: false, pattern: /\b(bases?|tomas?|tc|16 ?a|usb|frigo\w*|nevera|extractor\w*|campana)\b/ },
  { kind: "light", strong: false, pattern: /\b(luz|luces|lampara\w*|focos?|aplique\w*|led|leds|halogen\w*|pantalla\w*|light\w*|lamp\w*|pl|emergencia\w*|bombilla\w*|alumbrado|iluminac\w*)\b/ },
];

/** Palabras que dejan claro que el bloque es un símbolo de la instalación eléctrica. */
const ELECTRICAL_MARKER = /\b(elec\w*|toma\w*|enchuf\w*|tc|bases?|punto\w*|circuit\w*|mecanismo\w*|(10|16|20|25|32) ?a)\b/;

/** Circuito escrito en el nombre: "C2", "TOMA_C5", "CIRCUITO C10". */
const CIRCUIT_CODE = /\bc ?(1[0-2]|[1-9])\b/;

/** Tipo de punto que corresponde a un circuito indicado a mano. */
const KIND_BY_CIRCUIT: Record<string, PointKind> = {
  C1: "light",
  C2: "socket",
  C3: "cooker",
  C4: "washer",
  C5: "wetSocket",
  C6: "light",
  C7: "socket",
  C8: "heating",
  C9: "airConditioning",
  C10: "dryer",
  C11: "automation",
  C12: "wetSocket",
};

/** Circuito de la tabla de la ITC-BT-25 al que va cada tipo de punto. */
export const CIRCUIT_BY_KIND: Partial<Record<PointKind, DwellingCircuitCode>> = {
  light: "C1",
  switch: "C1",
  socket: "C2",
  wetSocket: "C5",
  cooker: "C3",
  washer: "C4",
  heating: "C8",
  airConditioning: "C9",
  dryer: "C10",
  automation: "C11",
};

export interface SymbolMatch {
  kind: PointKind;
  /** De dónde ha salido: nombre del bloque, sus atributos o la capa. */
  matchedBy: "block" | "attribute" | "layer";
}

function matchRules(normalized: string, electricalContext: boolean): PointKind | null {
  if (normalized === "") return null;
  const marked = electricalContext || ELECTRICAL_MARKER.test(normalized);
  for (const rule of SYMBOL_RULES) {
    if (!rule.pattern.test(normalized)) continue;
    if (rule.strong || marked) return rule.kind;
  }
  if (marked) {
    const circuit = CIRCUIT_CODE.exec(normalized);
    if (circuit) return KIND_BY_CIRCUIT[`C${circuit[1]}`] ?? null;
  }
  return null;
}

/**
 * Decide si una inserción de bloque es un símbolo eléctrico y de qué tipo.
 * Devuelve `null` si no se reconoce.
 */
export function classifySymbol(blockName: string, layer: string, attributes: Record<string, string> = {}): SymbolMatch | null {
  const role = classifyLayer(layer);
  // Lo que está en capas de mobiliario son dibujos de muebles y aparatos, no símbolos.
  if (role === "furniture") return null;
  const electricalLayer = role === "electrical";

  // Bloques de la biblioteca gratis: su nombre dice exactamente lo que son, en
  // cualquier capa. Los de edificio (CGP, contadores, recintos) no son puntos.
  const library = findLibraryBlock(blockName);
  if (library) {
    if ("point" in library.meaning) return { kind: library.meaning.point, matchedBy: "block" };
    if ("telecom" in library.meaning) return { kind: "telecom", matchedBy: "block" };
    return null;
  }

  const byBlock = matchRules(normalizeName(blockName), electricalLayer);
  if (byBlock) return { kind: byBlock, matchedBy: "block" };

  const attributeText = normalizeName(Object.values(attributes).join(" "));
  const byAttribute = matchRules(attributeText, electricalLayer);
  if (byAttribute) return { kind: byAttribute, matchedBy: "attribute" };

  if (electricalLayer) {
    const byLayer = layerPointKind(layer);
    if (byLayer) return { kind: byLayer, matchedBy: "layer" };
    // Capa con el circuito en el nombre: "ELEC-C3".
    const circuit = CIRCUIT_CODE.exec(normalizeName(layer));
    const byCircuit = circuit ? KIND_BY_CIRCUIT[`C${circuit[1]}`] : undefined;
    if (byCircuit) return { kind: byCircuit, matchedBy: "layer" };
  }
  return null;
}

/** Reglas que valen para deducir el tipo de punto solo por la capa ("ENCHUFES", "ALUMBRADO"). */
const LAYER_KIND_RULES: ReadonlyArray<{ kind: PointKind; pattern: RegExp }> = [
  { kind: "telecom", pattern: /\b(telecom\w*|ict|tv|datos|telefon\w*)\b/ },
  { kind: "panel", pattern: /\b(cuadros?)\b/ },
  { kind: "switch", pattern: /\b(interrupt\w*|conmut\w*|pulsador\w*)\b/ },
  { kind: "socket", pattern: /\b(enchuf\w*|tomas?|bases?|fuerza|tc|power|powr|socket\w*)\b/ },
  { kind: "light", pattern: /\b(alumbr\w*|ilumin\w*|lumin\w*|luz|luces|light\w*|lite)\b/ },
];

/** Tipo de punto que se deduce del nombre de una capa, o `null` si la capa es genérica. */
export function layerPointKind(layer: string): PointKind | null {
  const normalized = normalizeName(layer);
  for (const rule of LAYER_KIND_RULES) if (rule.pattern.test(normalized)) return rule.kind;
  return null;
}

/** Circuito escrito a mano en el nombre del bloque, en sus atributos o en la capa ("C5"), o `null`. */
export function explicitCircuit(blockName: string, layer: string, attributes: Record<string, string> = {}): string | null {
  for (const text of [blockName, Object.values(attributes).join(" "), layer]) {
    const match = CIRCUIT_CODE.exec(normalizeName(text));
    if (match) return `C${match[1]}`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Nombres de estancias
// ---------------------------------------------------------------------------

export type RoomType = "kitchen" | "bathroom" | "living" | "bedroom" | "hall" | "other";

// En castellano, inglés, catalán, gallego y euskera
const ROOM_RULES: ReadonlyArray<{ type: RoomType; pattern: RegExp }> = [
  { type: "bathroom", pattern: /\b(bano\w*|bao|aseo\w*|wc|lavabo|bath\w*|toilet\w*|ducha|bany\w*|bainu ?gela\w*|komunak?)\b/ },
  { type: "kitchen", pattern: /\b(cocina\w*|kitchen\w*|cuin(?:a|es)|sukalde\w*)\b/ },
  { type: "living", pattern: /\b(salon\w*|estar|comedor\w*|living|dining|sala|menjador\w*|egon ?gela\w*|jan ?gela\w*)\b/ },
  { type: "bedroom", pattern: /\b(dormitori\w*|habitacio\w*|hab|dorm|bedroom\w*|alcoba|suite|lo ?gela\w*)\b/ },
  { type: "hall", pattern: /\b(pasillo\w*|distribuidor\w*|vestibulo\w*|recibidor\w*|entrada|hall|corredor\w*|paso|passadis\w*|rebedor\w*|korridore\w*|pasabide\w*|sarrera)\b/ },
  {
    type: "other",
    pattern:
      /\b(terraza\w*|terrassa\w*|balcon\w*|balco|balkoi\w*|safareig\w*|rebost|traster|garatge|despatx|pati|porxo|eskegitoki\w*|lavadero\w*|tendedero\w*|galeria\w*|despensa\w*|trastero\w*|garaje\w*|garage|despacho\w*|estudio\w*|vestidor\w*|porche\w*|patio\w*|almacen\w*|oficina\w*|office|local\w*|cuarto\w*|room|store|laundry|tienda\w*|ventas?|exposicion\w*|archivo\w*|recepcion\w*|obrador\w*|trabajo|consulta\w*)\b/,
  },
];

/** Tipo de estancia que nombra un texto del plano, o `null` si el texto no es un nombre de estancia. */
export function classifyRoomLabel(text: string): RoomType | null {
  const normalized = normalizeName(text);
  // Textos largos son notas, no rótulos de estancia.
  if (normalized === "" || normalized.split(" ").length > 6) return null;
  for (const rule of ROOM_RULES) if (rule.pattern.test(normalized)) return rule.type;
  return null;
}

/** Estancias cuyas bases de enchufe van al circuito C5 (ITC-BT-25: baño y cuarto de cocina). */
export function isWetRoom(type: RoomType): boolean {
  return type === "bathroom" || type === "kitchen";
}
