// De dónde salen los impresos de Melilla y cómo se prepararon, para poder
// comprobar que son los vigentes y rehacerlos si cambian.
//
// La Ciudad Autónoma los publica en «Impresos relacionados a Industria y
// Energía: Baja Tensión y Fotovoltaica» (página actualizada el 24-11-2026).

const PAGE = "https://www.melilla.es/melillaportal/";

export const MTD_MELILLA_SOURCE = {
  procedure: "Puesta en servicio de instalaciones de baja tensión (Dirección General de Obras Públicas)",
  form: "Memoria técnica de diseño BT (ID 0321-08, 7 hojas)",
  downloadUrl: `${PAGE}RecursosWeb/DOCUMENTOS/1/26_15210_1.doc`,
  downloadedAt: "2026-12-31",
  sha256: "453986e5b4337ab11fe7cadeb8549ad1c45d6e27db47019f318d0eeb52fecfb8",
  pages: 7,
  pageSize: { width: 595.3, height: 841.89 },
} as const;

export const CERT_MELILLA_SOURCE = {
  procedure: MTD_MELILLA_SOURCE.procedure,
  form: "Certificado de instalación en BT, Real Decreto 842/2002 (ID 0319-08, 1 hoja)",
  downloadUrl: `${PAGE}RecursosWeb/DOCUMENTOS/1/28_15212_1.doc`,
  downloadedAt: "2026-12-31",
  sha256: "630a4ce1c4a3a043ffdf00b272c6256737c4c0ed60e24f1e53e1070b0493b292",
  pages: 1,
  pageSize: { width: 595.3, height: 841.89 },
} as const;

// Cómo se rehacen (ver scripts/documentos/):
//   1. Descargar los .doc en una carpeta vacía fuera del repositorio.
//   2. soffice --headless --convert-to docx, impresos-melilla.py (dice qué arregla) y soffice --convert-to pdf
//   3. python3 -I scripts/documentos/preparar-impreso.py memoria.pdf public/impresos/melilla/mtd-base.pdf (y certificado-base.pdf)
//   4. pdftoppm -r 130 -gray -png mtd-base.pdf p   y   preparar-impreso.py --png p-N.png public/impresos/melilla/mtd-N.png
//   5. Las casillas (casillas.ts y certificado.ts) están medidas sobre ese PDF.

/** Archivos de la memoria dentro de /public. */
export const MTD_MELILLA_FILES = {
  pdf: "/impresos/melilla/mtd-base.pdf",
  image: (page: number) => `/impresos/melilla/mtd-${page}.png`,
} as const;

/** Archivos del certificado dentro de /public. */
export const CERT_MELILLA_FILES = {
  pdf: "/impresos/melilla/certificado-base.pdf",
  image: (page: number) => `/impresos/melilla/certificado-${page}.png`,
} as const;
