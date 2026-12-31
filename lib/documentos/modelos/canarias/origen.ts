// De dónde sale el impreso canario de la memoria técnica de diseño y cómo se
// preparó, para poder comprobar que es el vigente y rehacerlo si cambia.
//
// En Canarias la memoria técnica de diseño («Documento técnico de memoria o
// proyecto», MTD BT) se descarga del trámite 3158 de la sede electrónica del
// Gobierno de Canarias y se presenta por la tramitación telemática (Orden de 5
// de febrero de 2014). Es un PDF de 11 hojas con casillas, de abril de 2023,
// de la Dirección General de Energía. En la sede hay copias más antiguas
// (2018, 2020 y 2022, de 13 y 14 hojas) colgadas en otros sitios: la que
// enlaza hoy el trámite es esta.

export const MTD_CANARIAS_SOURCE = {
  procedure: "3158 · Instalaciones eléctricas de baja tensión (tramitación telemática)",
  procedureUrl: "https://sede.gobiernodecanarias.org/sede/tramites/3158",
  form: "Documento técnico de memoria o proyecto (Memoria Técnica de Diseño BT, 11 hojas)",
  /** El enlace de descarga de la sede lleva un código de sesión: se baja desde la página del trámite. */
  downloadUrl: "https://sede.gobiernodecanarias.org/sede/tramites/3158",
  /** Hoja de instrucciones del mismo trámite (describe una versión anterior de 13 hojas, pero las columnas son las mismas). */
  instructions: "Hoja de instrucciones para cumplimentar el documento técnico de diseño (MTD BT), junio de 2022",
  downloadedAt: "2026-12-17",
  sha256: "73a0db1b47956c41cd2989f583c9d0bd83e03f2cc8a99db7bffa43f22730c4c2",
  pages: 11,
  /** Tamaño de las hojas del PDF (A4, en puntos). */
  pageSize: { width: 595.32, height: 841.92 },
} as const;

// Cómo se rehace (ver scripts/documentos/):
//   1. Descargar el PDF desde la página del trámite («Documento técnico de memoria o proyecto»)
//      en una carpeta vacía fuera del repositorio.
//   2. python3 -I scripts/documentos/preparar-impreso.py memoria.pdf public/impresos/canarias/mtd-base.pdf
//   3. pdftoppm -r 130 -gray -png mtd-base.pdf p   y   preparar-impreso.py --png p-NN.png public/impresos/canarias/mtd-N.png
//   4. python3 -I scripts/documentos/campos-impreso.py memoria.pdf lib/documentos/modelos/canarias/mtd-campos.ts MTD_CANARIAS_FIELDS
//   5. Las casillas se llaman «Text975», «Button1051»...: qué es cada una está en casillas.ts.
//      Si cambia el impreso, hay que repasarlas sobre el dibujo.

/** Archivos del impreso dentro de /public. */
export const MTD_CANARIAS_FILES = {
  pdf: "/impresos/canarias/mtd-base.pdf",
  image: (page: number) => `/impresos/canarias/mtd-${page}.png`,
} as const;

/** Certificado de instalación del mismo trámite. */
export const CERT_CANARIAS_SOURCE = {
  procedureUrl: "https://sede.gobiernodecanarias.org/sede/tramites/3158",
  form: "Certificado de instalación de baja tensión CI BT (2023), enlace «Certificado de instalación» del trámite 3158",
  downloadedAt: "2026-12-31",
  sha256: "4e8deeef8d5409bf6aa857b6cd935d78e2a209e388ef416a5384ecd9c1fbc9a7",
  pages: 1,
  pageSize: { width: 595.32, height: 841.92 },
} as const;

// Cómo se rehace: es un formulario PDF. preparar-impreso.py a certificado-base.pdf,
// pdftoppm y preparar-impreso.py --png a certificado-1.png, y campos-impreso.py a
// cert-campos.ts (CERT_CANARIAS_FIELDS). El trámite tiene además la hoja de
// instrucciones del certificado, de la que salen las reglas de la tensión y las potencias.

/** Archivos del certificado dentro de /public. */
export const CERT_CANARIAS_FILES = {
  pdf: "/impresos/canarias/certificado-base.pdf",
  image: (page: number) => `/impresos/canarias/certificado-${page}.png`,
} as const;
