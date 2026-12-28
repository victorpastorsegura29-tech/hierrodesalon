// Guías: páginas que responden a preguntas concretas de instaladores
// («caída de tensión 2,5 mm² 30 m», «cómo hacer la MTD en Valencia»...).
// Sirven para que la web aparezca en esas búsquedas y llevan siempre a la
// herramienta que lo calcula.
//
// Regla del proyecto: ningún valor normativo se escribe a mano en los textos.
// Las cifras salen de /lib/normativa y de las mismas funciones que usan las
// calculadoras, así que si cambia un valor, cambia también la guía.
//
// BORRADOR: textos pendientes de revisión técnica. Cuando un profesional
// competente revise una guía, se rellena su `technicalReview` (fecha y quién):
// la página lo enseña aparte de la fecha de edición. Mientras no la haya, la
// guía dice solo «Actualizada el…», nunca «Revisada».

import { formatCompact, formatNumber } from "@/lib/formato";
import { VOLTAGE_DROP_LIMITS } from "@/lib/normativa/rebt";
import { DBUV_TO_DBM_OFFSET } from "@/lib/calc/unidades-senal";

const dwellingLimit = formatCompact(VOLTAGE_DROP_LIMITS.dwelling.percent);

export type GuideCategory = "electricidad" | "telecomunicaciones" | "documentos";

export interface GuideEntry {
  /** Dirección: /guias/<slug>. */
  slug: string;
  /** Titular (h1): la pregunta tal como la buscaría el instalador. */
  title: string;
  /** Título para Google, de menos de 60 caracteres contando « | InstalaCalc». */
  metaTitle: string;
  /** Descripción para Google: unos 150 caracteres. */
  description: string;
  category: GuideCategory;
  /** Norma de la que salen los datos, para la etiqueta de la cabecera. */
  norm: string;
  /** Herramienta que lo calcula: el botón principal de la guía. */
  tool: {
    href: string;
    label: string;
    /** Qué sale de la herramienta, si no es una calculadora con el paso a paso y su norma. */
    outcome?: string;
  };
  /** Fecha de la última edición del texto (AAAA-MM-DD). No es una revisión técnica. */
  updated: string;
  /** Revisión técnica por un profesional competente, si la hay. */
  technicalReview?: GuideTechnicalReview;
}

export interface GuideTechnicalReview {
  /** Fecha de la revisión (AAAA-MM-DD). */
  date: string;
  /** Quién la hizo: nombre y profesión o empresa. */
  by: string;
}

/** Una línea de fecha bajo el titular de la guía. */
export interface GuideDateLine {
  label: string;
  /** AAAA-MM-DD */
  date: string;
  by?: string;
}

/**
 * Fechas bajo el titular: la de la última edición y, si la hay, la de la
 * revisión técnica. Si el texto se cambió después de revisarlo, se dice, para
 * que se vea que la revisión es de una versión anterior.
 */
export function guideDateLines(guide: GuideEntry): GuideDateLine[] {
  const lines: GuideDateLine[] = [{ label: "Actualizada el", date: guide.updated }];
  const review = guide.technicalReview;
  if (review) {
    lines.push({
      label: review.date < guide.updated ? "Revisión técnica, anterior a los últimos cambios, el" : "Revisión técnica el",
      date: review.date,
      by: review.by,
    });
  }
  return lines;
}

export const GUIDE_CATEGORY_NAMES: Record<GuideCategory, string> = {
  electricidad: "Electricidad (REBT)",
  telecomunicaciones: "Telecomunicaciones (ICT)",
  documentos: "Papeleo e inspecciones",
};

export const GUIDES_PATH = "/guias";

