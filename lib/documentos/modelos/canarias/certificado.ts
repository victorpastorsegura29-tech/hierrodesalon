// Certificado de instalación de Canarias (CI BT): escribe los datos del
// expediente sobre el impreso del Gobierno de Canarias (ver origen.ts), cada
// uno dentro de su casilla.
//
// Las potencias van en vatios y la tensión con sus fases, como pide la hoja de
// instrucciones del trámite. La acometida se certifica aparte.

import { formatCompact } from "@/lib/formato";
import type { DossierResult } from "../../calculo";
import type { FieldTextOptions } from "../../pagina";
import type { DocumentationResult } from "../../requisitos";
import { wrapText } from "../../texto";
import type { Dossier } from "../../tipos";
import { splitAddress, surgeProtector } from "../comunes";
import { allRcds, certificateFile, formWriter, insulationKohm, rcdColumns, signatureParts, siteUse, surgeType, verificationRemarks, type CertificateResult } from "../impreso";
import { CERT_CANARIAS_FIELDS as F } from "./cert-campos";
import { breakersText } from "./mtd";
import { CERT_CANARIAS_FILES, CERT_CANARIAS_SOURCE } from "./origen";

/** Protector contra sobretensiones: su nivel de protección (Up, en kV) y su tipo, si el texto del expediente los dice. */
export function surgeParts(surge: string): { kv: string; type: string } {
  // Otras tensiones (Uc...) también van en kV: sin «Up» delante solo vale si hay una
  const up = /\bUp\b[^\d]{0,6}(\d+(?:[.,]\d+)?)\s*kV/i.exec(surge);
  const all = [...surge.matchAll(/(\d+(?:[.,]\d+)?)\s*kV/gi)];
  const kv = up ? up[1] : all.length === 1 ? all[0][1] : "";
  return { kv: kv.replace(".", ","), type: surgeType(surge) };
}

