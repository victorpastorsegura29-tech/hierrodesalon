// Punto de entrada: a partir de un expediente calcula la instalación y prepara
// todos sus documentos (memoria, esquema unifilar, cálculos y borrador del
// certificado), listos para la vista previa y para el PDF.

import { calculateDossier, type DossierResult } from "./calculo";
import { buildCalculationSheet, buildCertificateDraft, buildGeneralMtd, buildUnifilarSheets, type SheetOptions } from "./modelos/hojas";
import { buildMtdValencia } from "./modelos/valencia/mtd";
import type { DocFile } from "./pagina";
import { documentationFor, type DocumentationResult } from "./requisitos";
import type { Dossier, RegionCode } from "./tipos";

/** Comunidades disponibles y qué se genera para cada una. */
export const REGIONS: ReadonlyArray<{ code: RegionCode; name: string; mtd: string; certificate: string }> = [
  {
    code: "valencia",
    name: "Comunitat Valenciana",
    mtd: "Impreso oficial de la Generalitat (MTD, edición 09/03/26), relleno casilla a casilla.",
    certificate: "Borrador con los datos en el orden del certificado: el oficial se genera en el trámite telemático (CERTINS).",
  },
  {
    code: "general",
    name: "Otra comunidad (modelo general)",
    mtd: "Memoria con el contenido mínimo de la ITC-BT-04. Sirve de base, pero no es el impreso oficial de tu comunidad.",
    certificate: "Borrador con el contenido mínimo de la ITC-BT-04.",
  },
];

/** Aviso sobre un documento: algo que no cabe en el impreso, algo que va en hoja aparte... */
export interface DocumentNote {
  code: string;
  message: string;
}

export interface DocumentSet {
  result: DossierResult;
  documentation: DocumentationResult;
  /** Memoria técnica de diseño (impreso oficial o modelo general). */
  mtd: DocFile;
  /** `true` si la memoria va sobre el impreso oficial de la comunidad. */
  officialForm: boolean;
  unifilar: DocFile;
  calculations: DocFile;
  certificate: DocFile;
  notes: DocumentNote[];
}

/**
 * Calcula la instalación y prepara todos los documentos del expediente. Con
 * `options.logo`, las hojas propias llevan el logo del instalador; el impreso
 * oficial no lo lleva nunca.
 */
export function buildDocuments(dossier: Dossier, options: SheetOptions = {}): DocumentSet {
  const result = calculateDossier(dossier);
  const documentation = documentationFor(dossier, result.installedPowerW);
  const notes: DocumentNote[] = [];

  let mtd: DocFile;
  let officialForm = false;
  if (dossier.region === "valencia") {
    const built = buildMtdValencia(dossier, result);
    mtd = built.file;
    officialForm = true;
    if (built.blockDiagram) {
      notes.push({
        code: "block-diagram",
        message: "El esquema unifilar no cabe en el recuadro del impreso: se pone un diagrama de bloques y el unifilar va en la hoja adjunta, como indica la nota 10 del impreso.",
      });
    }
    if (built.circuitsOnlyInAnnex > 0) {
      notes.push({
        code: "circuits-in-annex",
        message: `La tabla E.2 del impreso tiene 9 filas: se ponen los circuitos con mayor caída de tensión y los otros ${built.circuitsOnlyInAnnex} van en la hoja de cálculos adjunta.`,
      });
    }
    for (const item of built.overflow) {
      notes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
  } else {
    mtd = buildGeneralMtd(dossier, result, documentation, options);
  }

  if (documentation.document === "project") {
    notes.push({ code: "project-needed", message: "Esta instalación precisa proyecto: la memoria técnica de diseño no basta para legalizarla." });
  }

  return {
    result,
    documentation,
    mtd,
    officialForm,
    unifilar: buildUnifilarSheets(dossier, result, options),
    calculations: buildCalculationSheet(dossier, result, documentation, options),
    certificate: buildCertificateDraft(dossier, result, documentation, options),
    notes,
  };
}
