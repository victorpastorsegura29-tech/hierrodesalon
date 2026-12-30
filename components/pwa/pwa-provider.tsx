"use client";

import { useEffect, useSyncExternalStore } from "react";
import { WifiOff } from "lucide-react";
import { markStarted } from "./aviso-arranque";
import { listenForInstallPrompt } from "./install-store";
import { keepWebSaved } from "./registro";

// Pieza que va en todas las páginas:
//  1. instala el service worker (solo en la web publicada, no en `npm run dev`,
//     para que al programar no se vean páginas viejas guardadas);
//  2. recoge el aviso de "instalar app" del navegador;
//  3. avisa cuando no hay cobertura;
//  4. dice que la página ya funciona (si no lo dice, sale el aviso de
//     aviso-arranque.tsx).

function subscribeOnline(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

export function useIsOffline(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => !navigator.onLine,
    () => false,
  );
}

export function PwaProvider() {
  const offline = useIsOffline();

  useEffect(() => markStarted(), []);

  useEffect(() => listenForInstallPrompt(), []);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    return keepWebSaved();
  }, []);

  if (!offline) return null;

  return (
    <div role="status" className="border-b border-warn/40 bg-warn-soft text-foreground">
      <p className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-2 text-sm sm:px-6">
        <WifiOff aria-hidden className="size-4 shrink-0" />
        <span>
          <strong className="font-semibold">Sin cobertura.</strong> Las calculadoras siguen funcionando con lo guardado
          en este dispositivo.
        </span>
      </p>
    </div>
  );
}
