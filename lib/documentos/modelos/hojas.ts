// Hojas propias, comunes a todas las comunidades: el esquema unifilar, los
// cálculos justificativos y el borrador del certificado de instalación.
// Acompañan al impreso oficial de la memoria; no lo sustituyen.

import { formatCompact, formatNumber } from "@/lib/formato";
import { CERTIFICATE_MINIMUM_CONTENT, INSTALLER_SPECIALITIES } from "@/lib/normativa/itc-bt-04";
import { BT19_AMBIENT_TEMPERATURE_C } from "@/lib/normativa/itc-bt-19";
import { CONDUCTIVITY, CONDUCTOR_REACTANCE, OVERLOAD_PROTECTION } from "@/lib/normativa/rebt";
import { GUIDE_BURIED_CONDUIT_REFERENCE } from "@/lib/normativa/guia-bt-19";
import { BT07_REFERENCE } from "@/lib/normativa/itc-bt-07";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import type { ComplianceStatus } from "@/lib/calc/tipos";
import { circuitLoad, isDwelling, surgeProtector, type Check, type DossierResult, type LineResult } from "../calculo";
import { isBuriedMethod, LINE_METHODS } from "../metodos";
import { A4, BLACK, Flow, GREY, LIGHT, PALE, text, type DocFile, type DocPage, type PageItem, type Rgb } from "../pagina";
import type { DocumentationResult } from "../requisitos";
import { fitText, sanitizeText, textWidth, truncateText } from "../texto";
import type { Dossier, InstallationKind, Line, RegionCode } from "../tipos";
import { conductorsText, drawUnifilar, splitUnifilarGroups, unifilarCapacity, unifilarGroups } from "../unifilar";
import { fitLogo, type BrandLogo } from "@/lib/marca/marca";

/** Lo que cambia en las hojas propias según el plan de quien las descarga. */
export interface SheetOptions {
  /** Logo del instalador, en la cabecera de cada hoja (planes de pago y expedientes pagados). */
  logo?: BrandLogo | null;
  /** De qué documento son anexo el unifilar y el croquis, en su cajetín. Si no se dice, de la memoria. */
  annexTo?: string;
}

/** Pie del cajetín del unifilar y del croquis cuando acompañan a la memoria. */
export const MEMORY_ANNEX = "Anexo a la memoria técnica de diseño";

export const MARGIN = 36;
const RED: Rgb = [0.72, 0.11, 0.11];
const AMBER: Rgb = [0.7, 0.33, 0.04];
const GREEN: Rgb = [0.08, 0.5, 0.24];

export const KIND_NAMES: Record<InstallationKind, string> = {
  dwelling: "Vivienda",
  detachedDwelling: "Vivienda unifamiliar",
  premises: "Local comercial u oficina",
  publicPremises: "Local de pública concurrencia",
  industry: "Industria",
  commonServices: "Servicios generales de un edificio",
  garageNatural: "Aparcamiento con ventilación natural",
  garageForced: "Aparcamiento con ventilación forzada",
  outdoorLighting: "Alumbrado exterior",
  temporaryWorks: "Instalación temporal de obra",
  other: "Otra instalación",
};

export const WORK_NAMES = { new: "Instalación nueva", extension: "Ampliación", modification: "Modificación" } as const;

const STATUS_TEXT: Record<ComplianceStatus, string> = {
  cumple: "Cumple",
  limite: "Al límite",
  "no-cumple": "No cumple",
  informativo: "—",
};

/** «Al límite» es una caída de tensión casi en su máximo; los demás avisos (un tubo justo, un dato que falta) se imprimen «Revisar». */
function statusText(status: ComplianceStatus, checks: ReadonlyArray<Pick<Check, "code" | "status">>): string {
  const other = checks.some((check) => check.status === "limite" && check.code !== "voltage-drop");
  return status === "limite" && other ? "Revisar" : STATUS_TEXT[status];
}

const STATUS_COLOR: Record<ComplianceStatus, Rgb | undefined> = {
  cumple: GREEN,
  limite: AMBER,
  "no-cumple": RED,
  informativo: GREY,
};

/** Fecha AAAA-MM-DD escrita como 14/12/2026. */
export function formatDate(iso: string): string {
  const [year, month, day] = iso.split("-");
  return year && month && day ? `${day}/${month}/${year}` : "";
}

/** Cada diferencial del cuadro con su intensidad y su sensibilidad: «General 40 A / 300 mA · ID1: 40 A / 30 mA, tipo A». */
function rcdList(board: Dossier["board"]): string {
  return [
    board.mainRcd.present ? `General ${n(board.mainRcd.ratedA)} A / ${n(board.mainRcd.sensitivityMa)} mA` : "",
    ...board.rcds.map((rcd, index) => `ID${index + 1}: ${n(rcd.ratedA)} A / ${n(rcd.sensitivityMa)} mA, tipo ${rcd.type}`),
  ]
    .filter(Boolean)
    .join(" · ");
}

function n(value: number | null, decimals = 2): string {
  return value === null ? "—" : formatCompact(value, decimals);
}

/** Emplazamiento en un renglón: calle, código postal, municipio y provincia. */
export function siteLine(dossier: Dossier): string {
  const { site } = dossier;
  return [site.address, [site.postalCode, site.town].filter(Boolean).join(" "), site.province].filter(Boolean).join(", ");
}

/**
 * Cabecera y pie comunes de las hojas verticales. Devuelve la «y» donde empieza
 * el contenido. `basis` es lo que el pie dice de los datos con los que se ha hecho.
 */
export function decorate(title: string, subtitle: string, dossier: Dossier, options: SheetOptions = {}, basis = `datos normativos ${NORMATIVE_VERSION}`): (page: DocPage, pageNumber: number) => number {
  return (page, pageNumber) => {
    const right = page.width - MARGIN;
    const usable = page.width - 2 * MARGIN;
    const titleWidth = textWidth(sanitizeText(title), 13, "bold");
    // El logo va a la izquierda del título, tan ancho como deje el título sin quitarle el sitio al titular
    const logo = options.logo ? fitLogo(options.logo, Math.max(40, Math.min(96, usable - titleWidth - 143)), 27) : null;
    const shift = logo ? logo.width + 9 : 0;
    // A la derecha, el titular y el emplazamiento, sin pisar el título ni el subtítulo
    const holder = truncateText(sanitizeText(dossier.holder.name || "Titular sin indicar"), Math.max(60, Math.min(200, usable - shift - titleWidth - 14)), 8.5);
    const site = truncateText(sanitizeText(siteLine(dossier)), 230, 7.5);
    const subtitleRoom = usable - shift - textWidth(site, 7.5) - 14;
    if (logo && options.logo) {
      page.items.push({ kind: "image", x: MARGIN, y: MARGIN + 1 + (27 - logo.height) / 2, w: logo.width, h: logo.height, src: options.logo.src });
    }
    page.items.push(
      text(MARGIN + shift, MARGIN + 12, title, 13, { font: "bold" }),
      text(MARGIN + shift, MARGIN + 25, truncateText(sanitizeText(subtitle), subtitleRoom, 8), 8, { color: GREY }),
      text(right, MARGIN + 12, holder, 8.5, { align: "right" }),
      text(right, MARGIN + 23, site, 7.5, { align: "right", color: GREY }),
      { kind: "line", x1: MARGIN, y1: MARGIN + 31, x2: right, y2: MARGIN + 31, width: 1.2, color: BLACK },
      { kind: "line", x1: MARGIN, y1: page.height - MARGIN - 8, x2: right, y2: page.height - MARGIN - 8, width: 0.4, color: LIGHT },
      text(MARGIN, page.height - MARGIN + 1, ["Hecho con InstalaCalc", basis].filter(Boolean).join(" · "), 6.5, { color: GREY, unbranded: basis.charAt(0).toUpperCase() + basis.slice(1) }),
      text(right, page.height - MARGIN + 1, `Hoja ${pageNumber}`, 6.5, { align: "right", color: GREY }),
    );
    return MARGIN + 38;
  };
}

