"use client";

// Ventana para poner las piezas sobre la foto de la pared: se arrastran, se
// ajusta el tamaño con una medida conocida y se guarda la imagen.

import { useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Camera, DoorClosed, Download, LoaderCircle, Pencil, Plus, Ruler, Scaling, Share, Sun, Trash2 } from "lucide-react";
import { Ruling } from "@/app/planos/dibujar/calcar/cota";
import { PhotoStage } from "@/app/planos/dibujar/calcar/visor-foto";
import { useVisibleArea } from "@/app/planos/dibujar/ventana";
import { WideWindow } from "@/app/planos/dibujar/ventana-ancha";
import { saveImage } from "@/app/planos/visor/guardar-imagen";
import { Button } from "@/components/ui/button";
import { formatNumber, parseDecimal } from "@/lib/formato";
import { countError } from "@/lib/medida/cliente";
import { pieceTitle, type PieceChoice, type PieceKind } from "@/lib/pared/catalogo";
import { freeSpot } from "@/lib/pared/hueco";
import { fitMeasure, MAX_TURN, rectOnWall, type Spot, type WallPose } from "@/lib/pared/plano";
import { cn } from "@/lib/utils";
import { panelModel } from "../cuadros";
import { PieceChooser } from "../elegir";
import { boxOf, pieceMeshes } from "../piezas";
import { PhotoInput } from "../usar-foto";
import { OpenImageError, openWallPhoto, type WallPhoto } from "./abrir";
import type { PhotoWindow, PieceLayer } from "./capa";
import { litPieces, WallStage, type StagePiece } from "./escena-foto";

interface Placed extends StagePiece {
  choice: PieceChoice;
}

/** Por dónde suele ir cada pieza, en tantos por uno de la foto. */
const USUAL: Record<PieceKind, Spot> = {
  mechanisms: { x: 0.5, y: 0.56 },
  panel: { x: 0.5, y: 0.48 },
  air: { x: 0.5, y: 0.32 },
  radiator: { x: 0.5, y: 0.68 },
  thermostat: { x: 0.5, y: 0.5 },
  charger: { x: 0.5, y: 0.5 },
};
/** Lo lejos que se suele estar de la pared al hacer la foto, y entre qué distancias se puede elegir, en metros. */
const USUAL_DEPTH_M = 2;
const DEPTH_M = { min: 0.5, max: 8 };
/** Una medida con la que la pared quedara más cerca o más lejos es que está mal. */
const CREDIBLE_M = { min: 0.15, max: 25 };
const LIGHT = { min: 0.5, max: 1.7 };
/** Margen alrededor de una pieza al guardar la foto, para su sombra, en metros. */
const SHADOW_M = 0.1;
const DEGREE = Math.PI / 180;

const TABS = [
  { id: "piece", label: "Pieza", Icon: Pencil },
  { id: "size", label: "Tamaño", Icon: Scaling },
  { id: "wall", label: "Pared", Icon: DoorClosed },
  { id: "light", label: "Luz", Icon: Sun },
] as const;
type Tab = (typeof TABS)[number]["id"];

type Mode = { name: "place" } | { name: "measure" } | { name: "choose"; id: string | null; choice: PieceChoice };

interface PlaceWindowProps {
  photo: WallPhoto;
  /** Lo que se había elegido en la página. */
  first: PieceChoice;
  onPhoto: (photo: WallPhoto) => void;
  onClose: () => void;
}

const startPose = ({ room }: WallPhoto): WallPose => ({ up: room.up, turn: room.turns[0], depthM: USUAL_DEPTH_M });

/** Un sitio despejado de la foto para esa pieza, sin tapar las que ya están. */
function spotFor({ gray, lens }: WallPhoto, pose: WallPose, { choice, box }: Pick<Placed, "choice" | "box">, others: readonly Placed[]): Spot {
  const taken = others.flatMap((other) => {
    const corners = rectOnWall(lens, pose, other.spot, other.box);
    return corners ? [corners] : [];
  });
  return freeSpot(gray, lens, pose, box, USUAL[choice.kind], taken);
}

