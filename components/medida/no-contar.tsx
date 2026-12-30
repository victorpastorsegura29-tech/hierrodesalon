"use client";

import { useSyncExternalStore } from "react";
import { isOptedOut, setOptOut } from "@/lib/medida/cliente";

const CHANGE = "instalacalc:no-contar-cambia";

const subscribe = (onChange: () => void) => {
  window.addEventListener(CHANGE, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE, onChange);
    window.removeEventListener("storage", onChange);
  };
};

/** Casilla de la página de privacidad para no entrar en el recuento desde este dispositivo. */
export function OptOutToggle() {
  const optedOut = useSyncExternalStore(subscribe, () => isOptedOut(), () => false);
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 font-medium text-foreground">
      <input
        type="checkbox"
        checked={optedOut}
        onChange={(event) => {
          setOptOut(event.target.checked);
          window.dispatchEvent(new Event(CHANGE));
        }}
        className="size-5 shrink-0 accent-primary"
      />
      No contar mis visitas ni mis fallos en este dispositivo
    </label>
  );
}
