// Clases que comparten las piezas de la pantalla del cuadro.

/** Botón de la barra de herramientas: 44 px de alto, para pulsarlo con el dedo. */
export const toolButton =
  "inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-control border-[1.5px] border-input bg-card px-3 text-[0.9375rem] font-medium whitespace-nowrap text-foreground transition-colors duration-[120ms] hover:bg-muted disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0";

/** El mismo botón en tinta: la acción principal de la barra. */
export const toolButtonPrimary = "border-foreground bg-primary font-semibold text-primary-foreground hover:bg-primary-hover";

/** Los bloques del cuadro no llevan caja en el móvil: el dibujo gana todo el ancho de la pantalla. */
export const flatOnMobile = "max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:p-0";
