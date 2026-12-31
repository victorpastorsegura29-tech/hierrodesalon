// De dónde sale el impreso oficial de las Illes Balears de la memoria técnica
// de diseño y cómo se preparó, para poder comprobar que es el vigente y
// rehacerlo cuando la Dirección General publique otro.

export const MTD_BALEARES_SOURCE = {
  /** Procedimiento de la UDIT (Dirección General de Industria y Energía) del que cuelga el impreso. */
  procedure: "Instalación de baja tensión. Registro genérico (código UDIT 001, SIA 207763)",
  /** Guía de tramitación que pide la memoria «02.035» como modelo normalizado (edición 02/26). */
  guideUrl: "https://www.caib.es/seucaib/ca/arxiuServlet?id=6488275",
  form: "Memoria técnica de diseño · Instalación baja tensión general (02.035), versión en castellano",
  downloadUrl: "https://www.caib.es/seucaib/ca/arxiuServlet?id=4232152",
  /** Versión en catalán, con las mismas casillas en otro sitio. */
  catalanUrl: "https://www.caib.es/seucaib/ca/arxiuServlet?id=4232153",
  /** Código y edición que lleva impresos el documento en el margen. */
  code: "02.035-01/14",
  downloadedAt: "2026-12-17",
  sha256: "3018dd8538e3478fb075ee3495c81cc2804c6e3912aa4001e1848809e12b7a56",
  pages: 1,
} as const;

// Cómo se rehace (ver scripts/documentos/):
//   1. Descargar el impreso en una carpeta vacía fuera del repositorio.
//   2. python3 -I scripts/documentos/preparar-impreso.py 02035.pdf public/impresos/baleares/mtd-base.pdf --con-textos-fijos
//      (--con-textos-fijos: los círculos de «Instalador» y «Técnico» son casillas)
//   3. pdftoppm -r 130 -gray -png mtd-base.pdf p   y   preparar-impreso.py --png p-1.png public/impresos/baleares/mtd-1.png
//   4. python3 -I scripts/documentos/campos-impreso.py 02035.pdf lib/documentos/modelos/baleares/mtd-campos.ts MTD_BALEARES_FIELDS

/** Archivos del impreso dentro de /public. */
export const MTD_BALEARES_FILES = {
  pdf: "/impresos/baleares/mtd-base.pdf",
  image: (page: number) => `/impresos/baleares/mtd-${page}.png`,
} as const;

/** Certificado de instalación del mismo procedimiento (UDIT 001). */
export const CERT_BALEARES_SOURCE = {
  procedure: MTD_BALEARES_SOURCE.procedure,
  procedureUrl: "https://www.caib.es/seucaib/es/tramites/tramite/8518",
  form: "Certificado de instalación de baja tensión (02.030)",
  code: "02.030-04/25",
  downloadUrl: "https://www.caib.es/seucaib/ca/arxiuServlet?id=6595006",
  /** «Grupos de tramitación BT» (DO-11-10/20): los códigos de actividad (A) y de instalación específica (G). */
  codesUrl: "https://www.caib.es/seucaib/ca/arxiuServlet?id=4071914",
  downloadedAt: "2026-12-31",
  sha256: "ea81767276977a346f98ed426deb14da9dd9c16200049e8937b270260defe23a",
  pages: 1,
  pageSize: { width: 595.247, height: 841.861 },
} as const;

// Se rehace como la memoria (es un formulario PDF), sin --con-textos-fijos, a
// certificado-base.pdf, certificado-1.png y cert-campos.ts (CERT_BALEARES_FIELDS).

/** Archivos del certificado dentro de /public. */
export const CERT_BALEARES_FILES = {
  pdf: "/impresos/baleares/certificado-base.pdf",
  image: (page: number) => `/impresos/baleares/certificado-${page}.png`,
} as const;
