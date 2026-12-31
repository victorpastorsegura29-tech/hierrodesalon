// De dónde salen los impresos extremeños y cómo se prepararon, para poder
// comprobar que son los vigentes y rehacerlos si cambian.
//
// La Junta los publica en «Formularios e impresos» de la web de Industria
// (procedimiento 5625, puesta en servicio de instalaciones de baja tensión).
// Los aprobó la Resolución de 31 de octubre de 2017; el certificado que se
// descarga hoy es la revisión 4.

const PAGE = "http://industriaextremadura.juntaex.es/kamino/index.php/formularios-e-impresos2?id=13854";

export const MTD_EXTREMADURA_SOURCE = {
  procedure: "Puesta en servicio de instalaciones eléctricas de baja tensión (procedimiento 5625)",
  procedureUrl: PAGE,
  form: "Memoria técnica de diseño para instalaciones de Baja Tensión (7 hojas y una de instrucciones)",
  downloadUrl: "http://industriaextremadura.juntaex.es/kamino/attachments/article/13854/Memoria%20t%C3%A9cnica%20de%20dise%C3%B1o%20para%20instalaciones%20de%20Baja%20Tensi%C3%B3n.pdf",
  downloadedAt: "2026-12-31",
  sha256: "bf90eee9d0dd686e35e31b8757083cddfd34e1d286b1ef2a3ec898c2a8da3872",
  /** Hojas que se rellenan: la 8 son las instrucciones y no se entrega. */
  pages: 7,
  /** Tamaño carta; la hoja 5 (cálculos) va apaisada. */
  pageSize: { width: 612.12, height: 792.12 },
  landscapePage: 5,
} as const;

// Cómo se rehace (ver scripts/documentos/):
//   1. Descargar el PDF en una carpeta vacía fuera del repositorio (la web solo responde por http).
//   2. python3 -I scripts/documentos/preparar-impreso.py memoria.pdf public/impresos/extremadura/mtd-base.pdf
//   3. pdftoppm -r 130 -gray -png mtd-base.pdf p   y   preparar-impreso.py --png p-N.png public/impresos/extremadura/mtd-N.png
//   4. python3 -I scripts/documentos/campos-impreso.py memoria.pdf lib/documentos/modelos/extremadura/mtd-campos.ts MTD_EXTREMADURA_FIELDS
//   5. Qué es cada casilla está en casillas.ts (los nombres del formulario no dicen nada).

/** Archivos de la memoria dentro de /public. */
export const MTD_EXTREMADURA_FILES = {
  pdf: "/impresos/extremadura/mtd-base.pdf",
  image: (page: number) => `/impresos/extremadura/mtd-${page}.png`,
} as const;

export const CERT_EXTREMADURA_SOURCE = {
  procedure: MTD_EXTREMADURA_SOURCE.procedure,
  procedureUrl: PAGE,
  form: "Certificado de instalación eléctrica de baja tensión (21-5625, revisión 4)",
  downloadUrl: "http://industriaextremadura.juntaex.es/kamino/attachments/article/13854/21-5625-Certificado%20BT_R4.pdf",
  downloadedAt: "2026-12-31",
  sha256: "db547510c4677c0dcbfd4d1dd66e3243cbe4dadc098ccf72d94e340fdd7313c6",
  pages: 1,
  pageSize: { width: 595, height: 842 },
} as const;

// Se rehace igual que la memoria, a certificado-base.pdf, certificado-1.png y
// cert-campos.ts (CERT_EXTREMADURA_FIELDS). Qué es cada casilla está en certificado.ts.

/** Archivos del certificado dentro de /public. */
export const CERT_EXTREMADURA_FILES = {
  pdf: "/impresos/extremadura/certificado-base.pdf",
  image: (page: number) => `/impresos/extremadura/certificado-${page}.png`,
} as const;
