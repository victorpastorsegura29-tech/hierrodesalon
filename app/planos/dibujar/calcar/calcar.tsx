"use client";

// Poner debajo un plano que ya existe para calcarlo: se abre la foto o el PDF, se
// endereza la hoja y se le da una medida conocida. Todo pasa en el dispositivo.

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Camera, ChevronLeft, ChevronRight, ImageUp, LoaderCircle, RotateCw, Ruler, Scan } from "lucide-react";
import { Button } from "@/components/ui/button";
import { newId } from "@/lib/agenda/almacen";
import { formatNumber, parseDecimal } from "@/lib/formato";
import { findSheet, OUTSIDE_SHARE, wholePicture } from "@/lib/planos/calco/buscar-hoja";
import { crossed, metresOf, PLAN_SCALES, sizeFromOne, sizeFromScale, sizeFromTwo, sizeProblem, type PixelSize } from "@/lib/planos/calco/escala";
import type { Quad } from "@/lib/planos/calco/imagen";
import { isUsableQuad } from "@/lib/planos/calco/perspectiva";
import type { Vec } from "@/lib/planos/dibujo/geometria";
import type { DrawnUnderlay } from "@/lib/planos/dibujo/modelo";
import { cn } from "@/lib/utils";
import { Choice } from "../piezas";
import { useVisibleArea } from "../ventana";
import { WideWindow } from "../ventana-ancha";
import { flatten, isPdf, OpenImageError, openPdf, openPhoto, release, stretched, turnImage, type OpenImage, type OpenPdf } from "./abrir-imagen";
import { getUnderlay, putUnderlay, UnderlayStoreError } from "./fondos";
import { PhotoStage } from "./visor-foto";

/** La imagen ya recta y guardada, con su escala. */
export type TracedImage = Pick<DrawnUnderlay, "imageId" | "width" | "height" | "metersPerPixel">;

type Segment = readonly [Vec, Vec];

type Stage =
  | { name: "choose" }
  | { name: "corners"; photo: OpenImage; quad: Quad; found: boolean }
  /** `photo` y `quad`: de dónde ha salido la hoja, para volver a las esquinas. */
  | { name: "measure"; sheet: OpenImage; photo: OpenImage | null; quad: Quad | null };

interface TraceWindowProps {
  /** La que ya se está calcando, para cambiarle la medida. */
  current: DrawnUnderlay | null;
  /** Archivo que se trae de otra página. */
  file?: File | null;
  onDone: (image: TracedImage) => void;
  onClose: () => void;
}

const INK = "#0e1110";