/** Rellena el certificado de instalación CI BT de Canarias. */
export function buildCertificateCanarias(dossier: Dossier, result: DossierResult, documentation: DocumentationResult): CertificateResult {
  const { pages, overflow, put, cross } = formWriter(CERT_CANARIAS_SOURCE.pages, 8);
  const centre: FieldTextOptions = { align: "center" };
  const right: FieldTextOptions = { align: "right" };
  const { holder, site, supply, link, board, installer, verification } = dossier;

  // Titular y emplazamiento
  put(F.Text1, "Titular", holder.name);
  put(F.Text2, "Documento del titular", holder.idNumber, centre);
  const address = splitAddress(site.address);
  put(F.Text3, "Dirección", address.street);
  put(F.Text5, "Número", address.number, centre);
  put(F.Text38, "Portal o planta", [address.floor, address.door].filter(Boolean).join(" "), centre);
  put(F.Text11, "Término municipal", site.town);
  put(F.Text14, "Teléfono", site.phone.trim() || holder.phone);
  put(F.Text39, "Código postal", site.postalCode, centre);
  put(F.Text40, "Superficie", site.surfaceM2, right);
  put(F.Text4, "Uso", siteUse(dossier));

  // Potencias, en W: la prevista no puede quedar por debajo de la instalada
  const installedW = result.installedPowerW > 0 ? result.installedPowerW : null;
  put(F.Text10, "Potencia prevista", installedW, right);
  put(F.Text16, "Potencia instalada", installedW, right);
  const singlePhase = supply.lineType === "singlePhase";
  put(F.Text13, "Tensión", singlePhase ? "230 monofásica" : "3x230/400 trifásica", centre);

  // Protecciones
  cross(F.Button41, board.mainBreakerA !== null);
  put(F.Text70, "Interruptor general", board.mainBreakerA, centre);
  put(F.Text74, "Interruptor general: Icc", board.mainBreakingKa, centre);
  cross(F.Button42, dossier.circuits.some((circuit) => circuit.protectionA !== null));
  // Un punto más abajo: con dos renglones, el primero tocaba la raya de arriba
  put({ ...F.Text72, y: F.Text72.y + 1 }, "Magnetotérmicos", breakersText(dossier.circuits), centre);
  const surge = surgeProtector(dossier);
  const surgeData = surgeParts(surge);
  cross(F.Button43, surge !== "");
  put(F.Text71, "Sobretensiones", surgeData.kv, centre);
  put(F.Text75, "Sobretensiones: categoría", surgeData.type, centre);
  const rcds = allRcds(board);
  const columns = rcdColumns(board);
  cross(F.Button44, rcds.length > 0);
  put(F.Text73, "Diferencial", columns.rated, centre);
  put(F.Text19, "Diferencial: sensibilidad", columns.sensitivity, centre);
  put(F.Text76, "Diferencial: número", rcds.length > 0 ? rcds.length : null, centre);

  // Derivación individual y línea general de alimentación
  const { di, lga } = link;
  if (di.sectionMm2 !== null) {
    cross(F.Button67, di.material === "copper");
    cross(F.Button64, di.material === "aluminium");
    put(F.Text55, "Derivación individual: sección", formatCompact(di.sectionMm2), centre);
  }
  if (lga.present && lga.sectionMm2 !== null) {
    cross(F.Button69, lga.material === "copper");
    cross(F.Button61, lga.material === "aluminium");
    put(F.Text57, "Línea general: sección", formatCompact(lga.sectionMm2), centre);
  }
  put(F.Text17, "Resistencia de tierra", verification.earthResistanceOhm, centre);
  put(F.Text18, "Resistencia de aislamiento", insulationKohm(dossier), centre);

  // Observaciones: cuatro renglones sueltos
  const lines = [F.Text54, F.Text82, F.Text83, F.Text84];
  const remarks = verificationRemarks(dossier).join(" ");
  const wrapped = remarks ? wrapText(remarks, 182, 8) : [];
  wrapped.slice(0, lines.length).forEach((line, index) => put(lines[index], "Observaciones", line));
  if (wrapped.length > lines.length) overflow.push({ field: "Observaciones", text: remarks });
  put(F.Text52, "Empresa distribuidora", supply.distributor);

  // Objetivo y documentos técnicos
  cross(F.Button26, dossier.work === "new");
  cross(F.Button27, dossier.work === "modification");
  cross(F.Button28, dossier.work === "extension");
  const project = documentation.document === "project";
  cross(F.Button33, project);
  cross(F.Button34, !project);
  cross(F.Button36, project);
  cross(F.Button35, documentation.inspection.required || verification.inspectionReference.trim() !== "");

  // Instalador: las casillas E1, E6... son las modalidades de especialista
  const specialist = installer.category === "IBTE";
  cross(F.Button19, !specialist);
  cross(F.Button20, specialist);
  if (specialist) {
    const specialities = new Set(installer.specialities);
    cross(F.Button21, specialities.has(1));
    cross(F.Button22, specialities.has(6));
    cross(F.Button23, specialities.has(7));
    cross(F.Button24, specialities.has(8));
    cross(F.Button25, specialities.has(9));
  }
  put(F.Text45, "Instalador", installer.installerName);
  put(F.Text46, "Empresa instaladora", installer.company);
  put(F.Text47, "N.º de la empresa", installer.registration);
  put(F.Text50, "Teléfono de la empresa", installer.phone);
  put(F.Text49, "Correo de la empresa", installer.email);

  const signature = signatureParts(dossier);
  put(F.Text78, "Lugar", signature.place, centre);
  put(F.Text80, "Día", signature.day, centre);
  put(F.Text81, "Mes", signature.month, centre);
  put(F.Text79, "Año", signature.year.slice(2));

  return {
    file: certificateFile("Canarias", pages, CERT_CANARIAS_SOURCE.pageSize, CERT_CANARIAS_FILES),
    overflow,
    blanks: `Quedan en blanco, para que los completes: la isla, el n.º de plantas, la potencia contratada recomendada, la Icc de los magnetotérmicos, el control de potencia (ICP, maxímetro o IAR), la acometida (lleva su propio certificado), la empresa comercializadora y el n.º de C.C.I. En «n.º de carné» va el número de habilitación de la empresa: cámbialo si te piden el tuyo. Las potencias van en vatios y el aislamiento en kilohmios (KΩ). En «Magnetotérmicos» van los calibres y cuántos hay de cada uno. El impreso trae ya marcadas las verificaciones y el anexo de información al usuario: entrégalo.${specialist && installer.specialities.some((item) => ![1, 6, 7, 8, 9].includes(item)) ? " El impreso solo tiene casilla para las modalidades 1, 6, 7, 8 y 9 de especialista." : ""} Este certificado no vale para autoconsumo. El sello y la firma van a mano.`,
  };
}
