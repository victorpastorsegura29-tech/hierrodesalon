"use client";

import { useEffect } from "react";

/**
 * Quita un dato de la dirección en cuanto la página lo ha leído (por ejemplo
 * «?obra=», que crea un presupuesto, un acta o un parte nuevos): así recargar
 * no lo vuelve a crear.
 */
export function useDropParam(name: string): void {
  useEffect(() => {
    // Al navegar dentro de la web la dirección cambia justo después de pintar: se mira también un momento después
    const drop = () => {
      const url = new URL(window.location.href);
      if (!url.searchParams.has(name)) return;
      url.searchParams.delete(name);
      window.history.replaceState(window.history.state, "", url);
    };
    drop();
    const timer = window.setTimeout(drop, 300);
    return () => window.clearTimeout(timer);
  }, [name]);
}