function lineRow(name: string, line: Line, calc: LineResult, lineType: Line["lineType"]): string[] {
  return [
    name,
    n(line.powerW !== null ? line.powerW / 1000 : null, 3),
    n(line.lengthM),
    `${conductorsText(lineType, line.sectionMm2)} ${line.material === "copper" ? "Cu" : "Al"}`.trim(),
    n(calc.designCurrentA, 1),
    n(line.protectionA),
    n(calc.ampacityA, 1),
    calc.dropPercent !== null ? formatNumber(calc.dropPercent, 2) : "—",
    formatCompact(calc.limitPercent),
    statusText(calc.status, calc.checks),
  ];
}

// ---------------------------------------------------------------------------
// Anexo: cálculos justificativos
// ---------------------------------------------------------------------------

/** `true` si la intensidad prevista de un circuito de vivienda supera el calibre que le fija la tabla 1 de la ITC-BT-25. */
function overTable(line: LineResult): boolean {
  return line.checks.some((check) => check.code === "overload-load" && check.status === "informativo");
}

/** Hoja de cálculos justificativos de todas las líneas, con las fórmulas y las comprobaciones. */
export function buildCalculationSheet(dossier: Dossier, result: DossierResult, documentation: DocumentationResult, options: SheetOptions = {}): DocFile {
  const flow = new Flow({
    width: A4.width,
    height: A4.height,
    margin: MARGIN,
    footer: MARGIN + 14,
    label: "Cálculos justificativos",
    decorate: decorate("Cálculos justificativos", "Anexo a la memoria técnica de diseño", dossier, options),
  });
  const dwelling = isDwelling(dossier.kind);
  const supplyType = dossier.supply.lineType;

  flow.heading("1. Datos de partida");
  flow.fields(
    [
      { label: "Clase de instalación", value: `${KIND_NAMES[dossier.kind]} · ${WORK_NAMES[dossier.work]}`, span: 2 },
      { label: "Uso", value: dossier.site.use, span: 2 },
      { label: "Suministro", value: supplyType === "singlePhase" ? "Monofásico, 230 V" : "Trifásico, 3×230/400 V" },
      { label: "Potencia prevista o instalada", value: result.installedPowerW > 0 ? `${formatCompact(result.installedPowerW / 1000, 3)} kW` : "" },
      { label: "Suma de los receptores", value: `${formatCompact(result.receiversPowerW / 1000, 3)} kW` },
      {
        label: "Máxima admisible",
        value: result.maxAdmissiblePowerW !== null ? `${formatCompact(result.maxAdmissiblePowerW / 1000, 3)} kW` : "",
      },
    ],
    4,
  );

  flow.heading("2. Fórmulas y criterios");
  // Fórmulas que solo hacen falta con ciertos cables: se escriben cuando la memoria los lleva
  const usedLines: Line[] = [dossier.link.di, ...(dossier.link.lga.present ? [dossier.link.lga] : []), ...dossier.circuits];
  const withAluminium = usedLines.some((line) => line.material === "aluminium");
  const withReactance = usedLines.some((line) => (line.sectionMm2 ?? 0) > CONDUCTOR_REACTANCE.negligibleUpToMm2);
  const withFuse = dossier.link.lga.present && dossier.link.cgp.fuseA !== null;
  const loads = new Set(dossier.circuits.map((circuit) => circuitLoad(circuit, dwelling)));
  const { copper, aluminium } = CONDUCTIVITY;
  const formulas = [
    "Intensidad de cálculo: Ib = P / (U · cos φ) en monofásica e Ib = P / (√3 · U · cos φ) en trifásica.",
    `Intensidad admisible Iz: tabla 1 de la ITC-BT-19 (cobre, al aire a ${BT19_AMBIENT_TEMPERATURE_C} °C), según la forma de instalación, el aislamiento y el número de conductores cargados, multiplicada por el factor de corrección indicado en cada línea.`,
    ...(usedLines.some((line) => line.method === "D1" && line.manualAmpacityA === null)
      ? [`Cables enterrados bajo tubo: tabla D de la Guía Técnica de la ITC-BT-19 (terreno a ${GUIDE_BURIED_CONDUIT_REFERENCE.groundC} °C y ${formatCompact(GUIDE_BURIED_CONDUIT_REFERENCE.resistivityKmW)} K·m/W, tubos a ${formatNumber(GUIDE_BURIED_CONDUIT_REFERENCE.depthM, 2)} m).`]
      : []),
    ...(usedLines.some((line) => line.method === "D2" && line.manualAmpacityA === null)
      ? [`Cables enterrados sin tubo: tablas 4 y 5 de la ITC-BT-07 (terreno a ${BT07_REFERENCE.groundC} °C y ${formatCompact(BT07_REFERENCE.resistivityKmW)} K·m/W, a ${formatNumber(BT07_REFERENCE.depthM, 2)} m).`]
      : []),
    ...(usedLines.some((line) => line.manualAmpacityA !== null)
      ? ["En las líneas con la intensidad admisible escrita a mano, Iz es la que indica el instalador, ya corregida."]
      : []),
    `Protección contra sobrecargas (ITC-BT-22): Ib ≤ In ≤ Iz, siendo In la intensidad nominal del dispositivo de protección.${withFuse ? ` Con los fusibles gG de la CGP, además, ${formatNumber(OVERLOAD_PROTECTION.ggFuseTripFactor, 2)} · In ≤ ${formatCompact(OVERLOAD_PROTECTION.tripLimitFactor)} · Iz (${OVERLOAD_PROTECTION.reference}).` : ""}`,
    `Caída de tensión: e = 2 · L · P / (γ · S · U) en monofásica y e = L · P / (γ · S · U) en trifásica, con la conductividad γ a la temperatura máxima del aislamiento (cobre: ${copper[70]} m/Ω·mm² a 70 °C con PVC y ${copper[90]} a 90 °C con XLPE o EPR${withAluminium ? `; aluminio: ${aluminium[70]} y ${aluminium[90]}` : ""}).`,
    ...(withReactance
      ? [`En secciones de más de ${CONDUCTOR_REACTANCE.negligibleUpToMm2} mm² la caída se multiplica por 1 + (X/R) · tan φ, con la reactancia X de la ${CONDUCTOR_REACTANCE.reference}.`]
      : []),
    ...(dwelling
      ? ["Circuitos de la vivienda (ITC-BT-25, apdo. 3 y tabla 1): la intensidad prevista es I = n · Ia · Fs · Fu, con el número de tomas o receptores n, la intensidad por toma Ia y los factores de simultaneidad Fs y de utilización Fu de la tabla 1. La sección mínima y el calibre del interruptor automático son los de esa tabla."]
      : []),
    dwelling
      ? "En los circuitos interiores de la vivienda la caída de tensión se calcula con la intensidad nominal del interruptor automático y la distancia al punto más alejado (ITC-BT-25, apdo. 3): e = 2 · L · In / (γ · S). Límite: 3 %."
      : "Límites de caída de tensión de la instalación interior (ITC-BT-19, apdo. 2.2.2): 3 % en alumbrado y 5 % en los demás usos.",
    ...(loads.has("ev") ? ["Circuitos de recarga de vehículos eléctricos: 5 % como máximo desde su origen hasta el punto de recarga (ITC-BT-52, apdo. 5)."] : []),
    ...(loads.has("motor") ? ["Circuitos que alimentan un solo motor: el cable se dimensiona para el 125 % de la intensidad a plena carga del motor (ITC-BT-47, apdo. 3.1)."] : []),
    `Derivación individual: límite del ${formatCompact(result.di.limitPercent)} % (ITC-BT-15, apdo. 3). La caída puede compensarse entre la instalación interior y la derivación individual (ITC-BT-19, apdo. 2.2.2).`,
    "Puesta a tierra (esquema TT): RA · IΔn ≤ U, con U = 50 V, o 24 V en local o emplazamiento conductor (ITC-BT-24, apdo. 4.1.2, e ITC-BT-18, apdo. 9).",
  ];
  for (const formula of formulas) flow.paragraph(`• ${formula}`, 8, { gap: 1.5 });

  flow.heading("3. Instalación de enlace");
  const linkRows: string[][] = [];
  const linkStatus: ComplianceStatus[] = [];
  if (dossier.link.lga.present && result.lga) {
    linkRows.push(lineRow("Línea general de alimentación", { ...dossier.link.lga, protectionA: dossier.link.cgp.fuseA }, result.lga, dossier.link.lga.lineType));
    linkStatus.push(result.lga.status);
  }
  linkRows.push(
    lineRow("Derivación individual", { ...dossier.link.di, powerW: result.diPowerW, protectionA: dossier.board.mainBreakerA }, result.di, supplyType),
  );
  linkStatus.push(result.di.status);
  const lineColumns = [
    { header: "Línea", weight: 2.6 },
    { header: "P (kW)", weight: 1, align: "right" as const },
    { header: "L (m)", weight: 0.8, align: "right" as const },
    { header: "Conductores (mm²)", weight: 1.7 },
    { header: "Ib (A)", weight: 0.9, align: "right" as const },
    { header: "In (A)", weight: 0.8, align: "right" as const },
    { header: "Iz (A)", weight: 0.9, align: "right" as const },
    { header: "ΔU (%)", weight: 0.9, align: "right" as const },
    { header: "Límite (%)", weight: 0.9, align: "right" as const },
    { header: "Resultado", weight: 1.2 },
  ];
  flow.table(lineColumns, linkRows, { rowColor: (rowIndex, columnIndex) => (columnIndex === 9 ? STATUS_COLOR[linkStatus[rowIndex]] : undefined) });
  const di = dossier.link.di;
  flow.paragraph(
    `Derivación individual: ${[di.cable.trim(), LINE_METHODS[di.method].name.toLowerCase(), di.conduitMm !== null ? `tubo de Ø ${formatCompact(di.conduitMm)} mm` : "", di.insulation === "PVC" ? "aislamiento termoplástico (70 °C)" : "aislamiento termoestable (90 °C)"].filter(Boolean).join(", ")}. Se calcula con la potencia prevista y la protege contra sobrecargas el interruptor general.`,
    7.5,
    { color: GREY },
  );

  flow.heading("4. Circuitos interiores");
  if (result.circuits.length === 0) {
    flow.paragraph("Todavía no se ha indicado ningún circuito.", 8.5, { color: GREY });
  } else {
    flow.table(
      [
        { header: "Circuito", weight: 2.7 },
        { header: "P (W)", weight: 0.9, align: "right" },
        { header: "Ib (A)", weight: 0.8, align: "right" },
        { header: "In (A)", weight: 0.7, align: "right" },
        { header: "Conductores (mm²)", weight: 1.5 },
        { header: "Tubo", weight: 0.6, align: "right" },
        { header: "Iz (A)", weight: 0.8, align: "right" },
        { header: "L (m)", weight: 0.7, align: "right" },
        { header: "ΔU (%)", weight: 0.8, align: "right" },
        { header: "ΔU total (%)", weight: 0.9, align: "right" },
        { header: "Resultado", weight: 1.1 },
      ],
      result.circuits.map(({ circuit, line, totalDropPercent }) => [
        [circuit.code.trim(), circuit.name.trim()].filter(Boolean).join(" · "),
        n(circuit.powerW, 0),
        `${n(line.designCurrentA, 1)}${overTable(line) ? " *" : ""}`,
        n(circuit.protectionA),
        `${conductorsText(circuit.lineType, circuit.sectionMm2)} ${circuit.material === "copper" ? "Cu" : "Al"}`.trim(),
        n(circuit.conduitMm),
        n(line.ampacityA, 1),
        n(circuit.lengthM),
        line.dropPercent !== null ? formatNumber(line.dropPercent, 2) : "—",
        totalDropPercent !== null ? formatNumber(totalDropPercent, 2) : "—",
        statusText(line.status, line.checks),
      ]),
      { rowColor: (rowIndex, columnIndex) => (columnIndex === 10 ? STATUS_COLOR[result.circuits[rowIndex].line.status] : undefined) },
    );
    const methods = [...new Set(dossier.circuits.map((circuit) => `${circuit.cable.trim() || "Conductores"}: ${LINE_METHODS[circuit.method].name.toLowerCase()}${isBuriedMethod(circuit.method) ? "" : ` (fila ${circuit.method} de la tabla 1)`}`))];
    flow.paragraph(`Forma de instalación. ${methods.join("; ")}. ΔU total = derivación individual + circuito.`, 7.5, { color: GREY });
    if (result.circuits.some(({ line }) => overTable(line))) {
      flow.paragraph(
        "* La intensidad prevista con la fórmula de la ITC-BT-25 supera el calibre del interruptor automático que la tabla 1 de esa instrucción fija para el circuito (ocurre con el número máximo de tomas de C4 y de C5). Se mantiene el calibre de la tabla, que es el que protege al conductor.",
        7.5,
        { color: GREY },
      );
    }
  }

  flow.heading("5. Protecciones y puesta a tierra");
  const { board } = dossier;
  const poles = supplyType === "singlePhase" ? "2 polos" : "4 polos";
  flow.fields(
    [
      {
        label: "Interruptor general automático",
        value: board.mainBreakerA !== null ? `${poles}, ${formatCompact(board.mainBreakerA)} A${board.mainBreakingKa !== null ? `, poder de corte ${formatCompact(board.mainBreakingKa)} kA` : ""}` : "",
        span: 2,
      },
      {
        label: "Diferenciales",
        value:
          rcdList(board),
        span: 2,
      },
      {
        label: "Cortocircuito máximo en el cuadro",
        value: result.shortCircuit.boardA !== null ? `${formatNumber(result.shortCircuit.boardA / 1000, 2)} kA (Guía-BT, Anexo 3: 0,8 · 230 V / R desde la CGP, a 20 °C)` : "",
        span: 2,
      },
      { label: "Sobretensiones", value: surgeProtector(dossier) || "No se instala", span: 2 },
      {
        label: "Toma de tierra",
        value: [dossier.link.earth.electrode.trim(), dossier.link.earth.bondConductor.trim()].filter(Boolean).join(" + "),
        span: 2,
      },
      { label: "Resistencia de tierra prevista", value: dossier.link.earth.resistanceOhm !== null ? `${formatCompact(dossier.link.earth.resistanceOhm, 1)} Ω` : "" },
      {
        label: "Máxima admisible",
        value:
          result.earth.maxResistanceOhm !== null && result.earth.worstSensitivityMa !== null
            ? `${formatCompact(result.earth.maxResistanceOhm, 0)} Ω (${result.earth.limitV} V / ${formatCompact(result.earth.worstSensitivityMa)} mA)`
            : "",
        span: 2,
      },
    ],
    4,
  );

  flow.heading("6. Comprobaciones");
  const relevant = result.checks.filter((check) => check.status !== "informativo");
  if (relevant.length === 0) {
    flow.paragraph("Faltan datos para comprobar la instalación.", 8.5, { color: GREY });
  } else {
    flow.table(
      [
        { header: "Elemento", weight: 2.2 },
        { header: "Comprobación", weight: 5.4 },
        { header: "Norma", weight: 2.2 },
        { header: "Resultado", weight: 1.1 },
      ],
      relevant.map((check) => [check.subject, check.message, check.reference, statusText(check.status, [check])]),
      { size: 7, rowColor: (rowIndex, columnIndex) => (columnIndex === 3 ? STATUS_COLOR[relevant[rowIndex].status] : undefined) },
    );
  }

  flow.heading("7. Documentación de la instalación");
  flow.paragraph(documentation.summary, 8.5);
  for (const finding of documentation.findings) {
    flow.paragraph(`• Grupo ${finding.group} (${finding.limitText}): ${finding.description}. ${finding.reason}`, 8, { gap: 1.5 });
  }
  flow.paragraph(
    documentation.inspection.required
      ? `Inspección inicial por organismo de control antes de la puesta en servicio (ITC-BT-05, apdo. 4.1): ${documentation.inspection.reasons.join(" ")}`
      : "No precisa inspección inicial por organismo de control (ITC-BT-05, apdo. 4.1).",
    8.5,
  );

  return { title: "Cálculos justificativos", fileName: "calculos-justificativos", pages: flow.pages };
}

