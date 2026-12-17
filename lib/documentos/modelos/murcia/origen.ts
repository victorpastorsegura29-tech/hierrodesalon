// De dónde sale el impreso murciano de la memoria técnica de diseño y cómo se
// preparó, para poder comprobar que es el vigente y rehacerlo si cambia.
//
// En la Región de Murcia las instalaciones de baja tensión se comunican con el
// procedimiento 0019 de la sede electrónica de la CARM, que da los modelos en
// Word: la memoria técnica de diseño es la «Memoria técnica de diseño IEBT
// (Junio-2021)», de 9 hojas: 1) titular, redactor, características y datos
// técnicos, enlace y previsión de cargas en viviendas; 2) previsión de cargas
// de servicios generales, locales e industrias, generadores y breve
// descripción; 3) alumbrado exterior; 4) presupuesto, anexos, firma y anexo
// I (a); 5) anexo I (b); 6) anexo II; 7) anexo III, esquema unifilar; 8)
// anexo IV, cálculos (apaisada); 9) tablas de la ITC-BT-04 y la ITC-BT-05.
//
// Ojo: el modelo de 2020 que da el procedimiento 1064 es más antiguo (le
// faltan los grupos Z1 a Z3 de la recarga de vehículos en la tabla I).

export const MTD_MURCIA_SOURCE = {
  procedure: "Procedimiento 0019 de la sede electrónica de la CARM (instalaciones eléctricas de baja tensión)",
  procedureUrl: "https://sede.carm.es/web/pagina?IDCONTENIDO=19&IDTIPO=240",
  formUrl: "https://sede.carm.es/documentos/19/Memoria%20t%C3%A9cnica%20de%20dise%C3%B1o%20IEBT%20(Junio-2021).doc",
  form: "Memoria técnica de diseño IEBT (Junio-2021).doc, 9 hojas",
  downloadedAt: "2026-12-17",
  sha256: "27db672efa50b4a487858a28d7de389f6f45aa3fd89f6a9d5f33c3b650f4d6f7",
  /** Huella del PDF que sacó Word (antes de quitarle nada): murcia-mtd-iebt-2021.pdf. */
  wordPdfSha256: "4ad5e851689d751f6beacb893134699906fc7bb2c87bd6b31299e0cf9051832a",
  pages: 9,
  /** A4 tal como sale de Word 2010; la hoja 8 es apaisada. */
  pageSize: { width: 595.32, height: 842.04 },
  landscapePages: [8],
  /** Hoja que solo se rellena en instalaciones de alumbrado exterior. */
  outdoorPage: 3,
} as const;

// Cómo se rehace (ver scripts/documentos/):
//   1. Descargar el .doc del procedimiento 0019 en una carpeta vacía fuera del repositorio.
//   2. Abrirlo en Word (se hizo con Word 2010) y «Guardar como» PDF: 9 hojas, la 8 apaisada.
//      Las casillas están medidas sobre ese PDF de Word: si se rehace con otro programa, hay que volver a medirlas.
//   3. python3 -I scripts/documentos/preparar-impreso.py memoria.pdf public/impresos/murcia/mtd-base.pdf
//   4. pdftoppm -r 130 -gray -png mtd-base.pdf p   y   preparar-impreso.py --png p-N.png public/impresos/murcia/mtd-N.png
//   Las casillas no vienen en el archivo (no es un formulario): están medidas
//   en casillas.ts a partir de las rayas, los puntos y los textos del PDF. Si
//   cambia el impreso, hay que volver a medirlas.

/** Archivos del impreso dentro de /public. */
export const MTD_MURCIA_FILES = {
  pdf: "/impresos/murcia/mtd-base.pdf",
  image: (page: number) => `/impresos/murcia/mtd-${page}.png`,
} as const;

/** Certificado de instalación del mismo procedimiento: «Certificado de instalación eléctrica de baja tensión septiembre-2020». */
export const CERT_MURCIA_SOURCE = {
  procedure: "Procedimiento 0019 de la sede electrónica de la CARM (instalaciones eléctricas de baja tensión)",
  procedureUrl: "https://sede.carm.es/web/pagina?IDCONTENIDO=19&IDTIPO=240",
  formUrl: "https://sede.carm.es/documentos/19/Certificado%20de%20instalaci%C3%B3n%20el%C3%A9ctrica%20de%20baja%20tensi%C3%B3n%20septiembre-2020.doc",
  form: "Certificado de instalación eléctrica de baja tensión septiembre-2020.doc, 2 hojas (la 2.ª, la relación de viviendas y locales y los equipos de generación)",
  downloadedAt: "2026-12-17",
  sha256: "d531ec79adead25bfeb0ee0a786d6d33f2644f879f0fdfb2a706213a5f69eb82",
  pages: 2,
  /** A4 tal como sale de LibreOffice. */
  pageSize: { width: 595.3, height: 841.89 },
} as const;

// Cómo se rehace: soffice --headless --convert-to pdf con el .doc (LibreOffice
// 24.2 lo saca en 2 hojas, como el modelo), y después preparar-impreso.py y
// pdftoppm como la memoria, a certificado-base.pdf y certificado-N.png. Las
// casillas están medidas en certificado.ts (CERT_MURCIA_CELLS).

/** Archivos del impreso del certificado dentro de /public. */
export const CERT_MURCIA_FILES = {
  pdf: "/impresos/murcia/certificado-base.pdf",
  image: (page: number) => `/impresos/murcia/certificado-${page}.png`,
} as const;
