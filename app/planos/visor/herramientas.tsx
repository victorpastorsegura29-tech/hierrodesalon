"use client";

// Herramientas que van encima del modelo 3D: medir, guardar la imagen y ver la
// instalación con la cámara. Hablan con el visor a través de `viewStore`, como
// la barra de vistas.

import { useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { Camera, ImageDown, LoaderCircle, Ruler, Undo2, X } from "lucide-react";
import { usePdfBranding } from "@/components/marca/use-pdf-branding";
import { siteConfig } from "@/config/sitio";
import { formatNumber } from "@/lib/formato";
import { issuerName } from "@/lib/marca/marca";
import { fileSlug } from "@/lib/obras/entrega";
import { cn } from "@/lib/utils";
import type { CameraView } from "../camara/ventana";
import { StageButton } from "../fichas";
import { viewStore } from "./estado";
import { saveImage } from "./guardar-imagen";
import { getEngine } from "./motor";

const useViewState = () => useSyncExternalStore(viewStore.subscribe, viewStore.get, viewStore.get);

/** Lado largo de la imagen que se guarda, en píxeles. */
const IMAGE_LONG_SIDE = 2400;

type CameraWindow = ComponentType<{ view: CameraView; onClose: () => void }>;

/** Botones de medir, guardar imagen y ver con la cámara, debajo de los de pantalla completa y recolocar. */
export function StageTools({ view }: { view: CameraView }) {
  const { measuring } = useViewState();
  const { brand, own } = usePdfBranding();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const timer = useRef(0);
  const [cameraWindow, setCameraWindow] = useState<{ Window: CameraWindow } | null>(null);
  const [openingCamera, setOpeningCamera] = useState(false);

  const tell = (text: string) => {
    window.clearTimeout(timer.current);
    setNotice(text);
    timer.current = window.setTimeout(() => setNotice(""), 3500);
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const shot = getEngine().snapshot(IMAGE_LONG_SIDE);
      if (!shot) throw new Error("Sin modelo");
      // La lámina solo se descarga cuando alguien guarda una imagen.
      const { composeImage, planTitle } = await import("./imagen");
      const title = planTitle(view.building.files);
      const blob = await composeImage(shot, {
        title,
        date: new Date().toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" }),
        site: { name: siteConfig.name, address: siteConfig.url.replace(/^https?:\/\//, "") },
        brand: { own, name: issuerName(brand), contact: [brand?.phone.trim(), brand?.email.trim()].filter(Boolean).join(" · "), logo: brand?.logo ?? null },
      });
      if (await saveImage(`${["modelo", fileSlug(title), fileSlug(shot.caption)].filter(Boolean).join("-")}.png`, blob)) tell("Imagen guardada");
    } catch {
      tell("No se ha podido hacer la imagen");
    } finally {
      setBusy(false);
    }
  };

  // La ventana de la cámara solo se descarga cuando alguien la abre.
  const openCamera = async () => {
    if (openingCamera) return;
    setOpeningCamera(true);
    try {
      setCameraWindow({ Window: (await import("../camara/ventana")).default });
    } catch {
      tell("No se ha podido abrir. Mira si tienes conexión");
    } finally {
      setOpeningCamera(false);
    }
  };

  return (
    <>
      <div data-visor-ui data-label-block className="absolute top-[7rem] right-3 z-10 flex flex-col overflow-hidden rounded-control border border-border bg-card shadow-card">
        <StageButton label="Medir" pressed={measuring} onClick={() => viewStore.setMeasuring(!measuring)}>
          <Ruler aria-hidden />
        </StageButton>
        <span aria-hidden className="h-px bg-border" />
        <StageButton label="Guardar imagen" onClick={save}>
          {busy ? <LoaderCircle aria-hidden className="animate-spin" /> : <ImageDown aria-hidden />}
        </StageButton>
        <span aria-hidden className="h-px bg-border" />
        <StageButton label="Ver con la cámara" onClick={openCamera}>
          {openingCamera ? <LoaderCircle aria-hidden className="animate-spin" /> : <Camera aria-hidden />}
        </StageButton>
      </div>
      <p
        role="status"
        data-visor-ui
        className={notice ? "absolute top-[10.5rem] right-[4.125rem] z-10 rounded-control bg-foreground px-3 py-2 text-sm font-medium text-background shadow-raised" : "sr-only"}
      >
        {notice}
      </p>
      {cameraWindow ? <cameraWindow.Window view={view} onClose={() => setCameraWindow(null)} /> : null}
    </>
  );
}

const meters = (value: number) => `${formatNumber(value, 2)} m`;
/** Dentro de una frase, el nombre de un sitio va en minúscula. */
const inSentence = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);

/** Botón de la ficha de medir. */
function PanelButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-10 shrink-0 place-items-center rounded-thumb text-muted-foreground transition-colors hover:bg-muted hover:text-foreground [&_svg]:size-[1.125rem]">
      {children}
    </button>
  );
}

/** Ficha de «Medir»: qué toca hacer ahora y cuánto mide lo último. */
export function MeasurePanel() {
  const { measuring, measure } = useViewState();
  if (!measuring) return null;
  const { pending, last, count } = measure;
  const slanted = last !== null && last.horizontal >= 0.005 && last.vertical >= 0.005;
  return (
    <section data-visor-ui aria-label="Medir" className="pointer-events-auto flex max-w-[min(100%,20rem)] items-start gap-1 rounded-control border border-border bg-card p-1 pl-3 shadow-raised">
      <div role="status" className="min-w-0 py-1.5 pr-1">
        {pending ? (
          <>
            <p className="text-sm leading-snug font-semibold text-foreground">Toca el segundo punto</p>
            <p className="text-xs leading-snug text-muted-foreground">
              Desde {inSentence(pending.name)}
              {pending.heightM >= 0.005 ? `, a ${meters(pending.heightM)} del suelo` : ""}
            </p>
          </>
        ) : last ? (
          <>
            <p className="font-mono text-xl leading-none font-bold text-foreground tabular-nums">{meters(last.straight)}</p>
            {slanted ? (
              <p className="mt-1 flex flex-wrap gap-x-3 text-xs leading-snug text-foreground">
                <span className="whitespace-nowrap">
                  Horizontal <strong className="font-semibold tabular-nums">{meters(last.horizontal)}</strong>
                </span>
                <span className="whitespace-nowrap">
                  Vertical <strong className="font-semibold tabular-nums">{meters(last.vertical)}</strong>
                </span>
              </p>
            ) : null}
            <p className={cn("mt-0.5 text-xs leading-snug text-muted-foreground", slanted && "max-sm:sr-only")}>
              De {inSentence(last.from)} a {inSentence(last.to)}
            </p>
          </>
        ) : (
          <>
            <p className="text-sm leading-snug font-semibold text-foreground">Toca el primer punto</p>
            <p className="text-xs leading-snug text-muted-foreground">Se pega solo a esquinas, bordes y mecanismos.</p>
          </>
        )}
      </div>
      {pending || count > 0 ? (
        <PanelButton label={pending ? "Quitar el punto" : "Quitar la última medida"} onClick={() => viewStore.undoMeasure()}>
          <Undo2 aria-hidden />
        </PanelButton>
      ) : null}
      <PanelButton label="Dejar de medir" onClick={() => viewStore.setMeasuring(false)}>
        <X aria-hidden />
      </PanelButton>
    </section>
  );
}