// ---------------------------------------------------------------------------
// Anexo: esquema unifilar
// ---------------------------------------------------------------------------

/** Hojas apaisadas con el esquema unifilar completo y su cajetín. */
export function buildUnifilarSheets(dossier: Dossier, result: DossierResult, options: SheetOptions = {}): DocFile {
  const width = A4.height;
  const height = A4.width;
  const margin = 28;
  const titleBlockHeight = 52;
  const diagramBox = { x: margin + 8, y: margin + 10, width: width - 2 * margin - 16, height: height - 2 * margin - titleBlockHeight - 20 };
  const annex = options.annexTo ?? MEMORY_ANNEX;
  const groups = unifilarGroups(dossier);
  const sheets = groups.length > 0 ? splitUnifilarGroups(groups, unifilarCapacity(diagramBox.width - 10)) : [[]];

  const pages: DocPage[] = sheets.map((sheetGroups, index) => {
    const items: PageItem[] = [];
    // Marco
    items.push({ kind: "rect", x: margin, y: margin, w: width - 2 * margin, h: height - 2 * margin, stroke: BLACK, width: 1 });

    if (groups.length === 0) {
      items.push(text(width / 2, height / 2 - 20, "Añade los circuitos del cuadro para ver aquí el esquema unifilar.", 11, { align: "center", color: GREY }));
    } else {
      items.push(...drawUnifilar(dossier, result, diagramBox, { compact: false, groups: sheetGroups, continuation: index > 0 }));
    }

    // Cajetín
    const top = height - margin - titleBlockHeight;
    const right = width - margin;
    items.push({ kind: "line", x1: margin, y1: top, x2: right, y2: top, width: 1, color: BLACK });
    const cells: Array<{ label: string; value: string; weight: number }> = [
      { label: "Titular", value: dossier.holder.name, weight: 2.4 },
      { label: "Emplazamiento", value: siteLine(dossier), weight: 3.2 },
      { label: "Empresa instaladora", value: dossier.installer.company, weight: 2.2 },
      { label: "Plano", value: "Esquema unifilar", weight: 1.4 },
      { label: "Fecha", value: formatDate(dossier.signature.date), weight: 0.9 },
      { label: "Hoja", value: `${index + 1} de ${sheets.length}`, weight: 0.7 },
    ];
    const total = cells.reduce((sum, cell) => sum + cell.weight, 0);
    let x = margin;
    cells.forEach((cell, cellIndex) => {
      const cellWidth = ((width - 2 * margin) * cell.weight) / total;
      if (cellIndex > 0) items.push({ kind: "line", x1: x, y1: top, x2: x, y2: height - margin, width: 0.6, color: BLACK });
      // El logo va a la derecha de la casilla de la empresa instaladora
      const logo = cellIndex === 2 && options.logo ? fitLogo(options.logo, 46, titleBlockHeight - 14) : null;
      if (logo && options.logo) {
        items.push({ kind: "image", x: x + cellWidth - 5 - logo.width, y: top + (titleBlockHeight - logo.height) / 2, w: logo.width, h: logo.height, src: options.logo.src });
      }
      items.push(text(x + 5, top + 11, cell.label.toUpperCase(), 6, { color: GREY }));
      if (logo) {
        // Con el logo al lado queda menos ancho: el nombre va en dos líneas si hace falta
        const fitted = fitText(cell.value || "—", { width: cellWidth - 16 - logo.width, height: 21.7 }, { size: 9, minSize: 6.5, multiline: true, font: "bold", lineHeight: 1.2 });
        const lines = fitted.lines.slice(0, 2);
        lines.forEach((line, lineIndex) => {
          items.push(text(x + 5, top + (lines.length > 1 ? 23 : 27) + lineIndex * fitted.size * 1.2, line, fitted.size, { font: "bold" }));
        });
      } else {
        const fitted = fitText(cell.value || "—", { width: cellWidth - 10, height: 12 }, { size: 9, minSize: 6.5, font: "bold" });
        items.push(text(x + 5, top + 27, fitted.lines[0], fitted.size, { font: "bold" }));
      }
      if (cellIndex === 0) {
        items.push(
          text(x + 5, top + 42, `${annex} · hecho con InstalaCalc`, 6, { color: GREY, unbranded: annex }),
        );
      }
      x += cellWidth;
    });

    return { label: `Esquema unifilar, hoja ${index + 1} de ${sheets.length}`, width, height, items };
  });

  return { title: "Esquema unifilar", fileName: "esquema-unifilar", pages };
}

