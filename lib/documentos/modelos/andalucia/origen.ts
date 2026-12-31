// De dónde sale el modelo andaluz de la memoria técnica de diseño y cómo se
// preparó, para poder comprobar que es el vigente y rehacerlo si cambia.
//
// La Junta solo lo publica dentro del boletín: es el anexo de la Resolución de
// 17 de junio de 2015, de la Dirección General de Industria, Energía y Minas
// (BOJA n.º 121, de 24 de junio de 2015, páginas 90 a 93). En la práctica la
// memoria se presenta por medios telemáticos con la aplicación de la Junta;
// este modelo sirve para prepararla, revisarla o presentarla en papel.

export const MTD_ANDALUCIA_SOURCE = {
  resolution: "Resolución de 17 de junio de 2015, de la Dirección General de Industria, Energía y Minas, por la que se aprueba el modelo de la Memoria Técnica de Diseño de instalación eléctrica de baja tensión",
  bulletin: "BOJA n.º 121, de 24 de junio de 2015, págs. 88 a 93 (anexo en las págs. 90 a 93)",
  downloadUrl: "https://cdn.juntadeandalucia.es/boja/2015/121/BOJA15-121-00006-11112-01_00072175.pdf",
  downloadedAt: "2026-12-17",
  /** Del PDF del boletín entero (6 páginas). */
  sha256: "1ffcf47de7742c5b52b8fc99f8ed113fe094225276a55dc84e8f24f8a4cebf4c",
  pages: 4,
} as const;

// Cómo se rehace (ver scripts/documentos/):
//   1. Descargar el PDF del BOJA en una carpeta vacía fuera del repositorio.
//   2. python3 -I scripts/documentos/boja-andalucia.py boja.pdf public/impresos/andalucia/mtd-base.pdf
//      (se queda con las 4 hojas del anexo y tapa la cabecera del boletín)
//   3. pdftoppm -r 130 -gray -png mtd-base.pdf p   y   preparar-impreso.py --png p-N.png public/impresos/andalucia/mtd-N.png
//   Las casillas no vienen en el archivo (no es un formulario): están medidas
//   en casillas.ts a partir de las líneas del PDF.

/** Archivos del impreso dentro de /public. */
export const MTD_ANDALUCIA_FILES = {
  pdf: "/impresos/andalucia/mtd-base.pdf",
  image: (page: number) => `/impresos/andalucia/mtd-${page}.png`,
} as const;

/** Certificado de instalación: anexo I de otra resolución de la misma fecha, con la cláusula de datos personales de 2023. */
export const CERT_ANDALUCIA_SOURCE = {
  resolution: "Resolución de 17 de junio de 2015, de la Dirección General de Industria, Energía y Minas, por la que se aprueba el modelo de Certificado de Instalación Eléctrica de Baja Tensión (BOJA n.º 121, de 24 de junio de 2015)",
  form: "Certificado de instalación eléctrica de baja tensión, rellenable (14/02/2023)",
  downloadUrl: "https://www.juntadeandalucia.es/sites/default/files/inline-files/2023/02/140223_Certificado_BT_rellenable_mod.pdf",
  downloadedAt: "2026-12-31",
  sha256: "1545131059db577680ddec0ba36600ff47507e8ea0bd15497e454058f9876b50",
  pages: 1,
  pageSize: { width: 595.276, height: 841.861 },
} as const;

// Cómo se rehace: es un formulario PDF. preparar-impreso.py a certificado-base.pdf,
// pdftoppm y preparar-impreso.py --png a certificado-1.png, y campos-impreso.py a
// cert-campos.ts (CERT_ANDALUCIA_FIELDS).

/** Archivos del certificado dentro de /public. */
export const CERT_ANDALUCIA_FILES = {
  pdf: "/impresos/andalucia/certificado-base.pdf",
  image: (page: number) => `/impresos/andalucia/certificado-${page}.png`,
} as const;
