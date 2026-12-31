// Memoria técnica de diseño de Extremadura (anexo IV de la Resolución de 31 de
// octubre de 2017): escribe los datos del expediente sobre el modelo de la
// Junta (ver origen.ts), cada uno dentro de su casilla.
//
// Son siete hojas: 1) titular, redactor, instalación y receptores; 2) vivienda
// y edificio de viviendas; 3) ampliaciones y memoria descriptiva; 4)
// aclaraciones; 5) cálculos (apaisada); 6) esquema unifilar; 7) croquis y
// firma. La octava del modelo son las instrucciones y no se entrega.

import { formatCompact, formatNumber } from "@/lib/formato";
import { DWELLING_CIRCUIT_LOAD } from "@/lib/normativa/rebt";
import { dwellingCircuitPower, isDwelling, powerFromCurrent, type CircuitResult, type DossierResult, type LineResult } from "../../calculo";
import { INK, type DocFile, type FieldTextOptions, type OverflowNote } from "../../pagina";
import type { DocumentationResult } from "../../requisitos";
import type { Circuit, Dossier, Line } from "../../tipos";
import { compactUnifilarFits, drawBlockDiagram, drawUnifilar } from "../../unifilar";
import { conduitColumn } from "../cataluna/mtd";
import { insulationText, kw, lgaWithFuse, material, mostSignificant, num, surgeProtector } from "../comunes";
import { sketchInField } from "../croquis";
import { descriptiveText, layoutText } from "../descripcion";
import { KIND_NAMES } from "../hojas";
import { allRcds, cableLevel, distinct, formWriter, sectionTriple, signatureParts, siteUse } from "../impreso";
import { CALC, P1, P2, P3, P4, P5, P6, P7, PAGE_NUMBERS } from "./casillas";
import { MTD_EXTREMADURA_FILES, MTD_EXTREMADURA_SOURCE } from "./origen";

/** Equipos de los servicios generales de un edificio: cómo se reconocen en el nombre del circuito. */
const SERVICE_PATTERNS: ReadonlyArray<readonly [keyof typeof P2.services, RegExp]> = [
  ["hoists", /montacarga|elevador|plataforma/i],
  ["lifts", /ascensor/i],
  ["pumps", /presi[oó]n|bombeo|grupo de agua/i],
  ["heat", /calor|calefac|caldera|aerotermia/i],
  ["cold", /fr[ií]o|clima|refriger/i],
];

/** Fila de un circuito de servicios generales: el alumbrado y las tomas del cuarto de un equipo no son ese equipo. */
function serviceRow(circuit: Circuit): keyof typeof P2.services {
  if (/garaje|aparcamiento/i.test(circuit.name)) return "garage";
  if (circuit.use === "lighting" || /alumbrado|iluminaci|emergencia/i.test(circuit.name)) return "lighting";
  if (/\btomas?\b|enchufe/i.test(circuit.name)) return "others";
  return SERVICE_PATTERNS.find(([, pattern]) => pattern.test(circuit.name))?.[0] ?? "others";
}

/** Lo que se tacha en la declaración de la hoja 7 («táchese lo que no proceda»): dónde está cada parte del renglón. */
const DECLARATION = { y: 597.8, installer: [84.5, 239], designer: [249.5, 365.5] } as const;

export interface MtdExtremaduraResult {
  file: DocFile;
  overflow: OverflowNote[];
  /** `true` si el unifilar no cabe en su recuadro y se pone un diagrama de bloques. */
  blockDiagram: boolean;
  /** Circuitos que no caben en la tabla de cálculos (22 filas) y van solo en la hoja de cálculos. */
  annexCodes: string[];
  /** Circuitos que no caben en la tabla de receptores y van juntos en «Resto». */
  receiversGrouped: number;
  /** El croquis del trazado va entero en su hoja del impreso: no hace falta otra. */
  sketchWhole: boolean;
}

function circuitCode(entry: Pick<CircuitResult, "circuit">): string {
  return entry.circuit.code.trim() || entry.circuit.name.trim();
}

/** Canalización de una línea en palabras, con el diámetro del tubo. */
function conduitText(line: Pick<Line, "method"> & { system?: string; conduitMm: number | null }, surfaceHint: boolean): string {
  const where = conduitColumn(line, surfaceHint);
  const system = line.system?.trim() || { embedded: "Tubo empotrado", surface: "Tubo en superficie", buried: "Enterrado", free: line.method === "C" ? "Sobre pared" : "Al aire" }[where];
  return line.conduitMm !== null ? `${system}, Ø ${num(line.conduitMm)} mm` : system;
}

