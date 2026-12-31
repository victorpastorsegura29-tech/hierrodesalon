// Certificados de instalación (boletines) de Andalucía, Aragón, Illes Balears,
// Canarias, Cataluña, Ceuta, Extremadura, Galicia, la Comunidad de Madrid y
// Melilla: el fondo,
// las casillas y los datos en su sitio.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier, regionExample } from "@/lib/documentos/expediente";
import { CERT_ANDALUCIA_FIELDS } from "@/lib/documentos/modelos/andalucia/cert-campos";
import { CERT_ANDALUCIA_FILES, CERT_ANDALUCIA_SOURCE } from "@/lib/documentos/modelos/andalucia/origen";
import { CERT_ARAGON_CELLS } from "@/lib/documentos/modelos/aragon/certificado";
import { CERT_ARAGON_FILES, CERT_ARAGON_SOURCE } from "@/lib/documentos/modelos/aragon/origen";
import { CERT_BALEARES_FIELDS } from "@/lib/documentos/modelos/baleares/cert-campos";
import { balearesCodes } from "@/lib/documentos/modelos/baleares/certificado";
import { CERT_BALEARES_FILES, CERT_BALEARES_SOURCE } from "@/lib/documentos/modelos/baleares/origen";
import { CERT_CANARIAS_FIELDS } from "@/lib/documentos/modelos/canarias/cert-campos";
import { surgeParts } from "@/lib/documentos/modelos/canarias/certificado";
import { CERT_CANARIAS_FILES, CERT_CANARIAS_SOURCE } from "@/lib/documentos/modelos/canarias/origen";
import { ELEC1_CELLS } from "@/lib/documentos/modelos/cataluna/certificado";
import { ELEC1_FILES, ELEC1_SOURCE } from "@/lib/documentos/modelos/cataluna/origen";
import { CERT_CEUTA_CELLS } from "@/lib/documentos/modelos/ceuta/certificado";
import { CERT_CEUTA_FILES, CERT_CEUTA_SOURCE } from "@/lib/documentos/modelos/ceuta/origen";
import { CERT_MELILLA_CELLS } from "@/lib/documentos/modelos/melilla/certificado";
import { CERT_MELILLA_FILES, CERT_MELILLA_SOURCE } from "@/lib/documentos/modelos/melilla/origen";
import { CERT_EXTREMADURA_FIELDS } from "@/lib/documentos/modelos/extremadura/cert-campos";
import { extremaduraProvince } from "@/lib/documentos/modelos/extremadura/certificado";
import { CERT_EXTREMADURA_FILES, CERT_EXTREMADURA_SOURCE } from "@/lib/documentos/modelos/extremadura/origen";
import { CERT_GALICIA_FIELDS } from "@/lib/documentos/modelos/galicia/cert-campos";
import { CERT_GALICIA_FILES, CERT_GALICIA_SOURCE } from "@/lib/documentos/modelos/galicia/origen";
import { CERT_MADRID_CELLS, isCompanyId, splitSurnames } from "@/lib/documentos/modelos/madrid/certificado";
import { CERT_MADRID_FILES, CERT_MADRID_SOURCE } from "@/lib/documentos/modelos/madrid/origen";
import { streetAddress } from "@/lib/documentos/modelos/comunes";
import { publicUse, rcdColumns } from "@/lib/documentos/modelos/impreso";
import type { DocFile, FormField } from "@/lib/documentos/pagina";
import type { Dossier, RegionCode } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

interface Form {
  files: { pdf: string; image: (page: number) => string };
  source: { pages: number; sha256: string; pageSize: { width: number; height: number } };
  cells: unknown;
}

