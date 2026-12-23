// Direcciones del Catastro: cómo se le pregunta (mayúsculas, sin tildes y con
// sus nombres de provincia) y cómo se escribe lo que contesta en un impreso.

/**
 * Nombre de cada provincia en el servicio del Catastro, por su código del INE
 * (respuesta de ObtenerProvincias del 23-dic-2026). Faltan Álava, Gipuzkoa,
 * Bizkaia y Navarra, que tienen catastro propio.
 */
export const CADASTRE_PROVINCES: Readonly<Record<string, string>> = {
  "02": "ALBACETE", "03": "ALACANT", "04": "ALMERIA", "05": "AVILA", "06": "BADAJOZ", "07": "ILLES BALEARS", "08": "BARCELONA", "09": "BURGOS",
  "10": "CACERES", "11": "CADIZ", "12": "CASTELLO", "13": "CIUDAD REAL", "14": "CORDOBA", "15": "A CORUÑA", "16": "CUENCA", "17": "GIRONA",
  "18": "GRANADA", "19": "GUADALAJARA", "21": "HUELVA", "22": "HUESCA", "23": "JAEN", "24": "LEON", "25": "LLEIDA", "26": "LA RIOJA",
  "27": "LUGO", "28": "MADRID", "29": "MALAGA", "30": "MURCIA", "32": "OURENSE", "33": "ASTURIAS", "34": "PALENCIA", "35": "LAS PALMAS",
  "36": "PONTEVEDRA", "37": "SALAMANCA", "38": "S.C. TENERIFE", "39": "CANTABRIA", "40": "SEGOVIA", "41": "SEVILLA", "42": "SORIA", "43": "TARRAGONA",
  "44": "TERUEL", "45": "TOLEDO", "46": "VALENCIA", "47": "VALLADOLID", "49": "ZAMORA", "50": "ZARAGOZA", "51": "CEUTA", "52": "MELILLA",
};

/** Provincias con catastro propio, donde este servicio no llega. */
export const FORAL_PROVINCES: Readonly<Record<string, string>> = { "01": "Álava", "20": "Gipuzkoa", "31": "Navarra", "48": "Bizkaia" };

/**
 * Tipos de vía del Catastro (anexo II de su guía de servicios web, v2.6). Los
 * que valen para dos cosas llevan las dos: «CR» es carretera, y también la
 * Carrera de San Jerónimo.
 */
const STREET_TYPES: Readonly<Record<string, ReadonlyArray<string>>> = {
  AC: ["Acceso"], AG: ["Agregado"], AL: ["Alameda", "Aldea"], AN: ["Andador"], AR: ["Área", "Arrabal"], AU: ["Autopista"], AV: ["Avenida"], AY: ["Arroyo"],
  BJ: ["Bajada"], BL: ["Bloque"], BO: ["Barrio"], BR: ["Barranco"], CA: ["Cañada"], CG: ["Colegio", "Cigarral"], CH: ["Chalet"], CI: ["Cinturón"],
  CJ: ["Calleja", "Callejón"], CL: ["Calle"], CM: ["Camino", "Carmen"], CN: ["Colonia"], CO: ["Concejo", "Colegio"], CP: ["Campa", "Campo"],
  CR: ["Carretera", "Carrera"], CS: ["Caserío"], CT: ["Cuesta", "Costanilla"], CU: ["Conjunto"], CY: ["Caleya"], CZ: ["Callizo"], DS: ["Diseminado"],
  ED: ["Edificio"], EM: ["Extramuros"], EN: ["Entrada", "Ensanche"], ER: ["Extrarradio"], ES: ["Escalinata"], EX: ["Explanada"], FC: ["Ferrocarril"],
  FN: ["Finca"], GL: ["Glorieta"], GR: ["Grupo"], GV: ["Gran Vía"], HT: ["Huerta", "Huerto"], JR: ["Jardines"], LD: ["Lado", "Ladera"], LG: ["Lugar"],
  MA: ["Malecón"], MC: ["Mercado"], ML: ["Muelle"], MT: ["Monte"], MZ: ["Manzana"], PB: ["Poblado"], PC: ["Placeta"], PD: ["Partida"], PI: ["Particular"],
  PJ: ["Pasaje", "Pasadizo"], PL: ["Polígono"], PQ: ["Parque", "Parroquia"], PR: ["Prolongación"], PS: ["Paseo"], PT: ["Puente"], PU: ["Pasadizo"],
  PZ: ["Plaza"], QT: ["Quinta"], RB: ["Rambla"], RC: ["Rincón", "Rinconada"], RD: ["Ronda"], RM: ["Ramal"], RP: ["Rampa"], RR: ["Riera"], RU: ["Rúa"],
  SC: ["Sector"], SD: ["Senda"], SL: ["Solar"], SU: ["Subida"], TO: ["Torrente"], TR: ["Travesía"], UR: ["Urbanización"], VA: ["Valle"], VI: ["Vía"],
  VL: ["Vial"], VR: ["Vereda"],
};

