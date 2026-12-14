"use client";

// Medición sobre plano: se sube un DXF, se lee en el propio navegador (el
// archivo no sale del dispositivo) y se enseñan el modelo 3D, los circuitos
// y la lista de cable y tubo. Todo el cálculo está en /lib/planos.

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, Download, FileUp, Map as MapIcon, RotateCcw } from "lucide-react";
import { DataTable } from "@/components/calculadora/data-table";
import { Notice } from "@/components/calculadora/notice";
import { NumberField } from "@/components/calculadora/number-field";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { SelectField } from "@/components/calculadora/select-field";
import { StatusLight } from "@/components/calculadora/status-light";
import { ToggleField } from "@/components/calculadora/toggle-field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DISCLAIMER } from "@/config/sitio";
import { formatNumber, parseDecimal } from "@/lib/formato";
import { analyzePlan, type PlanAnalysis } from "@/lib/planos/analizar";
import { POINT_KIND_NAMES, type LayerRole, type PointKind } from "@/lib/planos/clasificar";
import { decodeDxfBytes, DxfError, parseDxf, type DxfDocument } from "@/lib/planos/dxf";
import { EXAMPLE_PLANS, exampleDxf, type ExamplePlan } from "@/lib/planos/ejemplos";
import { DEFAULT_PLAN_OPTIONS, UNIT_NAMES, type PlanOptions, type PlanUnit } from "@/lib/planos/parametros";
import { cn } from "@/lib/utils";
import { circuitColor } from "./colores";
import { PlanView2D } from "./plan-view-2d";

// El visor 3D pesa (three.js) y solo funciona en el navegador: se carga aparte.
const PlanViewer3D = dynamic(() => import("./plan-viewer-3d"), {
  ssr: false,
  loading: () => <p className="grid h-full place-items-center text-sm text-muted-foreground">Cargando el visor 3D…</p>,
});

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
};

/** Lee un número de un campo; si no vale o se sale del intervalo, devuelve `null`. */
function inRange(raw: string, min: number, max: number): number | null {
  const value = parseDecimal(raw);
  return value !== null && value >= min && value <= max ? value : null;
}

/** Convierte lo escrito en los ajustes en opciones del cálculo, y dice qué campos no valen. */
function toOptions(settings: Settings): { options: Partial<PlanOptions>; invalid: Partial<Record<keyof Settings, string>> } {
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
  return {
    invalid,
    options: {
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
    },
  };
}

