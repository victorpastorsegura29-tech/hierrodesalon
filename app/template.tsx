import { ViewTransition, type ReactNode } from "react";

/**
 * Transición entre páginas con la API View Transitions del navegador: un
 * fundido corto al navegar. La plantilla se vuelve a montar en cada
 * navegación, que es lo que dispara la animación. En navegadores sin soporte
 * (o con el movimiento reducido) la página cambia sin animación.
 */
export default function Template({ children }: { children: ReactNode }) {
  return <ViewTransition>{children}</ViewTransition>;
}
