// Catálogo de calculadoras: nombre, dirección, norma de referencia y estado.
// La portada, los índices de módulo y los enlaces relacionados salen de aquí.

import { AMPACITY_TABLES } from "@/lib/normativa/intensidades";

export type CalculatorCategory = "electricidad" | "ict";

/**
 * La calculadora de sección de cable (E2) necesita tablas de intensidades
 * admisibles. Desde el 15/12/2026 usa la tabla 1 de la ITC-BT-19, así que está
 * disponible. Si ese archivo se quedara sin tablas, se anunciaría como
 * "Próximamente" en la web publicada y en el ordenador (npm run dev)
 * funcionaría con unas tablas de prueba inventadas y un aviso.
 */
const cableSectionAvailable = AMPACITY_TABLES.length > 0 || process.env.NODE_ENV === "development";

/** Tema de la calculadora. Las listas ya no llevan icono; se conserva en el catálogo. */
export type CalculatorIcon =
  | "voltage-drop"
  | "cable"
  | "power"
  | "loads"
  | "circuits"
  | "earth"
  | "power-factor"
  | "solar"
  | "signal"
  | "outlets"
  | "conduits"
  | "fiber"
  | "units"
  | "satellite"
  | "ev-charging"
  | "document";

export interface CalculatorEntry {
  /** Código interno del documento de partida (E1, T3...). */
  code: string;
  category: CalculatorCategory;
  /** Parte final de la URL: /electricidad/caida-de-tension. */
  slug: string;
  /** Nombre corto para tarjetas y menús. */
  name: string;
  /** Título de la página, con la palabra clave. */
  title: string;
  description: string;
  /** Etiqueta de norma que se muestra a la vista: "REBT · ITC-BT-19". */
  norm: string;
  icon: CalculatorIcon;
  /** `true` cuando la página de la calculadora ya está publicada. */
  available: boolean;
  /** Palabras extra para el buscador de la portada. */
  keywords: string[];
}

export const categories: Record<
  CalculatorCategory,
  { name: string; path: string; norm: string; description: string }
> = {
  electricidad: {
    name: "Electricidad",
    path: "/electricidad",
    norm: "REBT · RD 842/2002",
    description:
      "Cálculos de baja tensión según el Reglamento Electrotécnico para Baja Tensión y sus instrucciones técnicas.",
  },
  ict: {
    name: "Telecomunicaciones (ICT)",
    path: "/ict",
    norm: "ICT · RD 346/2011",
    description:
      "Cálculos de infraestructuras comunes de telecomunicaciones según el reglamento de ICT y la Orden ITC/1644/2011.",
  },
};