// ---------------------------------------------------------------------------
// Borrador del certificado de instalación
// ---------------------------------------------------------------------------

/** Aviso de cabecera del borrador del certificado, según la comunidad. */
export function certificateNotice(region: RegionCode): string {
  if (region === "valencia") {
    return "Borrador para preparar el certificado. No es el documento oficial: en la Comunitat Valenciana el certificado de instalación lo genera el trámite telemático de la Generalitat (formularios CERTINS) y lo firma el instalador habilitado. Los datos están en el mismo orden para copiarlos allí.";
  }
  if (region === "andalucia") {
    return "Borrador para preparar el certificado. No es el documento oficial: en Andalucía el certificado de instalación es el modelo aprobado por la Resolución de 17 de junio de 2015 (BOJA n.º 121), lo emite la empresa instaladora y se presenta, con la memoria, por la tramitación telemática de la Junta.";
  }
  if (region === "madrid") {
    return "Borrador para preparar el certificado. No es el documento oficial: en la Comunidad de Madrid el certificado de instalación es el modelo oficial de 2022 (Resolución de 28 de junio de 2022), lo firma el instalador habilitado y se presenta, con la memoria, ante una entidad de inspección y control industrial (EICI).";
  }
  if (region === "cataluna") {
    return "Borrador para preparar el certificado. No es el documento oficial: en Cataluña el certificado de instalación es el modelo ELEC-1 (o el ELEC-11 o ELEC-12, según la instalación), lo emite la empresa instaladora habilitada y se adjunta, con la memoria técnica (ELEC-3 y ELEC-2), a la declaración responsable en Canal Empresa.";
  }
  if (region === "baleares") {
    return "Borrador para preparar el certificado. No es el documento oficial: en las Illes Balears el certificado de instalación es el modelo normalizado 02.030, lo firma la empresa instaladora y se presenta, con la memoria técnica de diseño (02.035), en la tramitación telemática de la UDIT.";
  }
  if (region === "aragon") {
    return "Borrador para preparar el certificado. No es el documento oficial: en Aragón el certificado de instalación es el modelo C0004 del Gobierno de Aragón, lo firma la empresa instaladora y se presenta, con la memoria técnica de diseño (C0001), en la comunicación de puesta en servicio.";
  }
  if (region === "galicia") {
    return "Borrador para preparar el certificado. No es el documento oficial: en Galicia el certificado de instalación es el anexo «Certificado de instalación» del procedimiento IN614C de la Xunta, lo firma la persona instaladora con el sello de la empresa y se presenta, con la memoria técnica de diseño, en la sede electrónica.";
  }
  if (region === "asturias") {
    return "Borrador para preparar el certificado. No es el documento oficial: en Asturias el certificado de instalación lo hace la empresa instaladora en la Plataforma CIE del Principado (tramitación telemática), donde se adjunta la memoria técnica de diseño.";
  }
  if (region === "canarias") {
    return "Borrador para preparar el certificado. No es el documento oficial: en Canarias el certificado de instalación es el modelo CI BT del Gobierno de Canarias, lo firma la empresa instaladora y se presenta, con la memoria técnica de diseño, por la tramitación telemática del trámite 3158.";
  }
  return "Borrador con el contenido mínimo que exige la ITC-BT-04, apdo. 5.4. No es el impreso oficial: cada comunidad autónoma tiene su modelo de certificado y su forma de presentarlo.";
}

