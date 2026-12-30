"use client";

// El cuadro en 3D dentro de la página: el lienzo, la barra con las tres vistas y
// los botones de la cámara. Las reglas y el estado son los del esquema: aquí
// solo se pasan los cambios al motor y sus avisos a la página.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Camera, ImageDown, LoaderCircle, Maximize2, Minus, Plus, SquareSquare } from "lucide-react";
import { usePdfBranding } from "@/components/marca/use-pdf-branding";
import { siteConfig } from "@/config/sitio";
import { issuerName } from "@/lib/marca/marca";
import { fileSlug } from "@/lib/obras/entrega";
import { helpLine } from "@/lib/cuadro/ayuda";
import type { EditorMessage } from "@/lib/cuadro/editor";
import { wallLink } from "@/lib/pared/catalogo";
import { packPanel } from "@/lib/pared/cuadro";
import { cn } from "@/lib/utils";
import { HelpBar } from "../ayuda";
import styles from "./en-3d.module.css";
import { getPanelEngine, wireLegend, type PanelDom, type PanelEvents, type PanelProps, type PanelView } from "./motor";
import { captionUnder } from "./textos";

export interface Panel3DProps extends Omit<PanelProps, "view"> {
  /** Cables que faltan por poner; `left`, los que quedan de la guía contando el propuesto. */
  missing: number;
  left: number;
  message: EditorMessage | null;
  /** Lo que se dice al pie de la imagen que se guarda. */
  caption: string;
  onTerminal: PanelEvents["onTerminal"];
  onWire: PanelEvents["onWire"];
  onFocus: PanelEvents["onFocus"];
  onLever: PanelEvents["onLever"];
  onTest: PanelEvents["onTest"];
  onPush: PanelEvents["onPush"];
  onBackground: PanelEvents["onBackground"];
  /** Pedir el siguiente cable, o poner el que se propone. */
  onNext: () => void;
  onRemoveWire: () => void;
  /** El navegador no puede dibujar en 3D, o ha dejado de poder. */
  onUnavailable: () => void;
}

const VIEWS: ReadonlyArray<{ value: PanelView; label: string }> = [
  { value: "puerta", label: "Con puerta" },
  { value: "tapa", label: "Con tapa" },
  { value: "abierto", label: "Sin tapa" },
];

/** Lado largo de la imagen que se guarda, en píxeles. */
const IMAGE_LONG_SIDE = 2400;

function BarButton({ label, pressed, disabled, onClick, children }: { label: string; pressed?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className="flex size-11 shrink-0 items-center justify-center rounded-[6px] text-foreground transition-colors duration-[120ms] hover:bg-muted disabled:opacity-40 aria-pressed:bg-primary aria-pressed:text-primary-foreground pointer-fine:size-[2.375rem] [&_svg]:size-4"
    >
      {children}
    </button>
  );
}

