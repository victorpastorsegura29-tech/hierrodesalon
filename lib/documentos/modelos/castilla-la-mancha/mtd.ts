// Memoria técnica de diseño de Castilla-La Mancha: escribe los datos del
// expediente sobre el modelo de la Junta (ver origen.ts), cada uno dentro de su
// casilla.
//
// El modelo tiene cinco hojas de memoria: 1) titular, datos de la instalación,
// enlace, protecciones, tierra y quién suscribe; 2) relación de receptores,
// memoria descriptiva y croquis de trazado; 3) resumen de cálculo de las
// instalaciones de enlace (apaisada); 4) resumen de cálculo de los circuitos
// interiores; 5) esquema unifilar. Las hojas 6 y 7 (alumbrado exterior y
// eficiencia energética) solo se añaden en instalaciones de alumbrado exterior.

import { formatCompact } from "@/lib/formato";
import { isDwelling, type CircuitResult, type DossierResult, type LineResult } from "../../calculo";
import { fieldCross, fieldText, type DocFile, type DocPage, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import type { Dossier, Line, LinkLine } from "../../tipos";
import { compactUnifilarFits, drawBlockDiagram, drawUnifilar } from "../../unifilar";
import {
  admissiblePowerW,
  bt20Code,
  cableRatedKv,
  circuitsByNumber,
  circuitWithPoints,
  conductorsText,
  electrodeKind,
  kw,
  kw2,
  lgaWithFuse,
  linkLineKind,
  material,
  mostSignificant,
  num,
  rcdSensitivities,
  SERVICE_ROW_PATTERNS,
  splitAddress,
} from "../comunes";
import { sketchInField } from "../croquis";
import { descriptionSheet, descriptiveText, layoutText } from "../descripcion";
import { KIND_NAMES } from "../hojas";
import { P1, P2, P3, P4, P5, P6, type CircuitRow, type LinkRow } from "./casillas";
import { MTD_CLM_FILES, MTD_CLM_SOURCE } from "./origen";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Siglas de la ITC-BT-20 (las de comunes.ts) escritas con palabras, que el impreso no trae leyenda de siglas. */
const BT20_WORDS: Record<string, string> = {
  "C.E.P.": "Canalización prefabricada",
  "BANDJ.": "Bandeja",
  "MOLD.": "Moldura",
  "C.P.": "Canal protectora",
  "ENTR.": "Enterrada",
  "I.H.C.": "En huecos",
  AERO: "Aérea",
  "F.D.P.": "Fijación directa",
  "T.P.": "Bajo tubo",
};

export interface MtdClmResult {
  file: DocFile;
  overflow: OverflowNote[];
  /** Circuitos que no tienen fila en el resumen de circuitos interiores y van solo en la hoja de cálculos. */
  annexCodes: string[];
  /** El esquema unifilar no cabía en su hoja y va un diagrama de bloques (el completo, en las hojas adjuntas). */
  blockDiagram: boolean;
  /** La memoria descriptiva no cabía en su recuadro y sigue en una hoja adicional. */
  descriptionSheet: boolean;
  /** Se añadieron las hojas de alumbrado exterior. */
  outdoorPages: boolean;
  /** El croquis del trazado va entero en su hoja del impreso: no hace falta otra. */
  sketchWhole: boolean;
}

/** Forma de instalación de un circuito interior (columna «Tipo instalación (ITC-BT-26)»). */
function circuitMethod(line: Pick<Line, "method">, surfaceHint: boolean): string {
  if (line.method === "A" || line.method === "A2") return "Empotrado";
  if (line.method === "B" || line.method === "B2") return surfaceHint ? "Superficie" : "Empotrado";
  if (line.method === "C") return "Sobre pared";
  return "Al aire";
}

/** Rellena el modelo de Castilla-La Mancha de la memoria técnica de diseño. */
export function buildMtdCastillaLaMancha(dossier: Dossier, result: DossierResult): MtdClmResult {
  const outdoorPages = dossier.kind === "outdoorLighting";
  const pageCount = outdoorPages ? MTD_CLM_SOURCE.pages : MTD_CLM_SOURCE.memoryPages;
  const pages: PageItem[][] = Array.from({ length: pageCount }, () => []);
  const overflow: OverflowNote[] = [];
  const put = (field: FormField, label: string, value: string | number | null, options?: FieldTextOptions) => {
    const textValue = typeof value === "number" ? num(value) : (value ?? "");
    if (!textValue.trim()) return;
    const drawn = fieldText(field, textValue, { size: 8.5, ...options });
    pages[field.page - 1].push(...drawn.items);
    if (drawn.truncated) overflow.push({ field: label, text: textValue });
  };
  const cross = (field: FormField, on: boolean) => {
    if (on) pages[field.page - 1].push(...fieldCross(field));
  };
  const centre: FieldTextOptions = { align: "center" };
  const right: FieldTextOptions = { align: "right" };
  const { holder, site, supply, link, board, installer, designer } = dossier;
  const circuits = result.circuits;
  const dwelling = isDwelling(dossier.kind);
  const powerW = supply.plannedPowerW ?? (result.installedPowerW > 0 ? result.installedPowerW : null);
  const rcds = board.mainRcd.present ? [{ ratedA: board.mainRcd.ratedA, sensitivityMa: board.mainRcd.sensitivityMa }] : board.rcds;
  const distinct = (values: Array<number | null>) =>
    [...new Set(values.filter((value): value is number => value !== null))]
      .sort((a, b) => a - b)
      .map((value) => formatCompact(value))
      .join(" / ");
  const generalRcdA = board.mainRcd.present ? board.mainRcd.ratedA : board.rcds.length === 1 ? board.rcds[0].ratedA : null;

  // ===== Hoja 1 =====
  put(P1.holderName, "Titular", holder.name);
  put(P1.holderId, "NIF del titular", holder.idNumber, centre);
  const address = splitAddress(site.address);
  put(P1.town, "Localidad", site.town);
  put(P1.street, "Calle", address.street);
  put(P1.number, "Número", address.number, centre);
  put(P1.floor, "Piso", [address.floor, address.door].filter(Boolean).join(" "), centre);

  // Datos de la instalación
  put(P1.voltage, "Tensión", supply.lineType === "singlePhase" ? "230" : "400", right);
  put(P1.plannedW, "Potencia prevista", powerW, right);
  // «Magnetotérmico o ICPM»: el interruptor general, que es el que limita la potencia de la instalación
  put(P1.icpA, "Magnetotérmico o ICPM", board.mainBreakerA, right);
  put(P1.earthOhm, "Resistencia de tierra", link.earth.resistanceOhm, right);
  put(P1.distributor, "Empresa suministradora", supply.distributor);
  // Nota (1): N nueva, A ampliación, R reforma
  put(P1.workCode, "Instalación", dossier.work === "new" ? "N" : dossier.work === "extension" ? "A" : "R", centre);
  put(P1.use, "Uso a que se destina", site.use.trim() || KIND_NAMES[dossier.kind]);
  put(P1.surface, "Superficie", site.surfaceM2, right);
  put(P1.capacity, "Aforo", /^\s*\d+\s*$/.test(site.capacity) ? site.capacity.trim() : "", right);

  // CGP o caja de seguridad (solo si la ejecuta esta memoria)
  if (link.cgp.present) {
    put(P1.cgpType, "Tipo de CGP", link.cgp.scheme);
    put(P1.cgpBaseA, "Intensidad de la base", link.cgp.ratedA, right);
    put(P1.cgpFuseA, "Intensidad del cartucho", link.cgp.fuseA, right);
  }

  // Línea general de alimentación o, si no hay, derivación individual (el impreso trae «mm² Cu»)
  const feeder: LinkLine = link.lga.present ? link.lga : link.di;
  put(P1.lineType, "Tipo de línea", linkLineKind(feeder.system), centre);
  put(P1.lineSection, "Sección de la línea", feeder.sectionMm2 !== null ? formatCompact(feeder.sectionMm2) : "", right);

  // Módulo de medida: solo si entra en esta memoria y el sitio es uno de los de la nota (6)
  if (link.meters.inScope) {
    const place =
      link.meters.placement === "concentratedRoom"
        ? "En cuarto de centralización"
        : link.meters.placement === "cpm"
          ? "En fachada"
          : link.meters.placement === "other"
            ? link.meters.otherPlace
            : "";
    put(P1.meterPlace, "Situación de la medida", place);
  }

  // Protecciones
  put(P1.mainBreakerA, "Interruptor general", board.mainBreakerA, centre);
  put(P1.rcdA, "Interruptor diferencial", distinct(rcds.map((rcd) => rcd.ratedA)), centre);
  put(P1.rcdMa, "Sensibilidad", rcdSensitivities(board), centre);

  // Puesta a tierra: número y tipo de electrodos si el texto lo dice; la sección en la casilla de la línea que se describe
  const earth = electrodeKind(link.earth.electrode);
  put(P1.electrodes, "N.º de electrodos", earth.count, centre);
  put(P1.earthType, "Tipo de toma de tierra", earth.type, centre);
  const bondSection = /(\d+(?:[.,]\d+)?)\s*mm/i.exec(link.earth.bondConductor);
  const mainEarth = /principal/i.test(link.earth.bondConductor);
  put(mainEarth ? P1.mainEarthSection : P1.bondSection, mainEarth ? "Línea principal de tierra" : "Línea de enlace", bondSection ? bondSection[1].replace(".", ",") : "", centre);

  // Quién suscribe: la persona instaladora o el técnico competente, y la empresa instaladora
  if (designer.signs) {
    cross(P1.byTechnician, true);
    put(P1.signerName, "Técnico", designer.name);
  } else {
    cross(P1.byInstaller, true);
    put(P1.signerName, "Persona instaladora", installer.installerName);
    put(P1.signerId, "NIF de la persona instaladora", installer.installerId, centre);
  }
  put(P1.company, "Empresa instaladora", installer.company);
  put(P1.companyRegistration, "N.º de registro", installer.registration, centre);
  const [year, month, day] = dossier.signature.date.split("-");
  const place = dossier.signature.place.trim();
  if (year && month && day) {
    put(P1.signDate, "Fecha", `${place ? `En ${place}, a` : "A"} ${Number(day)} de ${MONTHS[Number(month) - 1] ?? ""} de ${year}`);
  }

  // ===== Hoja 2 · Receptores, memoria descriptiva y croquis de trazado =====
  const receivers = circuits.map((entry) => `${circuitWithPoints(entry.circuit)}${entry.circuit.powerW !== null ? `: ${num(Math.round(entry.circuit.powerW))} W` : ""}`);
  put(P2.receivers, "Relación de receptores", receivers.join(receivers.length > 9 ? "; " : "\n"), { size: 8 });
  const description = descriptiveText(dossier, result).join("\n");
  const drawnDescription = fieldText(P2.description, description, { size: 8 });
  const needsSheet = drawnDescription.truncated || (drawnDescription.items[0]?.size ?? 8) < 6.5;
  if (needsSheet) {
    put(P2.description, "Memoria descriptiva", "Sigue en la hoja adicional de memoria descriptiva.", { size: 9 });
  } else {
    pages[1].push(...drawnDescription.items);
  }
  const sketch = sketchInField(dossier, P2.layout, layoutText(dossier));
  pages[1].push(...sketch.items);
  put(sketch.note, "Croquis de trazado", layoutText(dossier), { size: sketch.noteSize });

  // ===== Hoja 3 · Instalaciones de enlace =====
  const linkRow = (row: LinkRow, line: LinkLine, calc: LineResult | null, values: { power: number | null; admissible: number | null; installed: number | null; breakerA?: number | null; rcdA?: number | null }) => {
    const [power, voltage, current, conductors, mat, ratedKv, method, length, drop, admissible, installed, fuse, breaker, rcd] = row.cells;
    const small: FieldTextOptions = { align: "center", size: 7 };
    put(power, "Enlace: potencia", kw(values.power), small);
    put(voltage, "Enlace: tensión", calc ? num(calc.voltageV) : "", small);
    put(current, "Enlace: intensidad", calc ? num(calc.designCurrentA, 2) : "", small);
    put(conductors, "Enlace: conductores", conductorsText(line, line.lineType), small);
    put(mat, "Enlace: material", line.sectionMm2 !== null ? material(line) : "", small);
    put(ratedKv, "Enlace: aislamiento", cableRatedKv(line.cable), small);
    put(method, "Enlace: tipo de instalación", BT20_WORDS[bt20Code(line)] ?? "", small);
    put(length, "Enlace: longitud", line.lengthM, small);
    put(drop, "Enlace: caída de tensión", calc?.dropPercent != null ? num(calc.dropPercent, 2) : "", small);
    put(admissible, "Enlace: potencia admisible", kw2(values.admissible), small);
    put(installed, "Enlace: potencia instalada", kw(values.installed), small);
    put(fuse, "Enlace: fusible", line.protectionA, small);
    put(breaker, "Enlace: IGA", values.breakerA ?? null, small);
    put(rcd, "Enlace: diferencial", values.rcdA ?? null, small);
  };
  if (link.lga.present && link.lga.sectionMm2 !== null) {
    const lga = lgaWithFuse(dossier);
    linkRow(P3.lga[0], lga, result.lga, { power: lga.powerW, admissible: admissiblePowerW(lga, result.lga), installed: null });
  }
  if (link.di.sectionMm2 !== null) {
    // Fila de la derivación: la de su clase de instalación (vivienda básica o elevada, servicios generales, garaje, local u otra)
    const garage = dossier.kind === "garageNatural" || dossier.kind === "garageForced";
    const premises = dossier.kind === "premises" || dossier.kind === "publicPremises";
    const row = dwelling
      ? (supply.grade === "basic" ? P3.basic : P3.high)[0]
      : dossier.kind === "commonServices"
        ? P3.services[0]
        : garage
          ? P3.garage[0]
          : premises
            ? P3.premises[0]
            : P3.other[0];
    if (row.label && (dwelling || premises)) put(row.label, "Tipo de derivación", "A", { align: "center", size: 7 });
    if (row.label && row === P3.other[0]) put(row.label, "Instalación", site.use.trim() || KIND_NAMES[dossier.kind], { size: 7 });
    linkRow(row, link.di, result.di, {
      power: result.diPowerW,
      admissible: result.maxAdmissiblePowerW,
      installed: result.installedPowerW > 0 ? result.installedPowerW : null,
      breakerA: board.mainBreakerA,
      rcdA: generalRcdA,
    });
  }

  // ===== Hoja 4 · Circuitos interiores =====
  const surfaceHint = /superficie|superficial|\bvist[ao]s?\b/i.test(dossier.layoutNote);
  const circuitRow = (row: CircuitRow, entry: CircuitResult) => {
    const { circuit, line } = entry;
    const label = circuit.code.trim() || circuit.name.trim();
    const [power, voltage, current, conductors, mat, ratedKv, method, length, drop, admissible, installed, protection] = row.cells;
    const small: FieldTextOptions = { align: "center", size: 7 };
    put(power, `${label}: potencia`, kw(circuit.powerW), small);
    put(voltage, `${label}: tensión`, num(line.voltageV), small);
    put(current, `${label}: intensidad`, num(line.designCurrentA, 2), small);
    put(conductors, `${label}: conductores`, conductorsText(circuit, circuit.lineType), small);
    put(mat, `${label}: material`, circuit.sectionMm2 !== null ? material(circuit) : "", small);
    put(ratedKv, `${label}: aislamiento`, cableRatedKv(circuit.cable), small);
    put(method, `${label}: tipo de instalación`, circuitMethod(circuit, surfaceHint), small);
    put(length, `${label}: longitud`, circuit.lengthM, small);
    put(drop, `${label}: caída de tensión`, line.dropPercent !== null ? num(line.dropPercent, 2) : "", small);
    put(admissible, `${label}: potencia admisible`, kw2(admissiblePowerW(circuit, line)), small);
    put(installed, `${label}: potencia instalada`, kw(circuit.powerW), small);
    put(protection, `${label}: protección`, circuit.protectionA, small);
  };
  const placed = new Set<string>();
  if (dwelling) {
    // Cada circuito en la fila de su número, en la primera vivienda tipo de su grado
    const block = (supply.grade === "basic" ? P4.basic : P4.high)[0];
    put(block.type, "Tipo de vivienda", "A", centre);
    for (const [n, entry] of circuitsByNumber(circuits, block.rows.length)) {
      circuitRow(block.rows[n - 1], entry);
      placed.add(entry.circuit.id);
    }
  } else if (dossier.kind === "commonServices") {
    // Servicios generales: cada circuito en la fila que dice su nombre; uno de los demás, en «Otros»
    const used = new Set<number>();
    const rest: CircuitResult[] = [];
    for (const entry of circuits) {
      const index = SERVICE_ROW_PATTERNS.findIndex((pattern, position) => !used.has(position) && pattern.test(entry.circuit.name));
      if (index >= 0) {
        used.add(index);
        circuitRow(P4.services[index], entry);
        placed.add(entry.circuit.id);
      } else {
        rest.push(entry);
      }
    }
    if (rest.length > 0) {
      circuitRow(P4.services[P4.services.length - 1], rest[0]);
      placed.add(rest[0].circuit.id);
    }
  } else {
    // El resto de instalaciones: «Circuito 1» a «Circuito 5». Si hay más, los más significativos por carga y caída de tensión
    mostSignificant(circuits, P4.industrial.length, result).shown.forEach((entry, index) => {
      circuitRow(P4.industrial[index], entry);
      placed.add(entry.circuit.id);
    });
  }
  const annexCodes = circuits.filter((entry) => !placed.has(entry.circuit.id)).map((entry) => entry.circuit.code.trim() || entry.circuit.name.trim());

  // ===== Hoja 5 · Esquema unifilar (o diagrama de bloques si no cabe; el completo va en las hojas adjuntas) =====
  const area = P5.unifilar;
  const unifilarBox = { x: area.x + 4, y: area.y + 4, width: area.w - 8, height: area.h - 8 };
  let blockDiagram = false;
  if (dossier.circuits.length > 0) {
    if (compactUnifilarFits(dossier, unifilarBox)) {
      pages[4].push(...drawUnifilar(dossier, result, unifilarBox, { compact: false }));
    } else {
      blockDiagram = true;
      pages[4].push(...drawBlockDiagram(dossier, unifilarBox));
    }
  }

  // ===== Hojas 6 y 7 · Alumbrado exterior: uso y relación de luminarias (por circuitos) =====
  if (outdoorPages) {
    put(P6.use, "Uso del alumbrado", site.use);
    const lighting = circuits.filter((entry) => entry.circuit.use === "lighting");
    const shown = lighting.slice(0, P6.rows.length);
    shown.forEach((entry, index) => {
      const row = P6.rows[index];
      put(row.units, "Luminarias: unidades", entry.circuit.points, centre);
      put(row.description, "Luminarias: descripción", [entry.circuit.code.trim(), entry.circuit.name.trim()].filter(Boolean).join(" "));
      put(row.kw, "Luminarias: potencia", kw(entry.circuit.powerW), centre);
    });
    const total = lighting.reduce((sum, entry) => sum + (entry.circuit.powerW ?? 0), 0);
    if (lighting.length > 0) put(P6.totalKw, "Total alumbrado", kw(total), centre);
  }

  const { width, height } = MTD_CLM_SOURCE.pageSize;
  const landscape: readonly number[] = MTD_CLM_SOURCE.landscapePages;
  const docPages: DocPage[] = pages.map((items, index) => {
    const turned = landscape.includes(index + 1);
    return {
      label: `Memoria técnica de diseño, hoja ${index + 1} de ${pages.length}`,
      width: turned ? height : width,
      height: turned ? width : height,
      template: { pdf: MTD_CLM_FILES.pdf, pageIndex: index, image: MTD_CLM_FILES.image(index + 1) },
      items,
    };
  });
  if (needsSheet) docPages.push(...descriptionSheet(dossier, result, "Hoja adicional de la memoria técnica de diseño (Castilla-La Mancha)"));

  return {
    file: { title: "Memoria técnica de diseño (Castilla-La Mancha)", fileName: "memoria-tecnica-de-diseno", pages: docPages },
    overflow,
    annexCodes,
    blockDiagram,
    descriptionSheet: needsSheet,
    outdoorPages,
    sketchWhole: sketch.whole,
  };
}
