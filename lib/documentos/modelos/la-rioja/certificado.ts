// Certificado de instalación eléctrica de baja tensión de La Rioja (Mod. BT-20
// rev.16): escribe los datos del expediente sobre el modelo del Gobierno de La
// Rioja (ver origen.ts), cada uno en su casilla.
//
// El modelo tiene dos hojas: 1) nueva o ampliación, titular, descripción de la
// instalación (potencias, tensión, CUPS, tipo y uso, generación), proyecto o
// memoria, empresa instaladora y organismo de control, lo que se adjunta,
// lugar y fecha; 2) tabla de tipos de instalación (los grupos del apdo. 3.1 de
// la ITC-BT-04 por tramos de potencia, con «Marcar con una X el/los tipo/s de
// instalación») y potencias de la ampliación. Firma y sello van a mano.

import { formatCompact } from "@/lib/formato";
import type { DossierResult } from "../../calculo";
import { fieldCross, fieldText, type DocFile, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../../pagina";
import { generatorKw, type DocumentationResult, type GroupFinding } from "../../requisitos";
import type { Dossier } from "../../tipos";
import { num } from "../comunes";
import { KIND_NAMES } from "../hojas";
import { CERT_LA_RIOJA_FILES, CERT_LA_RIOJA_SOURCE } from "./origen";

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

type Rect = readonly [number, number, number, number];
const box = (page: number, [x, y, w, h]: Rect, size = 8): FormField => ({ page, x, y, w, h, kind: "text", size });
const check = (page: number, x: number, y: number, side = 6.7): FormField => ({ page, x, y, w: side, h: side, kind: "check" });
/** Cuadradito de la columna derecha de la tabla de la hoja 2. */
const row = (y: number): FormField => check(2, 551.5, y);

/**
 * Casillas medidas en el PDF que sale de LibreOffice (el .doc no es un
 * formulario). Puntos desde la esquina superior izquierda de la hoja.
 */
export const CERT_LA_RIOJA_CELLS = {
  newInstallation: check(1, 29.6, 127.4, 9),
  extension: check(1, 29.6, 145.8, 9),
  // Titular
  holderId: box(1, [57, 171.5, 87, 13.5]),
  holderName: box(1, [147, 171.5, 240, 13.5]),
  holderTown: box(1, [390, 171.5, 177, 13.5]),
  holderStreet: box(1, [57, 194, 438, 13.5]),
  holderPostalCode: box(1, [498, 194, 69, 13.5]),
  holderEmail: box(1, [57, 216.5, 352, 13.5]),
  holderPhone: box(1, [413, 216.5, 154, 13.5]),
  // Descripción de la instalación
  siteStreet: box(1, [57, 246.5, 366, 13.5]),
  siteTown: box(1, [426, 246.5, 141, 13.5]),
  maxAdmissibleW: box(1, [109, 263.5, 72, 17]),
  installedW: box(1, [277, 263.5, 92, 17]),
  voltage: box(1, [92, 289, 189, 15]),
  cups: box(1, [328, 289, 239, 15]),
  type: box(1, [57, 320.5, 248, 14], 7.5),
  use: box(1, [309, 320.5, 258, 14]),
  generationW: box(1, [398, 338, 66, 18]),
  // Proyecto, dirección de obra o memoria técnica
  author: box(1, [57, 373.5, 313, 19]),
  authorCollege: box(1, [373, 373.5, 194, 19]),
  // Empresa instaladora y organismo de control
  companyRegistration: box(1, [58, 438, 104, 18.5]),
  company: box(1, [165, 438, 402, 18.5]),
  installerName: box(1, [165, 466.5, 402, 18.5]),
  inspectionNumber: box(1, [427, 495, 140, 18.5]),
  // Se adjunta
  attachProject: check(1, 65.6, 564.8),
  attachMtd: check(1, 65.6, 574.0),
  attachInspection: check(1, 65.6, 583.2),
  attachEfficiency: check(1, 65.2, 620.0),
  // En ..., a ...
  place: box(1, [270, 663, 113, 12]),
  date: box(1, [394, 663, 165, 12]),
  // Hoja 2 · Tipo de instalación: cuadraditos de cada tramo
  groupRows: {
    a: [row(57.7), row(69.0), row(80.4)],
    b: [row(91.7), row(103.1)],
    wet: [row(114.4), row(125.8), row(137.1)],
    generators: [row(148.5), row(159.8)],
    d: [row(171.2), row(182.5)],
    e: [row(195.8), row(215.6)],
    f: [row(233.6), row(244.9)],
    g: [row(256.3), row(267.6)],
    h: [row(279.0), row(290.3), row(301.7)],
    i: [row(313.0)],
    k: [row(381.1), row(392.4)],
    m: [row(426.5)],
    pool: [row(437.8), row(449.2), row(460.5)],
    fountain: [row(471.9), row(483.2)],
    ev: [row(494.6), row(505.9)],
    evOutdoor: [row(517.3), row(528.6)],
    evMode4: [row(541.9)],
    other: [row(559.8)],
  },
  // Cuadraditos de la izquierda en las filas que juntan varios tipos
  humid: check(2, 35.0, 91.7),
  pumps: check(2, 35.0, 100.9),
  generators: check(2, 35.0, 150.4),
  heating: check(2, 35.0, 159.6),
  works: check(2, 35.0, 171.2),
  // Ampliación: potencia instalada actual
  extensionCurrentW: box(2, [300, 658.5, 136, 11.5]),
} as const;

export interface CertificateLaRiojaResult {
  file: DocFile;
  overflow: OverflowNote[];
}

/** Tramo de la tabla de la hoja 2 en el que cae una potencia: índice del primer límite que no se supera. */
function band(powerKw: number | null, limits: ReadonlyArray<number>): number | null {
  if (powerKw === null) return null;
  const index = limits.findIndex((limit) => powerKw <= limit);
  return index === -1 ? limits.length : index;
}

/** Rellena el certificado de instalación (Mod. BT-20) de La Rioja. */
export function buildCertificateLaRioja(dossier: Dossier, result: DossierResult, documentation: DocumentationResult): CertificateLaRiojaResult {
  const pages: PageItem[][] = Array.from({ length: CERT_LA_RIOJA_SOURCE.pages }, () => []);
  const overflow: OverflowNote[] = [];
  const put = (field: FormField, label: string, value: string | number | null, options?: FieldTextOptions) => {
    const textValue = typeof value === "number" ? num(value) : (value ?? "");
    if (!textValue.trim()) return;
    const drawn = fieldText(field, textValue, { size: field.size ?? 8, ...options });
    pages[field.page - 1].push(...drawn.items);
    if (drawn.truncated) overflow.push({ field: label, text: textValue });
  };
  const cross = (field: FormField | undefined, on: boolean) => {
    if (field && on) pages[field.page - 1].push(...fieldCross(field));
  };
  const centre: FieldTextOptions = { align: "center" };
  const right: FieldTextOptions = { align: "right" };
  const C = CERT_LA_RIOJA_CELLS;
  const { holder, site, supply, installer, designer, verification } = dossier;
  const powerW = supply.plannedPowerW ?? (result.installedPowerW > 0 ? result.installedPowerW : null);
  const use = site.use.trim() || KIND_NAMES[dossier.kind];
  const project = documentation.document === "project";
  const watts = (value: number | null) => (value !== null ? formatCompact(Math.round(value)) : "");

  cross(dossier.work === "new" ? C.newInstallation : C.extension, true);

  // Titular
  put(C.holderId, "NIF del titular", holder.idNumber, centre);
  put(C.holderName, "Titular", holder.name);
  put(C.holderTown, "Titular: municipio y provincia", [holder.town.trim(), holder.province.trim()].filter(Boolean).join(" (") + (holder.town.trim() && holder.province.trim() ? ")" : ""));
  put(C.holderStreet, "Titular: dirección", holder.address);
  put(C.holderPostalCode, "Titular: código postal", holder.postalCode, centre);
  put(C.holderEmail, "Titular: correo", holder.email);
  put(C.holderPhone, "Titular: teléfono", holder.phone);

  // Descripción de la instalación
  put(C.siteStreet, "Instalación: dirección", site.address);
  put(C.siteTown, "Instalación: municipio", site.town);
  put(C.maxAdmissibleW, "Potencia máxima admisible", watts(result.maxAdmissiblePowerW), right);
  put(C.installedW, "Potencia instalada (receptora)", watts(powerW), right);
  put(C.voltage, "Tensión", supply.lineType === "singlePhase" ? "230" : "230/400", centre);
  put(C.cups, "CUPS", supply.cups.replace(/\s+/g, "").toUpperCase());
  // Tipo de instalación: las letras de la tabla del reverso (las del apdo. 3.1 de la ITC-BT-04) y la clase
  const groups = [...new Set(documentation.findings.map((finding) => finding.group))];
  put(C.type, "Tipo de instalación", groups.length > 0 ? `${groups.join(", ")}) ${KIND_NAMES[dossier.kind]}` : KIND_NAMES[dossier.kind]);
  put(C.use, "Uso", use);
  const generating = dossier.otherInstallations.filter((other) => other.type === "generating").reduce((sum, other) => sum + (other.powerKw ?? 0), 0);
  const generationKw = supply.inverterKw ?? (generating > 0 ? generating : null);
  put(C.generationW, "Potencia instalada en generación", generationKw !== null ? formatCompact(Math.round(generationKw * 1000)) : "", right);

  // Proyecto o memoria: quién la redactó
  // El instalador puede redactar una memoria, no un proyecto (ITC-BT-04, apdo. 2.1): si falta el técnico, en blanco
  if (designer.signs || !project) put(C.author, "Redactado por", designer.signs ? designer.name : installer.installerName);
  if (designer.signs) put(C.authorCollege, "Colegio oficial", [designer.college.trim(), designer.collegiateNumber.trim() ? `n.º ${designer.collegiateNumber.trim()}` : ""].filter(Boolean).join(", "));

  // Empresa instaladora (el n.º de registro del instalador, en blanco) y organismo de control
  put(C.companyRegistration, "N.º de registro de la empresa", installer.registration, centre);
  put(C.company, "Empresa instaladora", installer.company);
  put(C.installerName, "Instalador", installer.installerName);
  put(C.inspectionNumber, "N.º de inspección inicial", verification.inspectionReference, centre);

  // Se adjunta: la memoria (o el proyecto), el acta de inspección si la necesita y la memoria de eficiencia del alumbrado exterior
  cross(project ? C.attachProject : C.attachMtd, true);
  cross(C.attachInspection, documentation.inspection.required);
  cross(C.attachEfficiency, dossier.kind === "outdoorLighting" && powerW !== null && powerW > 1000);

  // En ..., a ...
  const [year, month, day] = dossier.signature.date.split("-");
  put(C.place, "Lugar", dossier.signature.place, centre);
  put(C.date, "Fecha", year && month && day ? `${Number(day)} de ${MONTHS[Number(month) - 1] ?? ""} de ${year}` : "", centre);

  // ===== Hoja 2 · Tipo de instalación: el tramo de cada grupo en el que entra =====
  const finding = (group: GroupFinding["group"]) => documentation.findings.find((item) => item.group === group) ?? null;
  const mark = (rows: ReadonlyArray<FormField>, index: number | null) => {
    if (index !== null) cross(rows[Math.min(index, rows.length - 1)], true);
  };
  const R = C.groupRows;
  const a = finding("a");
  if (a) mark(R.a, band(a.powerKw, [20, 100]));
  const b = finding("b");
  if (b) {
    mark(R.b, band(b.powerKw, [10]));
    cross(C.humid, dossier.specialPremises.some((item) => item.type === "humid" || item.type === "dusty" || item.type === "corrosion"));
    cross(C.pumps, dossier.otherInstallations.some((other) => other.type === "waterPumps"));
  }
  const c = finding("c");
  if (c) {
    if (dossier.specialPremises.some((item) => item.type === "wet")) mark(R.wet, band(result.installedPowerW > 0 ? result.installedPowerW / 1000 : null, [10, 25]));
    const generators = dossier.otherInstallations.some((other) => other.type === "generating") || (supply.inverterKw ?? 0) > 0;
    const heatingCables = dossier.otherInstallations.filter((other) => other.type === "heatingCables");
    const heating = heatingCables.length > 0;
    if (generators || heating) {
      // Cada parte con su potencia: la del grupo c puede ser la del local mojado
      const powers = [generators ? generatorKw(dossier) : null, ...heatingCables.map((other) => other.powerKw)].filter((power): power is number => power !== null);
      mark(R.generators, band(powers.length > 0 ? Math.max(...powers) : null, [10]));
      cross(C.generators, generators);
      cross(C.heating, heating);
    }
  }
  const d = finding("d");
  if (d) {
    mark(R.d, band(d.powerKw, [50]));
    cross(C.works, dossier.kind === "temporaryWorks");
  }
  const e = finding("e");
  if (e) mark(R.e, band(e.powerKw, [100]));
  const f = finding("f");
  if (f) mark(R.f, band(f.powerKw, [50]));
  const spaces = site.parkingSpaces;
  if (finding("g") && spaces !== null) mark(R.g, spaces < 25 ? 0 : 1);
  if (finding("h") && spaces !== null) mark(R.h, spaces <= 5 ? 0 : spaces < 25 ? 1 : 2);
  if (finding("i")) mark(R.i, 0);
  const k = finding("k");
  if (k) mark(R.k, band(k.powerKw, [5]));
  const n = finding("n");
  if (n) {
    if (dossier.pool.present && dossier.pool.kind === "fountain") mark(R.fountain, band(n.powerKw, [5]));
    else mark(R.pool, band(n.powerKw, [5, 10]));
  }
  const z = finding("z");
  if (z) {
    if (dossier.ev.mode4) mark(R.evMode4, 0);
    else if (dossier.ev.outdoor) mark(R.evOutdoor, band(z.powerKw, [10]));
    else mark(R.ev, band(z.powerKw, [50]));
  }
  if (documentation.findings.length === 0) mark(R.other, 0);

  // Ampliación: la potencia instalada actual (la anterior la pone quien firma)
  if (dossier.work !== "new") put(C.extensionCurrentW, "Ampliación: potencia instalada actual", watts(powerW), right);

  const { width, height } = CERT_LA_RIOJA_SOURCE.pageSize;
  return {
    file: {
      title: "Certificado de instalación (La Rioja)",
      fileName: "certificado-de-instalacion",
      pages: pages.map((items, index) => ({
        label: `Certificado de instalación, hoja ${index + 1} de ${pages.length}`,
        width,
        height,
        template: { pdf: CERT_LA_RIOJA_FILES.pdf, pageIndex: index, image: CERT_LA_RIOJA_FILES.image(index + 1) },
        items,
      })),
    },
    overflow,
  };
}
