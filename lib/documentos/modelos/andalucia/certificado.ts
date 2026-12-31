// Certificado de instalación de Andalucía: escribe los datos del expediente
// sobre el modelo de la Junta (Resolución de 17 de junio de 2015, ver
// origen.ts), cada uno dentro de su casilla.
//
// Es una hoja: titular, datos y características de la instalación, inspección,
// empresa instaladora y firma. Los números de registro y de expediente los pone
// la Junta.

import type { DossierResult } from "../../calculo";
import type { FieldTextOptions } from "../../pagina";
import type { DocumentationResult } from "../../requisitos";
import type { Dossier, LinkLine } from "../../tipos";
import { insulationText, kw, rcdSensitivities, splitAddress } from "../comunes";
import { KIND_NAMES } from "../hojas";
import { allRcds, cableLevel, certificateFile, distinct, formWriter, insulationKohm, materialName, sectionTriple, signatureParts, siteUse, verificationRemarks, type CertificateResult } from "../impreso";
import { CERT_ANDALUCIA_FIELDS as F } from "./cert-campos";
import { CERT_ANDALUCIA_FILES, CERT_ANDALUCIA_SOURCE } from "./origen";

/** Rellena el certificado de instalación eléctrica de Andalucía. */
export function buildCertificateAndalucia(dossier: Dossier, result: DossierResult, documentation: DocumentationResult): CertificateResult {
  const { pages, overflow, put, cross } = formWriter(CERT_ANDALUCIA_SOURCE.pages, 8);
  const centre: FieldTextOptions = { align: "center" };
  const { holder, site, supply, link, board, installer, verification } = dossier;

  // Titular
  put(F.nombre, "Titular", holder.name);
  put(F.NIFNIEOtro, "NIF del titular", holder.idNumber);
  put(F.Domicilio, "Domicilio del titular", holder.address);
  put(F.cp, "Código postal del titular", holder.postalCode);
  put(F.Localidad, "Localidad del titular", holder.town);
  put(F.PROV01, "Provincia del titular", holder.province);
  put(F.dgfg, "Correo del titular", holder.email);
  put(F.dgdf, "Teléfono del titular", holder.phone);

  // Datos de la instalación
  const address = splitAddress(site.address);
  put(F.Emplazamiento, "Emplazamiento", address.street);
  put(F.num, "Número", address.number, centre);
  put(F.Piso, "Piso", address.floor, centre);
  put(F.Puerta, "Puerta", address.door, centre);
  put(F.Localidad0, "Localidad", site.town);
  put(F["Cuadro combinado1"], "Provincia", site.province);
  put(F.ttt, "Código postal", site.postalCode);
  // Como en la memoria: la letra del grupo del apartado 3.1 de la ITC-BT-04 y la clase de instalación
  const group = documentation.findings[0];
  put(F["Cuadro combinado2"], "Tipo de instalación", group ? `${group.group}) ${KIND_NAMES[dossier.kind]}` : KIND_NAMES[dossier.kind]);
  put(F.Uso_al_que_se_destina, "Uso", siteUse(dossier));
  put(F.Superficie_mp, "Superficie", site.surfaceM2, centre);
  put(F.CUPS, "CUPS", supply.cups);
  cross(F["Casilla de verificación#Yes"], dossier.work === "new");
  cross(F["Casilla de verificación#No"], dossier.work === "extension");
  cross(F["Casilla de verificación#YesNo"], dossier.work === "modification");

  // Características generales
  if (link.cgp.present) put(F.pppp, "Intensidad de la caja general", link.cgp.ratedA);
  cross(F["Casilla de verificación1#Yes"], link.lga.present);
  // En el impreso, el cuadrito dibujado está 1,8 puntos a la izquierda de su casilla
  const lgaNo = F["Casilla de verificación1#No"];
  cross({ ...lgaNo, x: lgaNo.x - 1.8 }, !link.lga.present);
  const conductor = (line: LinkLine, label: string, fields: { level: keyof typeof F; insulation: keyof typeof F; material: keyof typeof F; section: keyof typeof F }) => {
    put(F[fields.level], `${label}: nivel de aislamiento`, cableLevel(line.cable), { size: 7 });
    if (line.sectionMm2 === null) return;
    put(F[fields.insulation], `${label}: aislamiento`, insulationText(line), { size: 7 });
    put(F[fields.material], `${label}: conductor`, materialName(line), { size: 7 });
    put(F[fields.section], `${label}: sección`, sectionTriple(line), { size: 7 });
  };
  if (link.lga.present) conductor(link.lga, "Línea general", { level: "nivel aislamiento", insulation: "material aislamiento", material: "material conductor", section: "seccion fase" });
  conductor(link.di, "Derivación individual", { level: "nivel aislamiento2", insulation: "material aislamiento2", material: "material conductor2", section: "seccion fase2" });
  put(F.potencia, "Potencia prevista", result.installedPowerW > 0 ? kw(result.installedPowerW) : "");
  put(F["pot ind"], "Potencia de la derivación individual", kw(result.diPowerW));
  const singlePhase = supply.lineType === "singlePhase";
  cross(F["Casilla de verificación2#Yes"], singlePhase);
  cross(F["Casilla de verificación2#No"], !singlePhase);
  put(F["tensión"], "Tensión", singlePhase ? "230" : "400/230");
  put(F.Empresa_Distribuidora, "Empresa distribuidora", supply.distributor);
  put(F.intensidad, "Diferenciales: intensidad", distinct(allRcds(board).map((rcd) => rcd.ratedA)), { size: 7 });
  put(F.sensibilidad, "Diferenciales: sensibilidad", rcdSensitivities(board), { size: 7 });
  cross(F["Casilla de verificación3#Yes"], board.mainBreakerA !== null);
  put(F.Resistencia_puesta_a_tierra_0, "Resistencia de tierra", verification.earthResistanceOhm);
  put(F.resistencia, "Resistencia de aislamiento", insulationKohm(dossier));

  // Verificación e inspección
  put(F.ref, "Referencia de la inspección inicial", verification.inspectionReference);
  put(F.Empresa_Instaladora_Habilitada, "Empresa instaladora", installer.company);
  put(F.N_de_Registro, "N.º de registro (NIF)", installer.companyId.trim() || installer.registration);
  put(F["instalador BT"], "Instalador", installer.installerName);
  put(F.NIFNIEotro, "NIF del instalador", installer.installerId);
  const specialist = installer.category === "IBTE";
  cross(F["Casilla de verificación4#Yes"], !specialist);
  cross(F["Casilla de verificación4#No"], specialist);
  // Nota (5) del modelo: las modalidades se escriben «M1», «M2»...
  if (specialist) put(F.modalidad, "Modalidad", installer.specialities.map((item) => `M${item}`).join(" "), { size: 7 });
  put(F.Observaciones, "Observaciones", verificationRemarks(dossier).join(" "));

  const signature = signatureParts(dossier);
  put(F.En, "Lugar", signature.place, centre);
  put(F.a, "Día", signature.day, centre);
  put(F.de, "Mes", signature.month, centre);
  put(F.de0, "Año", signature.year, centre);

  return {
    file: certificateFile("Andalucía", pages, CERT_ANDALUCIA_SOURCE.pageSize, CERT_ANDALUCIA_FILES),
    overflow,
    blanks: `Los números de registro y de expediente los pone la Junta. Quedan en blanco, para que los completes: el bloque, el portal y la escalera, el director de obra (solo con proyecto) y el organismo de control con su n.º de notificación (si hubo inspección inicial). El tipo de instalación va con la letra del apartado 3.1 de la ITC-BT-04, como en la memoria: revísalo. ${link.lga.present ? "" : "La línea general de alimentación va marcada en «No» porque el expediente no la describe: si la hay, márcala y pon su conductor. "}La resistencia de aislamiento va en kilohmios (kΩ). El sello de la empresa y la firma van a mano.`,
  };
}