const FORMS = {
  andalucia: { files: CERT_ANDALUCIA_FILES, source: CERT_ANDALUCIA_SOURCE, cells: CERT_ANDALUCIA_FIELDS },
  aragon: { files: CERT_ARAGON_FILES, source: CERT_ARAGON_SOURCE, cells: CERT_ARAGON_CELLS },
  baleares: { files: CERT_BALEARES_FILES, source: CERT_BALEARES_SOURCE, cells: CERT_BALEARES_FIELDS },
  canarias: { files: CERT_CANARIAS_FILES, source: CERT_CANARIAS_SOURCE, cells: CERT_CANARIAS_FIELDS },
  cataluna: { files: ELEC1_FILES, source: ELEC1_SOURCE, cells: ELEC1_CELLS },
  ceuta: { files: CERT_CEUTA_FILES, source: CERT_CEUTA_SOURCE, cells: CERT_CEUTA_CELLS },
  extremadura: { files: CERT_EXTREMADURA_FILES, source: CERT_EXTREMADURA_SOURCE, cells: CERT_EXTREMADURA_FIELDS },
  galicia: { files: CERT_GALICIA_FILES, source: CERT_GALICIA_SOURCE, cells: CERT_GALICIA_FIELDS },
  madrid: { files: CERT_MADRID_FILES, source: CERT_MADRID_SOURCE, cells: CERT_MADRID_CELLS },
  melilla: { files: CERT_MELILLA_FILES, source: CERT_MELILLA_SOURCE, cells: CERT_MELILLA_CELLS },
} satisfies Partial<Record<RegionCode, Form>>;
type Region = keyof typeof FORMS;
const REGIONS = Object.keys(FORMS) as Region[];

function allFields(cells: unknown): FormField[] {
  const out: FormField[] = [];
  const walk = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    if ("page" in value && "x" in value) out.push(value as FormField);
    else Object.values(value).forEach(walk);
  };
  walk(cells);
  return out;
}

function inField(file: DocFile, field: FormField): string {
  return file.pages[field.page - 1].items
    .flatMap((item) => (item.kind === "text" && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y <= field.y + field.h + 1.5 ? [item.text] : []))
    .join(" ");
}

/** Hay una cruz (dos trazos) o un punto relleno que empieza dentro de la casilla. */
function marked(file: DocFile, field: { page: number; x: number; y: number; w: number; h: number }): boolean {
  return file.pages[field.page - 1].items.some((item) => {
    const at = item.kind === "line" ? [item.x1, item.y1] : item.kind === "circle" ? [item.cx, item.cy] : null;
    return at !== null && at[0] >= field.x - 2.5 && at[0] <= field.x + field.w + 1 && at[1] >= field.y - 1 && at[1] <= field.y + field.h + 1;
  });
}

const dwelling = (region: Region): Dossier => regionExample(region, DATE);
const premises = (region: Region): Dossier => ({ ...exampleDossier("premises", DATE), region });
const certificate = (dossier: Dossier): DocFile => buildDocuments(dossier).certificate;
const notes = (dossier: Dossier): string => buildDocuments(dossier).certificateNotes.map((note) => note.message).join("\n");

describe.each(REGIONS)("certificado oficial · %s", (region) => {
  const { files, source, cells } = FORMS[region];

  it("el fondo tiene sus hojas, sin formulario, con sus imágenes", async () => {
    const bytes = readFileSync(join(process.cwd(), "public", files.pdf));
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(source.pages);
    expect(pdf.getForm().getFields()).toHaveLength(0);
    expect(pdf.getPage(0).getWidth()).toBeCloseTo(source.pageSize.width, 0);
    expect(pdf.getPage(0).getHeight()).toBeCloseTo(source.pageSize.height, 0);
    expect(createHash("sha256").update(bytes).digest("hex")).not.toBe(source.sha256);
    for (let page = 1; page <= source.pages; page++) expect(readFileSync(join(process.cwd(), "public", files.image(page))).length).toBeGreaterThan(5_000);
  });

  it("las casillas caben en su hoja y no se pisan entre sí", () => {
    const fields = allFields(cells);
    expect(fields.length).toBeGreaterThan(20);
    for (const field of fields) {
      expect(field.x >= 0 && field.x + field.w <= source.pageSize.width, JSON.stringify(field)).toBe(true);
      expect(field.y >= 0 && field.y + field.h <= source.pageSize.height, JSON.stringify(field)).toBe(true);
    }
    for (const [i, a] of fields.entries()) {
      for (const b of fields.slice(i + 1)) {
        // Galicia repite a propósito alguna casilla: la lista y el texto que la sustituye, en el mismo sitio
        if (a.page !== b.page || (a.x === b.x && a.y === b.y && a.w === b.w)) continue;
        const width = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const height = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        expect(width > 3 && height > 3, `${JSON.stringify(a)} y ${JSON.stringify(b)}`).toBe(false);
      }
    }
  });

  it.each([
    ["vivienda", dwelling],
    ["local", premises],
  ] as const)("%s: es el oficial, con sus hojas de fondo, los datos de quien firma y sin nada que no quepa", (_, make) => {
    const dossier = make(region);
    const set = buildDocuments(dossier);
    expect(set.officialCertificate).toBe(true);
    expect(set.certificate.pages).toHaveLength(source.pages);
    set.certificate.pages.forEach((page, index) => expect(page.template).toEqual({ pdf: files.pdf, pageIndex: index, image: files.image(index + 1) }));
    expect(set.certificateNotes.map((note) => note.code)).toEqual([`${region}-certificate-blanks`]);
    const text = set.certificate.pages.flatMap((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : []))).join(" ");
    for (const value of [dossier.installer.installerName, dossier.site.town]) expect(text).toContain(value);
  });
});