export const calculators: CalculatorEntry[] = [
  {
    code: "E1",
    category: "electricidad",
    slug: "caida-de-tension",
    name: "Caída de tensión",
    title: "Calculadora de caída de tensión",
    description: "Caída en voltios y en % de una línea monofásica o trifásica, con el límite que le corresponde.",
    norm: "REBT · ITC-BT-19",
    icon: "voltage-drop",
    available: true,
    keywords: ["lga", "linea general de alimentacion", "cdt", "voltios", "porcentaje", "linea", "derivacion individual"],
  },
  {
    code: "E2",
    category: "electricidad",
    slug: "seccion-de-cable",
    name: "Sección de cable",
    title: "Calculadora de sección de cable",
    description: "Sección por intensidad admisible y por caída de tensión, al aire o enterrado, con la protección recomendada.",
    norm: "REBT · ITC-BT-19",
    icon: "cable",
    available: cableSectionAvailable,
    keywords: ["automatico", "conductor", "mm2", "intensidad admisible", "magnetotermico", "enterrado", "subterraneo", "aluminio", "agrupamiento", "derivacion individual", "lga"],
  },
  {
    code: "E3",
    category: "electricidad",
    slug: "potencia-intensidad-tension",
    name: "Potencia, intensidad y tensión",
    title: "Calculadora de potencia, intensidad y tensión",
    description: "Conversor rápido en las tres direcciones, en monofásico y trifásico, con cos φ.",
    norm: "Fórmulas generales",
    icon: "power",
    available: true,
    keywords: ["motor", "amperios", "vatios", "kw", "watios", "cos phi", "conversor"],
  },
  {
    code: "E4",
    category: "electricidad",
    slug: "prevision-de-cargas",
    name: "Previsión de cargas",
    title: "Calculadora de previsión de cargas",
    description: "Potencia prevista de una vivienda, de un edificio completo o de oficinas y naves, con su coeficiente de simultaneidad.",
    norm: "REBT · ITC-BT-10",
    icon: "loads",
    available: true,
    keywords: ["icp", "potencia contratada", "ascensor", "local", "electrificacion", "basica", "elevada", "simultaneidad", "edificio", "oficinas", "nave", "industria", "tarifa nocturna"],
  },
  {
    code: "E5",
    category: "electricidad",
    slug: "circuitos-vivienda",
    name: "Circuitos de una vivienda",
    title: "Calculadora de circuitos mínimos de una vivienda",
    description: "Circuitos C1 a C12 con sección, magnetotérmico, puntos máximos y diferenciales.",
    norm: "REBT · ITC-BT-25",
    icon: "circuits",
    available: true,
    keywords: ["automatico", "aire acondicionado", "termo", "vitroceramica", "c1", "c2", "c3", "c4", "c5", "cuadro", "diferencial", "pia"],
  },
  {
    code: "E8",
    category: "electricidad",
    slug: "etiquetas-cuadro",
    name: "Etiquetas del cuadro",
    title: "Etiquetas del cuadro eléctrico para imprimir",
    description: "Tira de etiquetas a tamaño real, leyenda de circuitos y placa del instalador, sacadas de los circuitos.",
    norm: "REBT · ITC-BT-26 y 28",
    icon: "circuits",
    available: true,
    keywords: ["etiqueta", "rotular", "placa", "cuadro", "leyenda", "imprimir", "pia", "diferencial", "iga"],
  },
  {
    code: "E10",
    category: "electricidad",
    slug: "recarga-vehiculo-electrico",
    name: "Recarga de vehículo eléctrico",
    title: "Calculadora de recarga de vehículo eléctrico",
    description: "Circuito C13 de una vivienda o previsión del garaje de un edificio, con protecciones y tomas.",
    norm: "REBT · ITC-BT-52",
    icon: "ev-charging",
    available: true,
    keywords: ["coche electrico", "ve", "wallbox", "c13", "punto de recarga", "spl", "garaje", "cargador"],
  },
  {
    code: "E11",
    category: "electricidad",
    slug: "diametro-de-tubo",
    name: "Diámetro de tubo",
    title: "Calculadora del diámetro de tubo (ITC-BT-21)",
    description: "Diámetro mínimo del tubo en superficie, empotrado o enterrado según los conductores y su sección.",
    norm: "REBT · ITC-BT-21",
    icon: "conduits",
    available: true,
    keywords: ["tubo", "corrugado", "canalizacion", "conducto", "diametro", "empotrado", "enterrado", "superficie"],
  },
  {
    code: "E12",
    category: "electricidad",
    slug: "mtd-o-proyecto",
    name: "¿Memoria o proyecto?",
    title: "¿Memoria técnica de diseño o proyecto? (ITC-BT-04)",
    description: "Dice si la instalación pide MTD o proyecto, y si necesita inspección inicial del organismo de control.",
    norm: "REBT · ITC-BT-04 · ITC-BT-05",
    icon: "document",
    available: true,
    keywords: ["mtd", "proyecto", "memoria tecnica", "oca", "inspeccion inicial", "legalizar", "boletin", "cie"],
  },
  {
    code: "E6",
    category: "electricidad",
    slug: "puesta-a-tierra",
    name: "Puesta a tierra",
    title: "Calculadora de puesta a tierra",
    description: "Resistencia estimada de picas, placas o conductor enterrado según el terreno.",
    norm: "REBT · ITC-BT-18",
    icon: "earth",
    available: true,
    keywords: ["pica", "picas", "electrodo", "placa", "anillo", "resistividad", "terreno", "ohmios", "toma de tierra", "telurometro"],
  },
  {
    code: "E7",
    category: "electricidad",
    slug: "factor-de-potencia",
    name: "Corrección del factor de potencia",
    title: "Calculadora de corrección del factor de potencia",
    description: "Kvar de la batería de condensadores, con tus medidas o con la factura, y lo que ahorras.",
    norm: "REBT · ITC-BT-43",
    icon: "power-factor",
    available: true,
    keywords: ["reactiva", "energia reactiva", "kvar", "condensadores", "cos phi", "coseno de fi", "bateria", "recargo", "factura"],
  },
  {
    code: "E9",
    category: "electricidad",
    slug: "autoconsumo-baterias",
    name: "Autoconsumo y baterías",
    title: "Calculadora de autoconsumo fotovoltaico y baterías",
    description: "Autoconsumo, excedentes, batería, ahorro y retorno; línea del inversor y trámites según la potencia.",
    norm: "RD 244/2019 · ITC-BT-40",
    icon: "solar",
    available: true,
    keywords: ["factura de luz", "fotovoltaica", "placas solares", "paneles", "inversor", "excedentes", "compensacion", "bateria", "kwp"],
  },
  {
    code: "T1",
    category: "ict",
    slug: "niveles-de-senal",
    name: "Niveles de señal en tomas",
    title: "Calculadora de niveles de señal en tomas de RTV",
    description: "Nivel en cada toma de la red de RTV, con la más favorable y la más desfavorable.",
    norm: "ICT · RD 346/2011",
    icon: "signal",
    available: true,
    keywords: ["rtv", "tdt", "dbuv", "atenuacion", "derivador", "cabecera", "antena"],
  },
  {
    code: "T2",
    category: "ict",
    slug: "tomas-por-vivienda",
    name: "Tomas y registros por vivienda",
    title: "Calculadora de tomas y registros por vivienda",
    description: "Registros de toma mínimos de pares trenzados, coaxial de TBA y coaxial de RTV.",
    norm: "ICT · RD 346/2011",
    icon: "outlets",
    available: true,
    keywords: ["fibra optica", "rj45", "coaxial", "pau", "registro", "estancias", "base de acceso"],
  },
  {
    code: "T3",
    category: "ict",
    slug: "canalizaciones",
    name: "Canalizaciones de la ICT",
    title: "Calculadora de canalizaciones de la ICT",
    description: "Tubos de cada canalización y medidas de arquetas, recintos y registros.",
    norm: "ICT · RD 346/2011",
    icon: "conduits",
    available: true,
    keywords: ["tubos", "canalizacion principal", "secundaria", "enlace", "registros", "arqueta", "RITI", "RITS", "RITU", "recinto", "PAU", "RTR"],
  },
  {
    code: "T4",
    category: "ict",
    slug: "balance-fibra-optica",
    name: "Fibra óptica",
    title: "Calculadora de fibra óptica",
    description: "Atenuación del edificio, potencia con divisores y número de fibras.",
    norm: "ICT · RD 346/2011",
    icon: "fiber",
    available: true,
    keywords: ["fibra", "balance", "potencia", "atenuacion", "conectores", "empalmes", "divisor", "splitter", "FTTH", "GPON", "ONT", "roseta", "dBm"],
  },
  {
    code: "T5",
    category: "ict",
    slug: "conversor-unidades-senal",
    name: "Conversor de unidades de señal",
    title: "Conversor de unidades de señal",
    description: "Conversión entre dBµV, dBmV, dBm y mW sobre 75 Ω.",
    norm: "Fórmulas generales",
    icon: "units",
    available: true,
    keywords: ["dbuv", "dbmv", "dbm", "mw", "75 ohmios", "decibelios"],
  },
  {
    code: "T6",
    category: "ict",
    slug: "orientacion-parabolica",
    name: "Orientar antena parabólica",
    title: "Calculadora de orientación de antena parabólica",
    description: "Azimut, elevación y giro del LNB para apuntar a Astra, Hispasat, Hot Bird y otros satélites.",
    norm: "Fórmulas generales",
    icon: "satellite",
    available: true,
    keywords: ["parabolica", "satelite", "azimut", "elevacion", "lnb", "skew", "polarizacion", "astra", "hispasat", "apuntar", "brujula"],
  },
];