/** Borrador del certificado de instalación eléctrica en baja tensión. */
export function buildCertificateDraft(dossier: Dossier, result: DossierResult, documentation: DocumentationResult, options: SheetOptions = {}): DocFile {
  const flow = new Flow({
    width: A4.width,
    height: A4.height,
    margin: MARGIN,
    footer: MARGIN + 14,
    label: "Borrador del certificado de instalación",
    decorate: decorate("Certificado de instalación eléctrica en baja tensión", "BORRADOR · documento de trabajo, sin validez oficial", dossier, options),
  });
  const { holder, site, supply, installer, link, board, verification } = dossier;
  const dwelling = isDwelling(dossier.kind);

  // Aviso bien visible: este papel no es el certificado oficial
  const notice = certificateNotice(dossier.region);
  const noticeTop = flow.y;
  flow.space(7);
  flow.paragraph(notice, 8, { indent: 8, gap: 5 });
  flow.page.items.unshift({ kind: "rect", x: flow.left, y: noticeTop, w: flow.contentWidth, h: flow.y - noticeTop, fill: PALE, stroke: LIGHT, width: 0.6 });
  flow.space(4);

  flow.heading("A. Titular");
  flow.fields(
    [
      { label: "Apellidos y nombre o razón social", value: holder.name, span: 3 },
      { label: "NIF", value: holder.idNumber },
      { label: "Domicilio", value: holder.address, span: 3 },
      { label: "CP", value: holder.postalCode },
      { label: "Municipio", value: holder.town, span: 2 },
      { label: "Provincia", value: holder.province },
      { label: "Teléfono", value: holder.phone },
      { label: "Representante (si procede)", value: dossier.representative.name, span: 3 },
      { label: "NIF", value: dossier.representative.idNumber },
    ],
    4,
  );

  flow.heading("B. Empresa distribuidora");
  flow.fields(
    [
      { label: "Empresa distribuidora", value: supply.distributor, span: 2 },
      { label: "CUPS (si ya existe)", value: supply.cups, span: 2 },
    ],
    4,
  );

  flow.heading("C. Características de la instalación");
  const voltage = supply.lineType === "singlePhase" ? "230" : "3×230/400";
  flow.fields(
    [
      { label: "Emplazamiento", value: site.address, span: 3 },
      { label: "CP", value: site.postalCode },
      { label: "Municipio", value: site.town, span: 2 },
      { label: "Provincia", value: site.province },
      { label: "Referencia catastral", value: site.cadastralRef },
      { label: "Tipo de instalación / uso", value: [KIND_NAMES[dossier.kind], site.use].filter(Boolean).join(" · "), span: 2 },
      { label: "Clase de actuación", value: WORK_NAMES[dossier.work] },
      { label: "Aforo (personas o vehículos)", value: site.capacity || (site.parkingSpaces !== null ? `${site.parkingSpaces} plazas` : "") },
      { label: "Potencia prevista (kW)", value: result.installedPowerW > 0 ? formatCompact(result.installedPowerW / 1000, 3) : "" },
      { label: "Potencia instalada (kW)", value: result.installedPowerW > 0 ? formatCompact(result.installedPowerW / 1000, 3) : "" },
      { label: "Máxima admisible (kW)", value: result.maxAdmissiblePowerW !== null ? formatCompact(result.maxAdmissiblePowerW / 1000, 3) : "" },
      { label: "Tensión (V)", value: voltage },
    ],
    4,
  );

  flow.heading("D. Empresa instaladora");
  flow.fields(
    [
      { label: "Apellidos y nombre o razón social", value: installer.company, span: 2 },
      { label: "NIF", value: installer.companyId },
      { label: "Nº de empresa instaladora", value: installer.registration },
      { label: "Nombre del instalador", value: installer.installerName, span: 2 },
      { label: "NIF", value: installer.installerId },
      { label: "Teléfono", value: installer.phone },
    ],
    4,
  );

  flow.heading("E. Derivación individual y F. Línea general de alimentación");
  flow.fields(
    [
      { label: dwelling ? "Vivienda: grado de electrificación" : "Uso distinto de vivienda", value: dwelling ? (supply.grade === "basic" ? "Básica" : "Elevada") : site.use },
      { label: "Superficie (m²)", value: site.surfaceM2 !== null ? formatCompact(site.surfaceM2) : "" },
      { label: "Sección de la derivación individual (mm²)", value: link.di.sectionMm2 !== null ? formatCompact(link.di.sectionMm2) : "" },
      { label: "Sección de la LGA (mm²)", value: link.lga.present && link.lga.sectionMm2 !== null ? formatCompact(link.lga.sectionMm2) : "No forma parte de esta instalación" },
    ],
    4,
  );

  flow.heading("G. Protección contra contactos indirectos y verificaciones");
  flow.fields(
    [
      { label: "Diferenciales: intensidad nominal y sensibilidad", value: rcdList(board), span: 2 },
      { label: "Verificación de disparo", value: verification.rcdTripOk ? "Correcta" : "Pendiente" },
      { label: "Continuidad de los conductores de protección", value: verification.continuityOk ? "Correcta" : "Pendiente" },
      { label: "Resistencia de la tierra de protección (Ω)", value: verification.earthResistanceOhm !== null ? formatCompact(verification.earthResistanceOhm, 1) : "" },
      {
        label: "Máxima admisible (Ω)",
        value: result.earth.maxMeasuredOhm !== null ? formatCompact(result.earth.maxMeasuredOhm, 0) : "",
      },
      { label: "Medida de aislamiento (MΩ)", value: verification.insulationMohm !== null ? formatCompact(verification.insulationMohm) : "" },
      { label: "Interruptor general (A)", value: board.mainBreakerA !== null ? formatCompact(board.mainBreakerA) : "" },
      { label: "Observaciones", value: verification.notes, span: 4 },
    ],
    4,
  );

  flow.heading("H. Certificación de la empresa instaladora");
  const basis = documentation.document === "project" ? "el proyecto" : "la memoria técnica de diseño";
  flow.paragraph(
    `El instalador en baja tensión que suscribe, perteneciente a la empresa instaladora indicada, CERTIFICA haber ejecutado la instalación de acuerdo con las prescripciones del Reglamento electrotécnico para baja tensión, aprobado por el Real Decreto 842/2002, de 2 de agosto, y sus instrucciones técnicas complementarias, con las especificaciones particulares aprobadas a la empresa distribuidora que le son de aplicación y con ${basis}.`,
    8.5,
  );
  flow.fields(
    [
      { label: "Documentación técnica", value: documentation.document === "project" ? "Proyecto" : "Memoria técnica de diseño", span: 2 },
      {
        label: "Inspección inicial por organismo de control",
        value: documentation.inspection.required ? verification.inspectionReference || "Necesaria: falta la referencia del certificado" : "No procede",
        span: 2,
      },
    ],
    4,
  );

  flow.heading("I. Categoría y especialidad del instalador");
  const specialities =
    installer.category === "IBTE" && installer.specialities.length > 0
      ? installer.specialities
          .filter((speciality) => speciality >= 1 && speciality <= INSTALLER_SPECIALITIES.length)
          .map((speciality) => `IBTE ${speciality} (${INSTALLER_SPECIALITIES[speciality - 1].toLowerCase()})`)
          .join("; ")
      : "";
  flow.paragraph(installer.category === "IBTB" ? "IBTB · Categoría básica." : `IBTE · Categoría especialista. ${specialities}`, 8.5, { keepWith: 70 });

  flow.ensure(70);
  flow.space(10);
  const place = [dossier.signature.place, formatDate(dossier.signature.date)].filter(Boolean).join(", a ");
  flow.add(text(flow.left, flow.y + 9, place ? `En ${place}` : "Lugar y fecha:", 9));
  flow.add(text(flow.left + flow.contentWidth / 2, flow.y + 9, "Firma del instalador y sello de la empresa:", 9));
  flow.add({ kind: "rect", x: flow.left + flow.contentWidth / 2, y: flow.y + 15, w: flow.contentWidth / 2, h: 44, stroke: LIGHT, width: 0.6 });
  flow.space(66);

  flow.paragraph(`Contenido mínimo del certificado (ITC-BT-04, apdo. 5.4): ${CERTIFICATE_MINIMUM_CONTENT.map((item, index) => `${"abcde"[index]}) ${item.charAt(0).toLowerCase()}${item.slice(1)}`).join("; ")}.`, 6.5, { color: GREY });

  return { title: "Borrador del certificado de instalación", fileName: "certificado-borrador", pages: flow.pages };
}

