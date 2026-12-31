// De dónde sale el impreso gallego de la memoria técnica de diseño y cómo se
// preparó, para poder comprobar que es el vigente y rehacerlo si cambia.
//
// En Galicia la memoria técnica de deseño es un anexo del procedimiento IN614C
// («Rexistro de instalacións eléctricas de baixa tensión») de la sede
// electrónica de la Xunta: un PDF de 5 hojas, solo en gallego, que la empresa
// instaladora presenta por medios electrónicos con la solicitud de inscripción.

export const MTD_GALICIA_SOURCE = {
  procedure: "IN614C · Rexistro de instalacións eléctricas de baixa tensión",
  procedureUrl: "https://sede.xunta.gal/detalle-procedemento?codtram=IN614C",
  form: "Memoria técnica de deseño (anexo del IN614C)",
  downloadUrl: "https://sede.xunta.gal/doc-invia/rest/anexos/23216268/Memoria%20t%C3%A9cnica%20de%20dese%C3%B1o%20(Memoria%20T%C3%A9cnica).pdf",
  downloadedAt: "2026-12-17",
  sha256: "1551250d766756d3a7cf1df39257362e44c2ae6f25df3ffe4f5ac7a940e602e4",
  pages: 5,
  /** Tamaño de las hojas del PDF de la Xunta (A4, en puntos). */
  pageSize: { width: 594.935, height: 841.969 },
} as const;

// Cómo se rehace (ver scripts/documentos/):
//   1. Descargar el PDF en una carpeta vacía fuera del repositorio.
//   2. python3 -I scripts/documentos/preparar-impreso.py memoria.pdf public/impresos/galicia/mtd-base.pdf
//      (quita el formulario XFA y sus casillas; los recuadros azules son del dibujo y se quedan)
//   3. pdftoppm -r 130 -gray -png mtd-base.pdf p   y   preparar-impreso.py --png p-N.png public/impresos/galicia/mtd-N.png
//   Las casillas están en casillas.ts, copiadas de las del formulario original
//   (nombres de LiveCycle como «Caracteristicas.tblCaracteristicas.Fila1.txtSeccion»).

/** Archivos del impreso dentro de /public. */
export const MTD_GALICIA_FILES = {
  pdf: "/impresos/galicia/mtd-base.pdf",
  image: (page: number) => `/impresos/galicia/mtd-${page}.png`,
} as const;

/** Certificado de instalación del mismo procedimiento (IN614C). */
export const CERT_GALICIA_SOURCE = {
  form: "IN614C · Certificado de instalación eléctrica",
  downloadUrl: "https://sede.xunta.gal/doc-invia/rest/anexos/23216267/Certificado%20de%20instalaci%C3%B3n.pdf",
  downloadedAt: "2026-12-31",
  sha256: "41ebc81a73f867f7a28a2e2a56656280c9885b0043ff554d7895934cba3aa4b0",
  pages: 1,
  pageSize: { width: 594.935, height: 841.969 },
} as const;

// Se rehace como la memoria (formulario PDF), a certificado-base.pdf,
// certificado-1.png y cert-campos.ts (CERT_GALICIA_FIELDS).

/** Archivos del certificado dentro de /public. */
export const CERT_GALICIA_FILES = {
  pdf: "/impresos/galicia/certificado-base.pdf",
  image: (page: number) => `/impresos/galicia/certificado-${page}.png`,
} as const;