/** Dirección de la página de una calculadora. */
export function calculatorPath(entry: CalculatorEntry): string {
  return `${categories[entry.category].path}/${entry.slug}`;
}

export function calculatorsByCategory(category: CalculatorCategory): CalculatorEntry[] {
  return calculators.filter((entry) => entry.category === category);
}

/** Quita tildes y pasa a minúsculas, para que el buscador no dependa de ellas. */
export function normalizeSearch(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[µμ]/g, "u")
    .replace(/²/g, "2")
    .replace(/(\d),(\d)/g, "$1.$2")
    .replace(/\b([a-z])\.\s*([a-z])\.\s*([a-z])\b\.?/g, "$1$2$3")
    .trim();
}

/** Las siglas y códigos se buscan completos para distinguir CIE de superficie y C1 de C13. */
export function matchesSearch(text: string, terms: string[]): boolean {
  const words = searchTerms(text);
  return terms.every((term) => {
    if (/^(cie|icc|icp|lga|iga|pia|ict|mtd|ve|[cet]\d+)$/.test(term)) return words.includes(term);
    return words.some((word) => word.startsWith(term));
  });
}

export function searchTerms(query: string): string[] {
  return normalizeSearch(query).match(/[a-z0-9]+(?:\.[0-9]+)?/g) ?? [];
}

/** Busca calculadoras por nombre, descripción, norma o palabras clave. */
export function searchCalculators(query: string): CalculatorEntry[] {
  const terms = searchTerms(query);
  if (terms.length === 0) return calculators;
  return calculators.filter((entry) => {
    const text = [entry.name, entry.title, entry.description, entry.norm, entry.code, ...entry.keywords].join(" ");
    // Una sección escrita junto a «cable» indica qué herramienta abrir, no un valor calculado.
    const queryTerms = entry.code === "E2" && terms.includes("cable")
      ? terms.filter((term) => !/^\d+(?:\.\d+)?(?:mm2?)?$/.test(term))
      : terms;
    return matchesSearch(text, queryTerms);
  });
}