/** Descarga un texto como archivo desde el navegador. */
function downloadText(fileName: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Hoja de cálculo (CSV con punto y coma y coma decimal, como lo abre Excel en español). */
function toCsv(analysis: PlanAnalysis): string {
  const number = (value: number, decimals = 2) => value.toFixed(decimals).replace(".", ",");
  const rows: string[][] = [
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
  ];
  const cell = (value: string) => (/[";\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  // El primer carácter (BOM) hace que Excel lea bien los acentos.
  return `﻿${rows.map((row) => row.map(cell).join(";")).join("\r\n")}\r\n`;
}

function Tile({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="rounded-control border border-border bg-card px-3 py-3 sm:px-4">
      <p className="label-instrument text-muted-foreground">{label}</p>
      <p className="mt-1 font-mono text-xl font-semibold text-foreground sm:text-2xl">
        {value}
        {unit ? <span className="ml-1 text-sm font-medium text-muted-foreground">{unit}</span> : null}
      </p>
    </div>
  );
}

export function PlanWorkspace() {
  const [file, setFile] = useState<{ name: string; document: DxfDocument } | null>(null);
  const [settings, setSettings] = useState<Settings>(INITIAL_SETTINGS);
  const [analysis, setAnalysis] = useState<PlanAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  // «Leyendo» es abrir el archivo; «analizando» se deduce de si el último
  // cálculo terminado corresponde al plano y a los ajustes de ahora.
  const [reading, setReading] = useState(false);
  const [computedFor, setComputedFor] = useState<{ file: object; options: object } | null>(null);
  const [view, setView] = useState<"3d" | "2d">("3d");
  const [canUse3D, setCanUse3D] = useState(true);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [resetKey, setResetKey] = useState(0);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const { options, invalid } = useMemo(() => toOptions(settings), [settings]);
  const set = useCallback(<K extends keyof Settings>(key: K, value: Settings[K]) => setSettings((current) => ({ ...current, [key]: value })), []);

  /** Abre un DXF ya leído como texto. */
  const openText = useCallback((name: string, content: string) => {
    try {
      const document = parseDxf(content);
      setError(null);
      setHidden(new Set());
      // Las correcciones de capas y bloques son de cada plano.
      setSettings((current) => ({ ...current, unit: "auto", layerRoles: {}, blockKinds: {} }));
      setFile({ name, document });
    } catch (problem) {
      setFile(null);
      setAnalysis(null);
      setError(problem instanceof DxfError ? problem.message : "No se ha podido leer el archivo. Comprueba que es un DXF guardado como texto.");
    }
  }, []);

  const openFile = useCallback(
    async (chosen: File) => {
      if (chosen.size > MAX_FILE_BYTES) {
        setError("El archivo pesa más de 60 MB. Guarda solo la planta que quieres medir en un DXF aparte y súbelo de nuevo.");
        return;
      }
      setReading(true);
      try {
        openText(chosen.name, decodeDxfBytes(new Uint8Array(await chosen.arrayBuffer())));
      } catch (problem) {
        setFile(null);
        setAnalysis(null);
        setError(problem instanceof DxfError ? problem.message : "No se ha podido leer el archivo.");
      } finally {
        setReading(false);
      }
    },
    [openText],
  );

  const openExample = useCallback((example: ExamplePlan) => openText(example.fileName, exampleDxf(example)), [openText]);

  // El cálculo se lanza un instante después, para que dé tiempo a pintar «Analizando…».
  useEffect(() => {
    if (!file) return;
    const timer = window.setTimeout(() => {
      try {
        setAnalysis(analyzePlan(file.document, options));
        setError(null);
      } catch (problem) {
        setAnalysis(null);
        setError(problem instanceof DxfError ? problem.message : "Ha fallado el análisis de este plano. Si puedes, prueba a exportarlo de nuevo como DXF.");
      } finally {
        setComputedFor({ file, options });
      }
    }, 30);
    return () => window.clearTimeout(timer);
  }, [file, options]);

  const busy = reading || (file !== null && (computedFor?.file !== file || computedFor?.options !== options));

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

  const wiredPoints = analysis ? analysis.points.filter((point) => point.kind !== "panel").length : 0;
  const showing3D = view === "3d" && canUse3D;

  return (
    <div className="grid gap-6">
      {/* ----- Subir el plano ----- */}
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
          const dropped = event.dataTransfer.files[0];
          if (dropped) void openFile(dropped);
        }}
      >
        <h2 className="label-instrument mb-4 text-muted-foreground">Plano</h2>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[0.9375rem] font-medium text-foreground">{file ? file.name : "Sube la planta en formato DXF"}</p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              El plano se lee en tu dispositivo: no se envía a ningún servidor. Si lo tienes en DWG, ábrelo en tu programa de CAD y usa «Guardar como» DXF.
            </p>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept=".dxf,application/dxf,image/vnd.dxf"
            className="sr-only"
            aria-label="Archivo DXF del plano"
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              if (chosen) void openFile(chosen);
              // Así se puede volver a elegir el mismo archivo después de corregirlo.
              event.target.value = "";
            }}
          />
          <Button onClick={() => inputRef.current?.click()} loading={busy} className="shrink-0">
            <FileUp aria-hidden />
            {file ? "Cambiar de plano" : "Elegir archivo DXF"}
          </Button>
        </div>
        <div className="mt-5 border-t border-border pt-4">
          <p className="text-sm text-muted-foreground">¿No tienes un DXF a mano? Prueba con un plano de ejemplo:</p>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {EXAMPLE_PLANS.map((example) => (
              <li key={example.id} className="flex flex-col gap-2 rounded-control border border-border p-3">
                <p className="text-[0.9375rem] font-medium text-foreground">{example.name}</p>
                <p className="text-sm leading-snug text-muted-foreground">{example.description}</p>
                <div className="mt-auto flex flex-wrap gap-2 pt-1">
                  <Button variant="outline" size="compact" onClick={() => openExample(example)}>
                    Ver este ejemplo
                  </Button>
                  <Button variant="ghost" size="compact" onClick={() => downloadText(example.fileName, exampleDxf(example), "application/dxf")}>
                    <Download aria-hidden />
                    Descargar DXF
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </Card>

      {error ? (
        <Notice tone="warn" title="No se ha podido leer el plano">
          {error}
        </Notice>
      ) : null}

      {busy && !analysis ? <p className="text-sm text-muted-foreground">Analizando el plano…</p> : null}

      {analysis ? (
        <>
          {/* ----- Resumen ----- */}
          <div className={cn("grid grid-cols-2 gap-3 transition-opacity lg:grid-cols-6", busy && "opacity-60")} aria-busy={busy}>
            <Tile label="Superficie útil" value={formatNumber(analysis.usefulAreaM2, 1)} unit="m²" />
            <Tile label="Estancias" value={String(analysis.rooms.length)} />
            <Tile label="Puntos" value={String(wiredPoints)} />
            <Tile label="Circuitos" value={String(analysis.circuits.length)} />
            <Tile label="Tubo" value={formatNumber(analysis.totals.conduitM, 0)} unit="m" />
            <Tile label="Conductor" value={formatNumber(analysis.totals.cableM, 0)} unit="m" />
          </div>

          {/* ----- Modelo ----- */}
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-6">
              <h2 className="label-instrument text-muted-foreground">Modelo de la instalación</h2>
              <div className="flex flex-wrap gap-2">
                {canUse3D ? (
                  <>
                    <Button variant={showing3D ? "primary" : "outline"} size="compact" aria-pressed={showing3D} onClick={() => setView("3d")}>
                      <Box aria-hidden />
                      3D
                    </Button>
                    <Button variant={showing3D ? "outline" : "primary"} size="compact" aria-pressed={!showing3D} onClick={() => setView("2d")}>
                      <MapIcon aria-hidden />
                      Planta
                    </Button>
                  </>
                ) : null}
                {showing3D ? (
                  <Button variant="ghost" size="compact" onClick={() => setResetKey((key) => key + 1)}>
                    <RotateCcw aria-hidden />
                    Recolocar
                  </Button>
                ) : null}
              </div>
            </div>
            <div className="h-[22rem] border-y border-border bg-muted/40 sm:h-[32rem]">
              {showing3D ? (
                <PlanViewer3D analysis={analysis} hidden={hidden} resetKey={resetKey} onUnavailable={() => setCanUse3D(false)} />
              ) : (
                <div className="h-full p-2">
                  <PlanView2D analysis={analysis} hidden={hidden} />
                </div>
              )}
            </div>
            <div className="p-4 sm:px-6">
              {showing3D ? <p className="mb-3 text-sm text-muted-foreground">Arrastra para girar el modelo y pellizca (o usa la rueda) para acercarte.</p> : null}
              {!canUse3D ? <p className="mb-3 text-sm text-muted-foreground">Este navegador no puede dibujar en 3D: se muestra la vista en planta.</p> : null}
              {analysis.circuits.length > 0 ? (
                <ul className="flex flex-wrap gap-2" aria-label="Circuitos que se dibujan">
                  {analysis.circuits.map((circuit) => {
                    const shown = !hidden.has(circuit.id);
                    return (
                      <li key={circuit.id}>
                        <button
                          type="button"
                          aria-pressed={shown}
                          onClick={() => toggleCircuit(circuit.id)}
                          className={cn(
                            "inline-flex min-h-10 items-center gap-2 rounded-control border px-3 text-sm font-medium transition-colors",
                            shown ? "border-input bg-card text-foreground" : "border-border bg-muted text-muted-foreground line-through",
                          )}
                        >
                          <span aria-hidden className="size-3 rounded-full" style={{ backgroundColor: shown ? circuitColor(circuit.code) : "transparent", border: `2px solid ${circuitColor(circuit.code)}` }} />
                          {circuit.id}
                          <span className="font-mono text-xs text-muted-foreground">{formatNumber(circuit.conduitM, 1)} m</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
          </Card>

          {/* ----- Avisos ----- */}
          {Math.abs(analysis.alignment.angleDeg) >= 0.05 ? (
            <Notice>El plano estaba girado {formatNumber(Math.abs(analysis.alignment.angleDeg), 1)}° y se ha enderezado para medirlo.</Notice>
          ) : null}
          {analysis.warnings.map((warning) => (
            <Notice key={warning.code} tone="warn">
              {warning.message}
            </Notice>
          ))}

          {/* ----- Circuitos ----- */}
          {analysis.circuits.length > 0 ? (
            <Card className="overflow-hidden p-4 sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="label-instrument text-muted-foreground">Circuitos</h2>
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
          {analysis.totals.cableBySection.length > 0 ? (
            <Card className="overflow-hidden p-4 sm:p-6">
              <h2 className="label-instrument mb-4 text-muted-foreground">Lista de material</h2>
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
              <h2 className="label-instrument mb-4 text-muted-foreground">Estancias</h2>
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
              {analysis.dwelling ? (
                <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                  Con esta superficie y estos puntos, la ITC-BT-25 pide electrificación {analysis.dwelling.gradeName.toLowerCase()}: al menos {formatNumber(analysis.dwelling.minPowerW, 0)} W
                  de potencia prevista y {analysis.dwelling.rcdCount} {analysis.dwelling.rcdCount === 1 ? "interruptor diferencial" : "interruptores diferenciales"}.
                </p>
              ) : null}
            </Card>
          ) : null}

          {/* ----- Ajustes ----- */}
          <Card className="p-4 sm:p-6">
            <h2 className="label-instrument mb-4 text-muted-foreground">Ajustes de la medición</h2>
            <div className="grid gap-5 sm:grid-cols-2">
              <SelectField
                label="Unidad del dibujo"
                options={UNIT_OPTIONS}
                value={settings.unit}
                onChange={(value) => set("unit", value)}
                hint={`Se ha medido en ${UNIT_NAMES[analysis.unit]}${analysis.unitSource === "guessed" ? " (deducido del tamaño del plano)" : analysis.unitSource === "file" ? " (lo dice el archivo)" : ""}. El plano mide ${formatNumber(analysis.sizeM.width, 1)} × ${formatNumber(analysis.sizeM.height, 1)} m.`}
              />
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
            </div>

            {analysis.unknownBlocks.length > 0 ? (
              <details className="mt-6 border-t border-border pt-4">
                <summary className="cursor-pointer text-[0.9375rem] font-medium text-foreground">Bloques sin reconocer ({analysis.unknownBlocks.length})</summary>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Si alguno es un mecanismo eléctrico, di cuál y se añadirá a la medición.</p>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  {analysis.unknownBlocks.map((block) => (
                    <SelectField
                      key={block.name}
                      label={`${block.name} (${block.count})`}
                      options={[{ value: "none", label: "No es un símbolo eléctrico" }, ...(Object.keys(POINT_KIND_NAMES) as PointKind[]).map((kind) => ({ value: kind, label: POINT_KIND_NAMES[kind] }))]}
                      value={settings.blockKinds[block.name] ?? "none"}
                      onChange={(value) => set("blockKinds", { ...settings.blockKinds, [block.name]: value })}
                      hint={`Capa ${block.layer}`}
                    />
                  ))}
                </div>
              </details>
            ) : null}

            <details className="mt-6 border-t border-border pt-4">
              <summary className="cursor-pointer text-[0.9375rem] font-medium text-foreground">Capas del plano ({analysis.layers.length})</summary>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Así se ha entendido cada capa por su nombre. Cámbialo si alguna está mal.</p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {analysis.layers.map((layer) => (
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