export default function Panel3D(props: Panel3DProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);
  const [chosenView, setView] = useState<PanelView>("abierto");
  const [camera, setCamera] = useState({ front: false, whole: true });
  const { brand, own } = usePdfBranding();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const noticeTimer = useRef(0);

  const { panel, extras, breakerModules, name, wires, sim, states, now, selected, selectedWire, lit, flash, burst, guide } = props;

  // Para cablear hace falta verlo por dentro: al coger una borna, pedir un cable o resaltar algo, la tapa se quita sola
  const wiring = `${selected ?? ""}|${selectedWire}|${guide ? `${guide.a}-${guide.b}` : ""}|${lit ? [...lit].join() : ""}|${wires.length}`;
  const [seenWiring, setSeenWiring] = useState(wiring);
  let view = chosenView;
  if (seenWiring !== wiring) {
    setSeenWiring(wiring);
    const working = selected !== null || selectedWire >= 0 || guide !== null || lit !== null || wires.length !== Number(seenWiring.slice(seenWiring.lastIndexOf("|") + 1));
    if (working && chosenView !== "abierto") {
      setView("abierto");
      view = "abierto";
    }
  }

  const latest = useRef({ props, view });
  useEffect(() => {
    latest.current = { props, view };
  });

  useEffect(() => {
    const [root, host, chips, actions, tip] = [rootRef.current, hostRef.current, chipsRef.current, actionsRef.current, tipRef.current];
    if (!root || !host || !chips || !actions || !tip) return;
    const engine = getPanelEngine();
    const dom: PanelDom = { root, host, chips, actions, tip, classes: { chip: styles.chip, chipTitle: styles.chipTitle, chipSubtitle: styles.chipSubtitle } };
    const events: PanelEvents = {
      onTerminal: (id) => latest.current.props.onTerminal(id),
      onWire: (index) => latest.current.props.onWire(index),
      onFocus: (focus) => latest.current.props.onFocus(focus),
      onLever: (id) => latest.current.props.onLever(id),
      onTest: (id) => latest.current.props.onTest(id),
      onPush: (id) => latest.current.props.onPush(id),
      onBackground: () => latest.current.props.onBackground(),
      onView: setView,
      onCamera: setCamera,
      onLost: () => latest.current.props.onUnavailable(),
    };
    try {
      engine.mount(dom, { ...latest.current.props, view: latest.current.view }, events);
    } catch (error) {
      console.warn("No se ha podido dibujar el cuadro en 3D:", error);
      latest.current.props.onUnavailable();
      return;
    }
    mounted.current = true;
    return () => {
      mounted.current = false;
      engine.unmount(dom);
    };
  }, []);

  useEffect(() => {
    if (mounted.current) getPanelEngine().update({ panel, extras, breakerModules, name, wires, sim, states, now, selected, selectedWire, lit, flash, burst, guide, view });
  }, [panel, extras, breakerModules, name, wires, sim, states, now, selected, selectedWire, lit, flash, burst, guide, view]);

  // El cable que propone la guía se trae a la vista si se está mirando otra zona
  useEffect(() => {
    if (guide && mounted.current) getPanelEngine().bringIntoView([guide.a, guide.b]);
  }, [guide]);

  const tell = (text: string) => {
    window.clearTimeout(noticeTimer.current);
    setNotice(text);
    noticeTimer.current = window.setTimeout(() => setNotice(""), 3500);
  };
  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const shot = getPanelEngine().shot(IMAGE_LONG_SIDE);
      if (!shot) throw new Error("Sin cuadro");
      // La lámina solo se descarga cuando alguien guarda una imagen
      const [{ composePanelImage }, { saveImage }] = await Promise.all([import("./imagen-cuadro"), import("@/app/planos/visor/guardar-imagen")]);
      const blob = await composePanelImage(
        shot,
        { caption: captionUnder(name, props.caption), legend: wireLegend(wires) },
        {
          title: name,
          date: new Date().toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" }),
          site: { name: siteConfig.name, address: siteConfig.url.replace(/^https?:\/\//, "") },
          brand: { own, name: issuerName(brand), contact: [brand?.phone.trim(), brand?.email.trim()].filter(Boolean).join(" · "), logo: brand?.logo ?? null },
        },
      );
      if (await saveImage(`${["cuadro", fileSlug(name)].filter(Boolean).join("-")}.png`, blob)) tell("Imagen guardada");
    } catch {
      tell("No se ha podido hacer la imagen");
    } finally {
      setBusy(false);
    }
  };

  const engine = () => getPanelEngine();
  const choose = (value: PanelView) => {
    setView(value);
    // De cerca, la tapa y la puerta no se reconocen: se ve el cuadro entero
    if (value !== "abierto") engine().home();
  };
  const help = helpLine({ panel, wires, sim, selected, selectedWire, focused: lit !== null, guide, left: props.left, missing: props.missing, message: props.message, closed: view === "puerta" });
  return (
    <div className="overflow-hidden rounded-[8px] border-[1.5px] border-foreground bg-card max-sm:flex max-sm:flex-col">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border p-1.5">
        <div role="radiogroup" aria-label="Cómo se ve el cuadro" className="flex shrink-0 rounded-control border-[1.5px] border-input bg-card p-[3px]">
          {VIEWS.map((item) => (
            <button
              key={item.value}
              type="button"
              role="radio"
              aria-checked={view === item.value}
              className={cn("inline-flex min-h-[2.375rem] items-center rounded-[6px] px-2.5 text-sm font-medium whitespace-nowrap", view === item.value ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted")}
              onClick={() => choose(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Cámara" className="flex shrink-0 items-center">
          <BarButton label="De frente" pressed={camera.front} onClick={() => engine().setFront(!camera.front)}>
            <SquareSquare aria-hidden />
          </BarButton>
          <BarButton label="Alejar" onClick={() => engine().zoomBy(1 / 1.35)}>
            <Minus aria-hidden />
          </BarButton>
          <BarButton label="Acercar" onClick={() => engine().zoomBy(1.35)}>
            <Plus aria-hidden />
          </BarButton>
          <BarButton label="Ver entero" disabled={camera.whole} onClick={() => engine().home()}>
            <Maximize2 aria-hidden />
          </BarButton>
          <BarButton label="Guardar imagen" onClick={save}>
            {busy ? <LoaderCircle aria-hidden className="animate-spin" /> : <ImageDown aria-hidden />}
          </BarButton>
        </div>
      </div>
      {/* En el móvil, «Ver en la pared» va debajo de todo: encima del cuadro taparía los nombres de los circuitos */}
      <div className="contents sm:relative sm:block">
        <div
          ref={rootRef}
          id="cuadro-3d"
          className={cn(styles.stage, "h-[min(70svh,135vw)] min-h-[22rem] scroll-mt-32 bg-stage sm:h-[clamp(30rem,72dvh,54rem)]")}
          data-ready="false"
          tabIndex={0}
          role="group"
          aria-label="Cuadro en 3D: toca una borna y luego otra para poner un cable. Con las flechas se gira, con más y menos se acerca y se aleja."
        >
          <div ref={hostRef} className="absolute inset-0" />
          <div ref={chipsRef} aria-hidden className={styles.layer} />
          <div ref={actionsRef} className={styles.actions} />
          <div ref={tipRef} aria-hidden className={styles.tip} />
          <p role="status" className={notice ? "absolute top-3 right-3 z-10 rounded-control bg-foreground px-3 py-2 text-sm font-medium text-background shadow-raised" : "sr-only"}>
            {notice}
          </p>
        </div>
        {/* Sin <Link>: con la pieza en la dirección, Next la abriría a media página. Y así el móvil suelta el 3D antes de hacer la foto */}
        <a
          href={wallLink({ kind: "panel", panelId: packPanel({ panel, breakerModules, name }), door: view === "puerta" })}
          className="inline-flex min-h-12 items-center justify-center gap-2 text-sm font-semibold text-foreground transition-colors hover:bg-muted max-sm:order-last max-sm:border-t max-sm:border-border sm:absolute sm:right-3 sm:bottom-3 sm:min-h-11 sm:rounded-control sm:border sm:border-border sm:bg-card sm:px-3.5 sm:shadow-card [&_svg]:size-4"
        >
          <Camera aria-hidden />
          Ver en la pared
        </a>
      </div>
      <HelpBar help={help} onNext={props.onNext} onRemoveWire={props.onRemoveWire} className="border-t border-border" />
    </div>
  );
}
