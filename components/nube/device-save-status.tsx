import { HardDrive, LoaderCircle } from "lucide-react";

type DeviceState = "opening" | "automatic" | "saving" | "saved";

const labels: Record<DeviceState, string> = {
  opening: "Preparando los controles…",
  automatic: "Guardado automático en este dispositivo",
  saving: "Guardando en este dispositivo…",
  saved: "Guardado en este dispositivo",
};

/**
 * Este estado solo describe la escritura local. La cuenta se confirma por separado.
 * Cambia con cada edición: se ve, pero no se anuncia a los lectores de pantalla.
 * Los fallos sí se anuncian, en su propio aviso.
 */
export function DeviceSaveStatus({ state, className = "" }: { state: DeviceState; className?: string }) {
  return (
    <p className={`flex items-center gap-2 text-xs leading-snug text-muted-foreground ${className}`}>
      {state === "saving" || state === "opening" ? (
        <LoaderCircle aria-hidden className="size-4 shrink-0 motion-safe:animate-spin" />
      ) : (
        <HardDrive aria-hidden className="size-4 shrink-0" />
      )}
      {labels[state]}
    </p>
  );
}
