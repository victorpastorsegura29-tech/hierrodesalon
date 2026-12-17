// De dónde salen los impresos oficiales de Cataluña de la memoria técnica de
// diseño y cómo se prepararon, para poder comprobar que son los vigentes y
// rehacerlos cuando la Generalitat publique otros.
//
// En Cataluña la memoria técnica de diseño son dos modelos que se adjuntan a
// la declaración responsable (trámite 11428 de Canal Empresa): el ELEC-3
// «Memòria tècnica» y el ELEC-2 «Esquema unifilar».

export const MTD_CATALUNA_SOURCE = {
  procedure:
    "Presentació de la declaració responsable per a instal·lacions elèctriques de baixa tensió (posada en servei, modificacions i baixa), tràmit 11428",
  procedureUrl: "https://web.gencat.cat/ca/seu-electronica/tramitacio/11428-presentacio-de-la-declaracio-responsable-per-a-instal-lacions-el",
  elec3: {
    form: "Model ELEC-3. Memòria tècnica (G146NSIN-157-00)",
    /** Se publica en Word (.doc). Guardado el 11-10-2024 según el propio archivo. */
    downloadUrl: "https://empresa.extranet.gencat.cat/impresos/AppJava/downloadFile.html?idDoc=G146NSIN-157-00",
    sha256: "b0c27ef3abdcd2e83f42dc4773f60024a8e5f8822532a08d0bc5badcea5c1f39",
    pages: 2,
    /** Las dos hojas son A4 apaisadas. */
    pageSize: { width: 841.89, height: 595.3 },
  },
  elec2: {
    form: "Model ELEC-2. Esquema unifilar (G146NSIN-158-00)",
    downloadUrl: "https://empresa.extranet.gencat.cat/impresos/AppJava/downloadFile.html?idDoc=G146NSIN-158-00",
    sha256: "bf1249b4a79371ab86c14adabea109717e2ae23882a7daa35c37e7c2edf68045",
    pages: 1,
    /** Es un escaneo: el PDF se usa tal cual se descarga. */
    pageSize: { width: 586, height: 836 },
  },
  downloadedAt: "2026-12-17",
} as const;

// Cómo se rehacen (ver scripts/documentos/):
//   ELEC-3 (Word):
//     1. Descargar el .doc en una carpeta vacía fuera del repositorio.
//     2. soffice --headless --convert-to pdf elec3.doc   (LibreOffice 24.2)
//     3. python3 -I scripts/documentos/elec3-cataluna.py elec3.pdf public/impresos/cataluna/elec3-base.pdf
//        (vuelve a escribir el rótulo vertical del margen, que LibreOffice parte)
//     4. pdftoppm -r 130 -gray -png elec3-base.pdf p   y   preparar-impreso.py --png p-N.png public/impresos/cataluna/elec3-N.png
//   ELEC-2 (PDF escaneado):
//     1. Copiar el PDF tal cual a public/impresos/cataluna/elec2-base.pdf
//     2. pdftoppm -r 130 -gray -png elec2-base.pdf p   y   preparar-impreso.py --png p-1.png public/impresos/cataluna/elec2-1.png
//   Las casillas no vienen en el archivo (no es un formulario): están medidas
//   a mano en casillas.ts. Si cambia el impreso, hay que volver a medirlas.

/** Archivos de los impresos dentro de /public. */
export const ELEC3_FILES = {
  pdf: "/impresos/cataluna/elec3-base.pdf",
  image: (page: number) => `/impresos/cataluna/elec3-${page}.png`,
} as const;

export const ELEC2_FILES = {
  pdf: "/impresos/cataluna/elec2-base.pdf",
  image: (page: number) => `/impresos/cataluna/elec2-${page}.png`,
} as const;