describe("cada dato en su casilla", () => {
  it("Andalucía", () => {
    const F = CERT_ANDALUCIA_FIELDS;
    const dossier = dwelling("andalucia");
    const file = certificate(dossier);
    expect(inField(file, F.nombre)).toBe(dossier.holder.name);
    expect(inField(file, F.num)).toBe("1");
    expect(inField(file, F["Cuadro combinado2"])).toBe("e) Vivienda");
    expect(inField(file, F["seccion fase2"])).toBe("16/16/16");
    expect(inField(file, F.resistencia)).toBe("150.000");
    expect(marked(file, F["Casilla de verificación#Yes"])).toBe(true);
    expect(marked(file, F["Casilla de verificación#No"])).toBe(false);
    expect(marked(file, F["Casilla de verificación2#Yes"])).toBe(true);
    expect(marked(file, F["Casilla de verificación1#No"])).toBe(true);
    expect(marked(file, F["Casilla de verificación1#Yes"])).toBe(false);
  });

  it("Andalucía: especialista con sus modalidades y ampliación", () => {
    const F = CERT_ANDALUCIA_FIELDS;
    const dossier = premises("andalucia");
    dossier.work = "extension";
    dossier.installer = { ...dossier.installer, category: "IBTE", specialities: [2, 9] };
    const file = certificate(dossier);
    expect(marked(file, F["Casilla de verificación#No"])).toBe(true);
    expect(marked(file, F["Casilla de verificación4#No"])).toBe(true);
    expect(marked(file, F["Casilla de verificación4#Yes"])).toBe(false);
    expect(inField(file, F.modalidad)).toBe("M2 M9");
  });

  it("Aragón: uso con el código de la Orden, medidas y modificación de importancia", () => {
    const C = CERT_ARAGON_CELLS;
    const dossier = premises("aragon");
    const file = certificate(dossier);
    expect(inField(file, C.use)).toMatch(/^1C/);
    expect(inField(file, C.voltage)).toBe("400");
    expect(inField(file, C.phases)).toBe("3");
    expect(inField(file, C.insulationK)).toBe("200.000");
    expect(inField(file, C.year)).toBe("26");
    expect(marked(file, C.workNew)).toBe(true);
    dossier.work = "modification";
    dossier.existing = { ...dossier.existing, majorModification: true };
    const major = certificate(dossier);
    expect(marked(major, C.workMajor)).toBe(true);
    expect(marked(major, C.workModification)).toBe(false);
    expect(notes(dossier)).toContain("potencia ampliada");
  });

  it("Aragón: el autónomo no es representante de sí mismo", () => {
    const dossier = dwelling("aragon");
    dossier.installer.companyId = dossier.installer.installerId;
    expect(inField(certificate(dossier), CERT_ARAGON_CELLS.representative)).toBe("");
  });

  it("Illes Balears", () => {
    const F = CERT_BALEARES_FIELDS;
    const file = certificate(dwelling("baleares"));
    expect(inField(file, F.A)).toBe("A.02");
    expect(marked(file, F["GRUPO TRAMITACIÓN#3"])).toBe(true);
    expect(marked(file, F["GRUPO TRAMITACIÓN#1"])).toBe(false);
    expect(marked(file, F["TENSION#230"])).toBe(true);
    expect(marked(file, F["TENSION#230/400"])).toBe(false);
    expect(inField(file, F.POTINST)).toBe("9,2");
    expect(inField(file, F.OBS)).toContain("150 MΩ");
  });

  it("Canarias: potencias en vatios, tensión con sus fases y magnetotérmicos", () => {
    const F = CERT_CANARIAS_FIELDS;
    const file = certificate(premises("canarias"));
    expect(inField(file, F.Text10)).toBe("15.000");
    expect(inField(file, F.Text13)).toBe("3x230/400 trifásica");
    expect(inField(file, F.Text72)).toBe("16-10 / 4-3");
    expect(inField(file, F.Text71)).toBe("1,5");
    expect(inField(file, F.Text75)).toBe("Tipo 2");
    expect(inField(file, F.Text76)).toBe("3");
    expect(marked(file, F.Button34)).toBe(true);
    expect(marked(file, F.Button33)).toBe(false);
  });

  it("Canarias: Up y tipo del protector, si el texto los dice", () => {
    expect(surgeParts("Tipo 1+2, Up 1.5 kV")).toEqual({ kv: "1,5", type: "Tipo 1+2" });
    expect(surgeParts("Tipo 1 y 2, Uc 0,275 kV Up 1.5kV")).toEqual({ kv: "1,5", type: "Tipo 1+2" });
    expect(surgeParts("Tipo 1 + Tipo 2, Uc 0,275 kV, 1,5 kV")).toEqual({ kv: "", type: "Tipo 1+2" });
    expect(surgeParts("Tipo 2 y 40 kA")).toEqual({ kv: "", type: "Tipo 2" });
    expect(surgeParts("Protector combinado")).toEqual({ kv: "", type: "" });
  });

  it("Cataluña: palabras en catalán y CUPS solo en lo que ya existe", () => {
    const C = ELEC1_CELLS;
    const dossier = dwelling("cataluna");
    dossier.supply.cups = "ES0000000000000000AA";
    const file = certificate(dossier);
    expect(inField(file, C.category)).toBe("Bàsica");
    expect(inField(file, C.use)).toBe("f) Instal·lacions d'habitatges");
    expect(inField(file, C.cups)).toBe("");
    expect(notes(dossier)).toContain("nota 5");
    expect(marked(file, C.workNew)).toBe(true);
    expect(marked(file, C.workExtension)).toBe(false);
    expect(marked(file, C.classMemory)).toBe(true);
    expect(inField(file, C.circuits)).toBe(String(dossier.circuits.length));
    expect(inField(file, C.insulation)).toBe("150");
    dossier.work = "extension";
    expect(inField(certificate(dossier), C.cups)).toBe("ES0000000000000000AA");
  });

  it("Ceuta: secciones, diferenciales y fecha en su sitio", () => {
    const C = CERT_CEUTA_CELLS;
    const dossier = dwelling("ceuta");
    const file = certificate(dossier);
    expect(marked(file, C.installation)).toBe(true);
    expect(inField(file, C.di.section)).toBe("16/16/16");
    expect(inField(file, C.di.level)).toBe("450/750 V");
    expect(inField(file, C.rcdRated)).toBe("40 A");
    expect(inField(file, C.insulation)).toBe("150.000");
    expect([C.day, C.month, C.year].map((field) => inField(file, field))).toEqual(["14", "diciembre", "26"]);
    expect([C.basic, C.specialist, C.singlePhase, C.threePhase, C.lgaYes, C.lgaNo].map((field) => marked(file, field))).toEqual([true, false, true, false, dossier.link.lga.present, !dossier.link.lga.present]);
    dossier.installer = { ...dossier.installer, category: "IBTE", specialities: [2, 9] };
    expect(inField(certificate(dossier), C.modality)).toBe("II, IX");
  });

  it("Melilla: valores de sus listas y CUPS solo si empieza como el impreso", () => {
    const C = CERT_MELILLA_CELLS;
    const dossier = dwelling("melilla");
    dossier.supply.cups = "ES0134 0000 0000 0000 AA";
    const file = certificate(dossier);
    expect(inField(file, C.installationType)).toBe("VIVIENDA EN BLOQUE");
    expect(inField(file, C.reason)).toBe("NUEVA INSTALACIÓN");
    expect([C.phase, C.neutral, C.protective, C.material].map((field) => inField(file, field))).toEqual(["16", "16", "16", "COBRE"]);
    expect(inField(file, C.voltage)).toBe("230");
    expect(inField(file, C.cups)).toBe("000000000000AA");
    expect(notes(dossier)).not.toContain("ES0134");
    expect(inField(file, C.remarks)).toContain("150 MΩ");
    dossier.supply.cups = "ES0021000000000000AA";
    expect(inField(certificate(dossier), C.cups)).toBe("");
    expect(notes(dossier)).toContain("ES0134");
  });

  it("Extremadura: provincia, fuente de energía y diferenciales", () => {
    const F = CERT_EXTREMADURA_FIELDS;
    const file = certificate(dwelling("extremadura"));
    expect(marked(file, F["Botón de radio13#0"])).toBe(true);
    expect(marked(file, F["Botón de radio13#1"])).toBe(false);
    expect(marked(file, F["Botón de radio1#0"])).toBe(true);
    expect(marked(file, F["Casilla de verificación43"])).toBe(true);
    expect(marked(file, F["Casilla de verificación42"])).toBe(false);
    expect(inField(file, F.Texto38)).toBe("40");
    expect(inField(file, F.Texto51)).toBe("150.000");
    expect(extremaduraProvince("Cáceres")).toBe("caceres");
    expect(extremaduraProvince("Valencia")).toBeNull();
    expect(notes(premises("extremadura"))).toContain("no es Badajoz ni Cáceres");
  });

  it("Galicia: sensibilidad en amperios, circuitos y lo que no cabe en Observacións", () => {
    const F = CERT_GALICIA_FIELDS;
    const dossier = dwelling("galicia");
    const file = certificate(dossier);
    expect(inField(file, F["txtSensibilidad@1.1"])).toBe("0,03");
    expect(inField(file, F.cmbTipoVia)).toBe("ELEVADO");
    expect(inField(file, F["txtDesignacion@1.1"])).toBe(dossier.circuits[0].name);
    expect(inField(file, F["txtInterruptor@1.3"])).toBe("10");
    expect(inField(file, F.txtFecha)).toBe("14/12/2026");
    dossier.circuits = [...dossier.circuits, ...dossier.circuits.slice(0, 4).map((circuit, index) => ({ ...circuit, id: `x${index}`, code: `X${index}`, dwellingCode: null }))];
    expect(inField(certificate(dossier), F.txtObservaciones)).toContain("Otros circuitos");
    expect(notes(dossier)).toContain("La tabla tiene 8 filas");
  });

  it("Madrid: nombre y apellidos, empresa titular y valores de las listas", () => {
    const C = CERT_MADRID_CELLS;
    const dossier = dwelling("madrid");
    dossier.holder.name = "María del Carmen de la Fuente Pérez";
    const file = certificate(dossier);
    expect([C.holderName, C.surname1, C.surname2].map((field) => inField(file, field)).join(" ")).toBe("María del Carmen de la Fuente Pérez");
    expect(inField(file, C.surname2)).toBe("Pérez");
    expect([splitSurnames("Ejemplo García"), splitSurnames("García de la Fuente"), splitSurnames("Ejemplo"), splitSurnames("")]).toEqual([["Ejemplo", "García"], ["García", "de la Fuente"], ["Ejemplo", ""], ["", ""]]);
    expect(inField(file, C.installationType)).toBe("VIVIENDA");
    expect(inField(file, C.extendedKw)).toBe("N/A");
    dossier.holder.name = "Ejemplo y Asociados, S.L.";
    dossier.holder.idNumber = "B00000000";
    const company = certificate(dossier);
    expect(inField(company, C.holderName)).toBe("Ejemplo y Asociados, S.L.");
    expect(inField(company, C.surname1)).toBe("");
    expect([isCompanyId("B12345678"), isCompanyId("12345678Z"), isCompanyId("X1234567L")]).toEqual([true, false, false]);
  });
});