/** Maneras corrientes de escribir el tipo de vía que no son su nombre entero. */
const TYPE_ALIASES: Readonly<Record<string, readonly [code: string, name: string]>> = {
  C: ["CL", "Calle"], "C/": ["CL", "Calle"], CALLE: ["CL", "Calle"], CARRER: ["CL", "Calle"],
  AV: ["AV", "Avenida"], AVD: ["AV", "Avenida"], AVDA: ["AV", "Avenida"], AVINGUDA: ["AV", "Avenida"],
  PZA: ["PZ", "Plaza"], PLZA: ["PZ", "Plaza"], PZ: ["PZ", "Plaza"], PL: ["PZ", "Plaza"], PLACA: ["PZ", "Plaza"], PRAZA: ["PZ", "Plaza"],
  PASEO: ["PS", "Paseo"], PSO: ["PS", "Paseo"], PS: ["PS", "Paseo"], PASSEIG: ["PS", "Paseo"], CTRA: ["CR", "Carretera"], CRTA: ["CR", "Carretera"], CARRETERA: ["CR", "Carretera"],
  CNO: ["CM", "Camino"], CAMI: ["CM", "Camino"], URB: ["UR", "Urbanización"], TRV: ["TR", "Travesía"], TRVA: ["TR", "Travesía"], GTA: ["GL", "Glorieta"], RDA: ["RD", "Ronda"],
  PJE: ["PJ", "Pasaje"], PSJE: ["PJ", "Pasaje"], RUA: ["RU", "Rúa"],
};

/** Palabras que unen un nombre y no sirven para buscarlo. */
const PARTICLES = new Set(["DE", "DEL", "LA", "LAS", "LOS", "EL", "D", "L", "DELS", "LES", "ELS", "DA", "DO", "DOS", "DAS", "I", "Y", "E", "SA", "ES"]);

/** Para preguntar y comparar: mayúsculas y sin tildes, con la Ñ y la Ç en su sitio. */
export function plain(text: string): string {
  return text
    .trim()
    .toLocaleUpperCase("es")
    .normalize("NFD")
    .replace(/(N)\u0303/g, "Ñ")
    .replace(/(C)\u0327/g, "Ç")
    .replace(/\p{M}/gu, "")
    .replace(/[’`´]/g, "'")
    .replace(/\s+/g, " ")
    .normalize("NFC");
}

/** Palabras con significado de un nombre, sin artículos ni preposiciones. */
export function significantWords(text: string): string[] {
  const words = plain(text).split(/[^0-9A-ZÑÇ]+/).filter(Boolean);
  const kept = words.filter((word) => !PARTICLES.has(word));
  return kept.length > 0 ? kept : words;
}

/** Si dos nombres son el mismo sin contar tildes, artículos ni mayúsculas. */
export function sameName(a: string, b: string): boolean {
  const first = significantWords(a);
  return first.length > 0 && first.join(" ") === significantWords(b).join(" ");
}

export interface TypedAddress {
  /** Tipo de vía del Catastro, si se reconoce. */
  type: string | null;
  /** Tipo de vía como se escribiría en el impreso: «Calle», «Carrera»... */
  typeName: string | null;
  name: string;
  number: string;
}

function readType(address: string): { code: string; name: string; rest: string } | null {
  const text = address.replace(/\s+/g, " ");
  const slash = /^c\/\s*/i.exec(text);
  if (slash) return { code: "CL", name: "Calle", rest: text.slice(slash[0].length) };
  const match = /^([^\s.,/]+)\.?\s+(.*)$/.exec(text);
  if (!match) return null;
  const word = plain(match[1]);
  const second = /^([^\s.,/]+)\s+(.*)$/.exec(match[2]);
  // «Gran Vía 28» es el nombre entero; «Gran Vía de Colón», tipo y nombre
  if (word === "GRAN" && second && plain(second[1]) === "VIA" && !/^(?:\d|n[.º°])/i.test(second[2])) return { code: "GV", name: "Gran Vía", rest: second[2] };
  const alias = TYPE_ALIASES[word];
  if (alias) return { code: alias[0], name: alias[1], rest: match[2] };
  for (const [code, names] of Object.entries(STREET_TYPES)) {
    const name = names.find((candidate) => plain(candidate) === word);
    if (name) return { code, name, rest: match[2] };
  }
  return null;
}

const NUMBER_MARK = String.raw`(?:n(?:[.º°o]|úm|um)*[.\s]*)?`;
/** Lo que puede ir detrás del número sin ser parte del nombre de la calle. */
const AFTER_NUMBER = String.raw`(?:\s*(?:bis|dup(?:licado)?|[a-z])\b)?(?:\s*[-–/]\s*\d{1,4})?(?:\s+(?:bajos?|bj|izda?|dcha?|piso|planta|puerta|pta|esc(?:alera)?|local|nave|portal|ático|atico|\d{1,2}\s*[.]?[ºª°]).*)?`;

/** Separa «C/ Mayor, n.º 3, 2.º B» en tipo de vía, nombre y número. Lo que no se entiende se deja en el nombre. */
export function readAddress(text: string): TypedAddress {
  const type = readType(text.trim());
  const rest = (type?.rest ?? text).trim();
  const base = { type: type?.code ?? null, typeName: type?.name ?? null };
  const [first, ...others] = rest.split(",").map((part) => part.trim());
  const inside = new RegExp(String.raw`^(.*?\D)\s+${NUMBER_MARK}(\d{1,4})${AFTER_NUMBER}$`, "iu").exec(first);
  if (inside) return { ...base, name: inside[1].trim(), number: String(Number(inside[2])) };
  const after = new RegExp(String.raw`^${NUMBER_MARK}(\d{1,4})\b`, "iu").exec(others[0] ?? "");
  return { ...base, name: first.replace(/\s+s\/n\.?$/i, ""), number: after ? String(Number(after[1])) : "" };
}

/** Nombre para buscar una vía: sin artículos al principio, que el Catastro suele quitar. */
export function streetQuery(name: string): string {
  const words = plain(name).replace(/[.,;:]/g, " ").split(/\s+/).filter(Boolean);
  while (words.length > 1 && PARTICLES.has(words[0].replace(/'$/, ""))) words.shift();
  return words.join(" ").replace(/^(?:D|L)'/, "");
}

const LOWER_WORDS = new Set(["de", "del", "la", "las", "los", "el", "y", "e", "i", "en", "al", "a", "dels", "les", "els", "da", "do", "dos", "das"]);
const ROMAN = /^(?=[ivxlc])(?:x[cl]|l?x{0,3})(?:i[xv]|v?i{0,3})$/i;

function capital(word: string): string {
  return word.charAt(0).toLocaleUpperCase("es") + word.slice(1);
}

/** «SANTA CRUZ DE LA PALMA» → «Santa Cruz de la Palma»; «JUAN XXIII» se queda con sus números. */
export function titleCase(text: string): string {
  // El artículo detrás y entre paréntesis pasa delante: «CORUÑA (A)»
  const ordered = text.trim().replace(/^(.*?)\s*\((EL|LA|LOS|LAS|A|O|AS|OS|ELS|LES|SA|ES)\)$/i, "$2 $1");
  return ordered
    .toLocaleLowerCase("es")
    .split(/(\s+|-|\/|\()/)
    .map((word, index) => {
      if (word.length > 1 && ROMAN.test(word)) return word.toLocaleUpperCase("es");
      // «de» va en minúscula también al principio: detrás del tipo de vía, «Calle de Alcalá»
      if ((index > 0 && LOWER_WORDS.has(word)) || word === "de" || word === "del") return word;
      const elided = /^([dl])'(.+)$/.exec(word);
      if (elided) return `${index > 0 || elided[1] === "d" ? elided[1] : "L"}'${capital(elided[2])}`;
      return capital(word);
    })
    .join("");
}

