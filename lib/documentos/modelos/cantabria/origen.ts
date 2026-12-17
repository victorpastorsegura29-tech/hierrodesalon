// De dónde sale el impreso cántabro de la memoria técnica de diseño y cómo se
// preparó, para poder comprobar que es el vigente y rehacerlo si cambia.
//
// En Cantabria las instalaciones de baja tensión se inscriben con el trámite
// «Inscripción en el Registro de instalaciones eléctricas de baja tensión no
// industriales» de la sede electrónica, que da los modelos en Word: la
// memoria técnica de diseño es el «Mod. MTD-BT (Anexo II)» de 29-4-2021, de 3
// hojas (titular, emplazamiento, características, autor, previsión de cargas,
// cuadro resumen de cálculos, documentación adjunta y firma). El certificado
// es el «Mod. CI-BT (Anexo IV)».

export const MTD_CANTABRIA_SOURCE = {
  procedure: "Inscripción en el Registro de instalaciones eléctricas de baja tensión no industriales",
  procedureUrl: "https://sede.cantabria.es/sede/catalogo-de-tramites/tramite/inscripcion-en-el-registro-de-instalaciones-electricas-de-baja-tension-no-industriales/180",
  form: "Mod. MTD-BT (Anexo II) (29042021).docx, 3 hojas",
  downloadedAt: "2026-12-17",
  sha256: "10b63c23e69780d7e0586b8f35abccd74222ccc374a630ced42269a5b449a69c",
  pages: 3,
  /** A4 tal como sale de LibreOffice. */
  pageSize: { width: 595.3, height: 841.89 },
} as const;

// Cómo se rehace (ver scripts/documentos/):
//   1. Descargar el .docx del trámite en una carpeta vacía fuera del repositorio.
//   2. python3 -I scripts/documentos/mtd-cantabria.py "Mod. MTD-BT (Anexo II) (29042021).docx" mtd-cantabria.docx
//      (deja la cabecera de la primera hoja en la versión que LibreOffice coloca bien)
//   3. soffice --headless --convert-to pdf mtd-cantabria.docx   (LibreOffice 24.2; sale fiel, 3 hojas)
//   4. python3 -I scripts/documentos/preparar-impreso.py mtd-cantabria.pdf public/impresos/cantabria/mtd-base.pdf
//   5. pdftoppm -r 130 -gray -png mtd-base.pdf p   y   preparar-impreso.py --png p-N.png public/impresos/cantabria/mtd-N.png
//   Las casillas no vienen en el archivo (no es un formulario): están medidas
//   en casillas.ts a partir de las rayas y los textos del PDF. Si cambia el
//   impreso, hay que volver a medirlas.

/** Archivos del impreso dentro de /public. */
export const MTD_CANTABRIA_FILES = {
  pdf: "/impresos/cantabria/mtd-base.pdf",
  image: (page: number) => `/impresos/cantabria/mtd-${page}.png`,
} as const;

/** Certificado de instalación del mismo trámite: Mod. CI-BT (Anexo IV), 2 hojas, misma cabecera que la memoria. */
export const CERT_CANTABRIA_SOURCE = {
  procedure: "Inscripción en el Registro de instalaciones eléctricas de baja tensión no industriales",
  procedureUrl: "https://sede.cantabria.es/sede/catalogo-de-tramites/tramite/inscripcion-en-el-registro-de-instalaciones-electricas-de-baja-tension-no-industriales/180",
  form: "Mod. CI-BT (Anexo IV) (29042021).docx, 2 hojas (la 2.ª con la información de protección de datos)",
  downloadedAt: "2026-12-17",
  sha256: "8e02c838526e7ce28b2878d5746fac5a5577a2e0287d9dbdd00ed801b8a93727",
  pages: 2,
  /** A4 tal como sale de LibreOffice. */
  pageSize: { width: 595.3, height: 841.89 },
} as const;

// Se rehace igual que la memoria (pasos 1 a 5), con el .docx del CI-BT:
// mtd-cantabria.py le arregla la misma cabecera, LibreOffice lo saca en 2
// hojas (como Word) y queda en certificado-base.pdf y certificado-N.png. Las
// casillas están medidas en certificado.ts (CERT_CANTABRIA_CELLS).

/** Archivos del impreso del certificado dentro de /public. */
export const CERT_CANTABRIA_FILES = {
  pdf: "/impresos/cantabria/certificado-base.pdf",
  image: (page: number) => `/impresos/cantabria/certificado-${page}.png`,
} as const;