// ---------------------------------------------------------------------------
// Memoria técnica de diseño, modelo general
// ---------------------------------------------------------------------------

export const METER_NAMES = {
  individual: "Individual",
  cpm: "Individual, en caja de protección y medida (CPM)",
  concentratedRoom: "Concentrados en local",
  concentratedCabinet: "Concentrados en armario",
  other: "En otro lugar",
} as const;

export const SPECIAL_PREMISES_NAMES = {
  humid: "Local húmedo",
  wet: "Local mojado",
  highTemperature: "Temperatura elevada",
  lowTemperature: "Muy baja temperatura",
  corrosion: "Riesgo de corrosión",
  dusty: "Local polvoriento",
  batteries: "Con baterías de acumuladores",
  electricService: "Afecto a un servicio eléctrico",
} as const;

export const OTHER_INSTALLATION_NAMES = {
  outdoorLighting: "Alumbrado exterior (ITC-BT-09)",
  extraLowVoltage: "Muy baja tensión (ITC-BT-36)",
  luminousSigns: "Rótulos y tubos luminosos de descarga (ITC-BT-44)",
  fairs: "Ferias y stands (ITC-BT-34)",
  agricultural: "Establecimientos agrícolas y hortícolas (ITC-BT-35)",
  generating: "Instalación generadora (ITC-BT-40)",
  caravans: "Caravanas y parques de caravanas (ITC-BT-41)",
  marinas: "Puertos y marinas para barcos de recreo (ITC-BT-42)",
  heatingCables: "Caldeo con conductores aislados (ITC-BT-46)",
  waterPumps: "Bombas de extracción o elevación de aguas (ITC-BT-30)",
  saunas: "Locales con radiadores para saunas (ITC-BT-50)",
  homeAutomation: "Sistemas domóticos (ITC-BT-51)",
  evCharging: "Recarga de vehículos eléctricos (ITC-BT-52)",
} as const;

