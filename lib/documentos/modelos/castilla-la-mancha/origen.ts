// De dónde sale el impreso de Castilla-La Mancha de la memoria técnica de
// diseño y cómo se preparó, para poder comprobar que es el vigente y rehacerlo
// si cambia.
//
// En Castilla-La Mancha las instalaciones de baja tensión se comunican por la
// aplicación eDice-bt de la Junta (procedimiento 1002270), adjuntando la
// memoria técnica de diseño «conforme al modelo publicado en la Sede
// electrónica de la JCCM». Ese modelo es un Word (.docx) de 7 hojas, del 2 de
// julio de 2020: 5 hojas de memoria (datos, receptores y memoria descriptiva,
// enlace, circuitos y esquema unifilar) y 2 de alumbrado exterior (eficiencia
// energética, solo para esas instalaciones).

export const MTD_CLM_SOURCE = {
  procedure: "1002270 · Instalaciones de baja tensión (eDice-bt)",
  procedureUrl: "https://www.jccm.es/tramites/1002270",
  form: "Memoria técnica de diseño (modelo de 2 de julio de 2020, 7 hojas)",
  downloadUrl: "https://www.jccm.es/tramites/descarga/3547/SJE4_31551.DOCX",
  downloadedAt: "2026-12-17",
  sha256: "bc2f9d07c23c6a087d1f904bbea0555ab8cd7a0ecc45e0b0e01f291485d7c444",
  pages: 7,
  /** Hojas de la memoria que se usan siempre; la 6 y la 7 son de alumbrado exterior. */
  memoryPages: 5,
  /** A4 tal como sale de LibreOffice; la hoja 3 es apaisada. */
  pageSize: { width: 595.3, height: 841.89 },
  landscapePages: [3],
} as const;

// Cómo se rehace (ver scripts/documentos/):
//   1. Descargar el .docx en una carpeta vacía fuera del repositorio.
//   2. python3 -I scripts/documentos/mtd-castilla-la-mancha.py SJE4_31551.DOCX mtd-clm.docx
//      (coloca bajo los símbolos la frase de la hoja del unifilar, que LibreOffice monta encima)
//   3. soffice --headless --convert-to pdf mtd-clm.docx   (LibreOffice 24.2; sale fiel, 7 hojas)
//   4. python3 -I scripts/documentos/preparar-impreso.py mtd-clm.pdf public/impresos/castilla-la-mancha/mtd-base.pdf
//   5. pdftoppm -r 130 -gray -png mtd-base.pdf p   y   preparar-impreso.py --png p-N.png public/impresos/castilla-la-mancha/mtd-N.png
//   Las casillas no vienen en el archivo (no es un formulario): están medidas
//   en casillas.ts a partir de las líneas del PDF. Si cambia el impreso, hay
//   que volver a medirlas.

/** Archivos del impreso dentro de /public. */
export const MTD_CLM_FILES = {
  pdf: "/impresos/castilla-la-mancha/mtd-base.pdf",
  image: (page: number) => `/impresos/castilla-la-mancha/mtd-${page}.png`,
} as const;

/**
 * Certificado de instalación eléctrica del mismo procedimiento: Word (.docx)
 * de 2 hojas (certificado e instrucciones), del 5 de junio de 2019, con
 * declaración responsable del instalador.
 */
export const CERT_CLM_SOURCE = {
  procedure: "1002270 · Instalaciones de baja tensión (eDice-bt)",
  procedureUrl: "https://www.jccm.es/tramites/1002270",
  form: "Certificado de Instalación Eléctrica (modelo de 5 de junio de 2019, 2 hojas)",
  downloadUrl: "https://www.jccm.es/tramites/descarga/3549/SJE4_29581.DOCX",
  downloadedAt: "2026-12-17",
  sha256: "8db27d55d85836a5aa73fbf8e0c7826c2a9bde3c10f8b08db20f8aec09f03aff",
  pages: 2,
  /** A4 tal como sale de LibreOffice. */
  pageSize: { width: 595.3, height: 841.89 },
} as const;

// Cómo se rehace (ver scripts/documentos/):
//   1. Descargar el .docx en una carpeta vacía fuera del repositorio.
//   2. python3 -I scripts/documentos/certificado-castilla-la-mancha.py SJE4_29581.DOCX certificado-clm.docx
//      (acerca al borde el pie vacío para que la firma quepa en la hoja 1, como en Word)
//   3. soffice --headless --convert-to pdf certificado-clm.docx   (LibreOffice 24.2; 2 hojas)
//   4. python3 -I scripts/documentos/preparar-impreso.py certificado-clm.pdf public/impresos/castilla-la-mancha/certificado-base.pdf
//   5. pdftoppm -r 130 -gray -png certificado-base.pdf p   y   preparar-impreso.py --png p-N.png public/impresos/castilla-la-mancha/certificado-N.png
//   Las casillas están medidas en certificado.ts (CERT_CLM_CELLS).

/** Archivos del impreso del certificado dentro de /public. */
export const CERT_CLM_FILES = {
  pdf: "/impresos/castilla-la-mancha/certificado-base.pdf",
  image: (page: number) => `/impresos/castilla-la-mancha/certificado-${page}.png`,
} as const;
