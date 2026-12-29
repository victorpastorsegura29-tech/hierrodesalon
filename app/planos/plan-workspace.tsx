"use client";

// Medición sobre plano: se suben uno o varios DXF (o PDF), se leen en el propio
// navegador (los archivos no salen del dispositivo) y se enseñan el modelo 3D,
// los circuitos y la lista de cable y tubo. Un plano de una vivienda se ve como
// siempre; uno de un edificio (varias plantas, locales, oficinas...) se ve por
// plantas, con la parte eléctrica y la de telecomunicaciones por separado.
// Todo el cálculo está en /lib/planos.

import { Versiones } from "@/components/nube/versiones";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Download, FilePlus2, FileUp, PencilRuler, ScanSearch, X } from "lucide-react";
import { DataTable } from "@/components/calculadora/data-table";
import { Notice } from "@/components/calculadora/notice";
import { NumberField } from "@/components/calculadora/number-field";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { SelectField } from "@/components/calculadora/select-field";
import { StatusLight } from "@/components/calculadora/status-light";
import { ToggleField } from "@/components/calculadora/toggle-field";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { LimitNotice, UpgradeCard, useEntitlement } from "@/components/cuentas/limites";
import { DISCLAIMER } from "@/config/sitio";
import { firstPlanUnused, limitsActive, loadEntitlement, requestPlan, sha256Hex, type LimitResult } from "@/lib/cuentas/limites";
import { formatNumber, parseDecimal } from "@/lib/formato";
import { countError } from "@/lib/medida/cliente";
import type { LayerInfo, PlanAnalysis } from "@/lib/planos/analizar";
import { openAirRooms } from "@/lib/planos/carpinteria";
import { POINT_KIND_NAMES, type LayerRole, type PointKind } from "@/lib/planos/clasificar";
import { decodeDxfBytes, DxfError } from "@/lib/planos/dxf";
import { looksLikePdf, PdfError, type ExtractedPdf } from "@/lib/planos/pdf";
import type { SymbolRegistry } from "@/lib/planos/pdf-geometria";
import type { PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { DEFAULT_PREMISES_CRITERIA, type BuildingAnalysis, type BuildingOptionsInput, type FloorSettings, type UnitSettings } from "@/lib/planos/edificio";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf, type ExampleBuilding } from "@/lib/planos/ejemplo-edificio";
import { EXAMPLE_PLANS, exampleDxf, type ExamplePlan } from "@/lib/planos/ejemplos";
import { DEFAULT_LINK_OPTIONS } from "@/lib/planos/enlace";
import { exportableUnits } from "@/lib/planos/extracto";
import { DEFAULT_FLOOR_HEIGHT_M, DEFAULT_PLAN_OPTIONS, UNIT_FACTORS, UNIT_NAMES, type PlanOptions, type PlanUnit } from "@/lib/planos/parametros";
import { UNIT_TYPE_NAMES, type UnitType } from "@/lib/planos/unidades";
import { countFloorEdits, parseFloorEdits, type FloorEdits } from "@/lib/planos/correcciones";
import { parseSavedPlan, SAVED_PLAN_VERSION, type SavedPlan } from "@/lib/planos/en-cuenta";
import { dxfContentPrint, pdfPagePrint, planSetId } from "@/lib/planos/huella";
import { cn } from "@/lib/utils";
import { leaveForTracing, TRACE_HREF } from "./dibujar/calcar/pendiente";
import { Tile } from "./casilla";
import { circuitColor } from "./colores";
import { addPoint, changePoint, changeRoom, RoomsEditor, type PlanEditor } from "./corregir";
import { csvNumber, downloadText, toCsvText } from "./descargar";
import { readPdf } from "./leer-pdf";
import { PDF_SCALE_OPTIONS, pdfScaleOf, pdfToPlanFiles, PdfSummary, PlanFormatsGuide, SymbolPreview, type PdfScaleChoice } from "./pdf-plano";
import { PlanHandOff } from "./llevar-a-documentos";
import { PlanInAccount, SavedPlansList, type PlanSnapshot } from "./plano-en-cuenta";
import { useBuildingAnalysis, type AnalysisFailure, type PlanFile } from "./use-analisis";
import type { ModelSelection } from "./visor-tipos";

/** Identificador de la tarjeta del modelo, para llevar la página hasta ella. */
const MODEL_CARD_ID = "modelo-de-la-instalacion";

// El modelo (3D, planta, leyendas) y la vista del edificio solo hacen falta con
// un resultado: van aparte para que la página entre antes en un móvil lento, y
// se piden en cuanto hay un plano (mientras se analiza ya se van cargando).
const loadPlanModel = () => import("./plan-model");
const loadBuildingView = () => import("./edificio-vista");

function ModelLoading() {
  return <Card className="grid h-[28rem] place-items-center text-sm text-muted-foreground">Preparando el modelo…</Card>;
}

const PlanModel = dynamic(() => loadPlanModel().then((module) => module.PlanModel), { loading: ModelLoading });
const BuildingView = dynamic(() => loadBuildingView().then((module) => module.BuildingView), { loading: ModelLoading });

// Planos dibujados aquí (/planos/dibujar) y el plano medido en PDF y DXF.
const DrawnPlansList = dynamic(() => import("./dibujar/en-planos").then((module) => module.DrawnPlansList), { ssr: false });
const PlanSheetsCard = dynamic(() => import("./plano-en-papel").then((module) => module.PlanSheetsCard));

/** Tamaño a partir del cual no se intenta leer el archivo en el navegador. */
const MAX_FILE_BYTES = 60 * 1024 * 1024;

const LAYER_ROLE_NAMES: Record<LayerRole, string> = {
  wall: "Muros y tabiques",
  opening: "Puertas y ventanas",
  electrical: "Instalación eléctrica",
  furniture: "Mobiliario",
  ignore: "No usar (cotas, textos…)",
  other: "Sin clasificar",
};

const UNIT_OPTIONS: ReadonlyArray<{ value: PlanUnit | "auto"; label: string }> = [
  { value: "auto", label: "Automática" },
  { value: "mm", label: "Milímetros" },
  { value: "cm", label: "Centímetros" },
  { value: "m", label: "Metros" },
];

interface Settings {
  unit: PlanUnit | "auto";
  ceiling: string;
  margin: string;
  routeLevel: PlanOptions["routeLevel"];
  panelHeight: string;
  switchHeight: string;
  socketHeight: string;
  includeHidden: boolean;
  layerRoles: Record<string, LayerRole>;
  blockKinds: Record<string, PointKind | "none">;
  // Solo en edificios
  floorHeight: string;
  commonServices: string;
  garageVentilation: "natural" | "forced";
  premisesLighting: string;
  premisesSockets: string;
  floors: Record<string, FloorSettings>;
  units: Record<string, UnitSettings>;
  /** Correcciones a mano de cada planta (puntos, estancias y circuitos). */
  edits: Record<string, FloorEdits>;
}

const text = (value: number): string => String(value).replace(".", ",");

const INITIAL_SETTINGS: Settings = {
  unit: "auto",
  ceiling: text(DEFAULT_PLAN_OPTIONS.ceilingHeightM),
  margin: text(DEFAULT_PLAN_OPTIONS.marginPercent),
  routeLevel: DEFAULT_PLAN_OPTIONS.routeLevel,
  panelHeight: text(DEFAULT_PLAN_OPTIONS.heightsM.panel),
  switchHeight: text(DEFAULT_PLAN_OPTIONS.heightsM.switch),
  socketHeight: text(DEFAULT_PLAN_OPTIONS.heightsM.socket),
  includeHidden: false,
  layerRoles: {},
  blockKinds: {},
  floorHeight: text(DEFAULT_FLOOR_HEIGHT_M),
  commonServices: "",
  garageVentilation: DEFAULT_LINK_OPTIONS.garageVentilation,
  premisesLighting: String(DEFAULT_PREMISES_CRITERIA.maxLighting),
  premisesSockets: String(DEFAULT_PREMISES_CRITERIA.maxSockets),
  floors: {},
  units: {},
  edits: {},
};

/** Lo que es de cada plano y se olvida al cambiar de archivos. */
const PER_PLAN: Partial<Settings> = { unit: "auto", layerRoles: {}, blockKinds: {}, floors: {}, units: {}, edits: {} };

/** Ajustes que son texto (lo que se escribe en las casillas). */
const TEXT_SETTINGS = [
  "ceiling",
  "margin",
  "panelHeight",
  "switchHeight",
  "socketHeight",
  "floorHeight",
  "commonServices",
  "premisesLighting",
  "premisesSockets",
] as const satisfies ReadonlyArray<keyof Settings>;

const isPlainObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