/**
 * Potencia y coeficiente de cálculo de un circuito de vivienda. La nota 4 de la
 * hoja 5 pide el producto Fs · Fu de la ITC-BT-25 y la potencia del expediente
 * ya lo lleva: se separa en n · Pa y su coeficiente. `null` si la potencia no
 * sale de esa fórmula (C8, C9 y C11, o escrita a mano).
 */
export function dwellingLoad(circuit: Circuit): { powerW: number; factor: number } | null {
  const { dwellingCode, points, powerW } = circuit;
  if (!dwellingCode || !points || !powerW) return null;
  const load = DWELLING_CIRCUIT_LOAD[dwellingCode];
  const forecastW = dwellingCircuitPower(dwellingCode, points);
  if (!("powerPerOutletW" in load) || forecastW === null || Math.abs(forecastW - powerW) > 1) return null;
  return { powerW: points * load.powerPerOutletW, factor: load.simultaneity * load.utilisation };
}

/** Rellena el modelo extremeño de la memoria técnica de diseño. */
export function buildMtdExtremadura(dossier: Dossier, result: DossierResult, documentation: DocumentationResult): MtdExtremaduraResult {
  const { pages, overflow, put, cross } = formWriter(MTD_EXTREMADURA_SOURCE.pages, 8);
  const centre: FieldTextOptions = { align: "center" };
  const { holder, site, supply, link, board, installer, designer } = dossier;
  const singlePhase = supply.lineType === "singlePhase";
  const powerW = result.installedPowerW > 0 ? result.installedPowerW : null;

  // ===== Hoja 1 =====
  // 1. Titular
  put(P1.holderName, "Titular", holder.name);
  put(P1.holderId, "NIF del titular", holder.idNumber);
  put(P1.holderAddress, "Domicilio del titular", holder.address);
  put(P1.holderPostalCode, "Código postal del titular", holder.postalCode);
  put(P1.holderTown, "Localidad del titular", holder.town);
  put(P1.holderProvince, "Provincia del titular", holder.province);
  put(P1.holderEmail, "Correo del titular", holder.email);
  put(P1.holderPhone, "Teléfono del titular", holder.phone);

  // 2. Redactor de la memoria
  cross(P1.byInstaller, !designer.signs);
  cross(P1.byDesigner, designer.signs);
  if (designer.signs) {
    put(P1.authorName, "Redactor", designer.name);
    put(P1.authorNumber, "N.º de colegiado", designer.collegiateNumber);
    put(P1.authorCategory, "Colegio oficial", designer.college);
  } else {
    put(P1.authorName, "Redactor", installer.installerName);
    put(P1.authorId, "NIF del redactor", installer.installerId);
    put(P1.authorAddress, "Domicilio del redactor", installer.address);
    put(P1.authorPhone, "Teléfono del redactor", installer.phone);
    put(P1.authorTown, "Localidad del redactor", installer.town);
    put(P1.authorEmail, "Correo del redactor", installer.email);
    put(P1.authorNumber, "N.º de instalador", installer.registration);
    const specialities = installer.category === "IBTE" && installer.specialities.length > 0 ? `, modalidades ${installer.specialities.join(", ")}` : "";
    put(P1.authorCategory, "Categoría", installer.category === "IBTE" ? `Especialista${specialities}` : "Básica");
  }

  // 3. Instalación
  put(P1.siteAddress, "Emplazamiento", site.address);
  put(P1.siteTown, "Localidad", site.town);
  put(P1.siteProvince, "Provincia", site.province);
  put(P1.sitePostalCode, "Código postal", site.postalCode);
  put(P1.use, "Uso", siteUse(dossier));
  put(P1.surface, "Superficie", site.surfaceM2);
  // Nota 1: la ocupación es para los locales de pública concurrencia
  if (dossier.kind === "publicPremises") put(P1.capacity, "Ocupación", site.capacity);
  // Nota 2: según la tabla del apartado 3.1 de la ITC-BT-04
  const group = documentation.findings[0];
  put(P1.installationType, "Tipo de instalación", group ? `${group.group}) ${KIND_NAMES[dossier.kind]}` : KIND_NAMES[dossier.kind]);
  cross(P1.workNew, dossier.work === "new");
  cross(P1.workExtension, dossier.work === "extension");
  cross(P1.workModification, dossier.work === "modification");

  // 4.1. Receptores (todo lo que no es vivienda ni servicios de un edificio): un circuito por fila
  const sumW = (entries: CircuitResult[]) => entries.reduce((sum, entry) => sum + (entry.circuit.powerW ?? 0), 0);
  let receiversGrouped = 0;
  const services = dossier.kind === "commonServices";
  if (!isDwelling(dossier.kind) && !services) {
    const rows = P1.receivers;
    const table = (entries: CircuitResult[], label: string, first: number) => {
      const fits = entries.length <= rows.length;
      const shown = fits ? entries : entries.slice(0, rows.length - 1);
      shown.forEach(({ circuit }, index) => {
        put(rows[index][first], `${label}: unidades`, circuit.points, centre);
        put(rows[index][first + 1], label, [circuit.code.trim(), circuit.name.trim()].filter(Boolean).join(" "));
        put(rows[index][first + 2], `${label}: potencia`, kw(circuit.powerW), centre);
      });
      if (fits) return;
      const rest = entries.slice(rows.length - 1);
      const last = rows[rows.length - 1];
      put(last[first + 1], label, `Resto: ${rest.map(circuitCode).join(", ")}`);
      put(last[first + 2], `${label}: potencia`, kw(sumW(rest)), centre);
      receiversGrouped += rest.length;
    };
    const lighting = result.circuits.filter((entry) => entry.circuit.use === "lighting");
    const power = result.circuits.filter((entry) => entry.circuit.use === "power");
    table(lighting, "Alumbrado", 0);
    table(power, "Fuerza", 3);
    if (lighting.length > 0) put(P1.totalLighting, "Total alumbrado", kw(sumW(lighting)), centre);
    if (power.length > 0) put(P1.totalPower, "Total fuerza", kw(sumW(power)), centre);
    if (result.circuits.length > 0) put(P1.total, "Potencia total", kw(sumW(result.circuits)), centre);
  }

  // ===== Hoja 2 =====
  // 4.2. Vivienda: una sola, con su grado y su previsión
  if (isDwelling(dossier.kind)) {
    cross(P2.basic, supply.grade === "basic");
    cross(P2.high, supply.grade === "high");
    put(P2.powerKw, "Previsión de potencia", kw(powerW));
    // Climatización: el circuito C9 de la ITC-BT-25 es el del aire acondicionado
    if (dossier.circuits.length > 0) {
      const climate = dossier.circuits.some((circuit) => circuit.dwellingCode === "C9" || /aire acondicionado|climatiz|\bclima\b|bomba de calor|aerotermia|\bsplits?\b|fan ?-?coil/i.test(circuit.name));
      cross(climate ? P2.climateYes : P2.climateNo, true);
    }
  }
  // 4.3. Edificio de viviendas: solo los servicios generales, que es lo que describe el expediente
  if (services) {
    const totals = new Map<keyof typeof P2.services, { count: number | null; powerW: number }>();
    for (const { circuit } of result.circuits) {
      const key = serviceRow(circuit);
      const total = totals.get(key) ?? { count: 0, powerW: 0 };
      // Unidades: los puntos de cada circuito; si alguno no los dice, en blanco
      totals.set(key, { count: total.count === null || circuit.points === null ? null : total.count + circuit.points, powerW: total.powerW + (circuit.powerW ?? 0) });
    }
    for (const [key, total] of totals) {
      const row = P2.services[key];
      if (row.count) put(row.count, "Servicios generales: unidades", total.count, centre);
      put(row.total, "Servicios generales: potencia", kw(total.powerW), centre);
    }
    if (result.circuits.length > 0) put(P2.servicesTotal, "Total de servicios generales", kw(sumW(result.circuits)), centre);
  }

  // ===== Hoja 3 · Memoria descriptiva =====
  put(P3.distributor, "Empresa distribuidora", supply.distributor);
  // Nota 3: red de distribución de empresa distribuidora
  put(P3.connection, "Punto de conexión", "R.D.D.", centre);
  cross(P3.singlePhase, singlePhase);
  cross(P3.threePhase, !singlePhase);
  put(P3.voltage, "Tensión", singlePhase ? "230" : "400/230", centre);
  put(P3.powerKw, "Potencia instalada o prevista", kw(powerW), centre);
  if (link.cgp.present) {
    put(P3.cgpBaseA, "Caja general: bases", link.cgp.ratedA, centre);
  }
  // Los fusibles de la caja protegen la línea general: también van si la caja ya estaba
  const fuseA = link.cgp.present || link.lga.present ? link.cgp.fuseA : null;
  put(P3.cgpFuseA, "Caja general: fusible", fuseA, centre);
  const { lga, di } = link;
  if (lga.present) {
    put(P3.lgaSystem, "Línea general: instalación", lga.system);
    if (lga.sectionMm2 !== null) {
      const section = formatCompact(lga.sectionMm2);
      put(P3.lgaConductor, "Línea general: conductor", material(lga), centre);
      put(P3.lgaSection, "Línea general: sección", `${section}/${section}`, centre);
      put(P3.lgaInsulation, "Línea general: aislamiento", insulationText(lga), centre);
    }
  }
  put(P3.diSystem, "Derivación individual: instalación", di.system);
  put(P3.diRated, "Derivación individual: tensión asignada", cableLevel(di.cable), centre);
  if (di.sectionMm2 !== null) {
    put(P3.diConductor, "Derivación individual: conductor", material(di), centre);
    put(P3.diSection, "Derivación individual: sección", sectionTriple(di), centre);
    put(P3.diInsulation, "Derivación individual: aislamiento", insulationText(di), centre);
  }
  put(P3.diFuseA, "Derivación individual: fusible", di.protectionA, centre);
  const { meters } = link;
  if (meters.inScope) {
    const together = meters.placement === "concentratedRoom" || meters.placement === "concentratedCabinet";
    const several = together && (meters.centralisations ?? 1) > 1;
    cross(P3.metersIndividual, meters.placement === "individual" || meters.placement === "cpm");
    cross(P3.metersTogether, together && !several);
    cross(P3.metersApart, several);
    put(P3.metersSwitchA, "Contadores: interruptor general", meters.mainSwitchA, centre);
  }
  put(P3.mainBreakerA, "Interruptor general", board.mainBreakerA, centre);
  put(P3.mainBreakingKa, "Interruptor general: poder de corte", board.mainBreakingKa, centre);
  put(P3.surge, "Protección contra sobretensiones", surgeProtector(dossier));
  const sensitivities = allRcds(board).map((rcd) => rcd.sensitivityMa);
  cross(P3.rcd10, sensitivities.includes(10));
  cross(P3.rcd30, sensitivities.includes(30));
  cross(P3.rcd300, sensitivities.includes(300));
  const others = distinct(sensitivities.filter((value) => value !== 10 && value !== 30 && value !== 300));
  cross(P3.rcdOther, others !== "");
  put(P3.rcdOtherText, "Otras sensibilidades", others);
  cross(P3.breakers, board.mainBreakerA !== null || dossier.circuits.some((circuit) => circuit.protectionA !== null));
  cross(P3.fuses, fuseA !== null);
  if (sensitivities.length > 0) put(P3.indirectContacts, "Contactos indirectos", "Corte automático: puesta a tierra e interruptores diferenciales");
  put(P3.electrode, "Tomas de tierra", link.earth.electrode);
  put(P3.earthConductor, "Conductores de tierra", link.earth.bondConductor);
  put(P3.earthOhm, "Resistencia de tierra", link.earth.resistanceOhm, centre);

  // ===== Hoja 5 · Cálculos: LGA, derivación individual y circuitos =====
  const surfaceHint = /superficie|superficial|\bvist[ao]s?\b/i.test(dossier.layoutNote);
  const rows = P5.rows;
  const freeRows = rows.length - (lga.present ? 2 : 1);
  const { shown, rest } = mostSignificant(result.circuits, freeRows, result);
  let next = 0;
  const calcRow = (name: string, line: Line & { system?: string; conduitMm: number | null }, calc: LineResult | null, linePowerW: number | null, rcdMa: number | null, load: { powerW: number; factor: number } | null = null) => {
    const row = rows[next++];
    const write = (column: number, value: string | number | null, options: FieldTextOptions = { align: "center", size: 7 }) => put(row[column], name, value, options);
    write(CALC.name, name, { size: 7 });
    write(CALC.phases, line.lineType === "singlePhase" ? "II" : "III");
    write(CALC.voltage, calc?.voltageV ?? null);
    const installedW = load?.powerW ?? linePowerW;
    write(CALC.powerW, installedW !== null ? Math.round(installedW) : null);
    // Nota 4: el coeficiente que lleva de la potencia a la de cálculo, con la que sale la intensidad
    const current = calc?.designCurrentA ?? null;
    if (current !== null && installedW) {
      const designW = powerFromCurrent(current, line.lineType) * line.powerFactor;
      write(CALC.factor, formatCompact(load?.factor ?? designW / installedW, 3));
      write(CALC.designW, Math.round(designW));
    }
    write(CALC.length, line.lengthM);
    write(CALC.current, current !== null ? formatNumber(current, 2) : "");
    write(CALC.section, line.sectionMm2 !== null ? `${formatCompact(line.sectionMm2)} ${material(line)}` : "");
    write(CALC.drop, calc?.dropPercent != null ? formatNumber(calc.dropPercent, 2) : "");
    write(CALC.limit, calc && line.sectionMm2 !== null ? num(calc.limitPercent) : "");
    write(CALC.density, current !== null && line.sectionMm2 ? formatNumber(current / line.sectionMm2, 2) : "");
    write(CALC.conduit, conduitText(line, surfaceHint));
    write(CALC.breakerA, line.protectionA);
    write(CALC.rcdMa, rcdMa);
  };
  if (lga.present) calcRow("L.G.A.", lgaWithFuse(dossier), result.lga, lga.powerW, null);
  calcRow("D.I.", { ...di, lineType: supply.lineType }, result.di, result.diPowerW, null);
  for (const { circuit, line } of shown) {
    const rcd = board.rcds.find((item) => item.id === circuit.rcdId);
    calcRow(circuitCode({ circuit }), circuit, line, circuit.powerW, rcd?.sensitivityMa ?? null, dwellingLoad(circuit));
  }
  const annexCodes = rest.map(circuitCode);
  const worst = result.circuits.reduce((max, entry) => Math.max(max, entry.totalDropPercent ?? 0), 0);
  const remarks = [
    ...(dossier.circuits.length > 0 ? ["Cada circuito va con su código del esquema unifilar."] : []),
    isDwelling(dossier.kind) ? "La caída de tensión es la de cada línea; en los circuitos, con la intensidad nominal de su automático (ITC-BT-25)." : "La caída de tensión es la de cada línea.",
    ...(worst > 0 ? [`La mayor acumulada con la derivación individual es del ${formatNumber(worst, 2)} %.`] : []),
    ...(annexCodes.length > 0 ? [`${annexCodes.join(", ")}: en la hoja de cálculos adjunta.`] : []),
  ];
  put(P5.remarks, "Observaciones de los cálculos", remarks.join(" "), { valign: "top" });

  // ===== Hoja 6 · Esquema unifilar (o diagrama de bloques si no cabe) =====
  const area = P6.unifilar;
  const box = { x: area.x + 3, y: area.y + 3, width: area.w - 6, height: area.h - 6 };
  let blockDiagram = false;
  if (dossier.circuits.length > 0) {
    if (compactUnifilarFits(dossier, box)) {
      pages[5].push(...drawUnifilar(dossier, result, box, { compact: false }));
    } else {
      blockDiagram = true;
      pages[5].push(...drawBlockDiagram(dossier, box));
    }
  }

  // ===== Hoja 7 · Croquis, declaración y firma =====
  const sketch = sketchInField(dossier, P7.layout, layoutText(dossier));
  pages[6].push(...sketch.items);
  put(sketch.note, "Croquis del trazado", layoutText(dossier), { size: sketch.noteSize, valign: "top" });
  const [x1, x2] = designer.signs ? DECLARATION.installer : DECLARATION.designer;
  pages[6].push({ kind: "line", x1, y1: DECLARATION.y, x2, y2: DECLARATION.y, width: 0.9, color: INK });
  const signature = signatureParts(dossier);
  put(P7.place, "Lugar", signature.place, { align: "right" });
  put(P7.date, "Fecha", signature.day ? `${signature.day} de ${signature.month} de ${signature.year}` : "");

  // ===== Hoja 4 · Aclaraciones: la memoria descriptiva en frases y lo que va aparte =====
  const annexes: string[] = [];
  if (receiversGrouped > 0) annexes.push("Los receptores que no caben en la hoja 1 van juntos en la fila «Resto» y detallados en la hoja de cálculos.");
  put(P4.notes, "Aclaraciones", [...descriptiveText(dossier, result), ...annexes].join("\n"), { size: 9, valign: "top" });

  // Número de cada hoja y total
  PAGE_NUMBERS.forEach((field, index) => {
    put(field.number, "Número de hoja", String(index + 1), centre);
    put(field.total, "Total de hojas", String(PAGE_NUMBERS.length), centre);
  });

  const { width, height } = MTD_EXTREMADURA_SOURCE.pageSize;
  return {
    file: {
      title: "Memoria técnica de diseño (Extremadura)",
      fileName: "memoria-tecnica-de-diseno",
      pages: pages.map((items, index) => {
        const landscape = index + 1 === MTD_EXTREMADURA_SOURCE.landscapePage;
        return {
          label: `Memoria técnica de diseño, hoja ${index + 1} de ${pages.length}`,
          width: landscape ? height : width,
          height: landscape ? width : height,
          template: { pdf: MTD_EXTREMADURA_FILES.pdf, pageIndex: index, image: MTD_EXTREMADURA_FILES.image(index + 1) },
          items,
        };
      }),
    },
    overflow,
    blockDiagram,
    annexCodes,
    receiversGrouped,
    sketchWhole: sketch.whole,
  };
}
