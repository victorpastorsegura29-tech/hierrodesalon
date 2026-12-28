"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Download, Share, SquarePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/formato";
import { keepFormsOffline, postToServiceWorker } from "@/lib/offline/impresos-cliente";
import { promptInstall, useInstallState } from "./install-store";

interface FormsStatus {
  /** Archivos de impresos guardados (PDF de fondo e imágenes de cada hoja). */
  saved: number;
  total: number;
  /** Lo que pesan todos, en bytes. */
  bytes: number;
  /** Guardándolos ahora mismo. */
  busy: boolean;
  /** Archivos que no se pudieron guardar en la última vuelta. */
  failed: number;
}

type OfflineStatus =
  /** Primera vez: descargando la web. */
  | { phase: "guardando"; files: number }
  /** La primera descarga se cortó: aún no sirve sin cobertura. */
  | { phase: "a-medias" }
  /** Esta página es más nueva que lo guardado, y lo guardado no sabe decir si está entero. */
  | { phase: "version-nueva" }
  | { phase: "guardada"; pages: number; total: number; missing: number; forms: FormsStatus | null };

/** Lo que contesta el service worker (lib/offline/service-worker.ts). */
interface WorkerMessage {
  type?: string;
  files?: number;
  pages?: number;
  total?: number;
  missing?: number;
  forms?: { saved: number; total: number; bytes: number };
  saved?: number;
  failed?: number;
  done?: boolean;
}

/** Pregunta al service worker qué tiene guardado; si aún no hay ninguno, mira si la descarga está en marcha o a medias. */
function useOfflineStatus(): OfflineStatus | null {
  const [status, setStatus] = useState<OfflineStatus | null>(null);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const container = navigator.serviceWorker;
    const watched = new WeakSet<ServiceWorker>();
    const asked = new WeakSet<ServiceWorker>();
    let cancelled = false;

    const askAgain = () => void ask().catch(() => undefined);
    const ask = async () => {
      const registration = await container.getRegistration();
      if (cancelled) return;
      const next = registration?.installing;
      if (next && !watched.has(next)) {
        watched.add(next);
        next.addEventListener("statechange", askAgain);
      }
      if (registration?.active) {
        if (asked.has(registration.active)) return;
        asked.add(registration.active);
        await postToServiceWorker("estado");
      } else if (registration) {
        setStatus((current) => (current?.phase === "guardando" ? current : { phase: "guardando", files: 0 }));
      } else {
        const started = (await caches.keys()).some((name) => name.startsWith("instalacalc-"));
        if (!cancelled) setStatus(started ? { phase: "a-medias" } : null);
      }
    };

    const onMessage = (event: MessageEvent) => {
      const data = event.data as WorkerMessage | null;
      if (data?.type === "estado" && typeof data.pages === "number" && typeof data.total === "number") {
        if (typeof data.missing !== "number") {
          setStatus({ phase: "version-nueva" });
          return;
        }
        const forms = data.forms && data.forms.total > 0 ? { ...data.forms, busy: false, failed: 0 } : null;
        setStatus({ phase: "guardada", pages: data.pages, total: data.total, missing: data.missing, forms });
      }
      if (data?.type === "instalando") {
        const files = data.files ?? 0;
        // Con una versión ya guardada, la que se descarga por detrás no cambia lo que se dice
        setStatus((current) => (current?.phase === "guardada" || current?.phase === "version-nueva" ? current : { phase: "guardando", files }));
        if (files === 0) askAgain();
      }
      if (data?.type === "impresos" && typeof data.saved === "number") {
        setStatus((current) =>
          current?.phase === "guardada" && current.forms
            ? { ...current, forms: { ...current.forms, saved: data.saved ?? current.forms.saved, failed: data.failed ?? 0, busy: data.done !== true } }
            : current,
        );
      }
    };
    container.addEventListener("message", onMessage);
    container.addEventListener("controllerchange", askAgain);
    askAgain();
    return () => {
      cancelled = true;
      container.removeEventListener("message", onMessage);
      container.removeEventListener("controllerchange", askAgain);
    };
  }, []);
  return status;
}

function offlineText(status: OfflineStatus | null): string {
  switch (status?.phase) {
    case "guardada":
      return status.pages >= status.total && status.missing === 0
        ? `Listo para usar sin cobertura: ${status.pages} páginas guardadas en este dispositivo.`
        : `Casi listo para usar sin cobertura: ${status.pages} de ${status.total} páginas guardadas en este dispositivo, pero algún archivo no se ha podido descargar. Se intenta otra vez al abrir esta página con conexión.`;
    case "guardando":
      return `Guardando la web para usarla sin cobertura${status.files > 0 ? `: ${status.files} archivos hasta ahora` : ""}. Espera con esta página abierta.`;
    case "a-medias":
      return "Todavía no se puede usar sin cobertura: la descarga se ha cortado a medias. Con buena conexión, abre esta página otra vez y sigue por donde iba.";
    case "version-nueva":
      return "Hay una versión nueva y todavía no está guardada en este dispositivo. Deja esta página abierta con conexión para poder usarla sin cobertura.";
    default:
      return "Al abrir la web con conexión, se guarda sola para poder usarla sin cobertura.";
  }
}

