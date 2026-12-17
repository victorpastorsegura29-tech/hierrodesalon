// De dónde sale el modelo asturiano de la memoria técnica de diseño y cómo se
// preparó, para poder comprobar que es el vigente y rehacerlo si cambia.
//
// El Principado de Asturias publica la memoria técnica de diseño de baja
// tensión en dos archivos en su página de instalaciones eléctricas: la «parte
// Word» (BT-03A: titular, instalación, autor y datos más significativos) y la
// «parte Excel» (BT-03BC: previsión de cargas, cálculo de líneas, esquema
// unifilar y croquis). Los dos llevan «REV. 01 (09-03)» y están colgados con
// fecha de 17 de marzo de 2022.

export const MTD_ASTURIAS_SOURCE = {
  listUrl: "https://www.asturias.es/temas/industria-energia/industria-y-energia-en-asturias/instalaciones-electricas",
  form: "Memoria técnica de diseño de instalación eléctrica de baja tensión (BT-03A y BT-03BC, rev. 01)",
  wordUrl:
    "https://www.asturias.es/documents/4911212/4919658/2022+03+17+1+1+memoria+tecnica+disenio+parte+word+%28doc%29.doc/e649e3f3-0784-dc92-b252-01d946f1e12d?t=1744619553731",
  excelUrl:
    "https://www.asturias.es/documents/4911212/4919658/2022+03+17+1+2+memoria+tecnica+disenio+parte+excel+%28xls%29.xls/572edd73-67c9-d4e6-657b-4f2aad5535cb?t=1744619552915",
  downloadedAt: "2026-12-17",
  sha256: {
    word: "7ac5b46bcf260eb4b2d246c10dad9def97d0d2df14198980ef8ddd61505e19a9",
    excel: "b9a80815a8a263935482a7d41096e08512607825fb1f46dd2b23126923eacd58",
  },
  /** 2 hojas de la parte Word y 5 de la parte Excel. */
  pages: 7,
  /** A4 tal como sale de LibreOffice; la hoja 5 (cálculo de líneas) es apaisada. */
  pageSize: { width: 595.3, height: 841.89 },
  landscapePages: [5],
} as const;

// Cómo se rehace: ver scripts/documentos/mtd-asturias.py (pasa los dos archivos
// a docx y xlsx, deja la fecha en «DE 20....», quita las fórmulas de la hoja de
// cálculo, los pasa a PDF y los une). Después:
//   python3 -I scripts/documentos/preparar-impreso.py memoria.pdf public/impresos/asturias/mtd-base.pdf
//   pdftoppm -r 130 -gray -png mtd-base.pdf p   y   preparar-impreso.py --png p-N.png public/impresos/asturias/mtd-N.png
// Las casillas no vienen en los archivos: están medidas en casillas.ts a partir
// de las líneas del PDF. Si cambia el modelo, hay que volver a medirlas.

/** Archivos del impreso dentro de /public. */
export const MTD_ASTURIAS_FILES = {
  pdf: "/impresos/asturias/mtd-base.pdf",
  image: (page: number) => `/impresos/asturias/mtd-${page}.png`,
} as const;