/**
 * Memoria técnica de diseño con el contenido mínimo de la ITC-BT-04,
 * apdo. 2.2, para las comunidades cuyo impreso oficial aún no está en la
 * herramienta. Los cálculos y el unifilar van en sus hojas anexas.
 */
export function buildGeneralMtd(dossier: Dossier, result: DossierResult, documentation: DocumentationResult, options: SheetOptions = {}): DocFile {
  const flow = new Flow({
    width: A4.width,
    height: A4.height,
    margin: MARGIN,
    footer: MARGIN + 14,
    label: "Memoria técnica de diseño",
    decorate: decorate("Memoria técnica de diseño", "Modelo general (ITC-BT-04, apdo. 2.2) · no es el impreso oficial de tu comunidad", dossier, options),
  });
  const { holder, site, supply, installer, designer, link, board } = dossier;
  const supplyType = supply.lineType;
  const dwelling = isDwelling(dossier.kind);

  flow.heading("1. Titular de la instalación");
  flow.fields(
    [
      { label: "Apellidos y nombre o razón social", value: holder.name, span: 3 },
      { label: "NIF", value: holder.idNumber },
      { label: "Domicilio", value: holder.address, span: 2 },
      { label: "CP y localidad", value: [holder.postalCode, holder.town].filter(Boolean).join(" ") },
      { label: "Provincia", value: holder.province },
      { label: "Correo electrónico", value: holder.email, span: 2 },
      { label: "Teléfono", value: holder.phone },
      { label: "Representante", value: [dossier.representative.name, dossier.representative.idNumber].filter(Boolean).join(" · ") },
    ],
    4,
  );

  flow.heading("2. Emplazamiento y uso");
  flow.fields(
    [
      { label: "Emplazamiento", value: siteLine(dossier), span: 3 },
      { label: "Referencia catastral", value: site.cadastralRef },
      { label: "Clase de instalación", value: `${KIND_NAMES[dossier.kind]} · ${WORK_NAMES[dossier.work]}`, span: 2 },
      { label: "Uso al que se destina", value: site.use },
      { label: "Superficie (m²)", value: site.surfaceM2 !== null ? formatCompact(site.surfaceM2) : "" },
      { label: "Suministro", value: supplyType === "singlePhase" ? "Monofásico, 230 V" : "Trifásico, 3×230/400 V" },
      { label: "Potencia prevista o instalada (kW)", value: result.installedPowerW > 0 ? formatCompact(result.installedPowerW / 1000, 3) : "" },
      { label: "Suma de los receptores (kW)", value: formatCompact(result.receiversPowerW / 1000, 3) },
      { label: dwelling ? "Grado de electrificación" : "Empresa distribuidora", value: dwelling ? (supply.grade === "basic" ? "Básica" : "Elevada") : supply.distributor },
    ],
    4,
  );

  flow.heading("3. Memoria descriptiva");
  const di = link.di;
  const surge = surgeProtector(dossier);
  const describe: Array<{ label: string; value: string; span?: number }> = [];
  if (link.cgp.present) {
    describe.push({
      label: "Caja general de protección",
      value: [link.cgp.location, link.cgp.scheme, link.cgp.ratedA !== null ? `${formatCompact(link.cgp.ratedA)} A` : "", link.cgp.fuseA !== null ? `fusibles de ${formatCompact(link.cgp.fuseA)} A` : ""].filter(Boolean).join(" · "),
      span: 4,
    });
  }
  if (link.lga.present) {
    describe.push({
      label: "Línea general de alimentación",
      value: [link.lga.cable, `${conductorsText(link.lga.lineType, link.lga.sectionMm2)} mm² ${link.lga.material === "copper" ? "Cu" : "Al"}`, link.lga.system, link.lga.conduitMm !== null ? `tubo de Ø ${formatCompact(link.lga.conduitMm)} mm` : "", link.lga.lengthM !== null ? `${formatCompact(link.lga.lengthM)} m` : ""].filter(Boolean).join(" · "),
      span: 4,
    });
  }
  if (link.meters.inScope) {
    describe.push({ label: "Contadores", value: [METER_NAMES[link.meters.placement], link.meters.otherPlace].filter(Boolean).join(" · "), span: 4 });
  }
  describe.push(
    {
      label: "Derivación individual",
      value: [di.cable, di.sectionMm2 !== null ? `${conductorsText(supplyType, di.sectionMm2)} mm² ${di.material === "copper" ? "Cu" : "Al"}` : "", di.system, di.conduitMm !== null ? `tubo de Ø ${formatCompact(di.conduitMm)} mm` : "", di.lengthM !== null ? `${formatCompact(di.lengthM)} m` : "", di.protectionA !== null ? `fusibles de seguridad de ${formatCompact(di.protectionA)} A` : ""].filter(Boolean).join(" · "),
      span: 4,
    },
    {
      label: "Puesta a tierra",
      value: [link.earth.electrode, link.earth.bondConductor, link.earth.resistanceOhm !== null ? `${formatCompact(link.earth.resistanceOhm, 1)} Ω` : ""].filter(Boolean).join(" · "),
      span: 4,
    },
    {
      label: "Cuadro general",
      value: [
        board.location,
        board.mainBreakerA !== null ? `interruptor general de ${formatCompact(board.mainBreakerA)} A${board.mainBreakingKa !== null ? ` y ${formatCompact(board.mainBreakingKa)} kA` : ""}` : "",
        board.mainRcd.present ? `diferencial general de ${n(board.mainRcd.ratedA)} A y ${n(board.mainRcd.sensitivityMa)} mA` : "",
        board.rcds.length > 0 ? `${board.rcds.length} ${board.rcds.length === 1 ? "diferencial" : "diferenciales"} de ${[...new Set(board.rcds.map((rcd) => n(rcd.sensitivityMa)))].join(" / ")} mA` : "",
        surge ? `sobretensiones: ${surge}` : "",
      ].filter(Boolean).join(" · "),
      span: 4,
    },
  );
  const conduits = [...new Set(dossier.circuits.map((circuit) => `${circuit.cable.trim() || "Conductores"} (${circuit.material === "copper" ? "Cu" : "Al"}), ${LINE_METHODS[circuit.method].name.toLowerCase()}`))];
  if (conduits.length > 0) describe.push({ label: "Canalizaciones interiores", value: conduits.join("; "), span: 4 });
  if (dossier.bathroom.present) {
    describe.push({
      label: "Locales con bañera o ducha (ITC-BT-27)",
      value: `${dossier.bathroom.volumes.map((volume, index) => `Volumen ${index}: ${volume.mechanisms}; ${volume.devices}`).join(". ")}. Conexión equipotencial suplementaria: ${dossier.bathroom.equipotential ? "sí" : "no"}${dossier.bathroom.accessibleParts.trim() ? ` (${dossier.bathroom.accessibleParts.trim()})` : ""}.`,
      span: 4,
    });
  }
  if (dossier.specialPremises.length > 0) {
    describe.push({
      label: "Locales de características especiales (ITC-BT-30)",
      value: dossier.specialPremises.map((item) => [SPECIAL_PREMISES_NAMES[item.type], item.description.trim()].filter(Boolean).join(": ")).join("; "),
      span: 4,
    });
  }
  if (dossier.pool.present) {
    describe.push({ label: "Piscinas y fuentes (ITC-BT-31)", value: [dossier.pool.kind === "pool" ? "Piscina" : "Fuente ornamental", dossier.pool.equipotential, dossier.pool.accessibleParts].filter(Boolean).join(" · "), span: 4 });
  }
  const others = dossier.otherInstallations.map((other) => [OTHER_INSTALLATION_NAMES[other.type], other.description.trim(), other.powerKw !== null ? `${formatCompact(other.powerKw, 3)} kW` : ""].filter(Boolean).join(": "));
  if (dossier.ev.present) others.push(`Recarga de vehículos eléctricos (ITC-BT-52): ${dossier.ev.powerKw !== null ? `${formatCompact(dossier.ev.powerKw, 3)} kW` : ""}${dossier.ev.schemes.length > 0 ? `, esquema ${dossier.ev.schemes.join(", ")}` : ""}`);
  if (others.length > 0) describe.push({ label: "Otras instalaciones", value: others.join("; "), span: 4 });
  flow.fields(describe, 4);

  flow.heading("4. Relación de receptores y su potencia");
  if (dossier.circuits.length === 0) {
    flow.paragraph("Todavía no se ha indicado ningún circuito.", 8.5, { color: GREY });
  } else {
    flow.table(
      [
        { header: "Circuito", weight: 1 },
        { header: "Denominación", weight: 4.2 },
        { header: "Puntos", weight: 0.9, align: "right" },
        { header: "Protección (A)", weight: 1.2, align: "right" },
        { header: "Conductores (mm²)", weight: 1.8 },
        { header: "Potencia (kW)", weight: 1.3, align: "right" },
      ],
      dossier.circuits.map((circuit) => [
        circuit.code,
        circuit.name,
        circuit.points !== null ? formatCompact(circuit.points) : "—",
        n(circuit.protectionA),
        `${conductorsText(circuit.lineType, circuit.sectionMm2)} ${circuit.material === "copper" ? "Cu" : "Al"}`.trim(),
        circuit.powerW !== null ? formatCompact(circuit.powerW / 1000, 3) : "—",
      ]),
    );
  }

  flow.heading("5. Cálculos justificativos, esquema unifilar y croquis");
  flow.paragraph("Los cálculos de la derivación individual y de los circuitos, con sus elementos de protección, van en la hoja «Cálculos justificativos», y el esquema unifilar en su hoja, ambas adjuntas a esta memoria.", 8.5);
  flow.fields(
    [
      { label: "Croquis del trazado", value: [dossier.layoutNote.trim(), dossier.sketches.length > 0 ? "El dibujo va en la hoja adjunta." : ""].filter(Boolean).join(" "), span: 4 },
      { label: "Emplazamiento y acceso", value: dossier.locationNote, span: 4 },
    ],
    4,
  );
  flow.paragraph(documentation.summary, 8.5);

  flow.heading("6. Persona que firma la memoria y su competencia");
  if (designer.signs) {
    flow.fields(
      [
        { label: "Técnico titulado competente", value: designer.name, span: 2 },
        { label: "Nº de colegiado", value: designer.collegiateNumber },
        { label: "Colegio", value: designer.college },
      ],
      4,
    );
  } else {
    flow.fields(
      [
        { label: "Empresa instaladora", value: installer.company, span: 2 },
        { label: "NIF", value: installer.companyId },
        { label: "Nº de empresa instaladora", value: installer.registration },
        { label: "Instalador", value: installer.installerName, span: 2 },
        { label: "NIF", value: installer.installerId },
        { label: "Categoría", value: installer.category === "IBTB" ? "IBTB · básica" : `IBTE · especialista${installer.specialities.length > 0 ? ` (${installer.specialities.join(", ")})` : ""}` },
      ],
      4,
    );
  }
  flow.paragraph(
    `${designer.signs ? "El técnico competente" : "El instalador habilitado"} que suscribe declara haber diseñado la instalación objeto de esta memoria conforme al Reglamento electrotécnico para baja tensión (Real Decreto 842/2002, de 2 de agosto) y sus instrucciones técnicas complementarias, así como a las normas de la empresa suministradora oficialmente aprobadas que sean de aplicación.`,
    8.5,
    { keepWith: 64 },
  );
  flow.ensure(64);
  flow.space(6);
  const place = [dossier.signature.place, formatDate(dossier.signature.date)].filter(Boolean).join(", a ");
  flow.add(text(flow.left, flow.y + 9, place ? `En ${place}` : "Lugar y fecha:", 9));
  flow.add(text(flow.left + flow.contentWidth / 2, flow.y + 9, "Firma:", 9));
  flow.add({ kind: "rect", x: flow.left + flow.contentWidth / 2, y: flow.y + 15, w: flow.contentWidth / 2, h: 40, stroke: LIGHT, width: 0.6 });
  flow.space(60);

  return { title: "Memoria técnica de diseño (modelo general)", fileName: "memoria-tecnica-de-diseno", pages: flow.pages };
}
