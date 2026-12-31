// Certificado de instalación de Cataluña (modelo ELEC-1): escribe los datos del
// expediente sobre el modelo de la Generalitat (ver origen.ts), cada uno en su
// sitio. El impreso está en catalán.
//
// Son dos hojas: 1) titular, empresa instaladora, dirección, tipo de actuación,
// clasificación y uso; 2) datos técnicos, certificación, observaciones y firma.
// El formulario es XFA: las casillas son las que da su propia maquetación
// (scripts/documentos/elec1-cataluna.cjs --casillas).

import { formatCompact } from "@/lib/formato";
import type { DossierResult } from "../../calculo";
import type { Box, FieldTextOptions, FormField } from "../../pagina";
import type { DocumentationResult } from "../../requisitos";
import type { Dossier, InstallationKind } from "../../tipos";
import { kw2, streetAddress } from "../comunes";
import { certificateFile, formWriter, textCell, verificationRemarks, type CertificateResult } from "../impreso";
import { ELEC1_FILES, ELEC1_SOURCE } from "./origen";

/** Renglón de la hoja 1 (16,6 puntos de alto). */
const row = (x: number, y: number, w: number): FormField => textCell(1, [x, y, w, 16.6]);
/** Renglón de la hoja 2 (11,3 puntos de alto). */
const line = (x: number, y: number, w: number): FormField => textCell(2, [x, y, w, 11.3]);
const radio = (page: number, x: number, y: number): Box & { page: number } => ({ page, x, y, w: 10, h: 17 });

const addressRows = (y: number) => ({
  streetType: row(87.9, y, 81.7),
  street: row(175.2, y, 334.5),
  number: row(515.4, y, 48.7),
  floor: row(283.4, y + 38.3, 92.1),
  door: row(385.5, y + 38.3, 89),
  postalCode: row(486, y + 38.3, 76),
  town: row(87.9, y + 76.6, 221.1),
  phone: row(314.6, y + 76.6, 79.4),
  email: row(399.7, y + 76.6, 164.4),
});

export const ELEC1_CELLS = {
  // Hoja 1
  holderName: row(87.9, 131.2, 390.9),
  holderId: row(484.4, 131.2, 79.4),
  holder: addressRows(169.4),
  company: row(87.9, 301.2, 277.5),
  registration: row(371, 301.2, 107.7),
  companyId: row(484.4, 301.2, 79.4),
  installerName: row(87.9, 339.5, 277.5),
  category: row(371, 339.5, 107.7),
  installerId: row(484.4, 339.5, 79.4),
  office: addressRows(377.8),
  site: addressRows(526.6),
  workNew: radio(1, 87.9, 657.5),
  workExtension: radio(1, 147.3, 657.5),
  workModification: radio(1, 222.4, 657.5),
  cups: textCell(1, [386.8, 660.4, 175.7, 11.3]),
  classMemory: radio(1, 246.6, 735.3),
  use: row(87.9, 770.2, 476.2),
  page1: textCell(1, [313, 829.2, 7.5, 9]),
  pages1: textCell(1, [329.5, 829.2, 9, 9]),
  // Hoja 2
  maxPowerKw: line(194.1, 110.5, 113.5),
  cgpFuseA: line(436.5, 110.5, 63.4),
  voltage: line(130.3, 127.5, 73.7),
  meterSwitchA: line(511.7, 127.5, 35),
  circuits: line(229.6, 144.5, 59.5),
  lgaSection: line(380, 144.5, 30),
  lgaMaterial: line(510.1, 144.5, 51),
  meterPlace: line(428.6, 161.5, 82.3),
  insulation: line(209.7, 178.5, 97.9),
  earthOhm: line(197, 195.5, 107.8),
  mainBreakerA: line(262.3, 212.5, 47.5),
  supplementaryNo: radio(2, 257.3, 226.7),
  signer: textCell(2, [112.9, 293.4, 217.3, 11.3]),
  remarks: { ...textCell(2, [87.9, 374.9, 474, 51]), multiline: true },
  page2: textCell(2, [313, 829.2, 7.5, 9]),
  pages2: textCell(2, [329.5, 829.2, 9, 9]),
} as const;

/** «Ús de la instal·lació» de la lista del formulario, solo donde la clase de instalación lo dice sin dudas. */
export const ELEC1_USES: Partial<Record<InstallationKind, string>> = {
  dwelling: "f) Instal·lacions d'habitatges",
  detachedDwelling: "f) Instal·lacions d'habitatges",
  industry: "a) Instal·lacions industrials",
  commonServices: "e) Instal·lacions de serveis comuns d'edificis",
  garageNatural: "j) Instal·lacions en aparcaments i estacionaments",
  garageForced: "j) Instal·lacions en aparcaments i estacionaments",
  outdoorLighting: "k) Instal·lacions d'enllumenat exterior",
  temporaryWorks: "b) Instal·lacions temporals per a obres segons l'ITC-BT-33 del REBT",
};

