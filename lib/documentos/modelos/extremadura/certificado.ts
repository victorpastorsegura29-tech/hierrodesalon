// Certificado de instalación de Extremadura (21-5625, revisión 4): escribe los
// datos del expediente sobre el modelo de la Junta (ver origen.ts), cada uno
// dentro de su casilla.
//
// Es una hoja: titular, identificación, características técnicas (instalación
// receptora y línea o red), responsables, inspecciones periódicas y firma. El
// apartado «Línea o red» es para redes de distribución y queda en blanco.

import { hasEvCharging, type DossierResult } from "../../calculo";
import type { FieldTextOptions, FormField } from "../../pagina";
import type { Dossier } from "../../tipos";
import { admissiblePowerW, insulationText, kw, kw2, lgaWithFuse, material, surgeProtector } from "../comunes";
import { KIND_NAMES } from "../hojas";
import { allRcds, cableLevel, certificateFile, distinct, formWriter, insulationKohm, signatureParts, siteUse, surgeType, type CertificateResult } from "../impreso";
import { CERT_EXTREMADURA_FIELDS as F } from "./cert-campos";
import { CERT_EXTREMADURA_FILES, CERT_EXTREMADURA_SOURCE } from "./origen";

/** Provincia de la casilla, o `null` si no es de Extremadura. */
export function extremaduraProvince(province: string): "badajoz" | "caceres" | null {
  const name = province.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return name.includes("badajoz") ? "badajoz" : name.includes("caceres") ? "caceres" : null;
}

/** Modalidades de especialista I a IX, en orden. */
const SPECIALITIES: ReadonlyArray<FormField> = [
  F["Casilla de verificación70"],
  F["Casilla de verificación71"],
  F["Casilla de verificación72"],
  F["Casilla de verificación73"],
  F["Casilla de verificación74"],
  F["Casilla de verificación75"],
  F["Casilla de verificación76"],
  F["Casilla de verificación77"],
  F["Casilla de verificación78"],
];

