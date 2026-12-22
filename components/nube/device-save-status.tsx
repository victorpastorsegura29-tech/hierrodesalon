import { HardDrive, LoaderCircle } from "lucide-react";

type DeviceState = "automatic" | "saving" | "saved";

const labels: Record<DeviceState, string> = {
  automatic: "Guardado automático en este dispositivo",
  saving: "Guardando en este dispositivo…",
  saved: "Guardado en este dispositivo",
};

/** Este estado solo describe la escritura local. La cuenta se confirma por separado. */
export function DeviceSaveStatus({ state, className = "" }: { state: DeviceState; className?: string }) {
  return (
    <p role="status" aria-atomic="true" className={`flex items-center gap-2 text-xs leading-snug text-muted-foreground ${className}`}>
      {state === "saving" ? (
        <LoaderCircle aria-hidden className="size-4 shrink-0 motion-safe:animate-spin" />
      ) : (
        <HardDrive aria-hidden className="size-4 shrink-0" />
      )}
      {labels[state]}
    </p>
  );
}
