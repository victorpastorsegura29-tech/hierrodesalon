"use client";

// Ventana «Ver con la cámara»: se elige un mecanismo de referencia, se dice
// cómo colocarse y se abre la cámara con la instalación a tamaño real encima.
// En el iPhone y el iPad se abre el visor de Apple; en Android, la cámara dentro
// de la propia web, y en un ordenador se explica cómo pasarlo al móvil.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { encode } from "uqr";
import { Camera, Download, Printer, RotateCcw, RotateCw, X } from "lucide-react";
import { Sheet } from "@/components/agenda/hoja";
import { Notice } from "@/components/calculadora/notice";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { SelectField } from "@/components/calculadora/select-field";
import { ToggleField } from "@/components/calculadora/toggle-field";
import { Button, buttonVariants } from "@/components/ui/button";
import { saveFile } from "@/app/documentos/descargar";
import { countError } from "@/lib/medida/cliente";
import { formatNumber } from "@/lib/formato";
import { buildUsdz, sheetWidthUnit } from "@/lib/planos/camara/usdz";
import type { BuildingAnalysis } from "@/lib/planos/edificio";
import { EXAMPLE_PLANS } from "@/lib/planos/ejemplos";
import type { BuildingModelKind, ModelSelection } from "../visor-tipos";
import type { ChannelFilterBy } from "../visor/canales";
import { buildingFrame, placerOf, type FloorInstall } from "../visor/datos";
import { requestFloorData } from "../visor/fuente";
import { floorPlanMap } from "../visor/plano-situacion";
import { canUseWebCamera, startCameraSession, type CameraSession, type CameraStage } from "./android";
import { canOpenAppleViewer, isAppleTouch, openAppleViewer } from "./apple";
import { frameOf, halfHeightM, SHEET, sheetSpot, type Mount, type SheetPlace } from "./colocar";
import sheetImage from "./hoja-camara.png";
import { buildCameraModel, shownChannels, type ShownRequest } from "./modelo";
import { SpotMap } from "./plano-sitio";
import { cameraRooms, firstSpot, standBackM, type CameraSpot } from "./referencias";

/** La hoja para imprimir: siempre la misma. */
const SHEET_PDF = "/planos/hoja-camara.pdf";

/** Lo que se está viendo en el modelo 3D. */
export interface CameraView {
  building: BuildingAnalysis;
  floorKeys: readonly string[];
  model: BuildingModelKind;
  hidden: ReadonlySet<string>;
  filterBy: ChannelFilterBy;
  hiddenSymbols: ReadonlySet<string>;
  selection: ModelSelection | null;
}

/** Con qué se abre la cámara en este dispositivo. */
type Device = "checking" | "apple" | "web" | "none";

const meters = (value: number) => `${formatNumber(value, 2)} m`;

const NETWORK_NAMES: Record<string, string> = {
  "tel:utp": "Pares trenzados",
  "tel:coax": "Coaxial",
  "tel:rtv": "Coaxial",
  "tel:fiber": "Fibra óptica",
  "tel:secondary": "Canalización secundaria",
  "tel:principal": "Canalización principal",
  "tel:entry": "Entrada de operadores",
  "link:individual": "Derivaciones individuales",
  "link:shaft": "Derivaciones individuales",
  "link:general": "Línea general",
};

/** Piezas de la planta que se mira. Se vuelven a pedir si cambia el plano, la planta o el modelo. */
function useInstall(building: BuildingAnalysis, floorIndex: number, model: BuildingModelKind) {
  const [state, setState] = useState<{ building: BuildingAnalysis; floorIndex: number; model: BuildingModelKind; install: FloorInstall | null } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const done = (install: FloorInstall | null) => {
      if (!cancelled) setState({ building, floorIndex, model, install });
    };
    requestFloorData(building, { floorIndex, part: model }).then(
      (data) => done("install" in data ? data.install : null),
      () => done(null),
    );
    return () => {
      cancelled = true;
    };
  }, [building, floorIndex, model]);
  const current = state && state.building === building && state.floorIndex === floorIndex && state.model === model ? state : null;
  return { install: current?.install ?? null, loading: !current };
}

