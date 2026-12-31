// Punto de entrada: a partir de un expediente calcula la instalación y prepara
// todos sus documentos (memoria, esquema unifilar, cálculos y borrador del
// certificado), listos para la vista previa y para el PDF.

import { CONDUCTIVITY } from "@/lib/normativa/rebt";
import { calculateDossier, isDwelling, type DossierResult } from "./calculo";
import { buildCalculationSheet, buildCertificateDraft, buildGeneralMtd, buildUnifilarSheets, type SheetOptions } from "./modelos/hojas";
import { buildMtdAndalucia } from "./modelos/andalucia/mtd";
import { buildMtdAragon } from "./modelos/aragon/mtd";
import { buildMtdAsturias } from "./modelos/asturias/mtd";
import { buildMtdBaleares } from "./modelos/baleares/mtd";
import { buildMtdCanarias, overAccumulatedDrop } from "./modelos/canarias/mtd";
import { buildMtdCantabria } from "./modelos/cantabria/mtd";
import { buildMtdCastillaLaMancha } from "./modelos/castilla-la-mancha/mtd";
import { buildMtdGalicia } from "./modelos/galicia/mtd";
import { buildMtdLaRioja } from "./modelos/la-rioja/mtd";
import { buildCertificateAndalucia } from "./modelos/andalucia/certificado";
import { buildCertificateAragon } from "./modelos/aragon/certificado";
import { buildCertificateBaleares } from "./modelos/baleares/certificado";
import { buildCertificateCanarias } from "./modelos/canarias/certificado";
import { buildCertificateCataluna } from "./modelos/cataluna/certificado";
import { buildCertificateExtremadura } from "./modelos/extremadura/certificado";
import { buildCertificateCeuta } from "./modelos/ceuta/certificado";
import { buildCertificateMelilla } from "./modelos/melilla/certificado";
import { buildMtdMelilla } from "./modelos/melilla/mtd";
import { buildMtdExtremadura } from "./modelos/extremadura/mtd";
import { buildCertificateGalicia } from "./modelos/galicia/certificado";
import { buildCertificateMadrid } from "./modelos/madrid/certificado";
import type { CertificateResult } from "./modelos/impreso";
import { buildCertificateLaRioja } from "./modelos/la-rioja/certificado";
import { buildCertificateCantabria } from "./modelos/cantabria/certificado";
import { buildCertificateClm } from "./modelos/castilla-la-mancha/certificado";
import { buildCertificateEuskadi } from "./modelos/euskadi/certificado";
import { buildCertificateMurcia } from "./modelos/murcia/certificado";
import { buildCertificateNavarra } from "./modelos/navarra/certificado";
import { buildMtdEuskadi } from "./modelos/euskadi/mtd";
import { buildMtdCataluna, CATALUNA_MAX_CIRCUITS } from "./modelos/cataluna/mtd";
import { buildMtdMadrid } from "./modelos/madrid/mtd";
import { buildMtdMurcia } from "./modelos/murcia/mtd";
import { buildMtdNavarra } from "./modelos/navarra/mtd";
import { buildMtdValencia } from "./modelos/valencia/mtd";
import { buildUserInstructions } from "./modelos/instrucciones";
import { keepsExampleSketch } from "./huella";
import { buildSketchSheets, sketchDifferences } from "./modelos/croquis";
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
    code: "andalucia",
    name: "Andalucía",
    mtd: "Modelo oficial de la Junta (Resolución de 17 de junio de 2015, BOJA n.º 121), relleno casilla a casilla.",
    certificate: "Modelo oficial de la Junta (Resolución de 17 de junio de 2015, BOJA n.º 121), relleno casilla a casilla: se presenta, con la memoria, por la tramitación telemática.",
  },
  {
    code: "aragon",
    name: "Aragón",
    mtd: "Modelo oficial del Gobierno de Aragón C0001 (memoria técnica de diseño, versión 2), relleno casilla a casilla.",
    certificate: "Modelo oficial C0004 del Gobierno de Aragón (versión 3), relleno casilla a casilla: se presenta, con la memoria, en la comunicación de puesta en servicio.",
  },
  {
    code: "asturias",
    name: "Asturias",
    mtd: "Modelo oficial del Principado (memoria técnica de diseño BT-03A y BT-03BC, 7 hojas), relleno casilla a casilla, con la previsión de cargas, el cálculo de líneas y el esquema unifilar.",
    certificate: "Borrador con los datos del certificado: en Asturias el certificado de instalación se hace en la Plataforma CIE del Principado y se presenta allí, con la memoria.",
  },
  {
    code: "canarias",
    name: "Canarias",
    mtd: "Impreso oficial del Gobierno de Canarias (memoria técnica de diseño MTD BT de 2023, 11 hojas), relleno casilla a casilla.",
    certificate: "Modelo oficial CI BT del Gobierno de Canarias, relleno casilla a casilla: se presenta, con la memoria, por la tramitación telemática.",
  },
  {
    code: "cantabria",
    name: "Cantabria",
    mtd: "Modelo oficial del Gobierno de Cantabria (memoria técnica de diseño MTD-BT, anexo II, 3 hojas), relleno casilla a casilla, con el esquema unifilar (anexo 1) y los cálculos adjuntos.",
    certificate: "Modelo oficial CI-BT (anexo IV) del Gobierno de Cantabria, relleno casilla a casilla: se presenta, con la memoria, en la inscripción en el registro de instalaciones de baja tensión.",
  },
  {
    code: "castilla-la-mancha",
    name: "Castilla-La Mancha",
    mtd: "Modelo oficial de la Junta (memoria técnica de diseño de la sede electrónica, 5 hojas, y 2 más de alumbrado exterior), relleno casilla a casilla, con el esquema unifilar en su hoja.",
    certificate: "Modelo oficial de la Junta («Certificado de Instalación Eléctrica», 2 hojas), relleno casilla a casilla: se presenta, con la memoria, junto a la declaración responsable del trámite 1002270.",
  },
  {
    code: "cataluna",
    name: "Cataluña",
    mtd: "Modelos oficiales de la Generalitat ELEC-3 (memoria técnica) y ELEC-2 (esquema unifilar), rellenos casilla a casilla.",
    certificate: "Modelo oficial ELEC-1 de la Generalitat (2 hojas), relleno casilla a casilla: se adjunta, con la memoria, a la declaración responsable en Canal Empresa.",
  },
  {
    code: "ceuta",
    name: "Ceuta",
    mtd: "Memoria con el contenido mínimo de la ITC-BT-04: la Ciudad Autónoma no publica un modelo propio.",
    certificate: "Modelo del Servicio de Industria y Energía de la Ciudad (Imp. Mod. IEDBT, 1 hoja), relleno casilla a casilla.",
  },
  {
    code: "madrid",
    name: "Comunidad de Madrid",
    mtd: "Impreso oficial de la Comunidad de Madrid (modelo de memoria técnica de diseño de 6 páginas), relleno casilla a casilla.",
    certificate: "Modelo oficial de la Comunidad de Madrid de 2022, relleno casilla a casilla. Para presentarlo ante una EICI, los datos se copian en su hoja de Excel, que le pone el identificador.",
  },
  {
    code: "extremadura",
    name: "Extremadura",
    mtd: "Modelo oficial de la Junta (memoria técnica de diseño de baja tensión, 7 hojas), relleno casilla a casilla, con el esquema unifilar y los cálculos en sus hojas.",
    certificate: "Modelo oficial de la Junta (certificado de instalación 21-5625, revisión 4), relleno casilla a casilla: se presenta, con la memoria, en el procedimiento 5625 de puesta en servicio.",
  },
  {
    code: "galicia",
    name: "Galicia",
    mtd: "Impreso oficial de la Xunta (memoria técnica de deseño del procedimiento IN614C, 5 hojas), relleno casilla a casilla.",
    certificate: "Impreso oficial de la Xunta (anexo «Certificado de instalación» del IN614C), relleno casilla a casilla: se presenta, con la memoria, en la sede electrónica.",
  },
  {
    code: "baleares",
    name: "Illes Balears",
    mtd: "Impreso oficial de la Dirección General de Industria (memoria técnica de diseño 02.035, en castellano), relleno casilla a casilla, con el esquema unifilar y los cálculos adjuntos.",
    certificate: "Modelo oficial normalizado 02.030, relleno casilla a casilla: se presenta, con la memoria, en la tramitación telemática de la UDIT.",
  },
  {
    code: "la-rioja",
    name: "La Rioja",
    mtd: "Modelo oficial del Gobierno de La Rioja (memoria técnica de diseño Mod. BT-21, 4 hojas), relleno casilla a casilla, con el esquema unifilar en su hoja y los cálculos adjuntos.",
    certificate: "Modelo oficial BT-20 del Gobierno de La Rioja, relleno casilla a casilla: se presenta, con la memoria, en el trámite de instalaciones de baja tensión.",
  },
  {
    code: "melilla",
    name: "Melilla",
    mtd: "Modelo oficial de la Ciudad Autónoma (memoria técnica de diseño BT, ID 0321-08), relleno casilla a casilla: las hojas de datos y la de los circuitos que toca, con el esquema unifilar y los cálculos adjuntos.",
    certificate: "Modelo oficial de la Ciudad Autónoma (certificado de instalación en BT, ID 0319-08), relleno casilla a casilla: se presenta, con la memoria, junto a la comunicación de puesta en servicio.",
  },
  {
    code: "navarra",
    name: "Navarra",
    mtd: "Modelo oficial del Gobierno de Navarra (memoria técnica Fc7.09.008.BT, 5 hojas), relleno casilla a casilla, con el esquema unifilar y los cálculos adjuntos.",
    certificate: "Modelo oficial Fc7.09.009.BT del Gobierno de Navarra, relleno casilla a casilla: se presenta, con la memoria, en el trámite de registro de instalaciones de baja tensión.",
  },
  {
    code: "murcia",
    name: "Región de Murcia",
    mtd: "Modelo oficial de la CARM (memoria técnica de diseño IEBT de junio de 2021, 8 hojas y 1 más de alumbrado exterior), relleno casilla a casilla, con el esquema unifilar (anexo III) y los cálculos (anexo IV) en sus hojas.",
    certificate: "Modelo oficial de la CARM (certificado de instalación de septiembre de 2020, 2 hojas), relleno casilla a casilla: se presenta, con la memoria, en el procedimiento 0019 de la sede electrónica.",
  },
  {
    code: "euskadi",
    name: "País Vasco",
    mtd: "Modelo oficial del Gobierno Vasco (memoria técnica de diseño, 4 hojas), relleno casilla a casilla, con el esquema unifilar y los cálculos adjuntos.",
    certificate: "Modelo oficial del Gobierno Vasco (certificado de instalación, 1 hoja), relleno casilla a casilla: con la memoria, queda a disposición de la Administración al comunicar la puesta en servicio.",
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
  /** Croquis del trazado en hojas propias, o `null` si el expediente no sale de un plano. */
  sketch: DocFile | null;
  /** `true` si el croquis va ya entero dentro del impreso oficial: la hoja aparte no hace falta en la memoria. */
  sketchInForm: boolean;
  calculations: DocFile;
  certificate: DocFile;
  /** `true` si el certificado va sobre el impreso oficial de la comunidad (si no, es un borrador). */
  officialCertificate: boolean;
  notes: DocumentNote[];
  /** Avisos del certificado (lo que queda en blanco, lo que no cabe...). */
  certificateNotes: DocumentNote[];
  /**
   * Instrucciones de uso y mantenimiento para el titular, con su unifilar y su
   * croquis. Se preparan al pedirlas y una sola vez: repiten esas hojas y no
   * hace falta rehacerlas con cada letra que se escribe en el expediente.
   */
  instructions: () => DocFile;
  /** Avisos de las instrucciones (lo que falta para entregarlas). */
  instructionNotes: DocumentNote[];
}