describe("lo que comparten los certificados", () => {
  it("el uso de pública concurrencia solo se clasifica sin dudas", () => {
    expect(["Bar La Plaza", "Restaurante", "Hotel Ejemplo", "Guardería"].map(publicUse)).toEqual(["bar", "bar", "hotel", "nursery"]);
    expect(["Hotel Restaurante", "Gimnasio con bar", "Barbería", ""].map(publicUse)).toEqual([null, null, null, null]);
  });

  it("intensidades y sensibilidades de los diferenciales, en el mismo orden", () => {
    const { board } = premises("andalucia");
    const [rcd] = board.rcds;
    const mixed = { ...board, mainRcd: { ...board.mainRcd, present: true, ratedA: 63, sensitivityMa: 300 }, rcds: [{ ...rcd, ratedA: 40, sensitivityMa: 30 }] };
    expect(rcdColumns(mixed)).toEqual({ rated: "63 / 40", sensitivity: "300 / 30" });
    expect(rcdColumns(board)).toEqual({ rated: "40", sensitivity: "30" });
  });

  it("tipo de vía en catalán, en gallego y abreviado sin espacio", () => {
    expect(streetAddress("Carrer de Mallorca, 100")).toMatchObject({ streetType: "Carrer", street: "de Mallorca", number: "100" });
    expect(streetAddress("Rúa do Exemplo, 3")).toMatchObject({ streetType: "Rúa", street: "do Exemplo" });
    expect(streetAddress("C/Mayor, 5")).toMatchObject({ streetType: "C/", street: "Mayor" });
    const dossier = dwelling("cataluna");
    dossier.site.address = "Gran Via, 1";
    expect(notes(dossier)).toContain("el tipo de vía de la instalación");
  });

  it.each(["aragon", "baleares", "cataluna", "madrid"] as const)("%s: la referencia de la inspección inicial va en las observaciones", (region) => {
    const dossier = premises(region);
    dossier.verification.inspectionReference = "OC-1234/2026";
    const text = certificate(dossier).pages.flatMap((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : []))).join(" ");
    expect(text).toContain("OC-1234/2026");
  });

  it("Extremadura: fase de la derivación, plazas solo en garajes y fusibles con la línea general", () => {
    const F = CERT_EXTREMADURA_FIELDS;
    const dossier = dwelling("extremadura");
    dossier.link.di.lineType = "threePhase";
    dossier.site.parkingSpaces = 12;
    dossier.link.lga.present = true;
    dossier.link.cgp = { ...dossier.link.cgp, present: false, fuseA: 100 };
    const file = certificate(dossier);
    expect(inField(file, F.Texto36)).toBe("14,49");
    expect(inField(file, F.Texto19)).toBe("");
    expect(inField(file, F.Texto13)).toBe("100");
  });
});

