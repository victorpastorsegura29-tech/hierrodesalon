/**
 * Deja sin tocar ni alcanzar con el tabulador todo lo que hay detrás de una
 * ventana abierta. Devuelve la función que lo deshace. Los avisos que lee el
 * lector de pantalla (`aria-live`) se siguen anunciando.
 */
export function inertBehind(root: Element | null): () => void {
  const behind: HTMLElement[] = [];
  for (let element = root; element && element !== document.body; element = element.parentElement) {
    for (const other of element.parentElement?.children ?? []) {
      if (other !== element && other instanceof HTMLElement && !other.inert && !other.matches("script, style, next-route-announcer, [aria-live]")) behind.push(other);
    }
  }
  for (const element of behind) element.inert = true;
  return () => {
    for (const element of behind) element.inert = false;
  };
}