export const guides: GuideEntry[] = [
  {
    slug: "caida-de-tension-cable-2-5-mm2",
    title: "Caída de tensión de un cable de 2,5\u00a0mm²: tabla por metros",
    metaTitle: "Caída de tensión cable 2,5 mm² por metros",
    description:
      `Cuánto cae la tensión en un cable de 2,5 mm² a 10, 20, 30, 40 y 50 m con 10 y 16 A, y hasta qué longitud cumple el ${dwellingLimit} % de una vivienda.`,
    category: "electricidad",
    norm: "REBT · ITC-BT-19",
    tool: { href: "/electricidad/caida-de-tension", label: "Calcular mi caída de tensión" },
    updated: "2026-12-16",
  },
  {
    slug: "longitud-maxima-cable-segun-seccion",
    title: "Longitud máxima de un cable según su sección (1,5 a 10\u00a0mm²)",
    metaTitle: "Longitud máxima de cable según la sección",
    description:
      "Hasta cuántos metros llega cada circuito de una vivienda (C1 a C5) sin pasar de la caída de tensión del REBT, con la sección y el automático de la ITC-BT-25.",
    category: "electricidad",
    norm: "REBT · ITC-BT-19 · ITC-BT-25",
    tool: { href: "/electricidad/caida-de-tension", label: "Calcular la longitud máxima" },
    updated: "2026-12-16",
  },
  {
    slug: "caida-de-tension-maxima-permitida-rebt",
    title: "Caída de tensión máxima permitida por el REBT: tabla por tramos",
    metaTitle: "Caída de tensión máxima permitida (REBT)",
    description:
      "Límites de caída de tensión en vivienda, alumbrado, fuerza, derivación individual y LGA, en % y en voltios, y cuándo se puede compensar un tramo con otro.",
    category: "electricidad",
    norm: "REBT · ITC-BT-19 · ITC-BT-15 · ITC-BT-14",
    tool: { href: "/electricidad/caida-de-tension", label: "Comprobar mi línea" },
    updated: "2026-12-25",
  },
  {
    slug: "seccion-de-cable-segun-potencia",
    title: "Qué sección de cable poner según la potencia (kW) y los metros",
    metaTitle: "Sección de cable según los kW: tabla",
    description:
      "Tabla de sección de cable de cobre según los kW y la distancia, en monofásica y trifásica, con la intensidad y el automático que le toca a cada una.",
    category: "electricidad",
    norm: "REBT · ITC-BT-19 · ITC-BT-25",
    tool: { href: "/electricidad/seccion-de-cable", label: "Calcular la sección de mi línea" },
    updated: "2026-12-25",
  },
  {
    slug: "diametro-de-tubo-segun-cables",
    title: "Diámetro de tubo según el número de cables y su sección: tablas",
    metaTitle: "Diámetro de tubo según los cables: tablas",
    description:
      "Qué tubo poner para 2, 3, 4 o 5 cables de 1,5 a 50 mm², empotrado, en superficie o enterrado, con las tablas de la ITC-BT-21 y qué hacer si no llegan.",
    category: "electricidad",
    norm: "REBT · ITC-BT-21 · ITC-BT-25",
    tool: { href: "/electricidad/diametro-de-tubo", label: "Calcular el tubo de mi línea" },
    updated: "2026-12-25",
  },
  {
    slug: "toma-de-tierra-vivienda-ohmios-picas",
    title: "Toma de tierra: cuántos ohmios tiene que dar y cuántas picas poner",
    metaTitle: "Toma de tierra: ohmios y número de picas",
    description:
      "Qué resistencia de tierra buscar en una vivienda o un edificio, qué admite el diferencial y cuántas picas de 2 m hacen falta según el terreno.",
    category: "electricidad",
    norm: "REBT · ITC-BT-18 · ITC-BT-26",
    tool: { href: "/electricidad/puesta-a-tierra", label: "Calcular mi puesta a tierra" },
    updated: "2026-12-25",
  },
  {
    slug: "circuitos-vivienda-electrificacion-basica-elevada",
    title: "Circuitos de una vivienda: electrificación básica y elevada",
    metaTitle: "Circuitos de una vivienda: básica y elevada",
    description:
      "Qué circuitos lleva una vivienda (C1 a C12), con qué sección, automático y tubo, y cuándo pasa a electrificación elevada según la ITC-BT-25.",
    category: "electricidad",
    norm: "REBT · ITC-BT-10 · ITC-BT-25",
    tool: { href: "/electricidad/circuitos-vivienda", label: "Sacar los circuitos de mi vivienda" },
    updated: "2026-12-28",
  },
  {
    slug: "cuadro-electrico-vivienda-que-lleva",
    title: "Cuadro eléctrico de una vivienda: qué lleva, dónde va y cuántos diferenciales",
    metaTitle: "Cuadro eléctrico de vivienda: qué lleva",
    description:
      "Qué lleva el cuadro de una vivienda (IGA, diferenciales y un PIA por circuito), a qué altura va, qué caja pide el REBT y qué pone la placa del instalador.",
    category: "electricidad",
    norm: "REBT · ITC-BT-17 · ITC-BT-25 · ITC-BT-26",
    tool: {
      href: "/cuadro",
      label: "Montar y cablear mi cuadro",
      outcome: "Elige las estancias de la vivienda, cablea el cuadro y comprueba el reparto de los circuitos.",
    },
    updated: "2026-12-28",
  },
  {
    slug: "prevision-de-cargas-edificio-viviendas",
    title: "Previsión de cargas de un edificio de viviendas: ejemplo resuelto",
    metaTitle: "Previsión de cargas de un edificio: ejemplo",
    description:
      "Cómo se calcula la potencia de un edificio según la ITC-BT-10: viviendas con su coeficiente de simultaneidad, servicios generales, locales y garaje.",
    category: "electricidad",
    norm: "REBT · ITC-BT-10",
    tool: { href: "/electricidad/prevision-de-cargas", label: "Calcular la previsión de mi edificio" },
    updated: "2026-12-28",
  },
  {
    slug: "punto-de-recarga-coche-electrico-garaje",
    title: "Punto de recarga de coche eléctrico en el garaje: qué pide la ITC-BT-52",
    metaTitle: "Recarga de coche eléctrico en el garaje",
    description:
      "Potencias del circuito C13, sección mínima, caída de tensión, diferencial, tipo de conector y previsión de cargas para garajes, según la ITC-BT-52.",
    category: "electricidad",
    norm: "REBT · ITC-BT-52 · ITC-BT-10",
    tool: { href: "/electricidad/recarga-vehiculo-electrico", label: "Calcular el punto de recarga" },
    updated: "2026-12-28",
  },
  {
    slug: "memoria-tecnica-de-diseno-comunitat-valenciana",
    title: "Cómo hacer la memoria técnica de diseño (MTD) en la Comunitat Valenciana",
    metaTitle: "Cómo hacer la MTD en la Comunitat Valenciana",
    description:
      "Qué es la MTD, cuándo basta y cuándo hace falta proyecto, qué tiene que llevar según la ITC-BT-04 y cómo se presenta con el impreso de la Generalitat.",
    category: "documentos",
    norm: "REBT · ITC-BT-04",
    tool: {
      href: "/documentos",
      label: "Hacer la memoria técnica",
      outcome: "Mete los datos de tu instalación y salen la memoria, los cálculos y el esquema unifilar.",
    },
    updated: "2026-12-28",
  },
  {
    slug: "inspeccion-periodica-instalacion-electrica",
    title: "Inspección de la instalación eléctrica: cuándo toca y cada cuánto",
    metaTitle: "Inspección eléctrica: cuándo y cada cuánto",
    description:
      "Qué instalaciones pasan inspección inicial de un organismo de control y cada cuántos años toca la periódica, según el apartado 4 de la ITC-BT-05.",
    category: "documentos",
    norm: "REBT · ITC-BT-05",
    tool: {
      href: "/agenda",
      label: "Llevar las inspecciones en la agenda",
      outcome: "Apunta la instalación y la fecha de su certificado, y la agenda calcula cuándo le toca la inspección.",
    },
    updated: "2026-12-16",
  },
  {
    slug: "acta-de-pruebas-instalacion-electrica",
    title: "Acta de pruebas de la instalación eléctrica: qué medir y con qué valores",
    metaTitle: "Acta de pruebas eléctricas: qué medir",
    description:
      "Las pruebas antes de firmar el boletín: aislamiento, continuidad del conductor de protección, tierra y diferenciales, y lo que pide el REBT en cada una.",
    category: "documentos",
    norm: "REBT · ITC-BT-19 · ITC-BT-18 · ITC-BT-24",
    tool: {
      href: "/acta-pruebas",
      label: "Hacer el acta en el móvil",
      outcome: "Apunta lo que mides y el acta lo compara con los valores que pide el reglamento.",
    },
    updated: "2026-12-22",
  },
  {
    slug: "parte-de-trabajo-electricista",
    title: "Parte de trabajo del electricista: qué apuntar y cómo hacerlo firmar",
    metaTitle: "Parte de trabajo del electricista: qué poner",
    description:
      "Qué apuntar en el parte de trabajo de una obra (lo hecho, lo pendiente, las horas y el material) y cómo hacer que el cliente lo firme en el móvil.",
    category: "documentos",
    norm: "Sin norma específica",
    tool: {
      href: "/partes",
      label: "Hacer un parte con firma",
      outcome: "Apunta lo hecho, las horas y el material, y el cliente firma en la pantalla.",
    },
    updated: "2026-12-22",
  },
  {
    slug: "como-se-hace-una-ict-paso-a-paso",
    title: "Cómo se hace una ICT paso a paso: papeles, montaje y medidas",
    metaTitle: "Cómo se hace una ICT: papeles y montaje",
    description:
      "Quién firma cada papel de una ICT, en qué orden se monta, de la arqueta de entrada a las antenas, y qué se mide al acabar, según el reglamento y su orden.",
    category: "telecomunicaciones",
    norm: "ICT · RD 346/2011 · Orden ITC/1644/2011",
    tool: {
      href: "/planos",
      label: "Sacar la red de mi edificio desde el plano",
      outcome: "Sube el plano del edificio y sale su red de telecomunicaciones, con el material y el montaje paso a paso.",
    },
    updated: "2026-12-28",
  },
  {
    slug: "nivel-de-senal-tdt-en-la-toma",
    title: "Nivel de señal de TDT en la toma: mínimo y máximo",
    metaTitle: "Nivel de señal TDT en la toma: mínimo y máximo",
    description:
      "Entre cuántos dBµV tiene que llegar la televisión digital terrestre a cada toma según el reglamento de ICT, y cómo se calcula la toma peor y la mejor.",
    category: "telecomunicaciones",
    norm: "ICT · RD 346/2011",
    tool: { href: "/ict/niveles-de-senal", label: "Calcular los niveles de mi edificio" },
    updated: "2026-12-16",
  },
  {
    slug: "tomas-tv-y-datos-por-vivienda-ict",
    title: "Cuántas tomas de TV y de datos lleva una vivienda (ICT)",
    metaTitle: "Tomas de TV y datos por vivienda (ICT)",
    description:
      "Registros de toma mínimos de una vivienda según el reglamento de ICT: pares trenzados, coaxial de RTV y de TBA, fibra y toma configurable, con un ejemplo.",
    category: "telecomunicaciones",
    norm: "ICT · RD 346/2011 · Orden ECE/983/2019",
    tool: { href: "/ict/tomas-por-vivienda", label: "Contar las tomas de mi vivienda" },
    updated: "2026-12-16",
  },
  {
    slug: "cuadro-de-telecomunicaciones-vivienda",
    title: "Cuadro de telecomunicaciones de una vivienda (RTR): medidas y qué lleva",
    metaTitle: "Cuadro de telecomunicaciones de vivienda",
    description:
      "Medidas mínimas de la caja de telecomunicaciones de una vivienda, enchufes, ventilación, altura y tubos que entran y salen, según el reglamento de ICT.",
    category: "telecomunicaciones",
    norm: "ICT · RD 346/2011",
    tool: { href: "/ict/canalizaciones", label: "Calcular las canalizaciones del edificio" },
    updated: "2026-12-25",
  },
  {
    slug: "orientar-parabolica-astra-hispasat",
    title: "Orientar la parabólica a Astra e Hispasat: tabla por ciudades",
    metaTitle: "Orientar parabólica a Astra e Hispasat",
    description:
      "Azimut, elevación y giro del LNB para apuntar a Astra 19,2° E e Hispasat 30° O desde las principales ciudades de España, calculados con la misma fórmula.",
    category: "telecomunicaciones",
    norm: "Geometría de la órbita geoestacionaria",
    tool: { href: "/ict/orientacion-parabolica", label: "Calcular desde mi ubicación" },
    updated: "2026-12-28",
  },
  {
    slug: "pasar-dbuv-a-dbm",
    title: "Pasar de dBµV a dBm y dBmV en 75\u00a0Ω: fórmula y tabla",
    metaTitle: "Pasar de dBµV a dBm y dBmV (75 Ω): tabla",
    description:
      `La fórmula para pasar de dBµV a dBm y a dBmV en una red de 75 Ω, por qué la diferencia es de ${formatNumber(DBUV_TO_DBM_OFFSET, 2)} dB y una tabla con los niveles más habituales.`,
    category: "telecomunicaciones",
    norm: "ICT · 75 Ω",
    tool: { href: "/ict/conversor-unidades-senal", label: "Convertir otro nivel" },
    updated: "2026-12-16",
  },
];

export function guidePath(guide: GuideEntry): string {
  return `${GUIDES_PATH}/${guide.slug}`;
}

/** Imagen al compartir de la guía (la genera scripts/og/generar-og.cjs en public/og/guias). */
export function guideImagePath(guide: GuideEntry): string {
  return `/og/guias/${guide.slug}.png`;
}

/**
 * Otras guías del mismo tema: las que siguen a esta en la lista y, al llegar al
 * final, otra vez desde el principio. Así todas reciben enlaces de otras guías,
 * también las últimas (antes salían siempre las tres primeras del tema).
 */
export function relatedGuides(guide: GuideEntry, count = 4): GuideEntry[] {
  const sameTopic = guides.filter((other) => other.category === guide.category);
  const position = sameTopic.findIndex((other) => other.slug === guide.slug);
  return [...sameTopic.slice(position + 1), ...sameTopic.slice(0, position)].slice(0, count);
}

/** Guías que llevan a una herramienta (para enlazarlas desde su página). */
export function guidesForTool(toolPath: string): GuideEntry[] {
  return guides.filter((guide) => guide.tool.href === toolPath);
}
