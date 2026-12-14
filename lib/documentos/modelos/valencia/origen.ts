// De dónde sale el impreso oficial valenciano de la memoria técnica de diseño
// y cómo se preparó, para poder comprobar que es el vigente y rehacerlo cuando
// la Generalitat publique otro.

export const MTD_VALENCIA_SOURCE = {
  /** Trámite de la sede electrónica de la Generalitat del que cuelga el impreso. */
  procedure:
    "Instalaciones eléctricas de baja tensión que requieran memoria técnica de diseño: alta, modificación o ampliación, baja y cambio de titularidad (trámite 440)",
  procedureUrl: "https://sede.gva.es/es/detall-tramit?id_proc=440",
  /** Nombre y código del impreso. */
  form: "MTD · Memoria técnica de diseño (F3610)",
  downloadUrl: "https://siac-front.gva.es/siac-front/public/descarga/es/F3610",
  /** Código y fecha que lleva impresos el propio documento, en el margen y al pie. */
  code: "IA-23167",
  edition: "09/03/26",
  /** Día en que se descargó y huella del archivo original. */
  downloadedAt: "2026-12-14",
  sha256: "5bc58c50fb2efa6f7aac2fcc8de135f5a007f4fbdf17f05f7a49788b6abcfba8",
  pages: 6,
} as const;

// Cómo se rehace (ver scripts/documentos/):
//   1. Descargar el impreso en una carpeta vacía fuera del repositorio.
//   2. python3 -I scripts/documentos/preparar-impreso.py F3610.pdf public/impresos/valencia/mtd-base.pdf
//   3. pdftoppm -r 130 -gray -png mtd-base.pdf p   y   preparar-impreso.py --png p-N.png public/impresos/valencia/mtd-N.png
//   4. python3 -I scripts/documentos/campos-impreso.py F3610.pdf lib/documentos/modelos/valencia/mtd-campos.ts MTD_VALENCIA_FIELDS
//   5. Pasar los tests de tests/documentos: avisan si cambia el nombre de alguna casilla.

/** Archivos del impreso dentro de /public. */
export const MTD_VALENCIA_FILES = {
  pdf: "/impresos/valencia/mtd-base.pdf",
  image: (page: number) => `/impresos/valencia/mtd-${page}.png`,
} as const;
