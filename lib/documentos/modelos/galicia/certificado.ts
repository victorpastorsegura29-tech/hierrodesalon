// Certificado de instalación de Galicia: escribe los datos del expediente sobre
// el anexo «Certificado de instalación eléctrica» del IN614C (ver origen.ts),
// cada uno dentro de su casilla. El impreso está en gallego.

import { formatCompact } from "@/lib/formato";
import { isDwelling, type DossierResult } from "../../calculo";
import type { FieldTextOptions } from "../../pagina";
import type { Dossier } from "../../tipos";
import { mostSignificant, num, splitAddress } from "../comunes";
import { allRcds, certificateFile, formWriter, siteUse, verificationRemarks, type CertificateResult } from "../impreso";
import { CERT_GALICIA_FIELDS as F } from "./cert-campos";
import { CERT_GALICIA_FILES, CERT_GALICIA_SOURCE } from "./origen";

/** Filas de la tabla de circuitos, de arriba abajo. */
const CIRCUIT_ROWS = [
  { number: F["txtNum@1.1"], name: F["txtDesignacion@1.1"], section: F["txtSeccion@1.2"], breaker: F["txtInterruptor@1.3"] },
  { number: F["txtNum@1.2"], name: F["txtDesignacion@1.2"], section: F["txtSeccion@1.3"], breaker: F["txtInterruptor@1.4"] },
  { number: F["txtNum@1.3"], name: F["txtDesignacion@1.3"], section: F["txtSeccion@1.4"], breaker: F["txtInterruptor@1.5"] },
  { number: F["txtNum@1.4"], name: F["txtDesignacion@1.4"], section: F["txtSeccion@1.5"], breaker: F["txtInterruptor@1.6"] },
  { number: F["txtNum@1.5"], name: F["txtDesignacion@1.5"], section: F["txtSeccion@1.6"], breaker: F["txtInterruptor@1.7"] },
  { number: F["txtNum@1.6"], name: F["txtDesignacion@1.6"], section: F["txtSeccion@1.7"], breaker: F["txtInterruptor@1.8"] },
  { number: F["txtNum@1.7"], name: F["txtDesignacion@1.7"], section: F["txtSeccion@1.8"], breaker: F["txtInterruptor@1.9"] },
  { number: F["txtNum@1.8"], name: F["txtDesignacion@1.8"], section: F["txtSeccion@1.9"], breaker: F["txtInterruptor@1.10"] },
] as const;

