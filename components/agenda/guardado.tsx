"use client";

import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { ToggleField } from "@/components/calculadora/toggle-field";
import { Button } from "@/components/ui/button";
import { FIX_NOTICE_DAYS, INSPECTION_LAST_NOTICE_DAYS } from "@/lib/agenda/recordatorios";
import type { AgendaSync } from "./use-agenda-sync";

const plansLink = (
  <Link href="/precios" className="font-semibold text-foreground underline underline-offset-2">
    Ver planes
  </Link>
);

const DEVICE_ONLY = "Si borras los datos del navegador o cambias de móvil, se pierde: descarga una copia de vez en cuando.";

/** Dónde está guardada la agenda: solo en este dispositivo o también en la cuenta. */
export function AgendaStorageNote({ sync }: { sync: AgendaSync }) {
  const { state } = sync;
  const text = (children: React.ReactNode) => (
    <p className="mt-1 text-[0.9375rem] text-muted-foreground" role="status">
      {children}
    </p>
  );

  if (state === "guest") {
    return text(
      <>
        La agenda se guarda solo en este dispositivo. {DEVICE_ONLY} Con Pro se guarda también en tu cuenta y la tienes en todos tus dispositivos. {plansLink}
      </>,
    );
  }
  if (state === "other-account") {
    return (
      <Notice tone="warn" title="La agenda de este dispositivo es de otra cuenta" className="mt-3">
        <p>Se guardó con otra cuenta. Para no mezclarlas, no se sube a la tuya ni se trae la tuya hasta que lo digas. Al pasarla, se suma a la que tengas en tu cuenta.</p>
        <Button variant="outline" size="compact" className="mt-3" onClick={sync.adopt}>
          Pasarla a mi cuenta
        </Button>
      </Notice>
    );
  }
  if (!sync.planKnown) return text(<>La agenda está guardada en este dispositivo.{state === "syncing" ? " Comprobando tu cuenta…" : ""}</>);
  if (!sync.included || state === "local") {
    return text(
      <>
        Con tu plan, la agenda se guarda solo en este dispositivo. {DEVICE_ONLY} Con Pro se guarda también en tu cuenta y la tienes en todos tus dispositivos.{" "}
        {plansLink}
      </>,
    );
  }
  if (state === "syncing") return text(<>Guardando en tu cuenta…</>);
  if (state === "offline") return text(<>Sin conexión: los cambios quedan guardados en este dispositivo y se subirán a tu cuenta cuando vuelva.</>);
  if (state === "size") return text(<>La agenda pesa demasiado para tu cuenta y se queda solo en este dispositivo. Descarga una copia de vez en cuando.</>);
  if (state === "error") {
    return text(
      <>
        No se ha podido guardar en tu cuenta; la agenda sigue guardada en este dispositivo.{" "}
        <button type="button" onClick={sync.retry} className="inline-flex items-center gap-1 font-semibold text-foreground underline underline-offset-2">
          <RefreshCw aria-hidden className="size-3.5" />
          Reintentar
        </button>
      </>,
    );
  }
  return text(<>La agenda está guardada en tu cuenta: la tienes en todos tus dispositivos. También queda en este, así que funciona sin cobertura.</>);
}

function monthsText(months: number): string {
  return months === 1 ? "1 mes" : `${months} meses`;
}

/** Casilla para recibir los avisos de la agenda también por correo (Pro). */
export function EmailNoticesField({
  sync,
  checked,
  noticeMonths,
  onChange,
}: {
  sync: AgendaSync;
  checked: boolean;
  noticeMonths: number;
  onChange: (checked: boolean) => void;
}) {
  const signedOut = sync.state === "guest";
  // Quien los tenía activados y ya no tiene Pro puede desactivarlos, pero no al revés
  const available = sync.included || checked;
  const detail = sync.included
    ? `Te escribimos${sync.email ? ` a ${sync.email}` : ""} cuando se acerque una inspección o vaya a acabar un plazo para corregir defectos.`
    : "Incluido en Pro: un correo cuando se acerque una inspección o vaya a acabar un plazo para corregir defectos.";
  const [fixFirst, fixLast] = FIX_NOTICE_DAYS;

  return (
    <div className="min-w-0">
      <ToggleField label="Recibir también los avisos por correo" detail={detail} checked={checked} disabled={!available} onChange={onChange} />
      {!sync.included ? (
        <p className="mt-1.5 text-sm text-muted-foreground">
          {checked && sync.planKnown ? "Tu plan ya no incluye los avisos por correo: no se mandan. " : ""}
          {signedOut ? "Entra en tu cuenta con Pro para activarlos. " : ""}
          {plansLink}
        </p>
      ) : checked ? (
        <p className="mt-1.5 text-sm text-muted-foreground">
          {sync.notices === "error" || sync.notices === "offline"
            ? "Todavía no se han podido guardar los avisos en tu cuenta; se vuelve a intentar al abrir la agenda. "
            : ""}
          Inspecciones: un correo con {monthsText(noticeMonths)} de antelación y otro {INSPECTION_LAST_NOTICE_DAYS} días antes. Plazos para corregir defectos:{" "}
          {fixFirst} y {fixLast} días antes. Salen por la mañana.
        </p>
      ) : null}
    </div>
  );
}