describe("Illes Balears: códigos y grupo de tramitación (DO-11-10/20)", () => {
  const codes = (change: (dossier: Dossier) => void, base = premises("baleares")) => {
    change(base);
    return balearesCodes(base, calculateDossier(base).installedPowerW);
  };

  it("sin el n.º de plazas no se sabe el grupo de un garaje natural; con él, sí", () => {
    const unknown = codes((dossier) => Object.assign(dossier, { kind: "garageNatural", site: { ...dossier.site, parkingSpaces: null } }));
    expect(unknown.group).toBeNull();
    expect(unknown.pending.join(" ")).toContain("plazas");
    expect(codes((dossier) => Object.assign(dossier, { kind: "garageNatural", site: { ...dossier.site, parkingSpaces: 5 } }))).toMatchObject({ activity: "A.04.02.01", group: 3 });
    expect(codes((dossier) => Object.assign(dossier, { kind: "garageForced", site: { ...dossier.site, parkingSpaces: 30 } }))).toMatchObject({ activity: "A.04.01.02", group: 1 });
  });

  it("manda el grupo más exigente de los códigos específicos", () => {
    const pool = codes((dossier) => Object.assign(dossier, { pool: { ...dossier.pool, present: true, kind: "pool", powerKw: 6 } }));
    expect(pool).toMatchObject({ activity: "A.03", specific: ["06.2"], group: 2 });
    const noPower = codes((dossier) => Object.assign(dossier, { pool: { ...dossier.pool, present: true, kind: "pool", powerKw: null } }));
    expect(noPower.group).toBeNull();
  });

  it("generadores, ferias y recarga: cuentan su grupo o se avisa", () => {
    const both = codes((dossier) => Object.assign(dossier, { supply: { ...dossier.supply, inverterKw: 5 }, otherInstallations: [{ type: "generating", description: "", powerKw: 20 }] }));
    expect(both).toMatchObject({ specific: ["02.02.3"], group: null });
    const fair = codes((dossier) => Object.assign(dossier, { otherInstallations: [{ type: "fairs", description: "", powerKw: 60 }] }));
    expect(fair.group).toBe(2);
    expect(fair.pending.join(" ")).toContain("A.07.02");
    // El apartado de recarga desmarcado no cuenta, aunque guarde sus datos
    const hidden = codes((dossier) => Object.assign(dossier, { ev: { ...dossier.ev, present: false, mode4: true, powerKw: 60 }, otherInstallations: [{ type: "evCharging", description: "", powerKw: 7.4 }] }));
    expect(hidden).toMatchObject({ specific: [], group: 3 });
    const mode4 = codes((dossier) => Object.assign(dossier, { ev: { ...dossier.ev, present: true, mode4: true } }));
    expect(mode4).toMatchObject({ specific: ["14.03.1"], group: 1 });
  });
});
