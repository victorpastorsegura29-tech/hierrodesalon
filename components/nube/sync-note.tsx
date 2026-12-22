"use client";

import Link from "next/link";
import { Cloud, CloudOff, HardDrive, RefreshCw } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { Button } from "@/components/ui/button";
import { DeviceSaveStatus } from "./device-save-status";
import type { ListSync } from "./use-list-sync";

/** Cómo se nombra lo que se guarda, para que las frases concuerden («esta acta», «este parte»). */
export interface SyncWords {
  /** «Esta acta», «Este parte». */
  thisOne: string;
  /** «guardada», «guardado». */
  saved: string;
  /** «sola», «solo» (en «se guarda sola»). */
  alone: string;
  /** «la», «lo». */
  it: string;
  /** «las actas», «los partes». */
  all: string;
  /** «Pasarlas a mi cuenta», «Pasarlos a mi cuenta». */
  adopt: string;
}

/**
 * Una línea que dice dónde está guardado lo que se tiene abierto: solo en este
 * aparato o también en la cuenta. Quien no ha entrado ve lo de siempre.
 */
export function SyncNote<T>({
  sync,
  item,
  words,
  unsaved = false,
  className,
}: {
  sync: ListSync<T>;
  item: T;
  words: SyncWords;
  /** Lo que hay en pantalla tiene un cambio que aún no se ha guardado (se guarda solo en un momento). */
  unsaved?: boolean;
  className?: string;
}) {
  const { state } = sync;
  const base = "flex items-start gap-2 text-xs leading-snug text-muted-foreground";
  // Solo se anuncia lo que pide atención: el guardado normal cambia con cada edición
  const line = (icon: React.ReactNode, text: React.ReactNode, announce = false) => (
    <p className={`${base} ${className ?? ""}`} role={announce ? "status" : undefined}>
      <span className="mt-px shrink-0">{icon}</span>
      <span className="min-w-0">{text}</span>
    </p>
  );
  const device = <HardDrive aria-hidden className="size-3.5" />;

  // El último cambio todavía no ha llegado a la lista local. El estado de la
  // cuenta en este punto describe la versión anterior.
  if (unsaved) return <DeviceSaveStatus state="saving" className={className} />;
  if (state === "guest" || state === "other-account") return <DeviceSaveStatus state="saved" className={className} />;

  if (!sync.canStore(item)) {
    return line(
      device,
      <>
        {words.thisOne} está {words.saved} en este dispositivo. Con Pro, o dentro de un proyecto con el expediente pagado, se guarda también en tu cuenta y{" "}
        {words.it} tienes en todos tus dispositivos.{" "}
        <Link href="/precios" className="font-semibold text-foreground underline underline-offset-2">
          Ver planes
        </Link>
      </>,
    );
  }
  if (sync.wasRefused(item)) {
    return line(device, <>{words.thisOne} no se ha podido subir a tu cuenta. Sigue {words.saved} en este dispositivo.</>, true);
  }
  if (state === "offline") {
    return line(<CloudOff aria-hidden className="size-3.5" />, <>Sin conexión. {words.thisOne} está {words.saved} en este dispositivo. Sincronización pendiente.</>, true);
  }
  if (state === "error") {
    return line(
      <CloudOff aria-hidden className="size-3.5" />,
      <>
        No se ha podido guardar en tu cuenta. Sigue {words.saved} en este dispositivo.{" "}
        <button type="button" onClick={sync.retry} className="inline-flex items-center gap-1 font-semibold text-foreground underline underline-offset-2">
          <RefreshCw aria-hidden className="size-3" />
          Reintentar
        </button>
      </>,
      true,
    );
  }
  // Mientras no esté de verdad en la cuenta no se dice que lo está
  if (state === "syncing") {
    return line(
      <RefreshCw aria-hidden className="size-3.5 motion-safe:animate-spin" />,
      <>{words.thisOne} está {words.saved} en este dispositivo. Sincronizando con tu cuenta…</>,
    );
  }
  return line(
    <Cloud aria-hidden className="size-3.5" />,
    <>
      {words.thisOne} está {words.saved} en tu cuenta: {words.it} tienes en todos tus dispositivos.
    </>,
  );
}

/** Aviso cuando lo que hay en este aparato se guardó con otra cuenta: no se mezcla si la persona no lo pide. */
export function OtherAccountNotice<T>({ sync, words }: { sync: ListSync<T>; words: SyncWords }) {
  if (sync.state !== "other-account") return null;
  return (
    <Notice tone="warn" title="En este dispositivo hay datos de otra cuenta">
      <p>
        {capitalize(words.all)} de este dispositivo se guardaron con otra cuenta. Para no mezclarlos, no se suben a la tuya ni se traen los tuyos hasta que lo
        digas.
      </p>
      <Button variant="outline" size="compact" className="mt-3" onClick={sync.adopt}>
        {words.adopt}
      </Button>
    </Notice>
  );
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