/**
 * Un nombre del Catastro para el impreso. El Catastro escribe sin tildes: si
 * es el mismo que ha escrito el usuario, se respeta el del usuario, que sí
 * las lleva.
 */
export function readableName(official: string, typed = ""): string {
  const [written, name] = [plain(typed), plain(official)];
  // También vale el del usuario si es el mismo con su artículo: «de Alcalá»
  const respected = written !== "" && (written === name || (written.length >= name.length && sameName(typed, official)));
  return titleCase(respected ? typed : official);
}

/** Tipo de vía para el impreso. Si vale para dos cosas y no se sabe cuál es, la abreviatura. */
export function streetTypeName(code: string, typedName: string | null = null): string {
  const names = STREET_TYPES[code.toUpperCase()];
  if (!names) return code;
  if (typedName && names.includes(typedName)) return typedName;
  return names.length === 1 ? names[0] : capital(code.toLowerCase()) + ".";
}

export interface InteriorParts {
  block?: string;
  stair?: string;
  floor?: string;
  door?: string;
}

const FLOOR_NAMES: Readonly<Record<string, string>> = { BJ: "planta baja", "00": "planta baja", "0": "planta baja", SM: "semisótano", SS: "semisótano", EN: "entreplanta", PR: "planta principal", AT: "ático" };

function floorName(code: string): string {
  const known = FLOOR_NAMES[code];
  if (known) return known;
  if (/^-\d+$/.test(code)) return `sótano ${Number(code.slice(1))}`;
  return `planta ${/^\d+$/.test(code) ? Number(code) : code}`;
}

/**
 * Escalera, planta y puerta en palabras. Cuando el inmueble es el edificio
 * entero, el Catastro reparte la palabra «TODOS» (o «SUELO») entre esas tres
 * casillas: ahí no hay nada que poner.
 */
export function interiorText({ block = "", stair = "", floor = "", door = "" }: InteriorParts): string {
  if (["TODOS", "SUELO"].includes(`${stair}${floor}${door}`.toUpperCase())) return "";
  const short = (code: string) => (/^\d+$/.test(code) ? String(Number(code)) : code);
  return [block && `bloque ${short(block)}`, stair && `esc. ${short(stair)}`, floor && floorName(floor.toUpperCase()), door && `pta. ${short(door)}`].filter(Boolean).join(", ");
}