/** Rellena el modelo ELEC-1 de Cataluña. */
export function buildCertificateCataluna(dossier: Dossier, result: DossierResult, documentation: DocumentationResult): CertificateResult {
  const { pages, overflow, put, dot } = formWriter(ELEC1_SOURCE.pages, 9);
  const centre: FieldTextOptions = { align: "center" };
  const right: FieldTextOptions = { align: "right" };
  const C = ELEC1_CELLS;
  const { holder, site, supply, link, board, installer, verification } = dossier;
  const choose = (circle: Box & { page: number }) => dot(circle, 2.8);
  const address = (cells: ReturnType<typeof addressRows>, label: string, where: { address: string; postalCode: string; town: string; phone: string; email: string }) => {
    const parts = streetAddress(where.address);
    put(cells.streetType, `${label}: tipo de vía`, parts.streetType);
    put(cells.street, `${label}: vía`, parts.street);
    put(cells.number, `${label}: número`, parts.number);
    put(cells.floor, `${label}: piso`, parts.floor);
    put(cells.door, `${label}: puerta`, parts.door);
    put(cells.postalCode, `${label}: código postal`, where.postalCode);
    put(cells.town, `${label}: población`, where.town);
    put(cells.phone, `${label}: teléfono`, where.phone);
    put(cells.email, `${label}: correo`, where.email);
  };

  // ===== Hoja 1 =====
  put(C.holderName, "Titular", holder.name);
  put(C.holderId, "NIF del titular", holder.idNumber);
  address(C.holder, "Titular", holder);
  put(C.company, "Empresa instaladora", installer.company);
  put(C.registration, "N.º de registro (RASIC)", installer.registration);
  put(C.companyId, "NIF de la empresa", installer.companyId);
  put(C.installerName, "Instalador", installer.installerName);
  put(C.category, "Categoría", installer.category === "IBTE" ? "Especialista" : "Bàsica");
  put(C.installerId, "DNI del instalador", installer.installerId);
  // El expediente no lleva el código postal de la empresa
  address(C.office, "Empresa", { address: installer.address, postalCode: "", town: installer.town, phone: installer.phone, email: installer.email });
  address(C.site, "Instalación", { address: site.address, postalCode: site.postalCode, town: site.town, phone: site.phone, email: "" });

  choose(dossier.work === "new" ? C.workNew : dossier.work === "extension" ? C.workExtension : C.workModification);
  // Nota 5 del impreso: el CUPS no se pone en una instalación nueva
  const cupsLeftOut = dossier.work === "new" && supply.cups.trim() !== "";
  if (!cupsLeftOut) put(C.cups, "CUPS", supply.cups, { size: 8 });
  const project = documentation.document === "project";
  if (!project) choose(C.classMemory);
  const use = ELEC1_USES[dossier.kind] ?? "";
  put(C.use, "Uso de la instalación", use);

  // ===== Hoja 2 · Datos técnicos =====
  put(C.maxPowerKw, "Potencia máxima admisible", kw2(result.maxAdmissiblePowerW), right);
  put(C.voltage, "Tensión", supply.lineType === "singlePhase" ? "230 V" : "3x230/400 V");
  put(C.circuits, "N.º de circuitos", dossier.circuits.length > 0 ? dossier.circuits.length : null);
  // Solo hay una medida de aislamiento en el expediente: con tierra
  put(C.insulation, "Resistencia de aislamiento", verification.insulationMohm, right);
  put(C.earthOhm, "Resistencia de tierra", verification.earthResistanceOhm, right);
  put(C.mainBreakerA, "Interruptor general", board.mainBreakerA, right);
  choose(C.supplementaryNo);
  // Instalación de enlace: solo lo que ejecuta esta memoria
  if (link.cgp.present || link.lga.present) put(C.cgpFuseA, "Fusibles de la CGP", link.cgp.fuseA, right);
  if (link.lga.present && link.lga.sectionMm2 !== null) {
    put(C.lgaSection, "LGA: sección", formatCompact(link.lga.sectionMm2), centre);
    put(C.lgaMaterial, "LGA: material", link.lga.material === "copper" ? "Coure" : "Alumini");
  }
  const { meters } = link;
  if (meters.inScope) {
    put(C.meterSwitchA, "Interruptor general de maniobra", meters.mainSwitchA, right);
    put(C.meterPlace, "Ubicación de los contadores", meters.placement === "concentratedRoom" ? "Sala" : meters.placement === "concentratedCabinet" ? "Armari" : "Altra");
  }
  put(C.signer, "Instalador", installer.installerName);
  put(C.remarks, "Observaciones", verificationRemarks(dossier, { inspection: true }).join("\n"), { valign: "top" });

  // «Pàgina 1 de 2»
  for (const [field, value] of [[C.page1, "1"], [C.pages1, "2"], [C.page2, "2"], [C.pages2, "2"]] as const) put(field, "Página", value, { ...centre, size: 8 });

  const generating = (supply.inverterKw ?? 0) > 0 || dossier.otherInstallations.some((item) => item.type === "generating");
  const missing = [
    ...([["del titular", holder.address], ["de la empresa", installer.address], ["de la instalación", site.address]] as const).flatMap(([whose, text]) =>
      text.trim() && !streetAddress(text).streetType ? [`el tipo de vía ${whose}`] : [],
    ),
    "el bloque y la escalera",
    "el código postal de la empresa",
    ...(project ? ["la clase P1 o P2 (la instalación pide proyecto)"] : []),
    ...(use ? [] : ["el uso (elígelo en la lista del formulario)"]),
    "la resistencia de aislamiento entre conductores (la medida que tienes va en «amb terra»)",
    ...(generating ? ["la tecnología, la conexión y la potencia de la instalación generadora"] : []),
  ];
  return {
    file: certificateFile("Cataluña, ELEC-1", pages, ELEC1_SOURCE.pageSize, ELEC1_FILES),
    overflow,
    blanks: `El impreso está en catalán, y los datos van como los has escrito. Quedan en blanco, para que los completes: ${missing.join(", ")}.${cupsLeftOut ? " El CUPS no va: la nota 5 del impreso dice que no se pone en una instalación nueva." : ""} El suministro complementario va en «No»: cámbialo si lo hay. El original es un formulario rellenable de la Generalitat: si Canal Empresa te lo pide en ese formato, copia allí los datos. La firma la pone el instalador.`,
  };
}