/** Las entradas de un objeto que pasan `read` (las demás se dejan fuera). */
function pickRecord<T>(value: unknown, read: (item: unknown) => T | null): Record<string, T> {
  const out: Record<string, T> = {};
  if (!isPlainObject(value)) return out;
  for (const [key, item] of Object.entries(value).slice(0, 5000)) {
    if (key.length > 300) continue;
    const parsed = read(item);
    if (parsed !== null) out[key] = parsed;
  }
  return out;
}

const finite = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

/**
 * Ajustes y correcciones guardados en la cuenta, comprobados uno a uno: lo
 * que no tenga la forma esperada se queda como al abrir el plano.
 */
function restoreSettings(raw: Record<string, unknown>, base: Settings): Settings {
  const next: Settings = { ...base, ...PER_PLAN };
  for (const key of TEXT_SETTINGS) {
    const value = raw[key];
    if (typeof value === "string" && value.length <= 20) next[key] = value;
  }
  if (raw.unit === "auto" || (typeof raw.unit === "string" && Object.hasOwn(UNIT_FACTORS, raw.unit))) next.unit = raw.unit as Settings["unit"];
  if (raw.routeLevel === "ceiling" || raw.routeLevel === "floor") next.routeLevel = raw.routeLevel;
  if (raw.garageVentilation === "natural" || raw.garageVentilation === "forced") next.garageVentilation = raw.garageVentilation;
  if (typeof raw.includeHidden === "boolean") next.includeHidden = raw.includeHidden;
  next.layerRoles = pickRecord(raw.layerRoles, (item) => (typeof item === "string" && Object.hasOwn(LAYER_ROLE_NAMES, item) ? (item as LayerRole) : null));
  next.blockKinds = pickRecord(raw.blockKinds, (item) =>
    item === "none" || (typeof item === "string" && Object.hasOwn(POINT_KIND_NAMES, item)) ? (item as PointKind | "none") : null,
  );
  next.floors = pickRecord(raw.floors, (item): FloorSettings | null => {
    if (!isPlainObject(item)) return null;
    const floor: FloorSettings = {};
    if (typeof item.name === "string") floor.name = item.name.slice(0, 120);
    if (finite(item.rank) !== undefined) floor.rank = finite(item.rank);
    if (finite(item.repeat) !== undefined) floor.repeat = finite(item.repeat);
    if (finite(item.clearHeightM) !== undefined) floor.clearHeightM = finite(item.clearHeightM);
    if (finite(item.heightM) !== undefined) floor.heightM = finite(item.heightM);
    return floor;
  });
  next.units = pickRecord(raw.units, (item): UnitSettings | null => {
    if (!isPlainObject(item)) return null;
    const unit: UnitSettings = {};
    if (typeof item.type === "string" && Object.hasOwn(UNIT_TYPE_NAMES, item.type)) unit.type = item.type as UnitType;
    if (typeof item.name === "string") unit.name = item.name.slice(0, 120);
    if (typeof item.publicConcurrence === "boolean") unit.publicConcurrence = item.publicConcurrence;
    return unit;
  });
  next.edits = pickRecord(raw.edits, parseFloorEdits);
  return next;
}

/** Correcciones de un plano (para saber si se ha tocado y para la lista de guardados). */
function correctionsOf(settings: Settings): number {
  const edits = Object.values(settings.edits).reduce((sum, floor) => sum + countFloorEdits(floor), 0);
  return (
    edits +
    Object.keys(settings.layerRoles).length +
    Object.keys(settings.blockKinds).length +
    Object.keys(settings.floors).length +
    Object.keys(settings.units).length +
    (settings.unit === "auto" ? 0 : 1)
  );
}

/** Lee un número de un campo; si no vale o se sale del intervalo, devuelve `null`. */
function inRange(raw: string, min: number, max: number): number | null {
  const value = parseDecimal(raw);
  return value !== null && value >= min && value <= max ? value : null;
}

/** Convierte lo escrito en los ajustes en opciones del cálculo, y dice qué campos no valen. */
function toOptions(settings: Settings): { options: BuildingOptionsInput; invalid: Partial<Record<keyof Settings, string>> } {
  const invalid: Partial<Record<keyof Settings, string>> = {};
  const ceiling = inRange(settings.ceiling, 2, 6);
  if (ceiling === null) invalid.ceiling = "Pon una altura entre 2 y 6 m. Se usa 2,5 m mientras tanto.";
  const margin = inRange(settings.margin, 0, 50);
  if (margin === null) invalid.margin = "Pon un margen entre 0 y 50 %. Se usa el 10 % mientras tanto.";
  const top = ceiling ?? DEFAULT_PLAN_OPTIONS.ceilingHeightM;
  const height = (key: "panelHeight" | "switchHeight" | "socketHeight", fallback: number): number => {
    const value = inRange(settings[key], 0, top);
    if (value === null) invalid[key] = `Pon una altura entre 0 y ${text(top)} m.`;
    return value ?? fallback;
  };
  const plan: Partial<PlanOptions> = {
    unit: settings.unit,
    ceilingHeightM: top,
    marginPercent: margin ?? DEFAULT_PLAN_OPTIONS.marginPercent,
    routeLevel: settings.routeLevel,
    heightsM: {
      ...DEFAULT_PLAN_OPTIONS.heightsM,
      panel: height("panelHeight", DEFAULT_PLAN_OPTIONS.heightsM.panel),
      switch: height("switchHeight", DEFAULT_PLAN_OPTIONS.heightsM.switch),
      socket: height("socketHeight", DEFAULT_PLAN_OPTIONS.heightsM.socket),
    },
    includeHiddenLayers: settings.includeHidden,
    layerRoles: settings.layerRoles,
    blockKinds: settings.blockKinds,
  };
  // De suelo a suelo: al menos la altura libre más un forjado delgado.
  const floorHeight = inRange(settings.floorHeight, top + 0.1, 10);
  if (floorHeight === null) invalid.floorHeight = `Pon una altura entre ${text(Math.round((top + 0.1) * 100) / 100)} y 10 m. Se usa ${text(Math.max(DEFAULT_FLOOR_HEIGHT_M, top + 0.3))} m mientras tanto.`;
  const common = settings.commonServices.trim() === "" ? 0 : inRange(settings.commonServices, 0, 2_000_000);
  if (common === null) invalid.commonServices = "Pon la potencia en vatios (por ejemplo, 15000).";
  // Puntos por circuito en locales y oficinas (criterio de la herramienta).
  const lighting = inRange(settings.premisesLighting, 1, 60);
  if (lighting === null || !Number.isInteger(lighting)) invalid.premisesLighting = `Pon un número entero entre 1 y 60. Se usan ${DEFAULT_PREMISES_CRITERIA.maxLighting} mientras tanto.`;
  const sockets = inRange(settings.premisesSockets, 1, 60);
  if (sockets === null || !Number.isInteger(sockets)) invalid.premisesSockets = `Pon un número entero entre 1 y 60. Se usan ${DEFAULT_PREMISES_CRITERIA.maxSockets} mientras tanto.`;
  return {
    invalid,
    options: {
      plan,
      floorHeightM: floorHeight ?? Math.max(DEFAULT_FLOOR_HEIGHT_M, top + 0.3),
      floors: settings.floors,
      units: settings.units,
      edits: settings.edits,
      link: { commonServicesW: common ?? 0, garageVentilation: settings.garageVentilation },
      premises: {
        maxLighting: lighting !== null && Number.isInteger(lighting) ? lighting : DEFAULT_PREMISES_CRITERIA.maxLighting,
        maxSockets: sockets !== null && Number.isInteger(sockets) ? sockets : DEFAULT_PREMISES_CRITERIA.maxSockets,
      },
    },
  };
}

/** Hoja de cálculo de una vivienda (CSV con punto y coma y coma decimal, como lo abre Excel en español). */
function toCsv(analysis: PlanAnalysis): string {
  const number = csvNumber;
  return toCsvText([
    ["Circuito", "Uso", "Puntos", "Magnetotérmico (A)", "Sección (mm²)", "Tubo (mm)", "Tubo con margen (m)", "Conductor con margen (m)", "Longitud al punto más alejado (m)", "Caída de tensión (%)"],
    ...analysis.circuits.map((circuit) => [
      circuit.id,
      circuit.name,
      String(circuit.pointIds.length),
      String(circuit.breakerA),
      number(circuit.sectionMm2, 1),
      String(circuit.conduitMm),
      number(circuit.conduitOrderM),
      number(circuit.cableOrderM),
      number(circuit.farthestM),
      number(circuit.dropPercent),
    ]),
    [],
    ["Material", "Metros con margen"],
    ...analysis.totals.cableBySection.map((row) => [`Conductor de ${number(row.sectionMm2, 1)} mm²`, number(row.meters)]),
    ...analysis.totals.conduitByDiameter.map((row) => [`Tubo de ${row.diameterMm} mm`, number(row.meters)]),
    [],
    ["Estancia", "Superficie (m²)"],
    ...analysis.rooms.map((room) => [room.name, number(room.areaM2)]),
  ]);
}

