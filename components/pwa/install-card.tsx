"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Download, Share, SquarePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/formato";
import { keepFormsOffline } from "@/lib/offline/impresos-cliente";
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

interface OfflineStatus {
  pages: number;
  total: number;
  forms: FormsStatus | null;
}

/** Pregunta al service worker cuántas páginas e impresos tiene guardados. */
function useOfflineStatus(): OfflineStatus | null {
  const [status, setStatus] = useState<OfflineStatus | null>(null);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        pages?: number;
        total?: number;
        forms?: { saved: number; total: number; bytes: number };
        saved?: number;
        failed?: number;
        done?: boolean;
      };
      if (data?.type === "estado" && typeof data.pages === "number" && typeof data.total === "number") {
        const forms = data.forms && typeof data.forms.total === "number" && data.forms.total > 0 ? { ...data.forms, busy: false, failed: 0 } : null;
        setStatus({ pages: data.pages, total: data.total, forms });
      }
      if (data?.type === "impresos" && typeof data.saved === "number") {
        setStatus((current) =>
          current?.forms
            ? { ...current, forms: { ...current.forms, saved: data.saved ?? current.forms.saved, failed: data.failed ?? 0, busy: data.done !== true } }
            : current,
        );
      }
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    navigator.serviceWorker.ready.then((registration) => registration.active?.postMessage("estado"));
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);
  return status;
}

/** Tarjeta con el botón de instalar o los pasos según el móvil y navegador. */
export function InstallCard() {
  const state = useInstallState();
  const offline = useOfflineStatus();
  const [busy, setBusy] = useState(false);
  const [savingForms, setSavingForms] = useState(false);
  const forms = offline?.forms ?? null;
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
        {offline
          ? offline.pages >= offline.total
            ? `Listo para usar sin cobertura: ${offline.pages} páginas guardadas en este dispositivo.`
            : `Guardando para usar sin cobertura: ${offline.pages} de ${offline.total} páginas.`
          : "Al abrir la web con conexión, se guarda sola para poder usarla sin cobertura."}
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