/** Certificados oficiales que dicen ellos mismos lo que dejan en blanco. */
const CERTIFICATE_BUILDERS: Partial<Record<RegionCode, (dossier: Dossier, result: DossierResult, documentation: DocumentationResult) => CertificateResult>> = {
  andalucia: buildCertificateAndalucia,
  aragon: buildCertificateAragon,
  baleares: buildCertificateBaleares,
  canarias: buildCertificateCanarias,
  cataluna: buildCertificateCataluna,
  ceuta: buildCertificateCeuta,
  extremadura: buildCertificateExtremadura,
  galicia: buildCertificateGalicia,
  madrid: buildCertificateMadrid,
  melilla: buildCertificateMelilla,
};

/** El trámite cántabro del que salen la memoria y el certificado es el de las instalaciones no industriales. */
const CANTABRIA_INDUSTRY: DocumentNote = {
  code: "cantabria-industry",
  message: "Este impreso es del trámite de Cantabria para instalaciones «no industriales», y la tuya es una industria. Pregunta en Industria qué modelo te toca antes de presentarlo.",
};

/** Navarra y Murcia llevan la fórmula de la caída con la conductividad en frío; la cuenta se hace con el cable caliente. */
const PRINTED_CONDUCTIVITY: DocumentNote = {
  code: "printed-conductivity",
  message: `La fórmula impresa en el modelo usa K = 56 en cobre y 35 en aluminio. Las caídas que ponemos salen algo mayores porque cuentan con el cable caliente (${CONDUCTIVITY.copper[70]} en cobre y ${CONDUCTIVITY.aluminium[70]} en aluminio con PVC; ${CONDUCTIVITY.copper[90]} y ${CONDUCTIVITY.aluminium[90]} con XLPE), que es más prudente.`,
};

/** Avisos sobre el croquis que valen también para las instrucciones del titular. */
const INSTRUCTION_NOTES = new Set(["sketch-example", "sketch-missing", "sketch-extra"]);

