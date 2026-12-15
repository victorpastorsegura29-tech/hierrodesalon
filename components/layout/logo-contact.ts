/**
 * Cierra un momento el contacto del logo de la cabecera y lo vuelve a abrir.
 * Es el gesto de la casa cuando un resultado CUMPLE. Con el movimiento
 * reducido no hace nada. Si el contacto ya está cerrado, no se repite.
 */
export function pulseLogoContact(holdMs = 900): void {
  if (typeof window === "undefined") return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  // Solo el logo de la cabecera (el enlace al inicio lleva la clase logo-trigger)
  const mark = document.querySelector<SVGElement>(".logo-trigger .logo-mark");
  if (!mark || mark.hasAttribute("data-closed")) return;
  mark.setAttribute("data-closed", "");
  window.setTimeout(() => mark.removeAttribute("data-closed"), holdMs);
}
