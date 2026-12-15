import { ViewTransition, type ReactNode } from "react";

/**
 * Transición entre páginas con la API View Transitions del navegador. La
 * plantilla se vuelve a montar en cada navegación: el contenido que sale funde
 * en 160 ms y el que entra funde y sube 8 px en 240 ms (clases page-out y
 * page-in de app/globals.css). La cabecera y el pie no se mueven.
 *
 * Dentro, la tarjeta de una calculadora y la cabecera de su página comparten
 * nombre (calculator-card.tsx y calculator-page.tsx): el icono y el título
 * viajan de una a otra.
 *
 * En navegadores sin soporte, con el movimiento reducido o al volver con el
 * botón Atrás del navegador, la página cambia sin animación.
 */
export default function Template({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter="page-in" exit="page-out" default="none">
      {children}
    </ViewTransition>
  );
}