/** Tarjeta con el botón de instalar o los pasos según el móvil y navegador. */
export function InstallCard() {
  const state = useInstallState();
  const offline = useOfflineStatus();
  const [busy, setBusy] = useState(false);
  const [savingForms, setSavingForms] = useState(false);
  const forms = offline?.phase === "guardada" ? offline.forms : null;
  const formsBusy = savingForms && (forms === null || forms.busy || forms.saved < forms.total) && forms?.failed === 0;

  return (
    <div className="rounded-card border border-border bg-card p-5 shadow-card sm:p-6">
      {state === "installed" ? (
        <p className="flex items-center gap-2 text-lg font-semibold text-foreground">
          <CheckCircle2 aria-hidden className="size-5 text-ok-text" />
          Ya la estás usando como app.
        </p>
      ) : state === "available" ? (
        <>
          <p className="text-base leading-relaxed text-muted-foreground">
            Tu navegador deja instalarla con un toque. Aparecerá un icono en la pantalla de inicio.
          </p>
          <Button
            variant="primary"
            size="lg"
            className="mt-4"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await promptInstall();
              } finally {
                setBusy(false);
              }
            }}
          >
            <Download aria-hidden />
            Instalar la app
          </Button>
        </>
      ) : state === "ios" ? (
        <ol className="grid gap-3 text-base leading-relaxed text-foreground">
          <li className="flex gap-3">
            <span className="font-mono font-semibold text-primary-text">1</span>
            <span>
              Abre esta página en <strong>Safari</strong>.
            </span>
          </li>
          <li className="flex gap-3">
            <span className="font-mono font-semibold text-primary-text">2</span>
            <span>
              Toca <Share aria-label="Compartir" className="inline size-4 align-[-2px]" /> <strong>Compartir</strong>{" "}
              (abajo en el iPhone, arriba en el iPad).
            </span>
          </li>
          <li className="flex gap-3">
            <span className="font-mono font-semibold text-primary-text">3</span>
            <span>
              Elige <SquarePlus aria-hidden className="inline size-4 align-[-2px]" />{" "}
              <strong>Añadir a pantalla de inicio</strong> y pulsa <strong>Añadir</strong>.
            </span>
          </li>
        </ol>
      ) : (
        <ul className="grid gap-3 text-base leading-relaxed text-foreground">
          <li>
            <strong>Android (Chrome):</strong> menú <span aria-label="tres puntos">⋮</span> →{" "}
            <strong>Añadir a pantalla de inicio</strong> o <strong>Instalar app</strong>.
          </li>
          <li>
            <strong>Ordenador (Chrome o Edge):</strong> icono de instalar a la derecha de la barra de direcciones, o
            menú → <strong>Instalar InstalaCalc</strong>.
          </li>
          <li>
            <strong>iPhone o iPad:</strong> ábrela en Safari → <strong>Compartir</strong> →{" "}
            <strong>Añadir a pantalla de inicio</strong>.
          </li>
        </ul>
      )}

      <p className="mt-5 border-t border-border pt-4 text-sm text-muted-foreground" aria-live="polite">
        {offlineText(offline)}
      </p>
      {forms ? (
        <div className="mt-3 text-sm text-muted-foreground" aria-live="polite">
          {forms.saved >= forms.total ? (
            <p>Impresos oficiales de todas las comunidades guardados: puedes sacar la memoria y el certificado sin cobertura.</p>
          ) : (
            <>
              <p>
                Impresos oficiales de la memoria y el certificado: se guardan los de tu comunidad al abrir Memorias.
                {forms.saved > 0 ? ` En este dispositivo hay ${forms.saved} de ${forms.total} archivos.` : null}
                {forms.failed > 0 ? ` No se han podido guardar ${forms.failed}: vuelve a intentarlo con conexión.` : null}
              </p>
              <Button
                variant="outline"
                size="compact"
                className="mt-2 py-2 text-left whitespace-normal"
                loading={formsBusy}
                onClick={() => {
                  setSavingForms(true);
                  keepFormsOffline();
                }}
              >
                <Download aria-hidden />
                {formsBusy
                  ? `Guardando impresos: ${forms.saved} de ${forms.total}`
                  : `Guardar los de todas las comunidades (${formatNumber(forms.bytes / 1_000_000, 1)} MB)`}
              </Button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