export function PlaceWindow({ photo, first, onPhoto, onClose }: PlaceWindowProps) {
  const [pose, setPose] = useState(() => startPose(photo));
  const [pieces, setPieces] = useState<readonly Placed[]>([]);
  const [chosen, setChosen] = useState("");
  const [brightness, setBrightness] = useState(1);
  /** Lo que se ha medido en la foto, si se ha medido algo. */
  const [measured, setMeasured] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>({ name: "place" });
  const [tab, setTab] = useState<Tab>("piece");
  const [grid, setGrid] = useState(false);
  /** Ya la ha movido, y ya ha mirado lo del tamaño: no hace falta decírselo más. */
  const [known, setKnown] = useState({ move: false, size: false });
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const layer = useRef<PieceLayer | null>(null);
  const alive = useRef(true);
  const count = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const work = useCallback(async (label: string, failure: string, task: () => Promise<void>) => {
    setBusy(label);
    setProblem(null);
    // Que se vea el aviso antes de ponerse con las cuentas.
    await new Promise((resolve) => window.setTimeout(resolve, 30));
    try {
      await task();
    } catch (cause) {
      // Un archivo que no es una foto no es un fallo de la web, y ya trae su explicación.
      const known = cause instanceof OpenImageError;
      if (!known) countError(cause);
      if (alive.current) setProblem(known ? cause.message : failure);
    } finally {
      if (alive.current) setBusy(null);
    }
  }, []);

  /** Pone una pieza nueva o cambia una de las puestas por otra, en el mismo sitio. */
  const put = (id: string | null, choice: PieceChoice) =>
    work("Preparando la pieza…", "No se ha podido preparar la pieza. Prueba otra vez.", async () => {
      const meshes = await pieceMeshes(choice, () => panelModel(choice.panelId));
      if (!alive.current) return;
      const drawn = { choice, meshes, box: boxOf(meshes), name: pieceTitle(choice) };
      if (id) return setPieces((list) => list.map((piece) => (piece.id === id ? { ...piece, ...drawn } : piece)));
      count.current += 1;
      const added = `pieza-${count.current}`;
      setPieces((list) => [...list, { ...drawn, id: added, spot: spotFor(photo, pose, drawn, list) }]);
      setChosen(added);
    });
  const start = useEffectEvent(() => void put(null, first));
  useEffect(() => {
    const timer = window.setTimeout(() => start(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const camera = useRef<HTMLInputElement>(null);
  const another = (file: File) =>
    work("Mirando la foto…", "No se ha podido abrir esa foto. Prueba con otra.", async () => {
      const next = await openWallPhoto(file);
      if (!alive.current) return;
      const at = startPose(next);
      setPose(at);
      setMeasured(null);
      setPieces((list) => list.reduce<Placed[]>((done, piece) => [...done, { ...piece, spot: spotFor(next, at, piece, done) }], []));
      onPhoto(next);
    });

  const save = () =>
    work("Preparando la imagen…", "No se ha podido guardar la imagen. Prueba otra vez.", async () => {
      const blob = await picture(photo, pose, pieces, brightness, layer.current);
      await saveImage("en-la-pared.jpg", blob);
    });

  const selected = pieces.find(({ id }) => id === chosen);
  const { turns } = photo.room;
  const otherWall = turns.length > 1 ? turns.reduce((far, turn) => (Math.abs(turn - pose.turn) > Math.abs(far - pose.turn) ? turn : far)) : null;

  if (mode.name === "measure")
    return (
      <WideWindow title="Mide algo de esa pared" onClose={() => setMode({ name: "place" })} closeOutside={false}>
        <MeasureStep
          photo={photo}
          pose={pose}
          onBack={() => setMode({ name: "place" })}
          onDone={(next, text) => {
            setPose(next);
            setMeasured(text);
            setMode({ name: "place" });
          }}
        />
      </WideWindow>
    );
  if (mode.name === "choose")
    return (
      <WideWindow title={mode.id ? "Cambia la pieza" : "Añade otra pieza"} onClose={() => setMode({ name: "place" })} closeOutside={false}>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 lg:mx-auto lg:w-full lg:max-w-2xl">
          <PieceChooser choice={mode.choice} onChange={(choice) => setMode({ ...mode, choice })} />
        </div>
        <div className="flex gap-2.5 border-t border-border px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] lg:justify-center">
          <Button variant="outline" aria-label="Volver" onClick={() => setMode({ name: "place" })} className="px-3">
            <ArrowLeft aria-hidden />
          </Button>
          <Button
            variant="accent"
            className="flex-1 lg:max-w-sm"
            onClick={() => {
              setMode({ name: "place" });
              void put(mode.id, mode.choice);
            }}
          >
            {mode.id ? "Cambiarla" : "Ponerla en la foto"}
          </Button>
        </div>
      </WideWindow>
    );

  const sections: Record<Tab, ReactNode> = {
    piece: (
      <>
        {selected ? (
          <p className="truncate text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">{selected.name}</span>, {sizeText(selected.box)}
          </p>
        ) : null}
        <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:px-0">
        {pieces.length > 1
          ? pieces.map((piece) => (
              <SmallButton key={piece.id} pressed={piece.id === chosen} onClick={() => setChosen(piece.id)}>
                {piece.name}
              </SmallButton>
            ))
          : null}
        <SmallButton onClick={() => setMode({ name: "choose", id: null, choice: selected?.choice ?? first })}>
          <Plus aria-hidden />
          Añadir otra
        </SmallButton>
        {selected ? (
          <SmallButton onClick={() => setMode({ name: "choose", id: selected.id, choice: selected.choice })}>
            <Pencil aria-hidden />
            Cambiar
          </SmallButton>
        ) : null}
        {selected && pieces.length > 1 ? (
          <SmallButton
            label={`Quitar ${selected.name}`}
            onClick={() => {
              const left = pieces.filter(({ id }) => id !== selected.id);
              setPieces(left);
              setChosen(left[left.length - 1].id);
            }}
          >
            <Trash2 aria-hidden />
            Quitar
          </SmallButton>
        ) : null}
        </div>
      </>
    ),
    size: (
      <>
        <Slider
          label="Distancia a la pared"
          text={metresText(pose.depthM)}
          value={Math.log(pose.depthM)}
          min={Math.log(DEPTH_M.min)}
          max={Math.log(DEPTH_M.max)}
          step={0.01}
          onChange={(value) => {
            setPose({ ...pose, depthM: Math.exp(value) });
            setMeasured(null);
          }}
        />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <SmallButton onClick={() => setMode({ name: "measure" })}>
            <Ruler aria-hidden />
            {measured ? "Volver a medir" : "Medir algo"}
          </SmallButton>
          <p className="min-w-0 flex-1 basis-44 text-sm leading-snug text-muted-foreground">{measured ? `A su tamaño, con tu medida de ${measured}.` : "A ojo, desde donde hiciste la foto. Para clavarlo, mide algo."}</p>
        </div>
      </>
    ),
    wall: (
      <>
        <Slider
          label="Giro de la pared"
          text={`${formatNumber(pose.turn / DEGREE, 0)}°`}
          value={pose.turn / DEGREE}
          min={-MAX_TURN / DEGREE}
          max={MAX_TURN / DEGREE}
          step={0.5}
          onChange={(value) => setPose({ ...pose, turn: value * DEGREE })}
          onHold={setGrid}
        />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {otherWall === null ? null : <SmallButton onClick={() => setPose({ ...pose, turn: otherWall })}>Va en la otra pared</SmallButton>}
          <p className="min-w-0 flex-1 basis-44 text-sm leading-snug text-muted-foreground">Si la pieza sale torcida, gírala hasta que la cuadrícula siga las líneas de la habitación.</p>
        </div>
      </>
    ),
    light: (
      <>
        <Slider label="Luz de la pieza" text={`${formatNumber(brightness * 100, 0)} %`} value={Math.log(brightness)} min={Math.log(LIGHT.min)} max={Math.log(LIGHT.max)} step={0.01} onChange={(value) => setBrightness(Math.exp(value))} />
        <p className="text-sm leading-snug text-muted-foreground">Sale con la luz que hay en ese sitio de la foto. Si no te convence, dale más o menos.</p>
      </>
    ),
  };

  return (
    <WideWindow title="Colócala en la pared" onClose={onClose} closeOutside={false}>
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row sideways:flex-row">
        <div className="relative min-h-0 flex-1">
          <WallStage
            // Con otra foto se empieza de cero: otro encuadre y otra cámara.
            key={photo.image.url}
            className="absolute inset-0"
            photo={photo}
            pose={pose}
            pieces={pieces}
            chosen={chosen}
            brightness={brightness}
            grid={grid}
            onChoose={setChosen}
            onMove={(id, spot) => {
              if (!known.move) setKnown({ ...known, move: true });
              setPieces((list) => list.map((piece) => (piece.id === id ? { ...piece, spot } : piece)));
            }}
            onLayer={(next) => (layer.current = next)}
            onFail={() => setFailed(true)}
          />
          <button type="button" aria-label="Cambiar la foto" onClick={() => camera.current?.click()} className="absolute top-3 right-3 inline-flex size-11 items-center justify-center rounded-control bg-[#0e1110]/75 text-[#f4f5f0] hover:bg-[#0e1110] [&_svg]:size-5">
            <Camera aria-hidden />
          </button>
          <PhotoInput ref={camera} onPick={(file) => void another(file)} />
          <div className="pointer-events-none absolute inset-x-3 bottom-3 flex justify-center">
            {problem || failed ? (
              <p role="alert" className="max-w-md rounded-control bg-warn-soft px-3.5 py-2.5 text-center text-sm leading-snug font-medium text-warn-text">
                {problem ?? "Este navegador no puede dibujar en 3D. Prueba con otro o con otro dispositivo."}
              </p>
            ) : busy ? (
              <Bubble>
                <LoaderCircle aria-hidden className="size-4.5 animate-spin" />
                {busy}
              </Bubble>
            ) : pieces.length > 0 && !known.move ? (
              <Bubble>
                <span className="pointer-fine:hidden">Arrástrala con un dedo. Con dos, acercas la foto.</span>
                <span className="hidden pointer-fine:inline">Arrástrala con el ratón. Con la rueda, acercas la foto.</span>
              </Bubble>
            ) : pieces.length > 0 && !known.size ? (
              <Bubble className="lg:hidden">¿Se ve grande o pequeña? Cámbialo en «Tamaño».</Bubble>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 flex-col border-t border-border bg-background lg:w-88 lg:overflow-y-auto lg:border-t-0 lg:border-l sideways:w-76 sideways:border-t-0 sideways:border-l">
          {TABS.map(({ id, label }) => (
            <section key={id} aria-label={label} className={cn("flex min-h-28 flex-col justify-center gap-1.5 px-4 py-2 lg:min-h-0 lg:border-b lg:border-border lg:px-5 lg:py-4 sideways:flex-1 sideways:justify-start sideways:overflow-y-auto sideways:py-4", tab !== id && "max-lg:hidden")}>
              <h3 className="hidden text-sm font-bold text-foreground lg:block">{label}</h3>
              {sections[id]}
            </section>
          ))}
          <div className="flex items-center gap-1 border-t border-border px-2 pt-2 pb-[max(0.625rem,env(safe-area-inset-bottom))] lg:mt-auto lg:border-t-0 lg:p-5 sideways:flex-wrap sideways:gap-2">
            <div role="group" aria-label="Qué quieres cambiar" className="flex min-w-0 flex-1 lg:hidden sideways:basis-full">
              {TABS.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={tab === id}
                  onClick={() => {
                    setTab(id);
                    if (id === "size") setKnown({ ...known, size: true });
                  }}
                  className={cn("flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-control text-xs font-medium [&_svg]:size-5", tab === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}
                >
                  <Icon aria-hidden />
                  {label}
                </button>
              ))}
            </div>
            <Button variant="accent" disabled={pieces.length === 0 || busy !== null} onClick={save} className="ml-1 max-lg:px-3.5 lg:ml-0 lg:w-full sideways:ml-0 sideways:w-full">
              <Share aria-hidden className="pointer-fine:hidden" />
              <Download aria-hidden className="hidden pointer-fine:block" />
              Guardar
            </Button>
          </div>
        </div>
      </div>
    </WideWindow>
  );
}

/** La foto con las piezas, en JPEG y al tamaño con el que se trabaja. */
async function picture({ image, lens, ...rest }: WallPhoto, pose: WallPose, pieces: readonly StagePiece[], brightness: number, layer: PieceLayer | null): Promise<Blob> {
  const { width, height, data } = image.picture;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context || !layer) throw new Error("Sin lienzo para la foto");
  context.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
  const spots = pieces.flatMap(({ spot, box }) => {
    const wide = SHADOW_M + box.depth;
    return rectOnWall(lens, pose, spot, { left: box.left - wide, right: box.right + wide, bottom: box.bottom - wide, top: box.top + wide }) ?? [{ x: 0, y: 0 }, { x: width, y: height }];
  });
  const [xs, ys] = [spots.map(({ x }) => Math.min(width, Math.max(0, x))), spots.map(({ y }) => Math.min(height, Math.max(0, y)))];
  const [x, y] = [Math.floor(Math.min(...xs)), Math.floor(Math.min(...ys))];
  const area: PhotoWindow = { x, y, width: Math.ceil(Math.max(...xs)) - x, height: Math.ceil(Math.max(...ys)) - y };
  if (area.width > 0 && area.height > 0) {
    context.imageSmoothingQuality = "high";
    context.drawImage(layer.piece({ pose, pieces: litPieces({ image, lens, ...rest }, pose, pieces, brightness), window: area }), area.x, area.y, area.width, area.height);
    layer.restore();
  }
  try {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
    if (!blob) throw new Error("Sin imagen");
    return blob;
  } finally {
    // Safari no suelta la memoria del lienzo hasta que se vacía.
    canvas.width = 0;
    canvas.height = 0;
  }
}

const metresText = (metres: number): string => `${formatNumber(metres, metres < 1 ? 2 : 1)} m`;
const cm = (metres: number): string => formatNumber(metres * 100, metres < 0.3 ? 1 : 0);
const sizeText = (box: StagePiece["box"]): string => `${cm(box.right - box.left)} × ${cm(box.top - box.bottom)} cm`;

/** Aviso encima de la foto. */
function Bubble({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <p role="status" className={cn("flex items-center gap-2 rounded-control bg-[#0e1110]/80 px-3.5 py-2.5 text-center text-sm leading-snug font-medium text-[#f4f5f0]", className)}>
      {children}
    </p>
  );
}

function SmallButton({ pressed, label, onClick, children }: { pressed?: boolean; label?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      onClick={onClick}
      className={cn("inline-flex min-h-11 max-w-56 shrink-0 items-center gap-1.5 rounded-control border-[1.5px] px-3 text-sm font-semibold whitespace-nowrap transition-colors [&_svg]:size-4 [&_svg]:shrink-0", pressed ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card text-foreground hover:bg-muted")}
    >
      {typeof children === "string" ? <span className="truncate">{children}</span> : children}
    </button>
  );
}

interface SliderProps {
  label: string;
  text: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  /** Se está moviendo o se ha soltado. */
  onHold?: (held: boolean) => void;
}

function Slider({ label, text, value, min, max, step, onChange, onHold }: SliderProps) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm font-medium text-foreground">
      <span className="w-20 shrink-0 leading-tight">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.min(max, Math.max(min, value))}
        aria-valuetext={text}
        onChange={(event) => onChange(Number(event.target.value))}
        onPointerDown={() => onHold?.(true)}
        onPointerUp={() => onHold?.(false)}
        onPointerCancel={() => onHold?.(false)}
        onKeyDown={() => onHold?.(true)}
        onBlur={() => onHold?.(false)}
        className="h-11 min-w-0 flex-1 accent-foreground"
      />
      <span className="w-13 shrink-0 text-right font-mono text-sm whitespace-nowrap tabular-nums">{text}</span>
    </label>
  );
}

// ---------------------------------------------------------------------------
// Medir algo que se sabe cuánto mide
// ---------------------------------------------------------------------------

/** Cosas que hay en casi todas las paredes, con lo que suelen medir. En centímetros. */
const KNOWN = [
  { name: "Enchufe", cm: 8 },
  { name: "Puerta, de alto", cm: 203 },
  { name: "Del suelo al techo", cm: 250 },
  { name: "Folio, de alto", cm: 29.7 },
] as const;

function MeasureStep({ photo, pose, onBack, onDone }: { photo: WallPhoto; pose: WallPose; onBack: () => void; onDone: (pose: WallPose, text: string) => void }) {
  const { image, lens } = photo;
  const [ends, setEnds] = useState<readonly [Spot, Spot]>([
    { x: lens.width * 0.35, y: lens.height * 0.5 },
    { x: lens.width * 0.65, y: lens.height * 0.5 },
  ]);
  const [text, setText] = useState("");
  const { keyboard } = useVisibleArea();
  const cm = parseDecimal(text);
  const next = cm !== null && cm > 0 ? fitMeasure(lens, pose, ends[0], ends[1], cm / 100) : null;
  const credible = next !== null && next.depthM >= CREDIBLE_M.min && next.depthM <= CREDIBLE_M.max;
  const label = cm !== null && cm > 0 ? `${formatNumber(cm, Number.isInteger(cm) ? 0 : 1)} cm` : "?";
  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row sideways:flex-row">
      <PhotoStage
        className="min-h-0 flex-1"
        fill
        image={{ url: image.url, width: lens.width, height: lens.height }}
        points={[
          { id: "a", label: "Un extremo de la medida", at: ends[0] },
          { id: "b", label: "El otro extremo de la medida", at: ends[1] },
        ]}
        onMove={(id, at) => setEnds(id === "a" ? [at, ends[1]] : [ends[0], at])}
      >
        {(screen) => <Ruling from={screen(ends[0])} to={screen(ends[1])} label={label} />}
      </PhotoStage>
      <form
        className="flex shrink-0 flex-col gap-2.5 border-t border-border bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:w-88 lg:gap-4 lg:border-t-0 lg:border-l lg:p-5 sideways:w-76 sideways:overflow-y-auto sideways:border-t-0 sideways:border-l"
        onSubmit={(event) => {
          event.preventDefault();
          if (next && credible) onDone(next, label);
        }}
      >
        {next && !credible ? (
          <p role="alert" className="text-sm leading-snug font-medium text-bad-text">
            Con esa medida, la pared estaría a {metresText(next.depthM)}. Repasa los dos puntos y el número.
          </p>
        ) : (
          <p className={cn("text-sm leading-snug text-foreground", keyboard && "hidden")}>Lleva los dos extremos a algo de esa pared que sepas cuánto mide, y di cuánto.</p>
        )}
        <div className={cn("-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:px-0", keyboard && "hidden")}>
          {KNOWN.map(({ name, cm: size }) => (
            <SmallButton key={name} pressed={cm === size} onClick={() => setText(formatNumber(size, Number.isInteger(size) ? 0 : 1))}>
              {`${name}: ${formatNumber(size, Number.isInteger(size) ? 0 : 1)}`}
            </SmallButton>
          ))}
        </div>
        <div className="flex items-center gap-2.5 lg:mt-auto lg:flex-wrap sideways:mt-auto sideways:flex-wrap">
          <Button variant="outline" aria-label="Volver" onClick={onBack} className="px-3">
            <ArrowLeft aria-hidden />
          </Button>
          <label className="relative block min-w-0 flex-1">
            <span className="sr-only">Cuánto mide, en centímetros</span>
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              enterKeyHint="done"
              value={text}
              placeholder="¿Cuánto mide?"
              onChange={(event) => setText(event.target.value.replace(/[^\d.,\s]/g, ""))}
              onFocus={(event) => event.target.select()}
              className="h-12 w-full rounded-control border-[1.5px] border-input bg-card pr-11 pl-3 font-mono text-base font-medium text-foreground transition-[border-color,box-shadow] duration-150 placeholder:font-sans placeholder:font-normal placeholder:text-muted-foreground focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none"
            />
            <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3 flex items-center font-mono text-sm text-muted-foreground">
              cm
            </span>
          </label>
          <Button type="submit" variant="accent" disabled={!credible} className="max-lg:px-4 lg:w-full sideways:w-full">
            Usarla
          </Button>
        </div>
      </form>
    </div>
  );
}
