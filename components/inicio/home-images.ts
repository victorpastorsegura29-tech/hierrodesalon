// Capturas de la portada (carpeta public/inicio). Son imágenes reales de la
// web sacadas con los ejemplos que trae /planos y /documentos, ya reducidas
// y en WebP. Si se cambian, hay que poner aquí su ancho y alto nuevos.

export const homeImages = {
  /** Modelo 3D del «Piso de 3 dormitorios», tal como sale en la portada. */
  dwelling3d: { src: "/inicio/plano-vivienda-3d.webp", width: 1120, height: 789 },
  /** Modelo 3D del «Edificio de cuatro plantas» de /planos. */
  building3d: { src: "/inicio/plano-edificio-3d.webp", width: 1040, height: 929 },
  /** Primera hoja de la memoria técnica (modelo general de la ITC-BT-04). */
  reportCover: { src: "/inicio/memoria-portada.webp", width: 760, height: 1074 },
  /** Esquema unifilar de esa misma memoria. */
  singleLine: { src: "/inicio/memoria-unifilar.webp", width: 760, height: 538 },
} as const;

/** Direcciones de todas, para guardarlas y que la portada se vea sin cobertura. */
export const homeImagePaths: string[] = Object.values(homeImages).map((image) => image.src);
