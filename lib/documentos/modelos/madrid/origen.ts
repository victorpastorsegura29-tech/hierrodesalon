// De dónde sale el impreso oficial de la Comunidad de Madrid de la memoria
// técnica de diseño y cómo se preparó, para poder comprobar que es el vigente
// y rehacerlo cuando la Comunidad publique otro.

export const MTD_MADRID_SOURCE = {
  /** Trámite de la sede electrónica del que cuelga el impreso. */
  procedure:
    "Tramitación, puesta en servicio e inspección de las instalaciones eléctricas conectadas a una alimentación en baja tensión (referencia 2722)",
  procedureUrl: "https://sede.comunidad.madrid/autorizaciones-licencias-permisos-carnes/tramitacion-instalaciones-electricas",
  /** Nombre del impreso en la sede y dirección de descarga. */
  form: "Modelo de Memoria Técnica de Diseño (impreso IMPRE2722)",
  downloadUrl: "https://gestiona7.madrid.org/i012_impresos/run/j/VerImpreso.icm?CDIMPRESO=IMPRE2722",
  /**
   * Norma que aprobó el modelo: Resolución de 14 de enero de 2004 de la
   * Dirección General de Industria, Energía y Minas (BOCM de 13 de febrero de
   * 2004). Las resoluciones de 2009, 2020 y 2022 cambiaron solo el certificado
   * (BOCM de 11 de julio de 2022, que repasa esa historia), no la memoria.
   */
  approvedBy: "Resolución de 14 de enero de 2004, de la Dirección General de Industria, Energía y Minas (BOCM de 13-02-2004)",
  /**
   * Día en que se descargó y huella de aquel archivo. Para saber si el impreso
   * ha cambiado no vale la huella: la sede pone la hora de descarga dentro del
   * PDF y sale otra cada vez. Hay que comparar el contenido (textos y casillas).
   */
  downloadedAt: "2026-12-17",
  sha256: "a82550a3654d2dacff4251e56facc0fa6d76f101d166d85fd4436a40bd3b71fc",
  pages: 6,
  /** Tamaño de las páginas en puntos: el impreso no es A4 justo (595 × 822). La 4 es apaisada. */
  pageSize: { width: 595, height: 822 },
  landscapePages: [4],
} as const;

// Cómo se rehace (ver scripts/documentos/):
//   1. Descargar el impreso en una carpeta vacía fuera del repositorio.
//   2. python3 -I scripts/documentos/preparar-impreso.py IMPRE2722.pdf public/impresos/madrid/mtd-base.pdf --con-textos-fijos
//      (--con-textos-fijos: las cabeceras de la página 1 y la cláusula de datos de
//      la 6 son casillas con texto; así se quedan dibujadas como al imprimirlo)
//   3. pdftoppm -r 130 -gray -png mtd-base.pdf p   y   preparar-impreso.py --png p-N.png public/impresos/madrid/mtd-N.png
//   4. python3 -I scripts/documentos/campos-impreso.py IMPRE2722.pdf lib/documentos/modelos/madrid/mtd-campos.ts MTD_MADRID_FIELDS
//   5. Pasar los tests de tests/documentos: avisan si cambian las casillas o las tablas.

/** Archivos del impreso dentro de /public. */
export const MTD_MADRID_FILES = {
  pdf: "/impresos/madrid/mtd-base.pdf",
  image: (page: number) => `/impresos/madrid/mtd-${page}.png`,
} as const;

/** Certificado de instalación: el modelo oficial está publicado en el boletín. */
export const CERT_MADRID_SOURCE = {
  resolution: "Resolución de 28 de junio de 2022, de la Dirección General de Descarbonización y Transición Energética, que aprueba el modelo de certificado de instalación eléctrica en baja tensión (BOCM n.º 163, de 11 de julio de 2022, pág. 125)",
  downloadUrl: "https://www.bocm.es/boletin/CM_Orden_BOCM/2022/07/11/BOCM-20220711-37.PDF",
  /** La misma hoja, en Excel con macros: la que se rellena para presentarlo, porque le pone el «identificador del CIE». */
  excelUrl: "https://gestiona7.madrid.org/i012_impresos/run/j/VerImpreso.icm?CDIMPRESO=1134FO1",
  downloadedAt: "2026-12-31",
  sha256: "7adf84a0945130ae160f0f7f2af7c192e645fadba70f9682ff68d2a948d079e3",
  pages: 1,
  pageSize: { width: 595, height: 842 },
} as const;

// Cómo se rehace: python3 -I scripts/documentos/bocm-madrid.py bocm.pdf
// public/impresos/madrid/certificado-base.pdf (se queda con la hoja del modelo
// y tapa lo que es del boletín), y la imagen como la memoria. Las casillas
// están medidas en las rayas, en certificado.ts; las listas de valores son las
// de los desplegables del Excel.

/** Archivos del certificado dentro de /public. */
export const CERT_MADRID_FILES = {
  pdf: "/impresos/madrid/certificado-base.pdf",
  image: (page: number) => `/impresos/madrid/certificado-${page}.png`,
} as const;