function useDevice(): Device {
  const [device, setDevice] = useState<Device>(() => (canOpenAppleViewer() ? "apple" : isAppleTouch() ? "none" : "checking"));
  useEffect(() => {
    if (device !== "checking") return;
    let cancelled = false;
    void canUseWebCamera().then((possible) => {
      if (!cancelled) setDevice(possible ? "web" : "none");
    });
    return () => {
      cancelled = true;
    };
  }, [device]);
  return device;
}

export default function CameraWindow({ view, onClose }: { view: CameraView; onClose: () => void }) {
  const { building, floorKeys, model, hidden, filterBy, hiddenSymbols, selection } = view;
  const device = useDevice();
  const floors = building.floors.filter((floor) => floorKeys.includes(floor.key));
  const [floorKey, setFloorKey] = useState(() => floors.find((floor) => floor.key === selection?.floorKey)?.key ?? floors[0]?.key ?? building.floors[0].key);
  const floorIndex = Math.max(0, building.floors.findIndex((floor) => floor.key === floorKey));
  const floor = building.floors[floorIndex];
  const { install, loading } = useInstall(building, floorIndex, model);
  const rooms = useMemo(() => (install ? cameraRooms(building, install) : []), [building, install]);
  const [spotId, setSpotId] = useState<number | null>(selection?.kind === "point" && (selection.floorKey ?? floorKey) === floorKey ? selection.id : null);
  const spot = firstSpot(rooms, spotId);
  const plan = useMemo(() => {
    const map = floor.analysis.floor;
    return floorPlanMap(map, Uint8Array.from(map.roomIds, (id) => (id > 0 ? 1 : 0)));
  }, [floor]);

  const [mount, setMount] = useState<Mount>("floor");
  const [sheetPlace, setSheetPlace] = useState<SheetPlace>("centre");
  const [whole, setWhole] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  // La imagen de la hoja se pide al abrir la ventana: al pulsar el botón ya está.
  const picture = useRef<Promise<Uint8Array> | null>(null);
  const loadPicture = () => {
    picture.current ??= fetch(sheetImage.src).then(async (response) => {
      if (!response.ok) throw new Error(`Hoja: ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    });
    picture.current.catch(() => (picture.current = null));
    return picture.current;
  };
  useEffect(() => {
    if (device === "apple" || device === "none") void loadPicture().catch(() => undefined);
  }, [device]);

  // En Android se coloca tocando el suelo: sin la hoja.
  const byFloor = mount === "floor" || device === "web";
  const paper = spot ? sheetSpot(spot, sheetPlace, floor.analysis.options.ceilingHeightM) : null;
  /** Estancia de la que se lleva la instalación, o `null` si es toda la planta. */
  const roomIdOf = (chosen: CameraSpot) => (whole || chosen.roomId === 0 ? null : chosen.roomId);
  const makeModel = (chosen: CameraSpot, onFloor: boolean) =>
    buildCameraModel({
      building,
      install: install!,
      roomId: roomIdOf(chosen),
      hidden,
      filterBy,
      hiddenSymbols,
      frame: frameOf(chosen, placerOf(floor, buildingFrame(building)), onFloor || !paper ? null : paper.heightM),
      mount: onFloor ? "floor" : "sheet",
    });

  // ----- Cámara dentro de la web (Android) -----
  const overlay = useRef<HTMLDivElement>(null);
  const session = useRef<CameraSession | null>(null);
  const [stage, setStage] = useState<CameraStage | null>(null);
  useEffect(() => () => session.current?.end(), []);

  const file = async (chosen: CameraSpot) => {
    if (byFloor) return buildUsdz(makeModel(chosen, true));
    // Un archivo que se hace en el ordenador se abrirá en otro sitio: se cuenta con un iPhone al día.
    const unit = isAppleTouch() ? sheetWidthUnit(navigator.userAgent) : "m";
    return buildUsdz(makeModel(chosen, false), { kind: "image", image: { png: await loadPicture(), widthM: SHEET.widthM, unit } });
  };

  const run = async (task: (chosen: CameraSpot) => Promise<void>, failure: string) => {
    if (busy || !spot || !install) return;
    setBusy(true);
    setProblem("");
    try {
      // Un respiro para que se vea que el botón está trabajando.
      await new Promise((resolve) => window.setTimeout(resolve, 30));
      await task(spot);
    } catch (cause) {
      // Que la persona no dé permiso, o que el móvil no pueda, no es un fallo de la web.
      if (!(cause instanceof DOMException)) countError(cause);
      setProblem(failure);
    } finally {
      setBusy(false);
    }
  };

  const open = () =>
    device === "web"
      ? run(async (chosen) => {
          session.current = await startCameraSession({
            meshes: makeModel(chosen, true),
            overlay: overlay.current!,
            onStage: setStage,
            onEnd: () => {
              session.current = null;
              setStage(null);
            },
          });
        }, "No se ha podido abrir la cámara. Mira si le has dado permiso a esta web y si el móvil tiene al día los «Servicios de Google Play para RA».")
      : run(async (chosen) => openAppleViewer(await file(chosen), "instalacion.usdz"), "No se ha podido preparar el modelo. Prueba otra vez.");
  const save = () => run(async (chosen) => saveFile("instalacion-camara.usdz", await file(chosen)), "No se ha podido preparar el archivo. Prueba otra vez.");

  const room = spot ? floor.analysis.rooms.find((item) => item.id === spot.roomId) : undefined;
  const sideWall = spot?.side ? `a ${meters(spot.side.distanceM)} de la pared de la ${spot.side.toward === "left" ? "izquierda" : "derecha"}` : "";

  const steps: ReactNode[] =
    !spot || !paper
      ? []
      : device === "web"
        ? [
            <>Ponte de frente a la pared donde va «{spot.name}», a un par de metros si puedes.</>,
            <>Abre la cámara y muévela despacio, apuntando al suelo, hasta que salga un aro amarillo.</>,
            <>
              Lleva el aro al pie de la pared, justo debajo de su sitio{sideWall && `, ${sideWall}`}, y toca la pantalla. Luego toca otro punto del pie de esa misma pared.
            </>,
          ]
        : byFloor
          ? [
              <>Ponte de frente a la pared donde va «{spot.name}», a un par de metros si puedes.</>,
              <>Abre la cámara y muévela despacio, apuntando al suelo, hasta que salga el modelo.</>,
              <>
                Arrástralo con un dedo hasta que la cruz amarilla quede al pie de la pared, justo debajo de su sitio{sideWall && `, ${sideWall}`}. Gíralo con dos dedos hasta que la línea amarilla siga la pared.
              </>,
            ]
          : [
              <>Imprime la hoja al 100 %, sin «ajustar a la página». Vale la misma para todos tus planos.</>,
              paper.side === "centre" ? (
                <>
                  Pégala a nivel donde va «{spot.name}»: el centro del dibujo, a {meters(paper.heightM)} del suelo{sideWall && ` y ${sideWall}`}.
                </>
              ) : (
                <>
                  Pégala a nivel {paper.side === "above" ? "encima" : "debajo"} de «{spot.name}» y centrada con él: el centro del dibujo, a {meters(paper.heightM)} del suelo.
                </>
              ),
              <>
                Abre la cámara y apunta a la hoja desde un metro. Está bien puesto si{" "}
                {paper.side === "centre" && halfHeightM(spot.symbol) > SHEET.heightM / 2 ? <>«{spot.name}» sale recto y centrado encima de la hoja.</> : "el marco amarillo cae en el borde del dibujo."}
              </>,
            ];

  // Junto al botón que se acaba de pulsar, para que se vea sin buscarlo.
  const alert = problem ? (
    <div role="alert" className="w-full">
      <Notice tone="warn">{problem}</Notice>
    </div>
  ) : null;

  return createPortal(
    <Sheet
      title="Ver con la cámara"
      onClose={onClose}
      footer={
        spot && (device === "apple" || device === "web") ? (
          <>
            {alert}
            <Button variant="accent" block loading={busy} onClick={open}>
              <Camera aria-hidden />
              Abrir la cámara
            </Button>
          </>
        ) : undefined
      }
    >
      <div className="space-y-5">
        <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">Mira por dónde van los tubos y dónde cae cada caja, a tamaño real y encima de la obra.</p>
        {device === "none" ? <OnAnotherDevice building={building} /> : null}
        {floors.length > 1 ? (
          <SelectField
            label="Planta"
            value={floor.key}
            options={floors.map((item) => ({ value: item.key, label: item.name }))}
            onChange={(key) => {
              setFloorKey(key);
              setSpotId(null);
            }}
          />
        ) : null}
        {loading ? (
          <p role="status" className="text-sm text-muted-foreground">
            Preparando la planta…
          </p>
        ) : !install ? (
          <Notice tone="warn">No se ha podido preparar esta planta. Cierra la ventana y vuelve a abrirla.</Notice>
        ) : !spot || !paper ? (
          <Notice title="Falta una referencia">Para colocar el modelo hace falta un mecanismo que vaya en una pared, y en esta planta no hay ninguno.</Notice>
        ) : (
          <>
            <div className="space-y-2.5">
              <SelectField
                label="Dónde te pones"
                value={String(spot.id)}
                groups={rooms.map((item) => ({ label: item.name, options: item.spots.map((option) => ({ value: String(option.id), label: `${option.name} (${item.name})` })) }))}
                onChange={(id) => setSpotId(Number(id))}
                hint="Elige un sitio de la pared que puedas encontrar en la obra."
              />
              <SpotMap plan={plan} room={room} spots={rooms.find((item) => item.id === spot.roomId)?.spots ?? []} chosen={spot} backM={standBackM(floor.analysis.geometry.walls, spot)} onChoose={setSpotId} />
            </div>
            {device === "web" ? null : (
              <SegmentedField
                label="Cómo lo colocas"
                value={mount}
                options={[
                  { value: "floor", label: "En el suelo", detail: "A mano" },
                  { value: "sheet", label: "Con una hoja", detail: "Más exacto" },
                ]}
                onChange={setMount}
              />
            )}
            {byFloor ? null : <ToggleField label="Ese mecanismo ya está puesto" detail="La hoja va pegada a él, no en su sitio" checked={sheetPlace === "beside"} onChange={(checked) => setSheetPlace(checked ? "beside" : "centre")} />}
            <ol className="list-decimal space-y-2 pl-5 text-[0.9375rem] leading-relaxed text-foreground marker:font-semibold">
              {steps.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
            {byFloor ? null : (
              <a href={SHEET_PDF} target="_blank" rel="noopener" className={buttonVariants({ variant: "outline", block: true })}>
                <Printer aria-hidden />
                Abrir la hoja para imprimir (PDF)
              </a>
            )}
            {spot.roomId === 0 ? null : <ToggleField label="Enseñar toda la planta" detail="Si no, solo lo de esta estancia" checked={whole} onChange={setWhole} />}
            <TubeLegend building={building} install={install} roomId={roomIdOf(spot)} hidden={hidden} filterBy={filterBy} />
            {device === "none" ? (
              <>
                {alert}
                <Button variant="outline" block loading={busy} onClick={save}>
                  <Download aria-hidden />
                  Descargar el modelo para iPhone
                </Button>
              </>
            ) : null}
            <Notice tone="warn">Enseña lo que dice tu plano, no lo que hay de verdad dentro de la pared, y puede bailar unos centímetros. No la uses para decidir dónde taladrar.</Notice>
          </>
        )}
      </div>
      <CameraOverlay ref={overlay} stage={stage} name={spot?.name ?? ""} session={session} />
    </Sheet>,
    document.body,
  );
}

/** Los circuitos o las redes que se van a ver, con su color. */
function TubeLegend({ building, install, roomId, hidden, filterBy }: ShownRequest) {
  const items = useMemo(() => {
    const named = shownChannels({ building, install, roomId, hidden, filterBy }).map((index) => {
      const { key, color } = install.channels[index];
      const circuit = key.startsWith("c:") ? building.circuits.find((item) => item.id === key.slice(2)) : undefined;
      return { color, name: circuit ? `${circuit.code} ${circuit.name}` : (NETWORK_NAMES[key] ?? "Otros") };
    });
    return named.filter((item, i) => named.findIndex((other) => other.name === item.name) === i);
  }, [building, install, roomId, hidden, filterBy]);
  if (items.length === 0) return null;
  return (
    <ul aria-label="Colores de los tubos" className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-foreground">
      {items.map((item) => (
        <li key={item.name} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
          {item.name}
        </li>
      ))}
    </ul>
  );
}

/** Sin cámara 3D en este dispositivo: cómo pasarlo al móvil. */
function OnAnotherDevice({ building }: { building: BuildingAnalysis }) {
  const example = EXAMPLE_PLANS.find((item) => building.files.length === 1 && item.fileName === building.files[0].name);
  const address = `${window.location.origin}/planos${example ? `#ejemplo-${example.id}` : ""}`;
  if (isAppleTouch()) return <Notice title="Ábrelo en Safari">Dentro de esta app no se puede abrir la cámara con el modelo. Abre esta misma página en Safari.</Notice>;
  const touchOnly = window.matchMedia("(pointer: coarse)").matches && !window.matchMedia("(any-pointer: fine)").matches;
  if (touchOnly) return <Notice title="Este dispositivo no puede">Hace falta un iPhone o un iPad, o un móvil Android con Chrome y los «Servicios de Google Play para RA». La lista de móviles Android compatibles la lleva Google.</Notice>;
  return (
    <div className="flex items-center gap-4 rounded-control border border-border bg-muted p-4">
      <QrCode text={address} />
      <div className="min-w-0 text-[0.9375rem] leading-relaxed">
        <p className="font-semibold text-foreground">Esto se ve con el móvil</p>
        <p className="mt-0.5 text-muted-foreground">
          {example ? "Lee este código con la cámara del móvil: se abre este mismo ejemplo. Luego pulsa «Ver con la cámara» en el 3D." : "Lee este código con el móvil, abre allí este mismo plano y pulsa «Ver con la cámara» en el 3D."}
        </p>
      </div>
    </div>
  );
}

function QrCode({ text }: { text: string }) {
  const { data, size } = useMemo(() => encode(text, { border: 2 }), [text]);
  const path = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join("");
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Código QR para abrirlo en el móvil" shapeRendering="crispEdges" className="size-28 shrink-0 rounded-thumb bg-white">
      <path d={path} fill="#000" />
    </svg>
  );
}

const STAGE_TEXT: Record<CameraStage, (name: string) => string> = {
  searching: () => "Mueve el móvil despacio, apuntando al suelo.",
  first: (name) => `Lleva el aro al pie de la pared, debajo de «${name}», y toca la pantalla.`,
  second: () => "Ahora, otro punto del pie de esa misma pared. Cuanto más lejos, mejor. Toca la pantalla.",
  closer: () => "Aléjate más del primer punto, siguiendo la pared.",
  placed: () => "Colocado. Si la línea amarilla no sigue la pared, gíralo un poco.",
};

interface CameraOverlayProps {
  ref: React.RefObject<HTMLDivElement | null>;
  stage: CameraStage | null;
  name: string;
  session: React.RefObject<CameraSession | null>;
}

/** Lo que se ve encima de la cámara en Android: qué toca hacer ahora y los botones. */
function CameraOverlay({ ref, stage, name, session }: CameraOverlayProps) {
  // Un toque en un botón no es un toque en el suelo.
  const buttons = useRef<HTMLDivElement>(null);
  const shown = stage !== null;
  useEffect(() => {
    const element = buttons.current;
    if (!shown || !element) return;
    const keep = (event: Event) => event.preventDefault();
    element.addEventListener("beforexrselect", keep);
    return () => element.removeEventListener("beforexrselect", keep);
  }, [shown]);
  return (
    <div ref={ref} data-camara-encima className={shown ? "fixed inset-0 z-[60] flex flex-col justify-between bg-transparent p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]" : "hidden"}>
      {stage ? (
        <>
          <p role="status" className="mx-auto max-w-md rounded-control bg-foreground/90 px-4 py-3 text-center text-base font-medium text-background">
            {STAGE_TEXT[stage](name)}
          </p>
          <div ref={buttons} className="mx-auto flex flex-wrap justify-center gap-2">
            {stage === "placed" ? (
              <>
                <Button variant="outline" aria-label="Girar a la izquierda" onClick={() => session.current?.turn(0.5)}>
                  <RotateCcw aria-hidden />
                </Button>
                <Button variant="outline" aria-label="Girar a la derecha" onClick={() => session.current?.turn(-0.5)}>
                  <RotateCw aria-hidden />
                </Button>
              </>
            ) : null}
            {stage === "placed" || stage === "second" || stage === "closer" ? (
              <Button variant="outline" onClick={() => session.current?.again()}>
                Recolocar
              </Button>
            ) : null}
            <Button onClick={() => session.current?.end()}>
              <X aria-hidden />
              Salir
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}
