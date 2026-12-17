// De dónde sale el impreso vasco de la memoria técnica de diseño y cómo se
// preparó, para poder comprobar que es el vigente y rehacerlo si cambia.
//
// En el País Vasco la memoria técnica de diseño es el «modelo de la MTD» del
// procedimiento «[BT] Tramitación de instalaciones eléctricas de baja
// tensión» de euskadi.eus (Decreto 81/2020 de seguridad industrial): un PDF
// de 4 hojas con casillas que se adjunta, con el certificado, a la
// declaración responsable de puesta en servicio.

export const MTD_EUSKADI_SOURCE = {
  procedure: "[BT] Tramitación de instalaciones eléctricas de baja tensión",
  procedureUrl: "https://www.euskadi.eus/contenidos/procedimiento_iniciado_administracion/energia_behe_tentsioa/es_def/index.shtml",
  form: "Proyecto técnico o memoria técnica de diseño según el caso (modelo de la MTD, 4 hojas)",
  downloadUrl: "https://www.euskadi.eus/contenidos/serv_proc_procedimiento_iniciado_administracion/energia_behe_tentsioa_a/es_def/adjuntos/mtd_c.pdf",
  /** Tabla de usos del mismo procedimiento (3-11-2022): da el código del «Tipo de instalación (2)». */
  usesTableUrl: "https://www.euskadi.eus/contenidos/procedimiento_iniciado_administracion/energia_behe_tentsioa/es_def/adjuntos/2022-11-03-tabla_USOS.pdf",
  downloadedAt: "2026-12-17",
  sha256: "a1e9d53054bdcab6c5b4fe3b6d806aa05523cbd17680400b66403684a4a454e6",
  pages: 4,
  /** Tamaño de las hojas del PDF (A4, en puntos). */
  pageSize: { width: 596, height: 842 },
} as const;

// Cómo se rehace (ver scripts/documentos/):
//   1. Descargar el PDF en una carpeta vacía fuera del repositorio.
//   2. python3 -I scripts/documentos/preparar-impreso.py mtd_c.pdf public/impresos/euskadi/mtd-base.pdf
//   3. pdftoppm -r 130 -gray -png mtd-base.pdf p   y   preparar-impreso.py --png p-N.png public/impresos/euskadi/mtd-N.png
//   4. python3 -I scripts/documentos/campos-impreso.py mtd_c.pdf lib/documentos/modelos/euskadi/mtd-campos.ts MTD_EUSKADI_FIELDS
//   5. Las casillas se llaman «t4», «t5»...: qué es cada una está en casillas.ts.

/** Archivos del impreso dentro de /public. */
export const MTD_EUSKADI_FILES = {
  pdf: "/impresos/euskadi/mtd-base.pdf",
  image: (page: number) => `/impresos/euskadi/mtd-${page}.png`,
} as const;

/**
 * Certificado de instalación eléctrica en baja tensión del mismo
 * procedimiento: una hoja con casillas (edición 2024/10). El titular lo tiene
 * a disposición de la Administración con la memoria; no se presenta.
 */
export const CERT_EUSKADI_SOURCE = {
  procedure: "[BT] Tramitación de instalaciones eléctricas de baja tensión",
  procedureUrl: "https://www.euskadi.eus/contenidos/procedimiento_iniciado_administracion/energia_behe_tentsioa/es_def/index.shtml",
  form: "Certificado de instalación eléctrica en baja tensión (edición 2024/10)",
  downloadUrl: "https://www.euskadi.eus/contenidos/serv_proc_procedimiento_iniciado_administracion/energia_behe_tentsioa_a/es_def/adjuntos/boletin-v5.pdf",
  downloadedAt: "2026-12-17",
  sha256: "d28fc8db663b45682ce7e1f588fa5ca3816747055d5d2a93effeb0cd9b4da34c",
  pages: 1,
  pageSize: { width: 595.32, height: 841.92 },
} as const;

// Se rehace igual que la memoria (pasos 1 a 4), con boletin-v5.pdf,
// certificado-base.pdf, certificado-1.png y cert-campos.ts (CERT_EUSKADI_FIELDS).

/** Archivos del impreso del certificado dentro de /public. */
export const CERT_EUSKADI_FILES = {
  pdf: "/impresos/euskadi/certificado-base.pdf",
  image: (page: number) => `/impresos/euskadi/certificado-${page}.png`,
} as const;