/** Rellena el certificado de instalación del IN614C de Galicia. */
export function buildCertificateGalicia(dossier: Dossier, result: DossierResult): CertificateResult {
  const { pages, overflow, put, cross } = formWriter(CERT_GALICIA_SOURCE.pages, 8.5);
  const centre: FieldTextOptions = { align: "center" };
  const { holder, site, supply, link, board, installer, verification } = dossier;

  put(F["txtNifCif@1.1"], "NIF de la empresa", installer.companyId);
  put(F["txtNombre@1.1"], "Titular", holder.name);
  put(F["txtNifCif@1.2"], "NIF del titular", holder.idNumber, centre);
  const address = splitAddress(site.address);
  put(F.txtEmplazamiento, "Emplazamiento", address.street);
  put(F.txtNumero, "Número", address.number, centre);
  put(F.txtPiso, "Piso", [address.floor, address.door].filter(Boolean).join(" "), centre);
  put(F.cmbProvincia, "Provincia", site.province);
  put(F.cmbAyuntamiento, "Concello", site.town);
  put(F.txtEmpresaDistribuidora, "Empresa distribuidora", supply.distributor);
  put(F.txtUso, "Uso", siteUse(dossier));
  put(F.txtSuperficie, "Superficie", site.surfaceM2);
  cross(F.cvCasilla1, dossier.work === "new");
  cross(F.cvCasilla2, dossier.work === "modification");
  cross(F.cvCasilla5, dossier.work === "extension");

  // Grado de electrificación, con las palabras de la lista del impreso
  if (isDwelling(dossier.kind)) put(F.cmbTipoVia, "Grado de electrificación", supply.grade === "basic" ? "BÁSICO" : "ELEVADO");
  put(F.txtLongitud, "Derivación individual: longitud", link.di.lengthM);
  put(F["txtSeccion@1.1"], "Derivación individual: sección", link.di.sectionMm2);
  put(F.txtTension, "Tensión", supply.lineType === "singlePhase" ? "230" : "230/400");
  put(F.txtPotencia, "Potencia máxima admisible", result.maxAdmissiblePowerW !== null ? Math.round(result.maxAdmissiblePowerW) : null);

  // Protecciones: dos filas. Los diferenciales iguales van juntos y la sensibilidad, en amperios
  const kinds = new Map<string, { ratedA: number | null; sensitivityMa: number | null; count: number }>();
  for (const { ratedA, sensitivityMa } of allRcds(board)) {
    const key = `${ratedA}/${sensitivityMa}`;
    const kind = kinds.get(key);
    if (kind) kind.count++;
    else kinds.set(key, { ratedA, sensitivityMa, count: 1 });
  }
  const rcds = [...kinds.values()];
  const rcdText = (rcd: (typeof rcds)[number]) => `${rcd.count > 1 ? `${rcd.count} × ` : ""}${num(rcd.ratedA)}`;
  const amps = (sensitivityMa: number | null) => (sensitivityMa === null ? "" : formatCompact(sensitivityMa / 1000, 3));
  put(F["txtInterruptor@1.1"], "Interruptor general", board.mainBreakerA !== null ? `${num(board.mainBreakerA)} A` : "", centre);
  const rcdRows = [
    { rated: F["txtIntensidad@1.1"], sensitivity: F["txtSensibilidad@1.1"] },
    { rated: F["txtIntensidad@1.2"], sensitivity: F["txtSensibilidad@1.2"] },
  ];
  rcds.slice(0, rcdRows.length).forEach((rcd, index) => {
    put(rcdRows[index].rated, "Diferencial: intensidad", rcdText(rcd), centre);
    put(rcdRows[index].sensitivity, "Diferencial: sensibilidad", amps(rcd.sensitivityMa), centre);
  });
  put(F.txtResistencia, "Resistencia de tierra", verification.earthResistanceOhm, { align: "right" });

  // Circuitos: si no caben, los de mayor caída y más potencia
  const { shown, rest } = mostSignificant(result.circuits, CIRCUIT_ROWS.length, result);
  shown.forEach(({ circuit }, index) => {
    const row = CIRCUIT_ROWS[index];
    put(row.number, "N.º de circuito", circuit.code, { ...centre, size: 7 });
    put(row.name, "Circuito", circuit.name.trim() || circuit.code.trim());
    put(row.section, "Circuito: sección", circuit.sectionMm2, centre);
    put(row.breaker, "Circuito: automático", circuit.protectionA, centre);
  });

  const remarks = verificationRemarks(dossier, { insulation: true });
  if (rcds.length > rcdRows.length) remarks.push(`Otros diferenciales: ${rcds.slice(rcdRows.length).map((rcd) => `${rcdText(rcd)} A, ${amps(rcd.sensitivityMa)} A`).join("; ")}.`);
  if (rest.length > 0) {
    remarks.push(`Otros circuitos: ${rest.map(({ circuit }) => `${circuit.code.trim() || circuit.name.trim()} (${num(circuit.sectionMm2)} mm², ${num(circuit.protectionA)} A)`).join("; ")}.`);
  }
  put(F.txtObservaciones, "Observaciones", remarks.join(" "), { valign: "top" });
  put(F.txtNumActa, "N.º de acta de la inspección inicial", verification.inspectionReference);

  put(F["txtNombre@1.2"], "Instalador", installer.installerName);
  put(F["txtNifCif@1.3"], "DNI del instalador", installer.installerId);
  const [year, month, day] = dossier.signature.date.split("-");
  put(F.txtFecha, "Fecha", year && month && day ? `${day}/${month}/${year}` : "", centre);

  return {
    file: certificateFile("Galicia", pages, CERT_GALICIA_SOURCE.pageSize, CERT_GALICIA_FILES),
    overflow,
    blanks: `El impreso está en gallego, y los datos van como los has escrito. La sensibilidad de los diferenciales va en amperios (0,03 A son 30 mA) y la potencia máxima admisible, en vatios. La resistencia de aislamiento medida va en «Observacións».${rest.length > 0 ? ` La tabla tiene ${CIRCUIT_ROWS.length} filas: ${rest.map(({ circuit }) => circuit.code.trim() || circuit.name.trim()).join(", ")} ${rest.length === 1 ? "va" : "van"} también ahí.` : ""} Queda en blanco el organismo de control: complétalo si hubo inspección inicial. El sello de la empresa y la firma van a mano.`,
  };
}
