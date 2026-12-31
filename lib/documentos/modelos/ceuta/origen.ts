// De dónde sale el certificado de Ceuta y cómo se preparó, para poder comprobar
// que es el vigente y rehacerlo si cambia.
//
// La Ciudad Autónoma no lo tiene para descargar en su web (tampoco una memoria
// técnica propia: para la memoria va el modelo general). El ejemplar que se
// puede descargar es el que publica e-distribución entre los modelos de cada
// territorio, con el membrete del Servicio de Industria y Energía.

export const CERT_CEUTA_SOURCE = {
  procedure: "Certificado de instalación eléctrica de baja tensión (Servicio de Industria y Energía de Ceuta)",
  form: "Certificado de instalación eléctrica de baja tensión (Imp. Mod. IEDBT, 1 hoja)",
  downloadUrl: "https://www.edistribucion.com/content/dam/edistribucion/conexion-a-la-red/normativa/CIE_CEUTA.pdf",
  downloadedAt: "2026-12-31",
  sha256: "481ba23d6ddc27487910b0db44bba63a42359a8bf5d951797a0e040837db5288",
  pages: 1,
  /** Tamaño carta, como el original. */
  pageSize: { width: 612, height: 792 },
} as const;

// Cómo se rehace (ver scripts/documentos/):
//   1. Descargar el PDF en una carpeta vacía fuera del repositorio.
//   2. python3 -I scripts/documentos/certificado-ceuta.py CIE_CEUTA.pdf public/impresos/ceuta/certificado-base.pdf
//      (el PDF publicado es un ejemplo relleno y sellado: se deja solo el impreso en blanco)
//   3. pdftoppm -r 130 -gray -png certificado-base.pdf p   y   preparar-impreso.py --png p-1.png public/impresos/ceuta/certificado-1.png

/** Archivos del certificado dentro de /public. */
export const CERT_CEUTA_FILES = {
  pdf: "/impresos/ceuta/certificado-base.pdf",
  image: (page: number) => `/impresos/ceuta/certificado-${page}.png`,
} as const;