/** Rellena el certificado de instalación eléctrica de Extremadura. */
export function buildCertificateExtremadura(dossier: Dossier, result: DossierResult): CertificateResult {
  const { pages, overflow, put, cross } = formWriter(CERT_EXTREMADURA_SOURCE.pages, 7.5);
  const centre: FieldTextOptions = { align: "center" };
  const { holder, site, supply, link, board, installer, verification } = dossier;

  // 1. Titular
  put(F.Texto1, "Titular", holder.name);
  put(F.Texto2, "NIF del titular", holder.idNumber);
  put(F.Texto4, "Domicilio del titular", holder.address);
  put(F.Texto3, "Código postal del titular", holder.postalCode);
  put(F.Texto5, "Localidad del titular", holder.town);
  put(F.Texto6, "Provincia del titular", holder.province);
  put(F.Texto7, "Correo del titular", holder.email);
  put(F.Texto8, "Teléfono del titular", holder.phone);

  // 2. Identificación de la instalación
  cross(F["Casilla de verificación9"], dossier.work === "new");
  cross(F["Casilla de verificación10"], dossier.work === "extension");
  cross(F["Casilla de verificación11"], dossier.work === "modification");
  put(F.Texto15, "Emplazamiento", site.address);
  put(F.Texto16, "Localidad", site.town);
  const province = extremaduraProvince(site.province);
  cross(F["Botón de radio13#0"], province === "badajoz");
  cross(F["Botón de radio13#1"], province === "caceres");
  put(F.Texto17, "Uso", siteUse(dossier));
  put(F.Texto18, "Superficie", site.surfaceM2);
  put(F.Texto19, "Ocupación", site.capacity || ((dossier.kind === "garageForced" || dossier.kind === "garageNatural") && site.parkingSpaces !== null ? `${site.parkingSpaces} plazas` : ""));
  put(F.Texto20, "Tipo de instalación", KIND_NAMES[dossier.kind]);

  // 3. Características técnicas
  put(F["1@1.1"], "Tensión", supply.lineType === "singlePhase" ? "230" : "3x230/400");
  put(F.Texto30, "Potencia instalada o prevista", result.installedPowerW > 0 ? kw(result.installedPowerW) : "", centre);
  put(F.Texto32, "Potencia máxima admisible", kw2(result.maxAdmissiblePowerW), centre);
  // Red de la distribuidora: es de donde salen los suministros de estos expedientes
  cross(F["Botón de radio1#0"], true);

  // Caja general de protección y línea general de alimentación
  if (link.cgp.present) {
    put(F.Texto11, "Caja general: bases", link.cgp.ratedA, centre);
  }
  // Los fusibles de la caja protegen la línea general: también van si la caja ya estaba
  const fuseA = link.cgp.present || link.lga.present ? link.cgp.fuseA : null;
  put(F.Texto13, "Caja general: fusibles", fuseA, centre);
  const conductor = (line: { sectionMm2: number | null; material: "copper" | "aluminium"; cable: string }) => (line.sectionMm2 === null ? "" : line.cable.trim() || material(line));
  const insulation = (line: typeof link.di) => (line.sectionMm2 === null ? "" : [insulationText(line), cableLevel(line.cable)].filter(Boolean).join(" "));
  const small: FieldTextOptions = { ...centre, size: 7 };
  if (link.lga.present) {
    put(F.Texto21, "Línea general: sistema de instalación", link.lga.system, small);
    put(F.Texto22, "Línea general: conductor", conductor(link.lga), small);
    put(F.Texto23, "Línea general: sección", link.lga.sectionMm2, centre);
    put(F.Texto27, "Línea general: aislamiento", insulation(link.lga), small);
    put(F.Texto28, "Línea general: potencia máxima admisible", kw2(admissiblePowerW(lgaWithFuse(dossier), result.lga)), centre);
  }
  // Derivación individual: sus fusibles son los de seguridad del contador
  put(F.Texto29, "Derivación individual: sistema de instalación", link.di.system, small);
  put(F.Texto33, "Derivación individual: conductor", conductor(link.di), small);
  put(F.Texto34, "Derivación individual: sección", link.di.sectionMm2, centre);
  put(F.Texto35, "Derivación individual: aislamiento", insulation(link.di), small);
  put(F.Texto36, "Derivación individual: potencia máxima admisible", kw2(admissiblePowerW({ ...link.di, lineType: supply.lineType }, result.di)), centre);
  put(F.Texto37, "Derivación individual: fusibles", link.di.protectionA, centre);
  put(F.Texto38, "Interruptor general", board.mainBreakerA, centre);
  put(F.Texto39, "Interruptor general: poder de corte", board.mainBreakingKa, centre);

  // Protecciones
  const surge = surgeProtector(dossier);
  put(F.Texto40, "Protección contra sobretensiones", surgeType(surge) || surge, small);
  const sensitivities = allRcds(board).map((rcd) => rcd.sensitivityMa);
  cross(F["Casilla de verificación42"], sensitivities.includes(10));
  cross(F["Casilla de verificación43"], sensitivities.includes(30));
  cross(F["Casilla de verificación44"], sensitivities.includes(300));
  const others = distinct(sensitivities.filter((value) => value !== 10 && value !== 30 && value !== 300));
  cross(F["Casilla de verificación45"], others !== "");
  put(F["1@1.2"], "Otras sensibilidades", others ? `${others} mA` : "");
  cross(F["Casilla de verificación46"], board.mainBreakerA !== null || dossier.circuits.some((circuit) => circuit.protectionA !== null));
  cross(F["Casilla de verificación47"], fuseA !== null);
  put(F.Texto48, "Protección contra contactos indirectos", sensitivities.length > 0 ? "Puesta a tierra e interruptores diferenciales" : "");
  put(F.Texto49, "Conductores de tierra", link.earth.bondConductor);
  put(F.Texto50, "Resistencia de tierra", verification.earthResistanceOhm);
  put(F.Texto51, "Resistencia de aislamiento", insulationKohm(dossier));
  const ev = hasEvCharging(dossier);
  cross(F["Botón de radio52#0"], ev);
  cross(F["Botón de radio52#1"], !ev);

  // 4. Responsables
  put(F.Texto65, "Empresa instaladora", installer.company);
  put(F.Texto66, "NIF de la empresa", installer.companyId);
  put(F.Texto67, "N.º de identificación de la empresa", installer.registration);
  const specialist = installer.category === "IBTE";
  cross(F["Botón de radio68#0"], !specialist);
  cross(F["Botón de radio68#1"], specialist);
  if (specialist) SPECIALITIES.forEach((field, index) => cross(field, installer.specialities.includes(index + 1)));
  put(F.Texto79, "Instalador", installer.installerName);
  put(F.Texto80, "NIF del instalador", installer.installerId);
  put(F.Texto87, "Referencia del certificado de inspección", verification.inspectionReference);

  // Firma
  const signature = signatureParts(dossier);
  put(F.Texto95, "Lugar", signature.place, centre);
  put(F.Texto96, "Día", signature.day, centre);
  put(F.Texto97, "Mes", signature.month, centre);
  put(F.Texto98, "Año", signature.year, centre);

  return {
    file: certificateFile("Extremadura", pages, CERT_EXTREMADURA_SOURCE.pageSize, CERT_EXTREMADURA_FILES),
    overflow,
    blanks: `Quedan en blanco, para que los completes: ${dossier.work === "new" ? "" : "el n.º de identificación de la instalación que ya existe, "}la potencia máxima a contratar, el poder de corte de los fusibles, la categoría de sobretensiones, tu habilitación como instalador, el director de obra (solo con proyecto), el organismo de control y la fecha de su certificado (si hubo inspección inicial), la declaración de inspecciones periódicas y la fecha de las pruebas, que va antes de la firma.${dossier.kind === "temporaryWorks" ? " Como es una instalación temporal, marca también qué montaje es y hasta cuándo funciona." : ""}${province === null ? " La provincia va sin marcar porque la del expediente no es Badajoz ni Cáceres." : ""} La fuente de energía va en «Red de distribución pública»: cámbiala si no es así. El apartado «Línea o red» es para redes de distribución. La resistencia de aislamiento va en kilohmios (kΩ).${verification.notes.trim() ? " El impreso no tiene observaciones: tus notas de la verificación no salen en él." : ""} La firma va a mano.`,
  };
}
