"use client";

import { useSyncExternalStore } from "react";
import { LogoMark } from "@/components/layout/logo";

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/**
 * Ilustración de «sin conexión»: el símbolo de la marca con el contacto
 * abierto, que se cierra solo cuando vuelve la red (eventos online/offline).
 * Al pintarse en el servidor se da por abierto, que es lo que se ve sin red.
 */
export function ConnectionMark({ className }: { className?: string }) {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => false);
  return (
    <span className={className} data-conexion={online ? "si" : "no"}>
      <LogoMark className="size-16" closed={online} />
    </span>
  );
}
