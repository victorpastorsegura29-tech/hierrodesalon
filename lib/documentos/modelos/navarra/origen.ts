// De dónde sale el impreso navarro de la memoria técnica de diseño y cómo se
// preparó, para poder comprobar que es el vigente y rehacerlo si cambia.
//
// En Navarra las instalaciones de baja tensión se inscriben con el trámite
// «Registro de instalaciones eléctricas de baja tensión» de navarra.es, que
// da los modelos: la «memoria técnica» Fc7.09.008.BT rev. 7 (un PDF de 5
// hojas con casillas: datos, memoria, cálculos de viviendas, cálculos de
// industrias y servicios, y presupuesto), el croquis y el esquema unifilar en
// A3 aparte y el certificado de instalación Fc7.09.009.BT (una hoja Excel).

export const MTD_NAVARRA_SOURCE = {
  procedure: "Registro de instalaciones eléctricas de baja tensión",
  procedureUrl: "https://www.navarra.es/es/tramites/on/-/line/Registro-de-instalaciones-electricas-de-baja-tension",
  form: "Memoria técnica de diseño Fc7.09.008.BT rev. 7 (5 hojas)",
  downloadUrl: "https://www.navarra.es/documents/48192/6680175/Fc709008BTrev7.pdf/",
  downloadedAt: "2026-12-17",
  sha256: "4d90d1c49998a84a48bd712f150922bc1a447061a2d08d08e2880f0827eb40bd",
  pages: 5,
  /** Tamaño de las hojas del PDF (A4, en puntos). */
  pageSize: { width: 595.22, height: 842 },
} as const;

// Cómo se rehace (ver scripts/documentos/):
//   1. Descargar el PDF (enlace «memoria técnica» del trámite) en una carpeta vacía fuera del repositorio.
//   2. python3 -I scripts/documentos/preparar-impreso.py Fc709008BTrev7.pdf public/impresos/navarra/mtd-base.pdf
//   3. pdftoppm -r 130 -gray -png mtd-base.pdf p   y   preparar-impreso.py --png p-N.png public/impresos/navarra/mtd-N.png
//   4. python3 -I scripts/documentos/campos-impreso.py Fc709008BTrev7.pdf lib/documentos/modelos/navarra/mtd-campos.ts MTD_NAVARRA_FIELDS
//   5. Qué es cada casilla está en casillas.ts (muchos nombres del formulario no dicen nada).

/** Archivos del impreso dentro de /public. */
export const MTD_NAVARRA_FILES = {
  pdf: "/impresos/navarra/mtd-base.pdf",
  image: (page: number) => `/impresos/navarra/mtd-${page}.png`,
} as const;
