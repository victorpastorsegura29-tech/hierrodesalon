// De dónde salen los impresos de La Rioja (memoria técnica de diseño y
// certificado de instalación) y cómo se prepararon, para poder comprobar que
// son los vigentes y rehacerlos si cambian.
//
// El Gobierno de La Rioja publica los impresos de baja tensión en la página
// «Impresos» de Industria (larioja.org/industria-energia/es/impresos, carpeta
// «BT, Instalaciones de Baja Tensión»), en Word antiguo (.doc): la memoria
// técnica de diseño es el «Mod. BT-21 rev.6» (4 hojas: titular, instalador,
// instalación, tipo de instalación y receptores; memoria descriptiva,
// cálculos justificativos y recarga del vehículo eléctrico; croquis del
// trazado; esquema unifilar) y el certificado de instalación es el «Mod. BT-20
// rev.16» (2 hojas: datos y certificación; tabla de tipos de instalación). La
// instalación se registra con el trámite «Instalaciones de baja tensión» de
// la oficina electrónica.

export const MTD_LA_RIOJA_SOURCE = {
  procedure: "Instalaciones de baja tensión (IBT)",
  procedureUrl: "https://web.larioja.org/oficina-electronica/tramite?n=24196",
  formsPage: "https://www.larioja.org/industria-energia/es/impresos",
  form: "Memoria técnica de diseño, Mod. BT-21 rev.6 (bt_bt21.doc, guardado el 17-3-2026), 4 hojas",
  url: "https://docs.larioja.org/apps/indus/descargas/bt_bt21.doc",
  downloadedAt: "2026-12-17",
  sha256: "c13189ac5263b66d44725b92c23bf95c2a15164d4928e144bb94f0398a3f6d74",
  pages: 4,
  /** A4 tal como sale de LibreOffice. */
  pageSize: { width: 595.3, height: 841.89 },
} as const;

// Cómo se rehace (ver scripts/documentos/impresos-la-rioja.py):
//   1. Descargar el .doc en una carpeta vacía fuera del repositorio.
//   2. soffice --headless --convert-to docx bt_bt21.doc
//   3. python3 -I scripts/documentos/impresos-la-rioja.py mtd bt_bt21.docx mtd-la-rioja.docx
//      (los recuadros del croquis y del unifilar, un poco más bajos para que
//      quepan con su título, y el «≤» de la fila de generadores)
//   4. soffice --headless --convert-to pdf mtd-la-rioja.docx   (LibreOffice 24.2; 4 hojas, como en Word)
//   5. python3 -I scripts/documentos/preparar-impreso.py mtd-la-rioja.pdf public/impresos/la-rioja/mtd-base.pdf
//   6. pdftoppm -r 130 -gray -png mtd-base.pdf p   y   preparar-impreso.py --png p-N.png public/impresos/la-rioja/mtd-N.png
//   Las casillas no vienen en el archivo (no es un formulario): están medidas
//   en casillas.ts a partir de las rayas y los textos del PDF. Si cambia el
//   impreso, hay que volver a medirlas.

/** Archivos del impreso dentro de /public. */
export const MTD_LA_RIOJA_FILES = {
  pdf: "/impresos/la-rioja/mtd-base.pdf",
  image: (page: number) => `/impresos/la-rioja/mtd-${page}.png`,
} as const;

/** Certificado de instalación: Mod. BT-20 rev.16, 2 hojas. */
export const CERT_LA_RIOJA_SOURCE = {
  procedure: "Instalaciones de baja tensión (IBT)",
  procedureUrl: "https://web.larioja.org/oficina-electronica/tramite?n=24196",
  formsPage: "https://www.larioja.org/industria-energia/es/impresos",
  form: "Certificado de instalación, Mod. BT-20 rev.16 (bt_bt20.doc, guardado el 17-3-2026), 2 hojas",
  url: "https://docs.larioja.org/apps/indus/descargas/bt_bt20.doc",
  downloadedAt: "2026-12-17",
  sha256: "1918752e6806212e2d5c3ae3f512e5c6a5f34d8472f9dad2c9ceec0fea515670",
  pages: 2,
  /** A4 tal como sale de LibreOffice. */
  pageSize: { width: 595.3, height: 841.89 },
} as const;

// Se rehace igual que la memoria, con «certificado» en el paso 3 (la letra
// corporativa de la cabecera, que no es libre, pasa a Liberation Sans para que
// quepa en 2 hojas, como en Word). Queda en certificado-base.pdf y
// certificado-N.png; las casillas están en certificado.ts (CERT_LA_RIOJA_CELLS).

/** Archivos del impreso del certificado dentro de /public. */
export const CERT_LA_RIOJA_FILES = {
  pdf: "/impresos/la-rioja/certificado-base.pdf",
  image: (page: number) => `/impresos/la-rioja/certificado-${page}.png`,
} as const;
