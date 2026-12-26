// Textos oficiales en el BOE de las normas que nombran las herramientas y las
// guías. Identificadores y anclas comprobados en boe.es el 22/12/2026:
//  - REBT, RD 842/2002: BOE-A-2002-18099 (texto consolidado; cada ITC-BT
//    tiene el ancla «#ib-NN», p. ej. #ib-19 para la ITC-BT-19).
//  - ICT, RD 346/2011: BOE-A-2011-5834.
//  - Orden ECE/983/2019 (cambia anexos de la ICT): BOE-A-2019-14070.
//  - Orden ITC/1644/2011 (desarrolla la ICT: proyecto, replanteo, boletín y
//    protocolo de pruebas): BOE-A-2011-10457, comprobado el 26/12/2026.
//  - Autoconsumo, RD 244/2019: BOE-A-2019-5089.
//  - Conexión a red de pequeña potencia, RD 1699/2011: BOE-A-2011-19242.
// Aquí no hay ningún valor normativo: solo dónde leer el texto.

/** Un enlace al texto oficial. */
export interface NormSource {
  /** Nombre corto que se lee en el enlace: "REBT, ITC-BT-19". */
  label: string;
  href: string;
}

const BOE = "https://www.boe.es/buscar/act.php?id=";

const REBT_ID = "BOE-A-2002-18099";

/** Normas que no son el REBT, en el orden en que se enseñan. */
const OTHER_SOURCES: ReadonlyArray<{ matches: RegExp; source: NormSource }> = [
  { matches: /\bICT\b|RD 346\/2011/, source: { label: "ICT, RD 346/2011", href: `${BOE}BOE-A-2011-5834` } },
  { matches: /ECE\/983\/2019/, source: { label: "Orden ECE/983/2019", href: `${BOE}BOE-A-2019-14070` } },
  { matches: /ITC\/1644\/2011/, source: { label: "Orden ITC/1644/2011", href: `${BOE}BOE-A-2011-10457` } },
  { matches: /RD 244\/2019/, source: { label: "RD 244/2019", href: `${BOE}BOE-A-2019-5089` } },
  { matches: /RD 1699\/2011/, source: { label: "RD 1699/2011", href: `${BOE}BOE-A-2011-19242` } },
];

/**
 * Primera ITC-BT que nombra la etiqueta, en dos cifras: "ITC-BT-04, 05 y 25"
 * da "04"; "ITC-BT-15 y 25" da "15".
 */
function firstItc(norm: string): string | null {
  const match = /ITC-BT-(\d{2})/.exec(norm);
  return match ? match[1] : null;
}

/**
 * Enlaces al BOE de las normas de una etiqueta ("REBT · ITC-BT-19 · ITC-BT-25").
 * El REBT abre en la primera ITC que se nombra. Las etiquetas sin norma
 * ("Fórmulas generales") no dan ningún enlace.
 */
export function normSources(norm: string): NormSource[] {
  const sources: NormSource[] = [];
  const itc = firstItc(norm);
  if (/REBT|ITC-BT-|RD 842\/2002/.test(norm)) {
    sources.push({
      label: itc ? `REBT, ITC-BT-${itc}` : "REBT",
      href: `${BOE}${REBT_ID}${itc ? `#ib-${Number(itc)}` : ""}`,
    });
  }
  for (const { matches, source } of OTHER_SOURCES) {
    if (matches.test(norm)) sources.push(source);
  }
  return sources;
}