/**
 * Calcula la instalación y prepara todos los documentos del expediente. Con
 * `options.logo`, las hojas propias llevan el logo del instalador; el impreso
 * oficial no lo lleva nunca.
 */
export function buildDocuments(dossier: Dossier, options: SheetOptions = {}): DocumentSet {
  const result = calculateDossier(dossier);
  const documentation = documentationFor(dossier, result.installedPowerW);
  const notes: DocumentNote[] = [];
  /** El expediente trae el dibujo de la planta: el croquis va hecho y no hay que avisar de que falta. */
  const drawn = dossier.sketches.length > 0;

  let mtd: DocFile;
  let officialForm = false;
  let sketchInForm = false;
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
  } else if (dossier.region === "madrid") {
    const built = buildMtdMadrid(dossier, result);
    mtd = built.file;
    officialForm = true;
    if (built.industrialRows.length > 0) {
      notes.push({
        code: "industrial-rows",
        message: `En la tabla de circuitos (página 5), las filas «Circuito 1» a «Circuito ${built.industrialRows.length}» son, por orden: ${built.industrialRows.join(", ")}.`,
      });
    }
    if (built.circuitsOnlyInAnnex > 0) {
      notes.push({
        code: "circuits-in-annex",
        message: `La tabla de circuitos del impreso (página 5) tiene filas fijas: ${built.annexCodes.join(", ")} ${built.circuitsOnlyInAnnex === 1 ? "no tiene fila y va" : "no tienen fila y van"} solo en la hoja de cálculos adjunta.`,
      });
    }
    if (built.descriptionCut) {
      notes.push({ code: "description-cut", message: "La memoria descriptiva no cabe entera en los renglones de la página 6: lo que falta está en las hojas adjuntas." });
    }
    notes.push({
      code: "madrid-blanks",
      message: `Quedan en blanco, para que los completes a mano: los apellidos del titular (el impreso los separa del nombre), la acometida y su punto de conexión (los da la distribuidora), ${!dossier.board.mainRcd.present && dossier.board.rcds.length > 1 ? "la intensidad y la sensibilidad del diferencial (hay varios y el impreso tiene una sola casilla: van en la memoria descriptiva y en el unifilar), " : ""}el presupuesto de la página 2 y la columna «Tipo de instalación» de los circuitos (página 5).`,
    });
    for (const item of built.overflow) {
      notes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
  } else if (dossier.region === "andalucia") {
    const built = buildMtdAndalucia(dossier, result, documentation);
    mtd = built.file;
    officialForm = true;
    if (built.blockDiagram) {
      notes.push({
        code: "block-diagram",
        message: "El esquema unifilar no cabe en el recuadro H del modelo: se pone un diagrama de bloques y el unifilar va en la hoja adjunta, como indica el propio modelo.",
      });
    }
    if (built.receiversGrouped > 0) {
      notes.push({ code: "receivers-grouped", message: `La relación de receptores (F) tiene 10 filas: los últimos ${built.receiversGrouped} circuitos van juntos en la fila «Resto» y detallados en la hoja de cálculos.` });
    }
    notes.push({
      code: "andalucia-blanks",
      message: "En la tabla G.2 el modelo solo pide el circuito de alumbrado y el de tomas con mayor caída de tensión: los demás están en la hoja de cálculos. Quedan en blanco el n.º de expediente y de registro, y el bloque, portal y escalera del emplazamiento.",
    });
    for (const item of built.overflow) {
      notes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
  } else if (dossier.region === "baleares") {
    const built = buildMtdBaleares(dossier, result);
    mtd = built.file;
    officialForm = true;
    notes.push({
      code: "baleares-attachments",
      message: `El impreso 02.035 es una sola hoja: la memoria descriptiva va en el recuadro de observaciones y la guía de la UDIT pide adjuntar los planos y esquemas. ${drawn ? "El esquema unifilar, el croquis del trazado en planta y los cálculos van en las hojas adjuntas." : "El esquema unifilar y los cálculos van en las hojas adjuntas; los planos de planta los pones tú."}`,
    });
    for (const item of built.overflow) {
      notes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
    if (dossier.link.lga.present || dossier.link.meters.inScope) {
      notes.push({
        code: "baleares-link",
        message: "La línea general y los contadores van en otro impreso: la memoria 02.232 (hasta 100 kW), con el croquis de emplazamiento, el de planta y el esquema de la batería de contadores, y el certificado 02.034. Lo pide la guía UDIT 012, «Instalaciones de enlace».",
      });
    }
  } else if (dossier.region === "cataluna") {
    const built = buildMtdCataluna(dossier, result);
    mtd = built.file;
    officialForm = true;
    if (built.annexCodes.length > 0) {
      notes.push({
        code: "circuits-in-annex",
        message: `Los modelos ELEC-3 y ELEC-2 tienen ${CATALUNA_MAX_CIRCUITS} derivaciones: ${built.annexCodes.join(", ")} ${built.annexCodes.length === 1 ? "no cabe y va" : "no caben y van"} solo en la hoja de cálculos adjunta.`,
      });
    }
    if (built.rcdGroupsLeftOut > 0) {
      notes.push({ code: "rcds-left-out", message: "La tabla de diferenciales del ELEC-3 tiene 3 filas y no caben todos: los que faltan están en el esquema unifilar y en la hoja de cálculos." });
    }
    if (built.descriptionCut) {
      notes.push({ code: "description-cut", message: "La memoria descriptiva no cabe entera en las observaciones del ELEC-3: lo que falta está en las hojas adjuntas." });
    }
    notes.push({
      code: "cataluna-blanks",
      message: "Quedan en blanco, para que los completes a mano: el número de expediente, la «càrrega simultània» y la resistencia de aislamiento de cada tramo (se mide al terminar), y la sección de la conexión de servicio del ELEC-2 (la da la distribuidora). La letra de cada tramo (C — D, E — F...) es la misma en el ELEC-3 y en el ELEC-2, y al lado va el nombre del circuito.",
    });
    for (const item of built.overflow) {
      notes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
  } else if (dossier.region === "aragon") {
    const built = buildMtdAragon(dossier, result);
    mtd = built.file;
    officialForm = true;
    if (built.blockDiagram) {
      notes.push({
        code: "block-diagram",
        message: "El esquema unifilar no cabe en su recuadro del C0001: se pone un diagrama de bloques, se marca «Se adjuntan hojas adicionales de esquema unifilar» y el unifilar completo va en la hoja adjunta.",
      });
    }
    if (built.annexCodes.length > 0) {
      notes.push({
        code: "circuits-in-annex",
        message: `La tabla de justificación del C0001 tiene 13 filas: ${built.annexCodes.join(", ")} ${built.annexCodes.length === 1 ? "no cabe y va" : "no caben y van"} en la hoja de cálculos adjunta, y se marca «Se adjuntan hojas adicionales de justificación».`,
      });
    }
    if (built.loadsGrouped > 0) {
      notes.push({ code: "receivers-grouped", message: "La previsión de cargas tiene 6 filas de alumbrado y 6 de fuerza: los circuitos que no caben van juntos en la fila «Resto», con su potencia sumada." });
    }
    if (built.descriptionSheet) {
      notes.push({ code: "description-sheet", message: "La memoria descriptiva no cabe en los dos renglones del C0001: va entera en una hoja adicional detrás del impreso y se marca su casilla." });
    }
    notes.push({
      code: "aragon-blanks",
      message: `Quedan en blanco, para que los completes a mano: el n.º de expediente, la acometida (la da la distribuidora), la sección de la línea de enlace o de la línea principal de tierra que no se haya descrito, el aislamiento (se mide al terminar), el presupuesto${dossier.work === "extension" ? ", la potencia ampliada" : ""} y la potencia máxima admisible (solo para instalaciones anteriores al REBT de 2002).${dossier.work === "modification" && dossier.existing.majorModification === null ? " Si es una «Modificación de importancia», cambia la casilla o contéstalo en el apartado 1." : ""}${built.useCode === null ? " El uso va sin código de la tabla 1 de la Orden de 5 de octubre de 2017: ponlo tú (para una vivienda en un edificio depende de cómo se tramite el edificio)." : ""}`,
    });
    for (const item of built.overflow) {
      notes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
  } else if (dossier.region === "galicia") {
    const built = buildMtdGalicia(dossier, result);
    mtd = built.file;
    officialForm = true;
    sketchInForm = built.sketchWhole;
    if (built.blockDiagram) {
      notes.push({
        code: "block-diagram",
        message: "El esquema unifilar no cabe en el recuadro de la hoja 4: se pone un diagrama de bloques y el unifilar completo va en la hoja adjunta (lo dice en «Observacións»).",
      });
    }
    if (built.annexCodes.length > 0) {
      notes.push({
        code: "circuits-in-annex",
        message: `La tabla de circuitos de la hoja 1 tiene 10 filas: ${built.annexCodes.join(", ")} ${built.annexCodes.length === 1 ? "no cabe y va" : "no caben y van"} en la hoja de cálculos adjunta.`,
      });
    }
    notes.push({
      code: "galicia-blanks",
      message: `El impreso está solo en gallego; los datos van en castellano, que también vale. Quedan en blanco, para que los completes: el n.º de expediente, la fila de la acometida (la da la distribuidora) y las de líneas secundarias (no hay subcuadros), y ${drawn ? "el dibujo del plano de emplazamiento (hoja 2), donde solo va tu nota" : "los dibujos del plano de emplazamiento (hoja 2) y del croquis del trazado (hoja 5), donde solo van tus notas"}.`,
    });
    for (const item of built.overflow) {
      notes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
  } else if (dossier.region === "canarias") {
    const built = buildMtdCanarias(dossier, result);
    mtd = built.file;
    officialForm = true;
    sketchInForm = built.sketchWhole;
    if (built.blockDiagram) {
      notes.push({
        code: "block-diagram",
        message: "El esquema unifilar no cabe en el recuadro de la hoja 8: se pone un diagrama de bloques, se marca «Se adjuntan hojas complementarias de esquema unifilar» y el unifilar completo va en la hoja adjunta.",
      });
    }
    if (built.annexCodes.length > 0) {
      notes.push({
        code: "circuits-in-annex",
        message: `El cuadro resumen de cálculo de la hoja 6 pide los circuitos más importantes y tiene filas contadas: van los de mayor caída y más potencia, y ${built.annexCodes.join(", ")} ${built.annexCodes.length === 1 ? "va" : "van"} solo en la hoja de cálculos adjunta (se marca «Se adjuntan hojas complementarias de cálculos de circuitos»).`,
      });
    }
    if (built.loadsGrouped > 0) {
      notes.push({ code: "receivers-grouped", message: "La tabla de receptores del impreso tiene filas contadas: los circuitos que no caben van juntos en la última fila, «Resto», con su potencia sumada." });
    }
    notes.push({
      code: "canarias-blanks",
      message: `Quedan en blanco, para que los completes: el n.º de instalación y de expediente, la isla y el n.º de plantas, la acometida (la da la distribuidora), la clase de aislamiento y el «tipo» del modo de instalación (notas 1 y 2 del impreso), el suministro de emergencia, el presupuesto, el n.º de documentos de la memoria y ${drawn ? "el dibujo del croquis de situación (hoja 9), donde solo va tu nota" : "los dibujos de los croquis (hojas 7 y 9), donde solo van tus notas"}. La hoja 10 (página complementaria) va en blanco por si la necesitas. La hoja 11 trae impreso «En Las Palmas a»: si firmas en otro sitio, corrígelo a mano. La intensidad de cortocircuito sale por el método simplificado de la Guía-BT, Anexo 3: en los circuitos, la del cuadro; en la derivación individual, solo si hay LGA (en la CGP la da la distribuidora).`,
    });
    for (const item of built.overflow) {
      notes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
    const overDrop = overAccumulatedDrop(result);
    if (overDrop.length > 0) {
      notes.push({
        code: "canarias-accumulated-drop",
        message: `La hoja de instrucciones de Canarias pide que la caída acumulada, con la línea general y la derivación, no pase del 3 % en alumbrado ni del 5 % en fuerza. ${overDrop.length === 1 ? "Pasa" : "Pasan"} ${overDrop.join(", ")}. El REBT deja compensar la caída entre la derivación y el circuito (ITC-BT-19, apdo. 2.2.2), pero revísalo antes de presentarla.`,
      });
    }
    if (dossier.supply.inverterKw !== null || dossier.otherInstallations.some((other) => other.type === "generating")) {
      notes.push({
        code: "canarias-renewables",
        message: "Con placas solares u otra generación renovable, Canarias tiene otra memoria (MTDER, para baja tensión de menos de 10 kW) y otro certificado. Los tienes en el mismo trámite, el 3158: este impreso no los sustituye.",
      });
    }
  } else if (dossier.region === "asturias") {
    const built = buildMtdAsturias(dossier, result);
    mtd = built.file;
    officialForm = true;
    sketchInForm = built.sketchWhole;
    if (built.blockDiagram) {
      notes.push({ code: "block-diagram", message: "El esquema unifilar no cabe en su hoja del impreso: se pone un diagrama de bloques y el unifilar completo va en la hoja adjunta." });
    }
    if (built.annexCodes.length > 0) {
      notes.push({
        code: "circuits-in-annex",
        message: `El cálculo de líneas tiene 33 filas: ${built.annexCodes.join(", ")} ${built.annexCodes.length === 1 ? "no cabe y va" : "no caben y van"} solo en la hoja de cálculos adjunta.`,
      });
    }
    if (built.loadsGrouped > 0) {
      notes.push({ code: "receivers-grouped", message: "La previsión de cargas tiene 37 filas: los circuitos que no caben van juntos en la última, «Resto», con su potencia sumada." });
    }
    notes.push({
      code: "asturias-blanks",
      message: "Quedan para que los completes: la «Clasificación de la instalación» de la hoja 1, el presupuesto, la categoría de protección contra sobretensiones (4.4, lo que lleve el cuadro va en observaciones), el alumbrado de emergencia (4.7) y la hoja 5.2, que es para edificios de viviendas. Van marcados el esquema TT (ITC-BT-08), el aislamiento y las envolventes contra contactos directos y el corte automático con puesta a tierra contra los indirectos: revísalos. La fecha del modelo acaba en «DE 200» (es de 2003): se deja en «DE 20..» para escribir el año.",
    });
    for (const item of built.overflow) {
      notes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
  } else if (dossier.region === "castilla-la-mancha") {
    const built = buildMtdCastillaLaMancha(dossier, result);
    mtd = built.file;
    officialForm = true;
    sketchInForm = built.sketchWhole;
    if (built.blockDiagram) {
      notes.push({
        code: "block-diagram",
        message: "El esquema unifilar no cabe en su hoja del impreso: se pone un diagrama de bloques y el unifilar completo va en la hoja adjunta.",
      });
    }
    if (built.annexCodes.length > 0) {
      notes.push({
        code: "circuits-in-annex",
        message: `El resumen de circuitos interiores tiene una fila por circuito de la ITC-BT-25 (o cinco «Circuito» en locales e industrias): ${built.annexCodes.join(", ")} ${built.annexCodes.length === 1 ? "no tiene fila y va" : "no tienen fila y van"} solo en la hoja de cálculos adjunta.`,
      });
    }
    if (built.descriptionSheet) {
      notes.push({ code: "description-sheet", message: "La memoria descriptiva no cabe en su recuadro de la hoja 2: va entera en una hoja adicional detrás del impreso." });
    }
    notes.push({
      code: "clm-blanks",
      message: `Quedan en blanco, para que los completes: el n.º de expediente, la acometida (la da la distribuidora), el tipo de CGP y de módulo de medida si no entran en esta memoria y la línea de tierra que no se haya descrito. En «Magnetotérmico o ICPM» va el interruptor general.${built.outdoorPages ? " En las hojas de alumbrado exterior van el uso y las luminarias por circuito: el tipo de alumbrado y los datos de eficiencia energética (apartado 2) los pones tú." : ""}${dossier.link.di.material === "aluminium" || (dossier.link.lga.present && dossier.link.lga.material === "aluminium") ? " La línea es de aluminio y el impreso trae «Cu» impreso junto a la sección: indícalo en la memoria descriptiva." : ""}`,
    });
    for (const item of built.overflow) {
      notes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
  } else if (dossier.region === "euskadi") {
    const built = buildMtdEuskadi(dossier, result);
    mtd = built.file;
    officialForm = true;
    if (built.annexCodes.length > 0) {
      notes.push({
        code: "circuits-in-annex",
        message: `El cuadro resumen de cálculo de la hoja 3 pide los circuitos principales y tiene filas contadas: van los de mayor caída y más potencia, y ${built.annexCodes.join(", ")} ${built.annexCodes.length === 1 ? "va" : "van"} solo en la hoja de cálculos adjunta.`,
      });
    }
    if (built.loadsGrouped > 0) {
      notes.push({ code: "receivers-grouped", message: "La previsión de cargas tiene 9 filas de alumbrado y 9 de fuerza: los circuitos que no caben van juntos en la fila «Resto», con su potencia sumada." });
    }
    notes.push({
      code: "euskadi-blanks",
      message: `El impreso no tiene recuadro para el esquema unifilar: pide presentarlo completo aparte, y va en las hojas adjuntas${drawn ? ", con el croquis del trazado" : ""}. Quedan en blanco, para que los completes: los apellidos separados (el nombre va entero), la acometida (la da la distribuidora), el módulo de medida, el n.º de carné del instalador, el presupuesto y las filas de servicios comunes de un edificio.${built.useCode === null ? " El «Tipo de instalación (2)» va sin código: búscalo en la tabla de usos del Gobierno Vasco (depende, por ejemplo, de la clase de local de pública concurrencia o del riesgo de incendio)." : ""}`,
    });
    for (const item of built.overflow) {
      notes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
  } else if (dossier.region === "cantabria") {
    const built = buildMtdCantabria(dossier, result);
    mtd = built.file;
    officialForm = true;
    if (built.annexCodes.length > 0) {
      notes.push({
        code: "circuits-in-annex",
        message: `El cuadro resumen de cálculos tiene 7 filas: van la derivación individual y los circuitos de mayor caída y más potencia, y ${built.annexCodes.join(", ")} ${built.annexCodes.length === 1 ? "va" : "van"} solo en la hoja de cálculos adjunta (se dice en «Observaciones»).`,
      });
    }
    notes.push({
      code: "cantabria-blanks",
      message: `${drawn ? "El esquema unifilar (anexo 1) y el croquis de la planta con los receptores (anexo 3) van en las hojas adjuntas, y van marcados; el anexo 2 (tierra) márcalo si lo añades." : "El esquema unifilar es el anexo 1 y va en las hojas adjuntas (va marcado); los anexos 2 (tierra) y 3 (croquis) márcalos si los añades."} Quedan en blanco, para que los completes: el n.º «BT-», el fax, la potencia anterior (solo en ampliaciones), la acometida si la caja general no dice cómo llega, la titulación del técnico y el n.º de carné del instalador. El tipo de vía se separa del nombre de la calle si empieza por «Calle», «Avenida», «Plaza»...: revísalo.`,
    });
    for (const item of built.overflow) {
      notes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
    if (dossier.kind === "industry") notes.push(CANTABRIA_INDUSTRY);
  } else if (dossier.region === "navarra") {
    const built = buildMtdNavarra(dossier, result);
    mtd = built.file;
    officialForm = true;
    if (built.annexCodes.length > 0) {
      notes.push({
        code: "circuits-in-annex",
        message: `La tabla resumen de cálculo tiene 18 filas: van la derivación individual y los circuitos de mayor caída y más potencia, y ${built.annexCodes.join(", ")} ${built.annexCodes.length === 1 ? "va" : "van"} solo en la hoja de cálculos adjunta (se dice en «Otros cálculos»).`,
      });
    }
    if (built.loadsGrouped > 0) {
      notes.push({ code: "receivers-grouped", message: "La previsión de cargas de la hoja 4 tiene 14 filas: los circuitos que no caben van juntos en la última, «Resto», con su potencia sumada." });
    }
    if (built.descriptionSheet) {
      notes.push({ code: "description-sheet", message: "La memoria descriptiva no cabe en la hoja 2: va entera en una hoja adicional detrás del impreso." });
    }
    notes.push({
      code: "navarra-blanks",
      message: `El croquis y el esquema unifilar son modelos A3 aparte en Navarra: ${drawn ? "los dos van en las hojas adjuntas, en A4" : "el unifilar va en las hojas adjuntas"}. Quedan en blanco, para que los completes: el n.º de expediente, las coordenadas UTM, el polígono, la parcela, la subárea y la unidad urbana, el tipo IND, el grupo y la clase de instalación (tablas del Gobierno de Navarra), la placa del cuadro general, el ICP, la acometida (la da la distribuidora), la potencia ininterrumpible, la categoría de sobretensiones, el grado de protección de los contadores, las unidades funcionales de mando y de telecomunicaciones, las dimensiones de los electrodos, el conductor equipotencial y el presupuesto. Van puestos acometida en BT y esquema TT (suministro de la red de la distribuidora, ITC-BT-08): revísalos. El nombre del instalador se parte en nombre y apellidos (los dos últimos apellidos): corrígelo si no es así.`,
    });
    for (const item of built.overflow) {
      notes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
    notes.push(PRINTED_CONDUCTIVITY);
  } else if (dossier.region === "murcia") {
    const built = buildMtdMurcia(dossier, result, documentation);
    mtd = built.file;
    officialForm = true;
    sketchInForm = built.sketchWhole;
    if (built.annexCodes.length > 0) {
      notes.push({
        code: "circuits-in-annex",
        message: `El esquema unifilar (anexo III) y los cálculos (anexo IV) del impreso tienen 12 circuitos: ${built.annexCodes.join(", ")} ${built.annexCodes.length === 1 ? "va" : "van"} solo en el esquema unifilar y la hoja de cálculos adjuntos.`,
      });
    }
    if (built.rcdsInAnnex > 0) {
      notes.push({ code: "rcds-in-annex", message: `El esquema unifilar del impreso tiene sitio para 3 diferenciales: ${built.rcdsInAnnex === 1 ? "el otro va" : `los otros ${built.rcdsInAnnex} van`} en el esquema unifilar adjunto.` });
    }
    if (built.descriptionSheet) {
      notes.push({ code: "description-sheet", message: "La breve descripción no cabe en los renglones de la hoja 2: sigue entera en una hoja adicional detrás del impreso." });
    }
    notes.push({
      code: "murcia-blanks",
      message: `${drawn ? "Los planos de situación y de emplazamiento (anexo I) los pones tú; el plano en planta (anexo II) ya va en su hoja. Los dos anexos van marcados en «Anexos que se acompañan»." : "Los planos de situación, de emplazamiento y en planta (anexos I y II) los pones tú: van marcados en «Anexos que se acompañan»."} Quedan en blanco, para que los completes: el «Tipo» y la comunidad autónoma de la inscripción de la empresa y del instalador, el código postal de la empresa, el n.º de registro o expediente BT anterior (solo en ampliaciones y modificaciones), la superficie ocupable de los locales de pública concurrencia, el presupuesto, el factor de simultaneidad de cada tramo y el interruptor de control de potencia (lo pone la distribuidora). El grupo de la ITC-BT-04 va con las letras del apartado 3.1 en las que entra la instalación, aunque no llegue a sus límites: revísalo.${built.outdoorPage ? " En la hoja 3, de alumbrado exterior, van las luminarias por circuitos: completa la eficiencia, el rendimiento y los datos de eficiencia energética." : ""}`,
    });
    for (const item of built.overflow) {
      notes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
    notes.push(PRINTED_CONDUCTIVITY);
  } else if (dossier.region === "la-rioja") {
    const built = buildMtdLaRioja(dossier, result, documentation);
    mtd = built.file;
    officialForm = true;
    sketchInForm = built.sketchWhole;
    if (built.blockDiagram) {
      notes.push({ code: "block-diagram", message: "El esquema unifilar no cabe en el recuadro de la hoja 4: se pone un diagrama de bloques y el unifilar completo va en la hoja adjunta, como dice la nota del impreso." });
    }
    if (built.receiversGrouped > 0) {
      notes.push({ code: "receivers-grouped", message: `La tabla de receptores tiene 10 filas: los últimos ${built.receiversGrouped} circuitos van juntos en la fila «Resto», con su potencia sumada, y detallados en la hoja de cálculos.` });
    }
    notes.push({
      code: "la-rioja-blanks",
      message: `Quedan en blanco, para que los completes: las columnas de otra legislación de los receptores, la potencia ininterrumpible${drawn ? " y si el garaje es comunitario o particular y su inspección periódica" : ", si el garaje es comunitario o particular y su inspección periódica y el croquis del trazado (hoja 3), donde solo van tus notas"}. Los receptores son los circuitos del cuadro con su potencia. El uso va en la fila de la tabla de cada grupo de la ITC-BT-04 en el que entra la instalación (una vivienda en un edificio, en «Edificios destinados principalmente a viviendas»): revísalo. «Aparatos y materiales» dice que llevan marcado CE y cumplen las normas UNE (REBT, art. 6): compruébalo antes de firmar.${isDwelling(dossier.kind) ? " El Mod. BT-22 (previsión de cargas) es para un edificio de viviendas: si la memoria es de un edificio, añádelo tú." : ""}`,
    });
    for (const item of built.overflow) {
      notes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
  } else if (dossier.region === "extremadura") {
    const built = buildMtdExtremadura(dossier, result, documentation);
    mtd = built.file;
    officialForm = true;
    sketchInForm = built.sketchWhole;
    if (built.blockDiagram) {
      notes.push({ code: "block-diagram", message: "El esquema unifilar no cabe en el recuadro de la hoja 6: se pone un diagrama de bloques y el unifilar completo va en la hoja adjunta." });
    }
    if (built.annexCodes.length > 0) {
      notes.push({
        code: "circuits-in-annex",
        message: `La tabla de cálculos de la hoja 5 tiene 22 filas: van las líneas de enlace y los circuitos de mayor caída y más potencia, y ${built.annexCodes.join(", ")} ${built.annexCodes.length === 1 ? "va" : "van"} solo en la hoja de cálculos adjunta (se dice en «Observaciones»).`,
      });
    }
    if (built.receiversGrouped > 0) {
      notes.push({ code: "receivers-grouped", message: "La tabla de receptores de la hoja 1 tiene 17 filas: los circuitos que no caben van juntos en la última, «Resto», con su potencia sumada." });
    }
    notes.push({
      code: "extremadura-blanks",
      message: `Quedan en blanco, para que los completes: el n.º de expediente, la provincia y el código postal del redactor, la tarifa nocturna, la intensidad de cortocircuito de la red (la da la distribuidora), el poder de corte de los fusibles, la categoría de sobretensiones${dossier.kind === "publicPremises" && !dossier.site.capacity.trim() ? ", la ocupación (una persona por cada 0,8 m² útiles)" : ""} y, si es un edificio de viviendas entero, sus viviendas y locales (apartados 4.3 y 4.4).${dossier.kind === "dwelling" ? " El modelo no tiene un apartado para un piso suelto: su electrificación va en el 4.2, el de vivienda unifamiliar." : ""}${isDwelling(dossier.kind) ? " La climatización va en «SI» o «NO» según los nombres de los circuitos: revísala." : ""} Los receptores son los circuitos del cuadro con su potencia. El modelo dice que se acompaña un plano de emplazamiento: ponlo tú${drawn ? "" : ", y también el croquis del trazado (hoja 7), donde solo van tus notas"}. La hoja 7 lleva tachado lo que no procede («instalador» o «técnico titulado»).`,
    });
    for (const item of built.overflow) {
      notes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
  } else if (dossier.region === "melilla") {
    const built = buildMtdMelilla(dossier, result);
    mtd = built.file;
    officialForm = true;
    if (built.annexCodes.length > 0) {
      notes.push({
        code: "circuits-in-annex",
        message: `La tabla de circuitos del impreso no tiene fila para todos: ${built.annexCodes.join(", ")} ${built.annexCodes.length === 1 ? "va" : "van"} solo en la hoja de cálculos adjunta.`,
      });
    }
    if (built.servicesOut.length > 0) {
      notes.push({
        code: "melilla-services",
        message: `La previsión de servicios generales (hoja 2) tiene columnas fijas: ${built.servicesOut.join(", ")} no ${built.servicesOut.length === 1 ? "tiene la suya. Está" : "tienen la suya. Están"} en la tabla de circuitos.`,
      });
    }
    if (built.descriptionSheet) {
      notes.push({ code: "description-sheet", message: "La memoria descriptiva no cabe en su recuadro de la hoja 3: va entera en una hoja adicional, detrás del impreso." });
    }
    notes.push({
      code: "melilla-blanks",
      message: `Quedan en blanco, para que los completes: la escalera, el local y las coordenadas, la acometida menos su tipo (la da la distribuidora), el poder de corte del interruptor de maniobra, ${dossier.designer.signs ? "el domicilio, la localidad, el código postal, el teléfono y la titulación del técnico" : "tu n.º de instalador, el código postal de la empresa"}, la curva de los automáticos (detrás del guion)${built.solar === "over10" ? ", la generación fotovoltaica (la tuya pasa de 10 kW y el impreso solo recoge las menores)" : built.solar === "unknown" ? ", la generación fotovoltaica (has puesto una instalación generadora: di aquí si es fotovoltaica y su potencia)" : ""}${built.dwellingRowMissing ? ", el n.º de viviendas de la hoja 2 (tu interruptor general no coincide con ninguna fila de ese grado de electrificación)" : ""} y la carga total de la línea general, que es la del edificio entero. ${built.solar === "sheet" ? "Adjunta la ficha técnica descriptiva de la fotovoltaica: el impreso dice que va con él. " : ""}${dossier.supply.cups.trim() && dossier.supply.inverterKw !== null && !/^ES\s*0134/i.test(dossier.supply.cups.trim()) ? "El CUPS del impreso empieza por ES0134 y el tuyo no: escríbelo tú. " : ""}La previsión de cargas es la de este suministro. De las hojas 4 a 6 va solo la que toca, como pide el impreso. El tipo de instalación de los circuitos («Empotrada» o «Superficial») sale del sistema y del trazado: revísalo. Se presenta con la «Comunicación de puesta en servicio BT», que es otro impreso.`,
    });
    for (const item of built.overflow) {
      notes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
  } else {
    mtd = buildGeneralMtd(dossier, result, documentation, options);
  }

  let certificate: DocFile;
  let officialCertificate = false;
  const certificateNotes: DocumentNote[] = [];
  const project = documentation.document === "project";
  // Un proyecto no lo redacta el instalador: si no hay técnico escrito, su sitio queda en blanco
  const authorMissing = project && !dossier.designer.signs;
  if (dossier.region === "euskadi") {
    const built = buildCertificateEuskadi(dossier, result);
    certificate = built.file;
    officialCertificate = true;
    certificateNotes.push({
      code: "euskadi-certificate-blanks",
      message:
        "Quedan en blanco, para que los completes: el n.º de carné del instalador, el suministro complementario, las instalaciones agrupadas (solo en edificios completos), los puntos de recarga de vehículo eléctrico, la declaración de desclasificación del garaje y la casilla «Ver documento adjunto». La resistencia de aislamiento medida va en «Observaciones». El sello de la empresa y la firma del instalador van a mano.",
    });
    for (const item of built.overflow) {
      certificateNotes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
  } else if (dossier.region === "castilla-la-mancha") {
    const built = buildCertificateClm(dossier, result, documentation);
    certificate = built.file;
    officialCertificate = true;
    certificateNotes.push({
      code: "clm-certificate-blanks",
      message: `Quedan en blanco, para que los completes: el bloque, el portal, la escalera y el punto kilométrico, el complemento de la dirección, las coordenadas UTM, la potencia no interrumpible (solo si se contrata con maxímetro), la fecha de verificación, el aislamiento entre conductores (la medida que tienes va en «con tierra»), los apellidos de la empresa (la razón social va entera) y el organismo de control. Si el titular es una persona, el nombre se parte en nombre y dos apellidos: corrígelo si no es así.${built.useNumber === null ? " El uso va con palabras: si está en la lista de las instrucciones (hoja 2), pon su número." : ""}`,
    });
    for (const item of built.overflow) {
      certificateNotes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
  } else if (dossier.region === "cantabria") {
    const built = buildCertificateCantabria(dossier, result, documentation);
    certificate = built.file;
    officialCertificate = true;
    certificateNotes.push({
      code: "cantabria-certificate-blanks",
      message:
        "Quedan en blanco, para que los completes: el n.º «BT-», la instalación sin CUPS (festejos, red de distribución...), el punto de conexión de la acometida (lo da la distribuidora), la razón social del organismo de control y la fecha de su certificado, y el n.º de carné del instalador. Una ampliación o una modificación van marcadas en «Otras»: si es un aumento de potencia o una modificación de importancia, márcalo en su casilla. La resistencia de tierra es la medida en la verificación.",
    });
    for (const item of built.overflow) {
      certificateNotes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
    if (dossier.kind === "industry") certificateNotes.push(CANTABRIA_INDUSTRY);
  } else if (dossier.region === "murcia") {
    const built = buildCertificateMurcia(dossier, result, documentation);
    certificate = built.file;
    officialCertificate = true;
    certificateNotes.push({
      code: "murcia-certificate-blanks",
      message:
        `Quedan en blanco, para que los completes: el tipo y el n.º de carné del instalador, la comunidad autónoma de su inscripción y de la de la empresa, el tipo de la empresa, el promotor (si no es el titular), el organismo de control (si hubo inspección), la tensión «Otra», la potencia que se amplía y la de antes (solo en ampliaciones y modificaciones), la potencia con instalación térmica y los equipos de generación y de almacenamiento de la hoja 2. ${authorMissing ? "Como hace falta proyecto, también van en blanco quién lo ha redactado y su fecha: es un técnico titulado, no el instalador." : project ? "La fecha del proyecto va en blanco: pon la suya." : "La fecha de la memoria es la de la firma."} La resistencia de aislamiento va en megaohmios (MΩ). El sello de la empresa y la firma van a mano.`,
    });
    for (const item of built.overflow) {
      certificateNotes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
  } else if (dossier.region === "la-rioja") {
    const built = buildCertificateLaRioja(dossier, result, documentation);
    certificate = built.file;
    officialCertificate = true;
    certificateNotes.push({
      code: "la-rioja-certificate-blanks",
      message:
        `Quedan en blanco, para que los completes: ${authorMissing ? "quién ha redactado el proyecto (un técnico titulado, no el instalador), " : ""}el n.º «BT» o «IBT» de una ampliación, la potencia ininterrumpible, el director de obra (solo con proyecto), el n.º de registro del instalador, el organismo de control (su n.º y razón social), la potencia instalada anterior de una ampliación y, en la tabla del reverso, los tipos de los que el expediente no sabe nada (líneas con apoyos de alta tensión, rótulos, cercas, clase de riesgo de incendio, quirófanos). Marca la declaración de la comunidad de propietarios si hay recarga de vehículo eléctrico en un edificio. La tabla del reverso va marcada en el tramo de potencia de cada grupo de la ITC-BT-04 en el que entra la instalación: revísala. El sello de la empresa y la firma van a mano.`,
    });
    for (const item of built.overflow) {
      certificateNotes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
  } else if (dossier.region === "navarra") {
    const built = buildCertificateNavarra(dossier, result, documentation);
    certificate = built.file;
    officialCertificate = true;
    certificateNotes.push({
      code: "navarra-certificate-blanks",
      message: `El modelo es una hoja de Excel: si lo presentas en ese formato, copia los datos a la hoja del Gobierno de Navarra. Quedan en blanco, para que los completes: el n.º de certificado, el id del establecimiento, las referencias identificadoras, el polígono, la parcela, la subárea, la unidad urbana y las coordenadas UTM, la provisionalidad, el tipo IND, la clase de emplazamiento (solo con riesgo de incendio o explosión), el suministro complementario, la línea de distribución o acometida (la da la distribuidora), la potencia máxima de la CGP y el n.º de derivaciones, la potencia ininterrumpible, el reglamento REA, el organismo de control y la fecha de inspección, y las instalaciones generadoras, de autoconsumo y de recarga de la hoja 2. Van puestos el enganche «${dossier.kind === "temporaryWorks" ? "Obras" : "Normal"}», el suministro «Normal» y el esquema TT: revísalos.${built.group === null ? " El grupo de la tabla I va en blanco: elige el subgrupo en el desplegable." : " El grupo de la tabla I va con la letra del apartado 3.1 de la ITC-BT-04 en la que entra la instalación: revísalo."} La resistencia de aislamiento y la de tierra medidas van en «Observaciones».`,
    });
    for (const item of built.overflow) {
      certificateNotes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
    }
  } else {
    const builder = CERTIFICATE_BUILDERS[dossier.region];
    if (builder) {
      const built = builder(dossier, result, documentation);
      certificate = built.file;
      officialCertificate = true;
      certificateNotes.push({ code: `${dossier.region}-certificate-blanks`, message: built.blanks });
      for (const item of built.overflow) {
        certificateNotes.push({ code: `overflow-${item.field}`, message: `No cabe entero en su casilla del impreso: «${item.text}». Acórtalo o detállalo en una hoja aparte.` });
      }
    } else {
      certificate = buildCertificateDraft(dossier, result, documentation, options);
    }
  }

  if (drawn && officialForm && !sketchInForm) {
    notes.push({ code: "sketch-sheet", message: `El croquis del trazado va en ${dossier.sketches.length === 1 ? "una hoja adjunta" : "hojas adjuntas"}, a escala, detrás del esquema unifilar.` });
  }
  if (keepsExampleSketch(dossier)) {
    notes.push({ code: "sketch-example", message: "El croquis del trazado es el del piso de ejemplo, no el de tu obra: quítalo en «Croquis, fecha y firma» o trae tu plano." });
  }
  const { missing, extra } = sketchDifferences(dossier);
  if (missing.length > 0) {
    notes.push({ code: "sketch-missing", message: `En el croquis del trazado no ${missing.length === 1 ? "está" : "están"} ${missing.join(", ")}: dibuja sus puntos en el plano o añádelos a mano.` });
  }
  if (extra.length > 0) {
    notes.push({ code: "sketch-extra", message: `El croquis del trazado lleva ${extra.join(", ")}, que no ${extra.length === 1 ? "está" : "están"} en los circuitos de la memoria: comprueba que el plano y la memoria son de la misma instalación.` });
  }

  // Las instrucciones para el titular llevan el mismo croquis: lo que le pase, se dice también ahí
  const instructionNotes = notes.filter((note) => INSTRUCTION_NOTES.has(note.code));
  if (!drawn) {
    instructionNotes.push({
      code: "instructions-no-sketch",
      message: "Falta el croquis del trazado, que es obligatorio aquí. La última hoja va cuadriculada para hacerlo a mano; si traes la instalación desde Planos, sale dibujado.",
    });
  }
  if (!dossier.installer.phone.trim()) {
    instructionNotes.push({ code: "instructions-no-phone", message: "Falta el teléfono de tu empresa, y al titular se le dice que te llame. Ponlo en «Empresa instaladora»." });
  }
  let instructions: DocFile | null = null;

  if (documentation.document === "project") {
    notes.push({ code: "project-needed", message: "Esta instalación precisa proyecto: la memoria técnica de diseño no basta para legalizarla." });
  }

  return {
    result,
    documentation,
    mtd,
    officialForm,
    unifilar: buildUnifilarSheets(dossier, result, options),
    sketch: buildSketchSheets(dossier, options),
    sketchInForm,
    calculations: buildCalculationSheet(dossier, result, documentation, options),
    certificate,
    officialCertificate,
    notes,
    certificateNotes,
    instructions: () => (instructions ??= buildUserInstructions(dossier, result, documentation, options)),
    instructionNotes,
  };
}

/** La memoria completa, en el orden en que se entrega: impreso, esquema unifilar, croquis (si no va ya en el impreso) y cálculos. */
export function memoryFiles(set: DocumentSet): DocFile[] {
  return [set.mtd, set.unifilar, ...(set.sketch && !set.sketchInForm ? [set.sketch] : []), set.calculations];
}

/**
 * Archivos de los impresos oficiales que usan estos documentos: el PDF de
 * fondo y la imagen de cada página. Memorias los pide guardar en el
 * dispositivo para poder generar el PDF sin cobertura.
 */
export function templateFiles(set: DocumentSet): string[] {
  const files = new Set<string>();
  for (const file of [set.mtd, set.unifilar, set.calculations, set.certificate]) {
    for (const page of file.pages) {
      if (!page.template) continue;
      files.add(page.template.pdf);
      files.add(page.template.image);
    }
  }
  return [...files].sort();
}