export function TraceWindow({ current, file = null, onDone, onClose }: TraceWindowProps) {
  const [stage, setStage] = useState<Stage>({ name: "choose" });
  const [pdf, setPdf] = useState<{ file: OpenPdf; page: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // Lo abierto se suelta al cambiar de imagen y al cerrar.
  const open = useRef<{ images: Set<OpenImage>; pdf: OpenPdf | null; alive: boolean }>({ images: new Set(), pdf: null, alive: true });
  useEffect(() => {
    const kept = open.current;
    kept.alive = true;
    return () => {
      kept.alive = false;
      kept.images.forEach(release);
      kept.images.clear();
      kept.pdf?.close();
    };
  }, []);
  const go = useCallback((next: Stage) => {
    const used = new Set<OpenImage>(next.name === "corners" ? [next.photo] : next.name === "measure" ? [next.sheet, ...(next.photo ? [next.photo] : [])] : []);
    for (const image of open.current.images) if (!used.has(image)) release(image);
    open.current.images = used;
    setStage(next);
  }, []);

  /** Hace algo que tarda, con su aviso, y cuenta lo que haya ido mal. */
  const work = useCallback(async (label: string, task: () => Promise<void>) => {
    setBusy(label);
    setProblem(null);
    // Que se vea el aviso antes de ponerse con las cuentas.
    await new Promise((resolve) => window.setTimeout(resolve, 30));
    try {
      await task();
    } catch (cause) {
      if (open.current.alive) setProblem(cause instanceof OpenImageError || cause instanceof UnderlayStoreError ? cause.message : "Algo ha fallado al preparar la imagen. Prueba otra vez o con otra foto.");
    } finally {
      if (open.current.alive) setBusy(null);
    }
  }, []);

  const take = useCallback(
    (chosen: File) =>
      work("Abriendo…", async () => {
        if (await isPdf(chosen)) {
          const opened = await openPdf(chosen);
          if (!open.current.alive) return opened.close();
          open.current.pdf?.close();
          open.current.pdf = opened;
          const sheet = await opened.page(1);
          setPdf({ file: opened, page: 1 });
          return go({ name: "measure", sheet, photo: null, quad: null });
        }
        const photo = await openPhoto(chosen);
        const { width, height } = photo.picture;
        const quad = findSheet(photo.picture);
        setPdf(null);
        go({ name: "corners", photo, quad: quad ?? inset(width, height), found: quad !== null });
      }),
    [go, work],
  );

  const loadCurrent = useEffectEvent(() => {
    if (file) return void take(file);
    if (!current) return;
    void work("Abriendo…", async () => {
      const stored = await getUnderlay(current.imageId);
      if (!stored) throw new OpenImageError("La imagen que se calcaba no está en este dispositivo. Elígela otra vez.");
      go({ name: "measure", sheet: await openPhoto(new Blob([stored.bytes], { type: "image/jpeg" })), photo: null, quad: null });
    });
  });
  useEffect(() => {
    const timer = window.setTimeout(() => loadCurrent(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const turnPage = (page: number) =>
    work("Abriendo la página…", async () => {
      if (!pdf) return;
      const sheet = await pdf.file.page(page);
      setPdf({ file: pdf.file, page });
      go({ name: "measure", sheet, photo: null, quad: null });
    });

  const finish = (sheet: OpenImage, size: PixelSize) =>
    work("Guardando…", async () => {
      const height = Math.max(1, Math.round((sheet.picture.height * size.y) / size.x));
      const image = await stretched(sheet, height);
      const id = newId("fondo");
      await putUnderlay({ id, bytes: await image.blob.arrayBuffer(), createdAt: Date.now() });
      onDone({ imageId: id, width: image.width, height: image.height, metersPerPixel: size.x });
    });

  return (
    <WideWindow title={stage.name === "corners" ? "Endereza la foto" : stage.name === "measure" ? "Dale la medida" : "Calcar un plano"} onClose={onClose} closeOutside={stage.name === "choose"}>
      <div className="relative flex min-h-0 flex-1 flex-col lg:flex-row">
        {stage.name === "choose" ? <Choose onFile={take} /> : null}
        {stage.name === "corners" ? (
          <Corners
            key={stage.photo.url}
            photo={stage.photo}
            quad={stage.quad}
            found={stage.found}
            onBack={() => go({ name: "choose" })}
            onQuad={(quad) => setStage({ ...stage, quad })}
            onNext={() => work("Enderezando…", async () => go({ name: "measure", sheet: await flatten(stage.photo, stage.quad), photo: stage.photo, quad: stage.quad }))}
          />
        ) : null}
        {stage.name === "measure" ? (
          <Measure
            key={stage.sheet.url}
            sheet={stage.sheet}
            known={current && !stage.photo && !pdf ? current : null}
            pages={pdf ? <Pages page={pdf.page} count={pdf.file.pages} onPage={turnPage} /> : null}
            onBack={stage.photo && stage.quad ? () => go({ name: "corners", photo: stage.photo!, quad: stage.quad!, found: false }) : () => go({ name: "choose" })}
            onStraighten={stage.photo ? null : () => go({ name: "corners", photo: stage.sheet, quad: findSheet(stage.sheet.picture) ?? inset(stage.sheet.picture.width, stage.sheet.picture.height), found: false })}
            onTurn={() => work("Girando…", async () => go({ name: "measure", sheet: await turnImage(stage.sheet), photo: stage.photo, quad: stage.quad }))}
            onDone={(size) => finish(stage.sheet, size)}
          />
        ) : null}
        {busy ? (
          <div role="status" className="absolute inset-0 z-10 flex items-center justify-center bg-background/70">
            <p className="flex items-center gap-2.5 rounded-control border border-border bg-card px-4 py-3 text-sm font-semibold text-foreground">
              <LoaderCircle aria-hidden className="size-5 animate-spin" />
              {busy}
            </p>
          </div>
        ) : null}
        {problem ? (
          <p role="alert" className="absolute inset-x-3 top-3 z-10 mx-auto max-w-md rounded-control bg-warn-soft px-3.5 py-2.5 text-center text-sm leading-snug font-medium text-warn-text ring-1 ring-warn/40">
            {problem}
          </p>
        ) : null}
      </div>
    </WideWindow>
  );
}

/** Las esquinas de partida cuando no se ve la hoja: la foto casi entera. */
const inset = (width: number, height: number): Quad => wholePicture(width, height).map(({ x, y }) => ({ x: width * 0.06 + x * 0.88, y: height * 0.06 + y * 0.88 })) as unknown as Quad;

// ---------------------------------------------------------------------------
// Elegir
// ---------------------------------------------------------------------------

function Choose({ onFile }: { onFile: (file: File) => void }) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    const pasted = event.clipboardData?.files[0];
    if (pasted) onFile(pasted);
  });
  useEffect(() => {
    const listen = (event: ClipboardEvent) => onPaste(event);
    document.addEventListener("paste", listen);
    return () => document.removeEventListener("paste", listen);
  }, []);

  const pick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    // Que se pueda volver a elegir la misma.
    event.target.value = "";
    if (chosen) onFile(chosen);
  };
  return (
    <div
      className="flex flex-1 items-center justify-center overflow-y-auto p-4"
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const dropped = event.dataTransfer.files[0];
        if (dropped) onFile(dropped);
      }}
    >
      <div className={cn("flex w-full max-w-xl flex-col items-start gap-4 rounded-card border-[1.5px] border-dashed p-5 transition-colors sm:p-8", over ? "border-foreground bg-accent/30" : "border-input bg-card")}>
        <h3 className="text-xl leading-tight font-extrabold tracking-[-0.02em] text-foreground">Ponlo debajo y dibuja encima</h3>
        <p className="text-sm leading-relaxed text-muted-foreground">Vale una foto del plano en papel, un escaneo, una captura o un PDF. Se queda en este dispositivo: no se envía a ningún sitio.</p>
        <ul className="flex list-disc flex-col gap-1.5 pl-4.5 text-sm leading-snug text-foreground marker:text-muted-foreground">
          <li>Que se vea el plano entero. Da igual que salga torcido: se endereza.</li>
          <li>Con alguna medida que conozcas, para ponerlo a su tamaño.</li>
        </ul>
        {/* Con el dedo, lo normal es hacer la foto en el momento; en el ordenador, tenerla ya. */}
        <div className="flex w-full flex-wrap gap-2.5 pointer-fine:hidden">
          <Button variant="accent" className="flex-1" onClick={() => camera.current?.click()}>
            <Camera aria-hidden />
            Hacer una foto
          </Button>
          <Button variant="outline" className="flex-1" onClick={() => gallery.current?.click()}>
            <ImageUp aria-hidden />
            Elegir foto o PDF
          </Button>
        </div>
        <Button variant="accent" className="hidden pointer-fine:inline-flex" onClick={() => gallery.current?.click()}>
          <ImageUp aria-hidden />
          Elegir foto o PDF
        </Button>
        <p className="hidden text-sm text-muted-foreground pointer-fine:block">También puedes arrastrarlo aquí o pegarlo con Ctrl+V.</p>
        <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={pick} />
        <input ref={gallery} type="file" accept="image/*,application/pdf,.pdf" className="sr-only" tabIndex={-1} aria-hidden onChange={pick} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Esquinas
// ---------------------------------------------------------------------------

const CORNERS = ["Esquina de arriba a la izquierda", "Esquina de arriba a la derecha", "Esquina de abajo a la derecha", "Esquina de abajo a la izquierda"];

const panelClass = "flex shrink-0 flex-col gap-3 overflow-y-auto overscroll-contain border-t max-lg:max-h-[62%] border-border bg-background px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] lg:w-88 lg:border-t-0 lg:border-l lg:p-5";

function Corners({ photo, quad, found, onQuad, onBack, onNext }: { photo: OpenImage; quad: Quad; found: boolean; onQuad: (quad: Quad) => void; onBack: () => void; onNext: () => void }) {
  const { width, height } = photo.picture;
  const usable = isUsableQuad(quad, width, height);
  return (
    <>
      <PhotoStage
        className="min-h-0 flex-1"
        image={{ url: photo.url, width, height }}
        points={quad.map((at, index) => ({ id: String(index), label: CORNERS[index], at }))}
        // Una esquina de la hoja se puede haber quedado fuera de la foto.
        beyond={OUTSIDE_SHARE}
        onMove={(id, at) => onQuad(quad.map((corner, index) => (String(index) === id ? at : corner)) as unknown as Quad)}
      >
        {(screen, size) => {
          const d = `M${quad.map((corner) => `${screen(corner).x} ${screen(corner).y}`).join("L")}Z`;
          return (
            <>
              <path d={`M0 0H${size.width}V${size.height}H0Z${d}`} fillRule="evenodd" fill="#000" fillOpacity={0.42} />
              <path d={d} fill="none" stroke="#fff" strokeWidth={4.5} strokeLinejoin="round" />
              <path d={d} fill="none" stroke={usable ? INK : "#c62828"} strokeWidth={2} strokeLinejoin="round" />
            </>
          );
        }}
      </PhotoStage>
      <div className={panelClass}>
        <p className="text-sm leading-relaxed text-foreground">
          {found ? "Esta es la hoja que se ve en la foto. Si una esquina no cae en su sitio, arrástrala." : "Lleva las cuatro esquinas a las de la hoja. Si no sale entera, a las del plano: tiene que ser un rectángulo."}
        </p>
        {usable ? null : (
          <p role="status" className="text-sm font-medium text-bad-text">
            Así no forman una hoja: cada esquina, en su sitio.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2.5 lg:mt-auto">
          <BackButton onClick={onBack} />
          <Button variant="outline" onClick={() => onQuad(wholePicture(width, height))} className="max-sm:px-3">
            Toda la foto
          </Button>
          <Button variant="accent" disabled={!usable} onClick={onNext} className="flex-1">
            Enderezar
          </Button>
        </div>
      </div>
    </>
  );
}

const BackButton = ({ onClick }: { onClick: () => void }) => (
  <Button variant="outline" aria-label="Volver" onClick={onClick} className="px-3">
    <ArrowLeft aria-hidden />
  </Button>
);

function Pages({ page, count, onPage }: { page: number; count: number; onPage: (page: number) => void }) {
  if (count < 2) return null;
  const arrow = "inline-flex size-11 items-center justify-center rounded-control text-foreground hover:bg-muted disabled:opacity-35 [&_svg]:size-5";
  return (
    <div role="group" aria-label="Página del PDF" className="flex items-center justify-between rounded-control border border-border bg-card">
      <button type="button" aria-label="Página anterior" disabled={page <= 1} onClick={() => onPage(page - 1)} className={arrow}>
        <ChevronLeft aria-hidden />
      </button>
      <span className="text-sm font-medium text-foreground">
        Página {page} de {count}
      </span>
      <button type="button" aria-label="Página siguiente" disabled={page >= count} onClick={() => onPage(page + 1)} className={arrow}>
        <ChevronRight aria-hidden />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Medida
// ---------------------------------------------------------------------------

const metresText = (value: number): string => formatNumber(value, 2);
const typed = (text: string): number | null => {
  const value = parseDecimal(text);
  return value !== null && value > 0 ? value : null;
};

interface MeasureProps {
  sheet: OpenImage;
  /** La imagen que ya se calcaba, con la medida que tenía. */
  known: DrawnUnderlay | null;
  pages: ReactNode;
  onBack: () => void;
  onStraighten: (() => void) | null;
  onTurn: () => void;
  onDone: (size: PixelSize) => void;
}

function Measure({ sheet, known, pages, onBack, onStraighten, onTurn, onDone }: MeasureProps) {
  const { width, height } = sheet.picture;
  const { pixelsPerPoint } = sheet;
  const [first, setFirst] = useState<Segment>([{ x: width * 0.25, y: height * 0.5 }, { x: width * 0.75, y: height * 0.5 }]);
  const [second, setSecond] = useState<Segment | null>(null);
  const [text, setText] = useState(() => (known ? metresText(known.width * known.metersPerPixel * 0.5) : ""));
  const [secondText, setSecondText] = useState("");
  /** Con la escala del cajetín en vez de con una medida: solo si es un PDF. */
  const [scale, setScale] = useState<number | null>(null);

  // Con el teclado fuera queda poco sitio: solo la imagen, la medida y el botón.
  const { keyboard } = useVisibleArea();

  const metres = typed(text);
  const lengthOf = ([a, b]: Segment, value: number) => ({ a, b, metres: value });
  const one = scale !== null && pixelsPerPoint ? sizeFromScale(scale, pixelsPerPoint) : metres === null ? null : sizeFromOne(lengthOf(first, metres));
  const secondMetres = typed(secondText);
  const using = scale === null && second !== null && secondMetres !== null;
  const both = using && metres !== null ? sizeFromTwo(lengthOf(first, metres), lengthOf(second, secondMetres)) : null;
  const size = using ? both : one;
  const problem = size ? sizeProblem(size, width, height) : using && metres !== null ? (crossed({ a: first[0], b: first[1] }, { a: second[0], b: second[1] }) ? "Las dos medidas no cuadran entre sí: repasa los puntos y los números." : "Pon la segunda en el otro sentido: una a lo ancho y otra a lo alto.") : null;

  const points = useMemo(
    () => [
      { id: "a", label: "Un extremo de la medida", at: first[0] },
      { id: "b", label: "El otro extremo de la medida", at: first[1] },
      ...(second && scale === null ? [{ id: "c", label: "Un extremo de la segunda medida", at: second[0] }, { id: "d", label: "El otro extremo de la segunda medida", at: second[1] }] : []),
    ],
    [first, second, scale],
  );
  const move = (id: string, at: Vec) => {
    if (id === "a") setFirst([at, first[1]]);
    else if (id === "b") setFirst([first[0], at]);
    else if (second) setSecond(id === "c" ? [at, second[1]] : [second[0], at]);
  };
  const shown = ([a, b]: Segment): string => (size ? `${metresText(metresOf({ a, b }, size))} m` : "?");

  return (
    <>
      <PhotoStage className="min-h-0 flex-1" image={{ url: sheet.url, width, height }} points={points} onMove={move}>
        {(screen) => (
          <>
            <Ruling from={screen(first[0])} to={screen(first[1])} label={shown(first)} />
            {second && scale === null ? <Ruling from={screen(second[0])} to={screen(second[1])} label={shown(second)} dashed /> : null}
          </>
        )}
      </PhotoStage>
      <form
        className={panelClass}
        onSubmit={(event) => {
          event.preventDefault();
          if (size && !problem) onDone(size);
        }}
      >
        {keyboard ? null : pages}
        <p className={cn("text-sm leading-relaxed text-foreground", keyboard && "hidden")}>
          {scale === null ? "Lleva los dos extremos de la línea a los de una medida que conozcas y escribe cuánto es. Cuanto más larga, mejor sale." : "Comprueba la escala: pon la línea sobre algo que sepas lo que mide."}
        </p>
        {scale === null ? <LengthField label="¿Cuánto mide de verdad?" value={text} onChange={setText} /> : null}
        {pixelsPerPoint && !keyboard ? (
          <Choice
            label="Escala del plano"
            value={scale === null ? "medida" : String(scale)}
            options={[{ value: "medida", label: "Con la medida de arriba" }, ...PLAN_SCALES.map((value) => ({ value: String(value), label: `1:${value}, la del cajetín` }))]}
            onChange={(value) => setScale(value === "medida" ? null : Number(value))}
          />
        ) : null}
        {second && scale === null ? <LengthField label="¿Y la segunda?" value={secondText} onChange={setSecondText} hint="Si no coincide con la que sale en el plano, escribe la buena." /> : null}
        {problem ? (
          <p role="alert" className="text-sm leading-snug font-medium text-bad-text">
            {problem}
          </p>
        ) : size ? (
          <p role="status" className="text-sm leading-snug text-muted-foreground">
            Así, todo lo que se ve mide{" "}
            <span className="font-mono text-foreground">
              {formatNumber(width * size.x, 1)} × {formatNumber(height * size.y, 1)} m
            </span>
            .
          </p>
        ) : null}
        <div className={cn("flex flex-wrap gap-x-1", keyboard && "hidden")}>
          {second === null && scale === null && one ? (
            <SmallButton
              icon={<Ruler aria-hidden />}
              onClick={() => {
                const wide = Math.abs(first[1].x - first[0].x) >= Math.abs(first[1].y - first[0].y);
                const added: Segment = wide ? [{ x: width * 0.5, y: height * 0.25 }, { x: width * 0.5, y: height * 0.75 }] : [{ x: width * 0.25, y: height * 0.5 }, { x: width * 0.75, y: height * 0.5 }];
                setSecond(added);
                setSecondText("");
              }}
            >
              Otra medida {Math.abs(first[1].x - first[0].x) >= Math.abs(first[1].y - first[0].y) ? "a lo alto" : "a lo ancho"}
            </SmallButton>
          ) : second && scale === null ? (
            <SmallButton icon={<Ruler aria-hidden />} onClick={() => setSecond(null)}>
              Quitar la segunda
            </SmallButton>
          ) : null}
          <SmallButton icon={<RotateCw aria-hidden />} onClick={onTurn}>
            Girar
          </SmallButton>
          {onStraighten ? (
            <SmallButton icon={<Scan aria-hidden />} onClick={onStraighten}>
              Está torcido
            </SmallButton>
          ) : null}
        </div>
        <div className="flex items-center gap-2.5 lg:mt-auto">
          <BackButton onClick={onBack} />
          <Button type="submit" variant="accent" disabled={!size || problem !== null} className="flex-1">
            {known ? "Poner esta medida" : "Empezar a calcar"}
          </Button>
        </div>
      </form>
    </>
  );
}

function SmallButton({ icon, onClick, children }: { icon: ReactNode; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="-ml-2 inline-flex min-h-11 items-center gap-2 rounded-control px-2 text-sm font-medium text-muted-foreground not-first:ml-0 hover:bg-muted hover:text-foreground [&_svg]:size-4.5">
      {icon}
      {children}
    </button>
  );
}

function LengthField({ label, hint, value, onChange }: { label: string; hint?: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-foreground">{label}</span>
      <span className="relative block">
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="done"
          value={value}
          placeholder="Por ejemplo, 4,25"
          onChange={(event) => onChange(event.target.value.replace(/[^\d.,\s]/g, ""))}
          onFocus={(event) => event.target.select()}
          className="h-12 w-full rounded-control border-[1.5px] border-input bg-card pr-9 pl-3 font-mono text-base font-medium text-foreground transition-[border-color,box-shadow] duration-150 placeholder:font-sans placeholder:font-normal placeholder:text-muted-foreground focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none"
        />
        <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3 flex items-center font-mono text-sm text-muted-foreground">
          m
        </span>
      </span>
      {hint ? <span className="mt-1 block text-xs leading-snug text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

/** Una medida sobre la imagen, como una cota: la línea, sus topes y lo que mide. */
function Ruling({ from, to, label, dashed = false }: { from: Vec; to: Vec; label: string; dashed?: boolean }) {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const u = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  const ends = [from, to].map((p) => `M${p.x - u.y * 11} ${p.y + u.x * 11}L${p.x + u.y * 11} ${p.y - u.x * 11}`).join("");
  // La línea no tapa los extremos, que es donde hay que mirar.
  const gap = Math.min(12, length / 3);
  const line = `M${from.x + u.x * gap} ${from.y + u.y * gap}L${to.x - u.x * gap} ${to.y - u.y * gap}`;
  // El número de la segunda, más cerca de un extremo: si las dos se cruzan, no se tapan.
  const share = dashed ? 0.28 : 0.5;
  const wide = 18 + label.length * 8.2;
  // Si no cabe entre los dos extremos, al lado: hacia arriba o hacia la derecha.
  const flat = Math.abs(u.x) >= Math.abs(u.y);
  const beside = length * Math.min(share, 1 - share) * 2 < (flat ? wide : 26) + 56 ? 38 : 0;
  const middle = { x: from.x + (to.x - from.x) * share + (flat ? 0 : beside && beside + wide / 2 - 18), y: from.y + (to.y - from.y) * share - (flat ? beside : 0) };
  return (
    <g>
      <path d={line + ends} stroke="#fff" strokeWidth={5} strokeLinecap="round" fill="none" />
      <path d={line} stroke={INK} strokeWidth={2} strokeDasharray={dashed ? "7 5" : undefined} fill="none" />
      <path d={ends} stroke={INK} strokeWidth={2} strokeLinecap="round" fill="none" />
      <rect x={middle.x - wide / 2} y={middle.y - 13} width={wide} height={26} rx={5} fill={INK} stroke="#fff" strokeWidth={1.5} />
      <text x={middle.x} y={middle.y} dy="0.35em" textAnchor="middle" fill="#fff" fontSize={13.5} fontWeight={600} className="font-mono">
        {label}
      </text>
    </g>
  );
}