/** Capas y bloques sin reconocer de todos los archivos (en un edificio, sumados por nombre). */
function drawingInfo(building: BuildingAnalysis): { layers: LayerInfo[]; unknownBlocks: PlanAnalysis["unknownBlocks"] } {
  const firstOfFile = new Map<number, PlanAnalysis>();
  for (const floor of building.floors) if (!firstOfFile.has(floor.fileIndex)) firstOfFile.set(floor.fileIndex, floor.analysis);
  const layers = new Map<string, LayerInfo>();
  const blocks = new Map<string, PlanAnalysis["unknownBlocks"][number]>();
  for (const analysis of firstOfFile.values()) {
    for (const layer of analysis.layers) {
      const known = layers.get(layer.name);
      layers.set(layer.name, known ? { ...known, entities: known.entities + layer.entities } : layer);
    }
    for (const block of analysis.unknownBlocks) {
      const known = blocks.get(block.name);
      blocks.set(block.name, known ? { ...known, count: known.count + block.count } : block);
    }
  }
  return { layers: [...layers.values()], unknownBlocks: [...blocks.values()] };
}

export function PlanWorkspace() {
  const [files, setFiles] = useState<PlanFile[]>([]);
  // Los ejemplos se cambian enteros; los archivos propios se pueden ir añadiendo.
  const [fromExample, setFromExample] = useState(false);
  const [settings, setSettings] = useState<Settings>(INITIAL_SETTINGS);
  const [readError, setReadError] = useState<string | null>(null);
  // Archivo que no se puede medir porque es una imagen, pero sí calcar.
  const [traceable, setTraceable] = useState<File | null>(null);
  // Plano propio que el plan no deja abrir: sin cuenta, ya usado el plano gratis o un edificio sin Pro con planos.
  const [planBlocked, setPlanBlocked] = useState<Extract<LimitResult, { ok: false }>["reason"] | "building" | null>(null);
  const entitlement = useEntitlement();
  const [reading, setReading] = useState(false);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  // Circuito o punto elegido en el modelo.
  const [selection, setSelection] = useState<ModelSelection | null>(null);
  const [dragging, setDragging] = useState(false);
  // PDF ya abiertos (para convertirlos otra vez si cambia la escala) y la escala elegida.
  const pdfSources = useRef(new Map<number, ExtractedPdf>());
  // Nombres de los símbolos de los PDF: el mismo dibujo se llama igual en todas las páginas.
  const symbolRegistry = useRef<SymbolRegistry>([]);
  const [pdfScale, setPdfScale] = useState<PdfScaleChoice>("auto");
  const [pdfScaleOther, setPdfScaleOther] = useState("");
  // El dibujo del que sale el plano abierto, si se hizo aquí, y la altura que trajo a los ajustes.
  const [drawn, setDrawn] = useState<{ file: number; drawing: PlanDrawing } | null>(null);
  const drawnCeiling = useRef<string | null>(null);
  // Lo último que se ha querido abrir era un dibujo.
  const [fromDrawing, setFromDrawing] = useState(false);
  const replaceRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLInputElement>(null);
  const [opening, setOpening] = useState(0);
  const completed = useRef(0);
  const feedback = useRef<HTMLDivElement>(null);
  const resultStart = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);

  const { options, invalid } = useMemo(() => toOptions(settings), [settings]);
  const set = useCallback(<K extends keyof Settings>(key: K, value: Settings[K]) => setSettings((current) => ({ ...current, [key]: value })), []);

  const { building: measured, failure, busy: computing } = useBuildingAnalysis(files, options);
  // Primer plano propio de quien solo tiene uno: no se gasta hasta saber que es
  // de una planta y se le puede enseñar. Mientras tanto, no se ve.
  const [unspentPlan, setUnspentPlan] = useState<string | null>(null);
  const building = unspentPlan !== null && measured?.single ? null : measured;
  const planToSpend = unspentPlan !== null && !computing && measured?.single ? unspentPlan : null;
  const busy = reading || computing || planToSpend !== null;
  // Con los pagos encendidos, los metros de cable, los edificios, las
  // correcciones y el paso a la memoria son de Pro con planos (los ejemplos se ven enteros).
  const fullPlans = fromExample || entitlement?.fullPlans === true;
  const hasPlan = files.length > 0 || reading;
  useEffect(() => {
    if (!hasPlan) return;
    // Si falla (sin conexión), se vuelve a pedir al pintar el resultado.
    loadPlanModel().catch(() => undefined);
    loadBuildingView().catch(() => undefined);
  }, [hasPlan]);
  const analysis = building?.single ? building.floors[0].analysis : null;
  const drawing = drawn && files.length === 1 && files[0].id === drawn.file ? drawn.drawing : null;

  /**
   * Cambia los archivos. Al cambiar de plano, las correcciones de capas,
   * bloques, plantas y unidades eran de los de antes y se borran. Al añadir
   * plantas detrás de las que ya hay, se guardan: las de antes no cambian de
   * sitio. Al quitar un archivo, las plantas y unidades cambian de número y se
   * borran; las capas y los bloques (que van por nombre) se guardan.
   */
  const applyFiles = useCallback((next: PlanFile[], example: boolean, keep: "nothing" | "everything" | "names" = "nothing", ceiling: string | null = null) => {
    setReadError(null);
    setHidden(new Set());
    setSelection(null);
    if (keep === "nothing") {
      // La altura de un plano dibujado es la suya: con el siguiente vuelve la de siempre.
      const brought = drawnCeiling.current;
      drawnCeiling.current = ceiling;
      setSettings((current) => ({ ...current, ...PER_PLAN, ceiling: ceiling ?? (current.ceiling === brought ? INITIAL_SETTINGS.ceiling : current.ceiling) }));
    }
    else if (keep === "names") setSettings((current) => ({ ...current, floors: {}, units: {}, edits: {} }));
    setFromExample(example);
    setFiles(next);
    // Los PDF que ya no se usan se olvidan (pueden pesar mucho).
    for (const source of [...pdfSources.current.keys()]) if (!next.some((file) => file.pdf?.source === source)) pdfSources.current.delete(source);
  }, []);

  useEffect(() => {
    if (planToSpend === null) return;
    let cancelled = false;
    void requestPlan(planToSpend).then((allowance) => {
      if (cancelled) return;
      setUnspentPlan(null);
      if (allowance.ok) return;
      applyFiles([], false);
      setPlanBlocked(allowance.reason);
    });
    return () => {
      cancelled = true;
    };
  }, [planToSpend, applyFiles]);

  /** Lee archivos elegidos o soltados y los pone en lugar de los de ahora o detrás de ellos. */
  const openFiles = useCallback(
    async (chosen: File[], mode: "replace" | "add") => {
      if (chosen.length === 0) return;
      setOpening(value => value + 1);
      setFromDrawing(false);
      setReadError(null);
      setTraceable(null);
      setPlanBlocked(null);
      const picture = chosen.find((file) => file.type.startsWith("image/") && !/dxf/i.test(file.type + file.name));
      if (picture) {
        setReadError("Es una imagen: no tiene líneas que se puedan medir.");
        setTraceable(picture);
        return;
      }
      const tooBig = chosen.filter((file) => file.size > MAX_FILE_BYTES);
      if (tooBig.length > 0) {
        setReadError(`${tooBig.map((file) => `«${file.name}»`).join(", ")} ${tooBig.length === 1 ? "pesa" : "pesan"} más de 60 MB. Guarda cada planta en un DXF aparte y súbelos de nuevo.`);
        return;
      }
      setReading(true);
      try {
        // Con los pagos encendidos: un plano propio por cuenta (el mismo se
        // vuelve a abrir siempre); varios archivos o plantas, solo con Pro con planos.
        if (limitsActive()) {
          const adding = mode === "add" && files.length > 0 && !fromExample;
          if (chosen.length > 1 || adding) {
            const { fullPlans, unknown } = await loadEntitlement();
            if (!fullPlans) {
              // Si no se ha podido preguntar por el plan, se dice eso y no que le falta
              setPlanBlocked(unknown ? "error" : "building");
              return;
            }
          }
        }
        const read: PlanFile[] = [];
        const addedSources: number[] = [];
        const scale = pdfScaleOf(pdfScale, pdfScaleOther);
        // Huella del primer archivo para los límites: la de su dibujo (DXF) o la del archivo (PDF)
        let planKey: string | null = null;
        for (const file of chosen) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          if (looksLikePdf(bytes) || /\.pdf$/i.test(file.name)) {
            // Un PDF puede traer varias plantas, una por página: cada una entra como un archivo.
            // La huella va antes de leerlo (la lectura se queda con los bytes).
            const fileHash = await sha256Hex(bytes);
            planKey ??= fileHash;
            const source = nextId.current++;
            const extracted = await readPdf(bytes);
            pdfSources.current.set(source, extracted);
            addedSources.push(source);
            try {
              const pages = pdfToPlanFiles(extracted, source, file.name, scale, file.size, () => nextId.current++, symbolRegistry.current);
              read.push(...pages.map((page) => ({ ...page, print: pdfPagePrint(fileHash, page.pdf?.page ?? 1) })));
            } catch (problem) {
              pdfSources.current.delete(source);
              throw problem;
            }
          } else {
            const text = decodeDxfBytes(bytes);
            const print = await dxfContentPrint(text);
            planKey ??= print;
            read.push({ id: nextId.current++, name: file.name, text, size: file.size, print });
          }
        }
        // El plano propio se gasta solo cuando el archivo se ha podido leer: un
        // archivo equivocado o dañado no se come el único plano del plan Gratis.
        // Va por su contenido: el mismo plano guardado otra vez no cuenta como otro.
        const unspent = limitsActive() && planKey !== null && (await firstPlanUnused()) ? planKey : null;
        if (limitsActive() && planKey && unspent === null) {
          const allowance = await requestPlan(planKey);
          if (!allowance.ok) {
            for (const source of addedSources) pdfSources.current.delete(source);
            setPlanBlocked(allowance.reason);
            return;
          }
        }
        if (mode === "add" && !fromExample) {
          // Un archivo con el mismo nombre que uno que ya está es una versión nueva de ese: lo sustituye.
          const names = new Set(read.map((file) => file.name));
          const kept = files.filter((file) => !names.has(file.name));
          applyFiles([...kept, ...read], false, kept.length === files.length ? "everything" : "names");
        } else {
          applyFiles(read, false);
        }
        setUnspentPlan(unspent);
      } catch (problem) {
        const known = problem instanceof DxfError || problem instanceof PdfError;
        if (!known) countError(problem);
        setReadError(known ? problem.message : "No se ha podido leer el archivo.");
        if (problem instanceof PdfError && (problem.code === "scanned" || problem.code === "no-drawing") && chosen.length === 1) setTraceable(chosen[0]);
      } finally {
        setReading(false);
      }
    },
    [files, fromExample, applyFiles, pdfScale, pdfScaleOther],
  );

  /**
   * Cambia la escala de los PDF: se vuelven a convertir (con números nuevos,
   * para que el análisis no use los de antes) y se guardan las correcciones
   * de capas y símbolos, que van por nombre.
   */
  const changePdfScale = useCallback(
    (choice: PdfScaleChoice, other: string) => {
      setPdfScale(choice);
      setPdfScaleOther(other);
      if (!files.some((file) => file.pdf)) return;
      const scale = pdfScaleOf(choice, other);
      if (choice === "other" && scale === null) return;
      const next: PlanFile[] = [];
      const done = new Set<number>();
      for (const file of files) {
        if (!file.pdf) {
          next.push(file);
          continue;
        }
        if (done.has(file.pdf.source)) continue;
        done.add(file.pdf.source);
        const extracted = pdfSources.current.get(file.pdf.source);
        if (!extracted) continue;
        const pages = new Set(files.filter((other) => other.pdf?.source === file.pdf?.source).map((other) => other.pdf?.page));
        const converted = pdfToPlanFiles(extracted, file.pdf.source, file.pdf.fileName, scale, file.size, () => nextId.current++, symbolRegistry.current);
        // Cada página conserva su huella (es la del archivo, no depende de la escala)
        const printOf = (page: number | undefined) => files.find((other) => other.pdf?.source === file.pdf?.source && other.pdf?.page === page)?.print;
        next.push(...converted.filter((page) => pages.has(page.pdf?.page)).map((page) => ({ ...page, print: printOf(page.pdf?.page) })));
      }
      applyFiles(next, false, "everything");
    },
    [files, applyFiles],
  );

  // ----- Correcciones en la cuenta -----
  // El plano abierto se reconoce por la huella de sus archivos (los ejemplos, no)
  const prints = fromExample || files.length === 0 || files.some((file) => !file.print) ? null : files.map((file) => file.print ?? "");
  const printsKey = prints ? prints.join("\n") : null;
  const [planIdState, setPlanIdState] = useState<{ key: string; id: string } | null>(null);
  useEffect(() => {
    if (printsKey === null) return;
    let cancelled = false;
    void planSetId(printsKey.split("\n")).then((id) => {
      if (!cancelled) setPlanIdState({ key: printsKey, id });
    });
    return () => {
      cancelled = true;
    };
  }, [printsKey]);
  const planId = printsKey !== null && planIdState?.key === printsKey ? planIdState.id : null;
  const planSnapshot = useMemo<PlanSnapshot>(
    () => ({ settings: { ...settings }, pdfScale: { choice: pdfScale, other: pdfScaleOther }, corrections: correctionsOf(settings) }),
    [settings, pdfScale, pdfScaleOther],
  );
  const savedFiles = useMemo(() => files.map((file) => ({ name: file.name, size: file.size })), [files]);
  const restoreSaved = useCallback(
    (plan: SavedPlan) => {
      setSelection(null);
      setHidden(new Set());
      setSettings((current) => restoreSettings(plan.settings, current));
      const choice = plan.pdfScale.choice;
      const known = choice === "other" || PDF_SCALE_OPTIONS.some((option) => option.value === choice);
      if (known && files.some((file) => file.pdf) && (choice !== pdfScale || plan.pdfScale.other !== pdfScaleOther)) {
        changePdfScale(choice as PdfScaleChoice, plan.pdfScale.other);
      }
    },
    [files, pdfScale, pdfScaleOther, changePdfScale],
  );
  const discardCorrections = useCallback(() => {
    setSelection(null);
    setSettings((current) => ({ ...current, ...PER_PLAN }));
  }, []);

  const openExample = useCallback(
    (name: string, content: string) => {
      setOpening(value => value + 1);
      setPlanBlocked(null);
      setUnspentPlan(null);
      applyFiles([{ id: nextId.current++, name, text: content, size: content.length }], true);
    },
    [applyFiles],
  );

  /** Abre un plano dibujado en /planos/dibujar: se mide como cualquier otro y cuenta como un plano propio. */
  const openDrawing = useCallback(
    async (chosen: PlanDrawing) => {
      setOpening((value) => value + 1);
      setFromDrawing(true);
      setPlanBlocked(null);
      setReadError(null);
      setReading(true);
      try {
        const { measurableDrawing } = await import("./dibujar/abrir");
        const plan = await measurableDrawing(chosen);
        const allowance = limitsActive() ? await requestPlan(plan.print) : null;
        if (allowance && !allowance.ok) {
          setPlanBlocked(allowance.reason);
          return;
        }
        const id = nextId.current++;
        setUnspentPlan(null);
        applyFiles([{ id, name: chosen.name.trim() || "Plano sin nombre", text: plan.text, size: plan.text.length, print: plan.print }], false, "nothing", text(chosen.ceilingM));
        setDrawn({ file: id, drawing: chosen });
      } catch (problem) {
        countError(problem);
        setReadError("No se ha podido abrir el dibujo. Vuelve a intentarlo.");
      } finally {
        setReading(false);
      }
    },
    [applyFiles],
  );

  // El editor de planos enlaza aquí con su dibujo (#dibujo-...), que está guardado en este dispositivo.
  useEffect(() => {
    const { hash } = window.location;
    if (!hash.startsWith("#dibujo-")) return;
    let cancelled = false;
    void import("./dibujar/abrir").then(({ DRAWING_HASH, storedDrawing }) => {
      if (cancelled) return;
      const found = storedDrawing(decodeURIComponent(DRAWING_HASH.exec(hash)?.[1] ?? ""));
      if (found) void openDrawing(found);
      else setReadError("Ese dibujo no está en este dispositivo: los planos se guardan solo donde se dibujan.");
    });
    return () => {
      cancelled = true;
    };
  }, [openDrawing]);

  // La portada enlaza a ejemplos locales, sin transportar el DXF en la URL.
  useEffect(() => {
    const id = window.location.hash.match(/^#ejemplo-([a-z]+)$/)?.[1];
    if (!id) return;
    const frame = requestAnimationFrame(() => {
      const plan = EXAMPLE_PLANS.find(item => item.id === id);
      const block = EXAMPLE_BUILDINGS.find(item => item.id === id);
      if (plan) openExample(plan.fileName, exampleDxf(plan));
      else if (block) openExample(block.fileName, exampleBuildingDxf(block));
    });
    return () => cancelAnimationFrame(frame);
  }, [openExample]);

  // Un archivo que no se puede leer se quita, y se dice por qué (una sola vez por cada fallo).
  const [handledFailure, setHandledFailure] = useState<AnalysisFailure | null>(null);
  if (failure && failure !== handledFailure) {
    setHandledFailure(failure);
    const broken = failure.fileId !== null ? files.find((file) => file.id === failure.fileId) : undefined;
    if (broken) {
      setReadError(`No se ha podido leer «${broken.name}». ${failure.message}`);
      setFiles(files.filter((file) => file.id !== broken.id));
    }
  }
  // Un fallo del análisis que no es de un archivo concreto se ve mientras dura: con otros ajustes que sí funcionan, desaparece.
  const analysisError =
    failure && (failure.fileId === null || !files.some((file) => file.id === failure.fileId))
      ? failure.dxf
        ? failure.message
        : "Ha fallado el análisis de este plano. Si puedes, prueba a exportarlo de nuevo como DXF."
      : null;

  // Una apertura puede terminar en un aviso o en mediciones. Los ajustes
  // posteriores no cambian de nuevo el foco ni desplazan la pantalla.
  const hasNotice = Boolean(planBlocked || readError || analysisError);
  useEffect(() => {
    if (opening === completed.current) return;
    const frame = requestAnimationFrame(() => {
      const target = hasNotice || busy ? feedback.current : resultStart.current;
      if (!target) return;
      if (hasNotice || !busy) completed.current = opening;
      target.focus({ preventScroll: true });
      // De golpe, no suave: si el modelo termina de cargar y crece a mitad del
      // desplazamiento, el navegador compensa y la página acaba más abajo.
      target.scrollIntoView({ behavior: "instant", block: busy && !hasNotice ? "nearest" : "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [opening, hasNotice, busy, building]);

  const removeFile = (id: number) => applyFiles(files.filter((file) => file.id !== id), fromExample, "names");

  const toggleCircuit = (id: string) =>
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const pointsByRoom = useMemo(() => {
    const counts = new Map<number, { lights: number; sockets: number; others: number }>();
    for (const point of analysis?.points ?? []) {
      const entry = counts.get(point.roomId) ?? { lights: 0, sockets: 0, others: 0 };
      if (point.kind === "light") entry.lights++;
      else if (point.kind === "socket" || point.kind === "wetSocket") entry.sockets++;
      else if (point.kind !== "panel" && point.kind !== "switch") entry.others++;
      counts.set(point.roomId, entry);
    }
    return counts;
  }, [analysis]);

  /** Elige un circuito desde la tabla y lleva la página hasta el modelo. */
  const showInModel = (id: string) => {
    setHidden((current) => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
      return next;
    });
    setSelection({ kind: "circuit", id, at: null });
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Arriba del todo (bajo la cabecera de la web): en el móvil la tarjeta es más alta que la pantalla y centrada quedaría cortada por arriba.
    document.getElementById(MODEL_CARD_ID)?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
  };

  // Correcciones a mano de la vivienda (su única planta).
  const floorKey = building?.single ? building.floors[0].key : null;
  const editor = useMemo<PlanEditor | null>(() => {
    if (floorKey === null) return null;
    const edits = settings.edits[floorKey] ?? {};
    const update = (next: FloorEdits) => setSettings((current) => ({ ...current, edits: { ...current.edits, [floorKey]: next } }));
    return {
      edits,
      editPoint: (point, change) => {
        if (change !== "reset" && change.removed) setSelection(null);
        update(changePoint(edits, point, change));
      },
      addPoint: (kind, position) => update(addPoint(edits, kind, position)),
      editRoom: (room, change) => update(changeRoom(edits, room, change)),
    };
  }, [floorKey, settings.edits]);
  const editCount = floorKey !== null ? countFloorEdits(settings.edits[floorKey]) : 0;
  const appliedEdits = analysis?.warnings.find((warning) => warning.code === "manual-edits")?.message.replace("Medición con correcciones a mano: ", "Has hecho ");
  const editsText = appliedEdits ? `${appliedEdits} Los circuitos, los metros y la caída de tensión ya las tienen en cuenta.` : "Ninguna de las correcciones que hiciste se ha podido aplicar.";

  const wiredPoints = analysis ? analysis.points.filter((point) => point.kind !== "panel").length : 0;
  // Símbolos sacados de los PDF, por nombre, para enseñar su dibujo al asignarlos.
  const pdfSymbols = useMemo(() => new Map(files.flatMap((file) => file.pdf?.symbols ?? []).map((symbol) => [symbol.name, symbol])), [files]);
  const info = useMemo(() => (building ? drawingInfo(building) : null), [building]);
  const firstFile = building?.files[0];
  const unitHint = building
    ? building.files.length === 1 && firstFile
      ? `Se ha medido en ${UNIT_NAMES[firstFile.unit]}${firstFile.unitSource === "guessed" ? " (deducido del tamaño del plano)" : firstFile.unitSource === "file" ? " (lo dice el archivo)" : ""}.${analysis ? ` El plano mide ${formatNumber(analysis.sizeM.width, 1)} × ${formatNumber(analysis.sizeM.height, 1)} m.` : ""}`
      : `Se ha medido ${building.files.map((file) => `«${file.name}» en ${UNIT_NAMES[file.unit]}`).join(", ")}.`
    : undefined;

  return (
    // Una columna que nunca crece más que la página (minmax(0, 1fr)): las tablas anchas se desplazan dentro de su tarjeta.
    <div className="grid grid-cols-1 gap-6">
      {/* ----- Subir los planos ----- */}
      <Card
        className={cn("p-4 transition-colors sm:p-6", dragging && "border-primary bg-primary-soft")}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          void openFiles([...event.dataTransfer.files], "add");
        }}
      >
        <h2 className="panel-title mb-4">Plano</h2>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[0.9375rem] font-medium text-foreground">
              {files.length === 0 ? "Sube la planta en DXF o en PDF" : files.length === 1 ? files[0].name : `${files.length} archivos`}
            </p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              {drawing
                ? "Dibujado aquí. Lo que cambies en el dibujo se vuelve a medir al abrirlo."
                : "El plano se lee en tu dispositivo: no se envía a ningún servidor. Vale el DXF o el PDF que sale del programa de CAD; una foto o un escaneo se calcan. Si es un edificio y cada planta va en su archivo, súbelos todos juntos."}
            </p>
            {limitsActive() && !fullPlans && files.length === 0 && (
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                <strong className="text-foreground">Con una cuenta gratuita puedes visualizar tu primer plano propio de una planta en 3D.</strong>{" "}
                La medición completa de cable y tubo, los edificios y las correcciones están incluidos en Pro con planos.{" "}
                <Link href="/precios" className="font-medium text-primary-text underline underline-offset-4">Ver planes</Link>.
                Los ejemplos se pueden probar completos sin cuenta.
              </p>
            )}
          </div>
          <input
            ref={replaceRef}
            type="file"
            multiple
            accept=".dxf,.pdf,application/dxf,image/vnd.dxf,application/pdf"
            className="sr-only"
            // Con el tabulador se llega al botón, que se ve; esto sería una parada en blanco.
            tabIndex={-1}
            aria-label="Archivos DXF o PDF del plano"
            onChange={(event) => {
              void openFiles([...(event.target.files ?? [])], "replace");
              // Así se puede volver a elegir el mismo archivo después de corregirlo.
              event.target.value = "";
            }}
          />
          <input
            ref={addRef}
            type="file"
            multiple
            accept=".dxf,.pdf,application/dxf,image/vnd.dxf,application/pdf"
            className="sr-only"
            tabIndex={-1}
            aria-label="Añadir archivos DXF o PDF de otras plantas"
            onChange={(event) => {
              void openFiles([...(event.target.files ?? [])], "add");
              event.target.value = "";
            }}
          />
          <div className="flex shrink-0 flex-wrap gap-2">
            {files.length > 0 && !fromExample && fullPlans ? (
              <Button variant="outline" onClick={() => addRef.current?.click()} disabled={reading}>
                <FilePlus2 aria-hidden />
                Añadir planta
              </Button>
            ) : null}
            {files.length === 0 || drawing ? (
              <Link href={drawing ? `/planos/dibujar?plano=${encodeURIComponent(drawing.id)}` : "/planos/dibujar"} className={buttonVariants({ variant: "outline" })}>
                <PencilRuler aria-hidden />
                {drawing ? "Editar el dibujo" : "Dibujar el plano"}
              </Link>
            ) : null}
            <Button onClick={() => replaceRef.current?.click()} loading={reading || planToSpend !== null}>
              <FileUp aria-hidden />
              {files.length > 0 ? "Cambiar de plano" : "Elegir DXF o PDF"}
            </Button>
          </div>
        </div>
        {hasNotice || busy ? (
          <div className="mt-4" ref={feedback} tabIndex={-1} aria-live="polite">
            {planBlocked === "building" ? (
              <UpgradeCard
                title="Varios archivos o plantas: Pro con planos"
                text="Con tu plan puedes abrir un plano de una sola planta. Los edificios por plantas, locales y oficinas van en Pro con planos."
              />
            ) : planBlocked ? (
              <LimitNotice reason={planBlocked} kind="plan" text={fromDrawing && planBlocked === "guest" ? "Con una cuenta gratis puedes ver un plano tuyo en 3D. Tu dibujo sigue guardado en este dispositivo: al volver, ábrelo desde aquí." : undefined} />
            ) : readError || analysisError ? (
              <Notice tone="warn" title="No se ha podido leer el plano">
                {readError ?? analysisError}
                {readError && traceable ? (
                  <>
                    <p className="mt-1.5">Puedes calcarlo encima en unos minutos: con una medida que conozcas queda a escala y se mide igual que los demás.</p>
                    <Link href={TRACE_HREF} onClick={() => leaveForTracing(traceable)} className={cn(buttonVariants({ variant: "outline" }), "mt-3")}>
                      <PencilRuler aria-hidden />
                      Calcarlo
                    </Link>
                  </>
                ) : null}
              </Notice>
            ) : (
              <p role="status">{reading ? "Leyendo el archivo…" : "Analizando el plano…"}</p>
            )}
          </div>
        ) : null}
        {files.length > 1 ? (
          <ul className="mt-4 flex flex-wrap gap-2" aria-label="Archivos que se están midiendo">
            {files.map((file) => (
              <li key={file.id} className="inline-flex min-h-10 items-center gap-1 rounded-control border border-border bg-muted pl-3 text-sm text-foreground">
                <span className="max-w-[14rem] truncate">{file.name}</span>
                <button
                  type="button"
                  aria-label={`Quitar ${file.name}`}
                  onClick={() => removeFile(file.id)}
                  className="grid size-9 place-items-center rounded-control text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
                >
                  <X aria-hidden className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <PdfSummary
          files={files}
          choice={pdfScale}
          other={pdfScaleOther}
          onChoice={(choice) => changePdfScale(choice, pdfScaleOther)}
          onOther={(value) => changePdfScale("other", value)}
          sizeM={building && !busy ? building.floors[0]?.analysis.sizeM ?? null : null}
        />
        <PlanFormatsGuide />
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          ¿No tienes el plano, o solo en papel?{" "}
          <Link href="/planos/dibujar" className="font-medium text-primary-text underline underline-offset-2">
            Dibújalo aquí con las medidas de la obra o calcando una foto
          </Link>
          , también desde el móvil. Si lo dibujas en CAD,{" "}
          <Link href="/planos/bloques" className="font-medium text-primary-text underline underline-offset-2">
            descarga gratis nuestros bloques DXF
          </Link>{" "}
          de electricidad y teleco: se reconocen siempre, sin tener que decir qué es cada símbolo.
        </p>
        {files.length === 0 ? <DrawnPlansList disabled={reading} onOpen={(chosen) => void openDrawing(chosen)} /> : null}
        {files.length === 0 ? <SavedPlansList /> : null}
        <div className="mt-5 border-t border-border pt-4">
          <p id="elegir-ejemplo" className="text-sm text-muted-foreground">¿No tienes un plano a mano? Prueba con uno de ejemplo:</p>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {EXAMPLE_PLANS.map((example: ExamplePlan) => (
              <li key={example.id} className="flex flex-col gap-2 rounded-control border border-border p-3">
                <p className="text-[0.9375rem] font-medium text-foreground">{example.name}</p>
                <p className="text-sm leading-snug text-muted-foreground">{example.description}</p>
                <div className="mt-auto flex flex-wrap gap-2 pt-1">
                  <Button variant="outline" size="compact" disabled={reading} onClick={() => openExample(example.fileName, exampleDxf(example))}>
                    Ver este ejemplo
                  </Button>
                  <Button variant="ghost" size="compact" onClick={() => downloadText(example.fileName, exampleDxf(example), "application/dxf")}>
                    <Download aria-hidden />
                    Descargar DXF
                  </Button>
                </div>
              </li>
            ))}
            {EXAMPLE_BUILDINGS.map((example: ExampleBuilding) => (
              <li key={example.id} className="flex flex-col gap-2 rounded-control border border-border p-3">
                <p className="text-[0.9375rem] font-medium text-foreground">{example.name}</p>
                <p className="text-sm leading-snug text-muted-foreground">{example.description}</p>
                <div className="mt-auto flex flex-wrap gap-2 pt-1">
                  <Button variant="outline" size="compact" disabled={reading} onClick={() => openExample(example.fileName, exampleBuildingDxf(example))}>
                    Ver este ejemplo
                  </Button>
                  <Button variant="ghost" size="compact" onClick={() => downloadText(example.fileName, exampleBuildingDxf(example), "application/dxf")}>
                    <Download aria-hidden />
                    Descargar DXF
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </Card>

      {fullPlans && planId && !busy && (
        <Versiones
          key={`versiones-${planId}`}
          documentId={`plano:${planId}`}
          description="Ajustes y correcciones de este plano. Para volver a usarlos abre los mismos archivos originales."
          value={{ ...planSnapshot, v: SAVED_PLAN_VERSION, files: savedFiles }}
          parse={parseSavedPlan}
          restore={restoreSaved}
        />
      )}
      {planId && files.length > 0 && !fromExample ? (
        <PlanInAccount key={planId} planId={planId} files={savedFiles} snapshot={planSnapshot} onRestore={restoreSaved} onDiscard={discardCorrections} />
      ) : null}

      {building ? (
        <div ref={resultStart} tabIndex={-1} className="flex items-center justify-between gap-2 rounded-control">
          <p className="font-semibold" role="status">{fromExample ? "Plano de ejemplo" : "Mediciones del plano"}</p>
          <a className="py-3 text-sm underline underline-offset-4" href="#elegir-ejemplo">Ver ejemplos</a>
        </div>
      ) : null}
      {analysis && building ? (
        <>
          {/* ----- Resumen ----- */}
          {/* En el móvil, cuatro cifras en una franja: el modelo tiene que verse al abrir el plano. */}
          <div className={cn("grid grid-cols-4 gap-1.5 transition-opacity sm:grid-cols-2 sm:gap-3", fullPlans ? "lg:grid-cols-6" : "lg:grid-cols-4", busy && "opacity-60")} aria-busy={busy}>
            <Tile label="Superficie útil" value={formatNumber(analysis.usefulAreaM2, 1)} unit="m²" />
            <Tile label="Estancias" value={String(analysis.rooms.length)} className={cn(fullPlans && "max-sm:hidden")} />
            <Tile label="Puntos" value={String(wiredPoints)} />
            <Tile label="Circuitos" value={String(analysis.circuits.length)} className={cn(fullPlans && "max-sm:hidden")} />
            {fullPlans ? (
              <>
                <Tile label="Tubo" value={formatNumber(analysis.totals.conduitM, 0)} unit="m" />
                <Tile label="Conductor" value={formatNumber(analysis.totals.cableM, 0)} unit="m" />
              </>
            ) : null}
          </div>
          {fullPlans && exportableUnits(building).length > 0 ? (
            <p className="-mt-1 text-sm leading-snug text-muted-foreground max-sm:hidden">
              Cuando esté bien leído,{" "}
              <a href="#llevar-a-documentos" className="font-semibold text-primary-text underline underline-offset-4">
                haz el papeleo: memoria, boletín y presupuesto
              </a>{" "}
              sin teclear lo medido.
            </p>
          ) : null}

          {/* ----- Modelo ----- */}
          <PlanModel id={MODEL_CARD_ID} building={building} hidden={hidden} onToggleCircuit={toggleCircuit} selection={selection} onSelect={setSelection} editor={fullPlans ? (editor ?? undefined) : undefined} measures={fullPlans} />
          {/* En el móvil el aviso del papeleo va debajo del modelo. */}
          {fullPlans && exportableUnits(building).length > 0 ? (
            <p className="-mt-3 text-sm leading-snug text-muted-foreground sm:hidden">
              Cuando esté bien leído,{" "}
              <a href="#llevar-a-documentos" className="font-semibold text-primary-text underline underline-offset-4">
                haz el papeleo: memoria, boletín y presupuesto
              </a>{" "}
              sin teclear lo medido.
            </p>
          ) : null}

          {/* ----- Correcciones a mano ----- */}
          {!fullPlans ? null : editCount > 0 ? (
            <Notice title="Medición corregida a mano">
              <span className="block">{editsText}</span>
              <Button
                variant="outline"
                size="compact"
                className="mt-2"
                onClick={() => {
                  setSelection(null);
                  if (floorKey !== null) set("edits", { ...settings.edits, [floorKey]: {} });
                }}
              >
                Deshacer todas las correcciones
              </Button>
            </Notice>
          ) : (
            <p className="-mt-3 text-sm leading-relaxed text-muted-foreground">
              ¿Algo mal leído? Toca un punto en el modelo para cambiar qué es, su circuito o su sitio, o quitarlo; con «Añadir punto» pones los que falten. Las estancias se corrigen abajo, en su tarjeta.
            </p>
          )}

          {/* ----- Avisos ----- */}
          {Math.abs(analysis.alignment.angleDeg) >= 0.05 ? (
            <Notice>El plano estaba girado {formatNumber(Math.abs(analysis.alignment.angleDeg), 1)}° y se ha enderezado para medirlo.</Notice>
          ) : null}
          {analysis.warnings.filter((warning) => warning.code !== "manual-edits").map((warning) => (
            <Notice key={warning.code} tone="warn">
              {warning.message}
            </Notice>
          ))}

          {!fullPlans ? (
            <UpgradeCard
              title="Circuitos, metros de cable y lista de material: Pro con planos"
              text="Con tu plan ves el plano en 3D, sus estancias y sus puntos. Los circuitos con sus metros de tubo y conductor, la caída de tensión, la lista de material, las correcciones a mano y el paso a la memoria y al presupuesto van en Pro con planos."
            />
          ) : null}

          {/* ----- Circuitos ----- */}
          {fullPlans && analysis.circuits.length > 0 ? (
            <Card className="overflow-hidden p-4 sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="panel-title">Circuitos</h2>
                <Button variant="outline" size="compact" onClick={() => downloadText("medicion-plano.csv", toCsv(analysis), "text/csv;charset=utf-8")}>
                  <Download aria-hidden />
                  Descargar en Excel (CSV)
                </Button>
              </div>
              <DataTable
                caption="Circuitos de la instalación con sus metros de tubo y de conductor"
                columns={[
                  { header: "Circuito" },
                  { header: "Puntos", numeric: true, className: "max-sm:hidden" },
                  { header: "PIA", numeric: true, title: "Interruptor automático, en amperios", className: "max-sm:hidden" },
                  { header: "Sección", numeric: true, title: "Sección del conductor, en mm²", className: "max-sm:hidden" },
                  { header: "Tubo Ø", numeric: true, title: "Diámetro del tubo, en mm", className: "max-sm:hidden" },
                  { header: "Tubo", numeric: true, title: "Metros de tubo con el margen" },
                  { header: "Conductor", numeric: true, title: "Metros de conductor con el margen", className: "max-sm:hidden" },
                  { header: "Caída", numeric: true, title: "Caída de tensión hasta el punto más alejado" },
                ]}
                rows={analysis.circuits.map((circuit) => ({
                  key: circuit.id,
                  cells: [
                    <span key="name" className="flex items-start gap-2">
                      <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ backgroundColor: circuitColor(circuit.code) }} />
                      <span>
                        {circuit.id}
                        <span className="block text-sm font-normal text-muted-foreground">{circuit.name}</span>
                        <span className="block text-sm font-normal text-muted-foreground sm:hidden">
                          {circuit.pointIds.length} {circuit.pointIds.length === 1 ? "punto" : "puntos"} · {circuit.breakerA} A · {formatNumber(circuit.sectionMm2, circuit.sectionMm2 % 1 === 0 ? 0 : 1)} mm² · tubo
                          de {circuit.conduitMm} mm · {formatNumber(circuit.cableOrderM, 1)} m de conductor
                        </span>
                        {circuit.warnings.map((warning) => (
                          <span key={warning.code} className="mt-1 block text-sm font-normal text-warn-text">
                            {warning.message}
                          </span>
                        ))}
                        <button
                          type="button"
                          onClick={() => showInModel(circuit.id)}
                          className="mt-1 inline-flex min-h-9 items-center gap-1.5 rounded-control text-sm font-medium text-primary underline-offset-4 hover:underline"
                        >
                          <ScanSearch aria-hidden className="size-4" />
                          Ver en el modelo
                        </button>
                        {/* En el móvil el semáforo va aquí: en su columna no cabe. */}
                        <span className="mt-2 block sm:hidden">
                          <StatusLight status={circuit.status} size="sm" />
                        </span>
                      </span>
                    </span>,
                    circuit.pointIds.length,
                    `${circuit.breakerA} A`,
                    <span key="section">
                      {formatNumber(circuit.sectionMm2, circuit.sectionMm2 % 1 === 0 ? 0 : 1)} mm²
                      {circuit.sectionRaised ? <span className="block text-xs font-normal text-warn-text">subida por caída</span> : null}
                    </span>,
                    `${circuit.conduitMm} mm`,
                    `${formatNumber(circuit.conduitOrderM, 1)} m`,
                    `${formatNumber(circuit.cableOrderM, 1)} m`,
                    <span key="drop" className="inline-flex items-center justify-end gap-2">
                      {formatNumber(circuit.dropPercent, 2)} %
                      <StatusLight status={circuit.status} size="sm" className="max-sm:hidden" />
                    </span>,
                  ],
                }))}
              />
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                Los metros llevan sumado el margen del {formatNumber(analysis.options.marginPercent, 0)} % para puntas y conexiones. El conductor cuenta fase, neutro y protección: tres hilos por
                circuito. La caída de tensión se calcula con la intensidad del interruptor automático hasta el punto más alejado y se compara con el 3 % de la instalación interior.
              </p>
            </Card>
          ) : null}

          {/* ----- Material ----- */}
          {fullPlans && analysis.totals.cableBySection.length > 0 ? (
            <Card className="overflow-hidden p-4 sm:p-6">
              <h2 className="panel-title mb-4">Lista de material</h2>
              <DataTable
                caption="Metros de conductor por sección y de tubo por diámetro"
                columns={[{ header: "Material" }, { header: "Metros", numeric: true }]}
                rows={[
                  ...analysis.totals.cableBySection.map((row) => ({
                    key: `cable-${row.sectionMm2}`,
                    cells: [`Conductor de ${formatNumber(row.sectionMm2, row.sectionMm2 % 1 === 0 ? 0 : 1)} mm²`, `${formatNumber(row.meters, 1)} m`],
                  })),
                  ...analysis.totals.conduitByDiameter.map((row) => ({
                    key: `tubo-${row.diameterMm}`,
                    cells: [`Tubo de ${row.diameterMm} mm`, `${formatNumber(row.meters, 1)} m`],
                  })),
                ]}
              />
            </Card>
          ) : null}

          {/* ----- Estancias ----- */}
          {analysis.rooms.length > 0 ? (
            <Card className="overflow-hidden p-4 sm:p-6">
              <h2 className="panel-title mb-4">Estancias</h2>
              <DataTable
                caption="Estancias detectadas con su superficie y sus puntos"
                columns={[
                  { header: "Estancia" },
                  { header: "Superficie", numeric: true },
                  { header: "Luz", numeric: true, title: "Puntos de luz" },
                  { header: "Tomas", numeric: true, title: "Bases de enchufe" },
                  { header: "Otros", numeric: true, title: "Resto de puntos (cocina, lavadora, aire…)", className: "max-sm:hidden" },
                ]}
                rows={analysis.rooms.map((room) => {
                  const counts = pointsByRoom.get(room.id) ?? { lights: 0, sockets: 0, others: 0 };
                  return { key: String(room.id), cells: [room.name, `${formatNumber(room.areaM2, 2)} m²`, counts.lights, counts.sockets, counts.others] };
                })}
              />
              {openAirRooms(analysis.rooms).size > 0 ? (
                <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                  La superficie útil no cuenta las terrazas, los balcones ni los patios.{editor && fullPlans ? " Si alguno está cerrado, elige otro tipo de estancia aquí abajo." : ""}
                </p>
              ) : null}
              {editor && fullPlans ? <RoomsEditor rooms={analysis.rooms} editor={editor} /> : null}
              {analysis.dwelling ? (
                <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                  Con esta superficie y estos puntos, la ITC-BT-25 pide electrificación {analysis.dwelling.gradeName.toLowerCase()}: al menos {formatNumber(analysis.dwelling.minPowerW, 0)} W
                  de potencia prevista y {analysis.dwelling.rcdCount} {analysis.dwelling.rcdCount === 1 ? "interruptor diferencial" : "interruptores diferenciales"}.
                </p>
              ) : null}
            </Card>
          ) : null}
        </>
      ) : null}

      {building && !building.single && !fullPlans ? (
        <UpgradeCard
          title="Edificios por plantas: Pro con planos"
          text={"Este plano es de un edificio (varias plantas, locales u oficinas). Verlo por plantas, con la parte eléctrica y la de teleco, va en Pro con planos." + (unspentPlan !== null ? " Este no ha gastado tu plano gratis: puedes abrir otro de una sola planta." : "")}
        />
      ) : null}
      {building && !building.single && fullPlans ? (
        <BuildingView
          building={building}
          busy={busy}
          floorSettings={settings.floors}
          unitSettings={settings.units}
          onFloorSettings={(key, next) => set("floors", { ...settings.floors, [key]: next })}
          onUnitSettings={(key, next) => set("units", { ...settings.units, [key]: next })}
        />
      ) : null}

      {building && info ? (
        <>
          {/* ----- Plano en PDF y DXF ----- */}
          {fullPlans ? <PlanSheetsCard building={building} drawing={building.single ? drawing : null} id={drawing?.id ?? savedFiles.map((file) => file.name).join("|").slice(0, 200)} name={files.length === 1 ? files[0].name.replace(/\.(dxf|pdf)$/i, "") : "edificio"} /> : null}

          {/* ----- Memoria y presupuesto ----- */}
          {fullPlans ? <PlanHandOff building={building} drawing={building.single ? drawing : null} /> : null}

          {/* ----- Ajustes ----- */}
          <Card className="p-4 sm:p-6">
            <h2 className="panel-title mb-4">Ajustes de la medición</h2>
            <div className="grid gap-5 sm:grid-cols-2">
              <SelectField label="Unidad del dibujo" options={UNIT_OPTIONS} value={settings.unit} onChange={(value) => set("unit", value)} hint={unitHint} />
              <SegmentedField
                label="Los tubos van por"
                options={[
                  { value: "ceiling", label: "El techo" },
                  { value: "floor", label: "El suelo" },
                ]}
                value={settings.routeLevel}
                onChange={(value) => set("routeLevel", value)}
              />
              <NumberField label="Altura de suelo a techo" unit="m" value={settings.ceiling} onChange={(value) => set("ceiling", value)} help="Altura libre de la planta." warning={invalid.ceiling} />
              <NumberField
                label="Margen de cable y tubo"
                unit="%"
                value={settings.margin}
                onChange={(value) => set("margin", value)}
                help="Lo que se añade a lo medido para puntas, conexiones y recortes."
                warning={invalid.margin}
              />
              <NumberField label="Altura del cuadro" unit="m" value={settings.panelHeight} onChange={(value) => set("panelHeight", value)} help="Altura de montaje sobre el suelo." warning={invalid.panelHeight} />
              <NumberField
                label="Altura de los interruptores"
                unit="m"
                value={settings.switchHeight}
                onChange={(value) => set("switchHeight", value)}
                help="Altura de montaje sobre el suelo."
                warning={invalid.switchHeight}
              />
              <NumberField
                label="Altura de las bases de enchufe"
                unit="m"
                value={settings.socketHeight}
                onChange={(value) => set("socketHeight", value)}
                help="Las de baño y cocina se miden a 1,10 m."
                warning={invalid.socketHeight}
              />
              <ToggleField
                label="Leer también las capas apagadas"
                detail="Por defecto se ignoran las capas que están apagadas o inutilizadas en el DXF."
                checked={settings.includeHidden}
                onChange={(value) => set("includeHidden", value)}
              />
              {!building.single ? (
                <>
                  <NumberField
                    label="Altura de suelo a suelo"
                    unit="m"
                    value={settings.floorHeight}
                    onChange={(value) => set("floorHeight", value)}
                    help="De cada planta a la de encima, forjado incluido. Sirve para las subidas entre plantas."
                    warning={invalid.floorHeight}
                  />
                  <NumberField
                    label="Potencia de los servicios generales"
                    unit="W"
                    value={settings.commonServices}
                    onChange={(value) => set("commonServices", value)}
                    help="Ascensor, alumbrado de zonas comunes, grupo de presión… Entra en la previsión de cargas y en su derivación."
                    warning={invalid.commonServices}
                  />
                  {building.units.some((unit) => unit.type === "premises" || unit.type === "office") ? (
                    <>
                      <NumberField
                        label="Puntos de luz por circuito en locales y oficinas"
                        unit="puntos"
                        value={settings.premisesLighting}
                        onChange={(value) => set("premisesLighting", value)}
                        help="Criterio de partida para repartir el alumbrado de locales y oficinas en circuitos (la tabla de viviendas no se aplica)."
                        warning={invalid.premisesLighting}
                      />
                      <NumberField
                        label="Tomas por circuito en locales y oficinas"
                        unit="tomas"
                        value={settings.premisesSockets}
                        onChange={(value) => set("premisesSockets", value)}
                        help="Criterio de partida para repartir las tomas de corriente de locales y oficinas en circuitos."
                        warning={invalid.premisesSockets}
                      />
                    </>
                  ) : null}
                  {building.units.some((unit) => unit.type === "garage" || unit.garageAreaM2 > 0) ? (
                    <div>
                      <SegmentedField
                        label="Ventilación del garaje"
                        options={[
                          { value: "natural", label: "Natural" },
                          { value: "forced", label: "Forzada" },
                        ]}
                        value={settings.garageVentilation}
                        onChange={(value) => set("garageVentilation", value)}
                      />
                      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                        Para su potencia prevista (ITC-BT-10). Si la ventilación forzada es la de evacuar el humo de un incendio, la instrucción pide estudiar la del garaje aparte.
                      </p>
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>

            {info.unknownBlocks.length > 0 ? (
              <details className="mt-6 border-t border-border pt-4">
                <summary className="cursor-pointer py-2.5 text-[0.9375rem] font-medium text-foreground">Bloques sin reconocer ({info.unknownBlocks.length})</summary>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Si alguno es un mecanismo eléctrico, di cuál y se añadirá a la medición. Para no tener que hacerlo en el próximo plano, dibújalo con nuestros{" "}
                  <Link href="/planos/bloques" className="font-medium text-primary-text underline underline-offset-2">
                    bloques DXF gratis
                  </Link>
                  .
                </p>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  {info.unknownBlocks.map((block) => {
                    const drawn = pdfSymbols.get(block.name);
                    const field = (
                      <SelectField
                        key={block.name}
                        className={drawn ? "min-w-0 flex-1" : undefined}
                        label={`${block.name} (${block.count})`}
                        options={[{ value: "none", label: "No es un símbolo eléctrico" }, ...(Object.keys(POINT_KIND_NAMES) as PointKind[]).map((kind) => ({ value: kind, label: POINT_KIND_NAMES[kind] }))]}
                        value={settings.blockKinds[block.name] ?? "none"}
                        onChange={(value) => set("blockKinds", { ...settings.blockKinds, [block.name]: value })}
                        hint={drawn ? "Dibujo sacado del PDF" : `Capa ${block.layer}`}
                      />
                    );
                    return drawn ? (
                      <div key={block.name} className="flex items-start gap-3">
                        <div className="pt-8">
                          <SymbolPreview symbol={drawn} />
                        </div>
                        {field}
                      </div>
                    ) : (
                      field
                    );
                  })}
                </div>
              </details>
            ) : null}

            <details className="mt-6 border-t border-border pt-4">
              <summary className="cursor-pointer py-2.5 text-[0.9375rem] font-medium text-foreground">Capas del plano ({info.layers.length})</summary>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Así se ha entendido cada capa por su nombre. Cámbialo si alguna está mal.</p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {info.layers.map((layer) => (
                  <SelectField
                    key={layer.name}
                    label={layer.name}
                    options={(Object.keys(LAYER_ROLE_NAMES) as LayerRole[]).map((role) => ({ value: role, label: LAYER_ROLE_NAMES[role] }))}
                    value={layer.role}
                    onChange={(value) => set("layerRoles", { ...settings.layerRoles, [layer.name]: value })}
                    hint={`${layer.entities} ${layer.entities === 1 ? "pieza" : "piezas"} de dibujo`}
                  />
                ))}
              </div>
            </details>
          </Card>

          <p className="text-sm leading-relaxed text-muted-foreground">
            La medición sale de lo que hay dibujado: si falta un símbolo o una capa está mal nombrada, el resultado cambia. Revísala siempre contra el plano antes de pedir material. {DISCLAIMER}
          </p>
        </>
      ) : null}
    </div>
  );
}
