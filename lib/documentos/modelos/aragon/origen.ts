// De dónde sale el modelo aragonés de la memoria técnica de diseño y cómo se
// preparó, para poder comprobar que es el vigente y rehacerlo si cambia.
//
// En Aragón la memoria técnica de diseño es el modelo C0001 (versión 2), que
// el Gobierno de Aragón publica en Word en su página de formularios de baja
// tensión. Se presenta con la comunicación de puesta en servicio, junto al
// certificado de instalación (modelo C0004).

export const MTD_ARAGON_SOURCE = {
  form: "Modelo C0001 (versión 2). Instalaciones eléctricas de baja tensión · Memoria técnica de diseño",
  /** Página de «Formularios, impresos y tablas» de baja tensión. */
  listUrl: "https://www.aragon.es/instalaciones-y-equipos-industriales/electricidad/baja-tension/formularios-impresos-y-tablas",
  /** Se publica en Word (.doc). Guardado el 3-8-2021 según el propio archivo. */
  downloadUrl: "https://www.aragon.es/documents/20127/13486529/C0001_v2_3.doc/a5cf9a60-a34b-bf05-4137-ffbfe9f230bc?t=1627987360917",
  /** Tabla 1 de usos (nota 1 del impreso): Anexo II de la Orden de 5 de octubre de 2017. */
  usesTableUrl: "https://www.aragon.es/documents/20127/13486849/anx02_01_usos_y_documentac_TABLA_1.pdf/5604cc56-6e0c-b52a-282f-6723e417dbd4?t=1590410007608",
  downloadedAt: "2026-12-17",
  sha256: "fbefbc31f88d46b5c7c477a9ec17df3619a1eda3617fa7e9761e95604b728a98",
  pages: 2,
  /** A4 vertical, tal como sale de LibreOffice. */
  pageSize: { width: 595.3, height: 841.89 },
} as const;

// Cómo se rehace (ver scripts/documentos/):
//   1. Descargar el .doc en una carpeta vacía fuera del repositorio.
//   2. soffice --headless --convert-to pdf C0001_v2_3.doc   (LibreOffice 24.2; sale fiel, 2 hojas)
//   3. python3 -I scripts/documentos/preparar-impreso.py C0001_v2_3.pdf public/impresos/aragon/c0001-base.pdf
//   4. pdftoppm -r 130 -gray -png c0001-base.pdf p   y   preparar-impreso.py --png p-N.png public/impresos/aragon/c0001-N.png
//   Las casillas no vienen en el archivo (no es un formulario): están medidas
//   en casillas.ts a partir de las líneas del PDF. Si cambia el impreso, hay
//   que volver a medirlas.

/** Archivos del impreso dentro de /public. */
export const MTD_ARAGON_FILES = {
  pdf: "/impresos/aragon/c0001-base.pdf",
  image: (page: number) => `/impresos/aragon/c0001-${page}.png`,
} as const;

/** Certificado de instalación: modelo C0004, versión 3 (Word). */
export const CERT_ARAGON_SOURCE = {
  form: "C0004 · Certificado de instalación eléctrica (versión 3)",
  downloadUrl: "https://www.aragon.es/documents/20127/13486529/C0004_v3.doc/e59ab2ad-8d63-7b57-b2f6-46a633b39d3f?t=1628586981692",
  downloadedAt: "2026-12-31",
  sha256: "02647a620bdc825aad309aba9b4a3ae3032dc1d3ed35e17f7742559c893a94c7",
  pages: 1,
  pageSize: { width: 595.304, height: 841.89 },
} as const;

// Cómo se rehace: soffice --headless --convert-to pdf C0004_v3.doc (LibreOffice
// 24.2, una hoja), y luego preparar-impreso.py a certificado-base.pdf y
// certificado-1.png. Las casillas están medidas en las rayas, en certificado.ts.

/** Archivos del certificado dentro de /public. */
export const CERT_ARAGON_FILES = {
  pdf: "/impresos/aragon/certificado-base.pdf",
  image: (page: number) => `/impresos/aragon/certificado-${page}.png`,
} as const;
