"use client";

import {
  Suspense,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Printer, RotateCcw } from "lucide-react";
import { AddButton, IconButton } from "@/components/calculadora/list-buttons";
import { Notice } from "@/components/calculadora/notice";
import { NumberField } from "@/components/calculadora/number-field";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import {
  ToggleField,
  ToggleGroup,
} from "@/components/calculadora/toggle-field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  calculateDwellingCircuits,
  type DwellingCircuitsInput,
} from "@/lib/calc/circuitos-vivienda";
import {
  buildInstallerPlate,
  buildPanelLayout,
  DEFAULT_DEVICE_MODULES,
  DEFAULT_LABEL_HEIGHT_MM,
  DEFAULT_MODULE_WIDTH_MM,
  DEFAULT_RCD_RATING_A,
  DEFAULT_ROW_MODULES,
  dwellingLabelPanel,
  nextCircuitCode,
  ownRcdCount,
  type LabelCircuit,
} from "@/lib/etiquetas/cuadro";
import {
  DEFAULT_DWELLING,
  dwellingFromQuery,
  panelFromQuery,
  type PanelLink,
} from "@/lib/etiquetas/enlace";
import { formatCompact, parseDecimal } from "@/lib/formato";
import {
  PANEL_MARKING,
  STANDARD_BREAKER_RATINGS_A,
  STANDARD_SECTIONS_MM2,
} from "@/lib/normativa/rebt";
import { InstallerPlateCard, LabelSheet, PanelLegend } from "./labels";

/** Lee la vivienda de la dirección (viene de E5) y monta el generador con ella. */
export function PanelLabelsTool() {
  return (
    <Suspense
      fallback={
        <PanelLabelsGenerator
          dwelling={DEFAULT_DWELLING}
          fromLink={false}
          panel={null}
        />
      }
    >
      <FromSearchParams />
    </Suspense>
  );
}

function FromSearchParams() {
  const params = useSearchParams();
  const fromLink = dwellingFromQuery(params);
  const dwelling = fromLink ?? DEFAULT_DWELLING;
  // Desde el simulador de cuadros llega el cuadro entero, ya repartido
  const panel = panelFromQuery(params);
  // La clave vuelve a montar el generador si cambia la vivienda de la dirección.
  return (
    <PanelLabelsGenerator
      key={params.toString()}
      dwelling={dwelling}
      fromLink={fromLink !== null}
      panel={panel}
    />
  );
}

const subscribeNothing = () => () => {};

/** `true` solo en el navegador (para el portal de impresión), sin efectos. */
function useIsClient(): boolean {
  return useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
}

const breakerModulesOptions = [
  { value: "1", label: "1 módulo", detail: "1P+N compacto" },
  { value: "2", label: "2 módulos", detail: "2P" },
] as const;

const MUST_BE_POSITIVE = "Tiene que ser mayor que cero.";
const MUST_BE_COUNT = "Tiene que ser un número entero mayor que cero.";

/** Hoy en AAAA-MM-DD, hora local. */
function today(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function describeDwelling(input: DwellingCircuitsInput): string {
  const equipment = [
    input.electricHeating && "calefacción",
    input.airConditioning && "aire acondicionado",
    input.dryer && "secadora",
    input.automation && "domótica",
    input.evCharging && "recarga de VE",
  ].filter(Boolean);
  return `vivienda de ${formatCompact(input.surfaceM2)} m², ${input.lightPoints} puntos de luz, ${input.generalSockets} tomas generales y ${input.wetSockets} de baño y cocina${equipment.length ? `, con ${equipment.join(", ")}` : ""}`;
}

function PanelLabelsGenerator({
  dwelling,
  fromLink,
  panel,
}: {
  dwelling: DwellingCircuitsInput;
  fromLink: boolean;
  /** Cuadro traído del simulador de cuadros, si se llega desde allí. */
  panel: PanelLink | null;
}) {
  const calculated = useMemo(
    () => calculateDwellingCircuits(dwelling),
    [dwelling],
  );
  // De partida: el cuadro del simulador o, si no, los circuitos de la vivienda
  // con el reparto por diferencial de /cuadro y de la memoria
  const initial = useMemo(
    () =>
      panel
        ? { circuits: panel.circuits, groupSizes: panel.groupSizes }
        : dwellingLabelPanel(calculated.circuits, dwelling.evCharging),
    [calculated, dwelling, panel],
  );
  const source = {
    mainBreakerA: panel?.mainBreakerA ?? calculated.mainBreakerA,
    rcdCount: ownRcdCount(initial.circuits, initial.groupSizes),
    rcdSensitivityMa: calculated.rcdSensitivityMa,
  };
  const isClient = useIsClient();
  const nextId = useRef(1);

  const [circuits, setCircuits] = useState<LabelCircuit[]>(initial.circuits);
  const [mainBreaker, setMainBreaker] = useState(String(source.mainBreakerA));
  const [rcdCount, setRcdCountText] = useState(String(source.rcdCount));
  // Reparto por diferencial de partida: vale mientras no se añadan o quiten circuitos ni cambie el número de diferenciales
  const [linkedSplit, setLinkedSplit] = useState<number[] | null>(
    initial.groupSizes,
  );
  const setRcdCount = (value: string) => {
    setRcdCountText(value);
    setLinkedSplit(null);
  };
  const [rcdRating, setRcdRating] = useState(
    String(panel?.rcdRatingA ?? DEFAULT_RCD_RATING_A),
  );
  const [breakerModules, setBreakerModules] = useState<"1" | "2">(
    String(panel?.breakerModules ?? DEFAULT_DEVICE_MODULES.breaker) as "1",
  );
  const [rowModules, setRowModules] = useState(String(DEFAULT_ROW_MODULES));
  const [moduleWidth, setModuleWidth] = useState(
    String(DEFAULT_MODULE_WIDTH_MM).replace(".", ","),
  );
  const [labelHeight, setLabelHeight] = useState(
    String(DEFAULT_LABEL_HEIGHT_MM),
  );
  const [installer, setInstaller] = useState("");
  const [registration, setRegistration] = useState("");
  // null = sin tocar: se usa la fecha de hoy, que solo se sabe en el navegador
  const [editedDate, setDate] = useState<string | null>(null);
  const todayValue = useSyncExternalStore(subscribeNothing, today, () => "");
  const date = editedDate ?? todayValue;
  const [printStrip, setPrintStrip] = useState(true);
  const [printLegend, setPrintLegend] = useState(true);
  const [printPlate, setPrintPlate] = useState(true);

  const mainBreakerA = parseDecimal(mainBreaker);
  const rcdCountValue = parseDecimal(rcdCount);
  const rcdRatingA = parseDecimal(rcdRating);
  const rowModulesValue = parseDecimal(rowModules);
  const moduleWidthMm = parseDecimal(moduleWidth);
  const labelHeightMm = parseDecimal(labelHeight);

  const positive = (value: number | null) => value !== null && value > 0;
  const wholePositive = (value: number | null) =>
    value !== null && value >= 1 && Number.isInteger(value);
  const valid =
    positive(mainBreakerA) &&
    wholePositive(rcdCountValue) &&
    positive(rcdRatingA) &&
    wholePositive(rowModulesValue) &&
    positive(moduleWidthMm) &&
    positive(labelHeightMm);

  const layout = valid
    ? buildPanelLayout({
        circuits,
        mainBreakerA: mainBreakerA!,
        rcdCount: rcdCountValue!,
        rcdRatingA: rcdRatingA!,
        rcdSensitivityMa: source.rcdSensitivityMa,
        modules: { ...DEFAULT_DEVICE_MODULES, breaker: Number(breakerModules) },
        rowModules: rowModulesValue!,
        groupSizes: linkedSplit ?? undefined,
      })
    : null;
  const plate = buildInstallerPlate({
    installer,
    registration,
    date,
    mainBreakerA: mainBreakerA ?? 0,
  });
  const size = {
    moduleWidthMm: moduleWidthMm ?? DEFAULT_MODULE_WIDTH_MM,
    heightMm: labelHeightMm ?? DEFAULT_LABEL_HEIGHT_MM,
  };
  const rcdDetail = `${formatCompact(rcdRatingA ?? 0)} A · ${formatCompact(source.rcdSensitivityMa)} mA`;
  const nothingToPrint = !printStrip && !printLegend && !printPlate;

  const updateCircuit = (id: string, change: Partial<LabelCircuit>) =>
    setCircuits((list) =>
      list.map((circuit) =>
        circuit.id === id ? { ...circuit, ...change } : circuit,
      ),
    );
  const removeCircuit = (id: string) => {
    setLinkedSplit(null);
    setCircuits((list) => list.filter((circuit) => circuit.id !== id));
  };
  const addCircuit = () => {
    setLinkedSplit(null);
    setCircuits((list) => [
      ...list,
      {
        id: `nuevo-${nextId.current++}`,
        code: nextCircuitCode(list),
        label: "",
        breakerA: 16,
        sectionMm2: 2.5,
      },
    ]);
  };
  const resetCircuits = () => {
    setCircuits(initial.circuits);
    setRcdCountText(String(source.rcdCount));
    setLinkedSplit(initial.groupSizes);
    setMainBreaker(String(source.mainBreakerA));
  };

  const printable = layout ? (
    <div
      style={{ display: "grid", gap: "8mm", color: "#000", background: "#fff" }}
    >
      {printStrip ? (
        <section className="break-inside-avoid">
          <h2 style={{ fontSize: "10pt", fontWeight: 700, margin: "0 0 2mm" }}>
            Etiquetas del cuadro · recortar por la línea de puntos
          </h2>
          <LabelSheet layout={layout} size={size} />
        </section>
      ) : null}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "8mm",
          alignItems: "flex-start",
        }}
      >
        {printLegend ? (
          <section
            className="break-inside-avoid"
            style={{ flex: "1 1 120mm", maxWidth: "170mm" }}
          >
            <h2
              style={{ fontSize: "10pt", fontWeight: 700, margin: "0 0 2mm" }}
            >
              Leyenda del cuadro
            </h2>
            <PanelLegend
              layout={layout}
              mainBreakerA={mainBreakerA!}
              rcdDetail={rcdDetail}
            />
          </section>
        ) : null}
        {printPlate ? (
          <section className="break-inside-avoid">
            <h2
              style={{ fontSize: "10pt", fontWeight: 700, margin: "0 0 2mm" }}
            >
              Placa del instalador
            </h2>
            <InstallerPlateCard plate={plate} />
          </section>
        ) : null}
      </div>
    </div>
  ) : null;

  return (
    <div className="grid gap-6">
      {panel ? (
        <Notice title="Circuitos del simulador de cuadros">
          Salen del cuadro que has montado en{" "}
          <Link
            href="/cuadro"
            className="font-semibold text-primary-text underline-offset-2 hover:underline"
          >
            Cuadro
          </Link>
          , con el mismo reparto por diferencial. Puedes cambiar los nombres y
          los calibres; si añades o quitas circuitos, se reparten otra vez a
          partes iguales (la recarga de coche, C13, sigue sola en el suyo).
        </Notice>
      ) : fromLink ? (
        <Notice title="Circuitos de la calculadora de circuitos">
          Salen de la {describeDwelling(dwelling)}. Puedes cambiar los nombres,
          los calibres y añadir o quitar circuitos.
        </Notice>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-8">
        <Card className="p-4 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="panel-title">
              Circuitos
            </h2>
            <button
              type="button"
              onClick={resetCircuits}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-control px-2 text-sm font-semibold text-primary-text hover:bg-primary-soft"
            >
              <RotateCcw aria-hidden className="size-4" />
              Volver a los de partida
            </button>
          </div>
          <p className="mb-4 text-sm leading-snug text-muted-foreground">
            Escribe lo que pondrá cada etiqueta: por ejemplo «Dormitorios» o
            «Cocina» en lugar del nombre del circuito. Para otra vivienda,
            calcula sus circuitos en{" "}
            <Link
              href="/electricidad/circuitos-vivienda"
              className="font-semibold text-primary-text underline-offset-2 hover:underline"
            >
              circuitos de una vivienda
            </Link>{" "}
            y pulsa «Hacer las etiquetas del cuadro».
          </p>
          <ul className="grid gap-3">
            {circuits.map((circuit) => (
              <CircuitEditor
                key={circuit.id}
                circuit={circuit}
                onChange={(change) => updateCircuit(circuit.id, change)}
                onRemove={() => removeCircuit(circuit.id)}
              />
            ))}
          </ul>
          <div className="mt-4">
            <AddButton onClick={addCircuit}>Añadir circuito</AddButton>
          </div>
        </Card>

        <div className="grid gap-6">
          <Card className="p-4 sm:p-6">
            <h2 className="panel-title mb-4">
              Cuadro
            </h2>
            <div className="grid gap-5 sm:grid-cols-2">
              <NumberField
                label="Interruptor general (IGA)"
                unit="A"
                value={mainBreaker}
                onChange={setMainBreaker}
                suggestions={["25", "32", "40", "50", "63"]}
                help="Calibre del interruptor general automático. Sale del grado de electrificación (25 A básica, 40 A elevada) si no lo cambias."
                warning={
                  mainBreakerA !== null && mainBreakerA <= 0
                    ? MUST_BE_POSITIVE
                    : undefined
                }
              />
              <NumberField
                label="Diferenciales"
                unit="uds"
                value={rcdCount}
                onChange={setRcdCount}
                help="Cuántos diferenciales lleva el cuadro. Como mínimo uno por cada cinco circuitos (ITC-BT-25); si pones menos, se usa el mínimo. De partida, lavadora, calefacción, aire y secadora van juntos en el último, como en Cuadro y en Memorias. Si cambias este número o añades o quitas circuitos, se reparten en orden, lo más igualados posible. La recarga de coche (C13) va siempre sola en el suyo."
                warning={
                  rcdCountValue !== null && !wholePositive(rcdCountValue)
                    ? MUST_BE_COUNT
                    : undefined
                }
              />
              <NumberField
                label="Calibre de los diferenciales"
                unit="A"
                value={rcdRating}
                onChange={setRcdRating}
                suggestions={["25", "40", "63"]}
                help={`Intensidad asignada de los diferenciales, de ${formatCompact(source.rcdSensitivityMa)} mA. Lo normal es que sea igual o mayor que la del IGA.`}
                warning={
                  rcdRatingA !== null && rcdRatingA <= 0
                    ? MUST_BE_POSITIVE
                    : undefined
                }
              />
              <NumberField
                label="Módulos por fila"
                unit="mód"
                value={rowModules}
                onChange={setRowModules}
                suggestions={["12", "14", "18"]}
                help="Módulos de cada carril del cuadro. Las etiquetas se parten en filas sin cortar ningún aparato."
                warning={
                  rowModulesValue !== null && !wholePositive(rowModulesValue)
                    ? MUST_BE_COUNT
                    : undefined
                }
              />
            </div>
            <SegmentedField
              className="mt-5"
              label="Ancho de cada magnetotérmico"
              options={breakerModulesOptions}
              value={breakerModules}
              onChange={setBreakerModules}
            />
            <div className="mt-5 grid gap-5 sm:grid-cols-2">
              <NumberField
                label="Ancho de un módulo"
                unit="mm"
                value={moduleWidth}
                onChange={setModuleWidth}
                suggestions={["17,5", "18"]}
                help="Casi todos los fabricantes usan 17,5 mm (algunos, 18 mm). Mídelo en tu cuadro si no estás seguro."
                warning={
                  moduleWidthMm !== null && moduleWidthMm <= 0
                    ? MUST_BE_POSITIVE
                    : undefined
                }
              />
              <NumberField
                label="Alto de la etiqueta"
                unit="mm"
                value={labelHeight}
                onChange={setLabelHeight}
                suggestions={["10", "12", "14", "18"]}
                help="Alto del hueco para etiquetas de la tapa del cuadro."
                warning={
                  labelHeightMm !== null && labelHeightMm <= 0
                    ? MUST_BE_POSITIVE
                    : undefined
                }
              />
            </div>
          </Card>

          <Card className="p-4 sm:p-6">
            <h2 className="panel-title mb-1">
              Placa del instalador
            </h2>
            <p className="mb-4 text-sm leading-snug text-muted-foreground">
              La pide la {PANEL_MARKING.installerPlate.reference}: nombre o
              marca, fecha de la instalación e intensidad del IGA, fija en el
              cuadro y con caracteres indelebles.
            </p>
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField
                label="Nombre o marca comercial"
                value={installer}
                onChange={setInstaller}
                placeholder="Electricidad García"
              />
              <TextField
                label="N.º de instalador (opcional)"
                value={registration}
                onChange={setRegistration}
                placeholder="No lo pide la ITC"
              />
              <TextField
                label="Fecha de la instalación"
                type="date"
                value={date}
                onChange={setDate}
              />
            </div>
          </Card>
        </div>
      </div>

      <Card className="overflow-hidden p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="panel-title">
            Vista previa a tamaño real
          </h2>
          <Button
            onClick={() => window.print()}
            disabled={!layout || nothingToPrint}
          >
            <Printer aria-hidden className="size-5" />
            Imprimir
          </Button>
        </div>
        <ToggleGroup label="Qué se imprime" className="mb-5">
          <ToggleField
            label="Etiquetas del carril"
            detail="Una tira por fila"
            checked={printStrip}
            onChange={setPrintStrip}
          />
          <ToggleField
            label="Leyenda del cuadro"
            detail="Para la tapa"
            checked={printLegend}
            onChange={setPrintLegend}
          />
          <ToggleField
            label="Placa del instalador"
            detail={PANEL_MARKING.installerPlate.reference}
            checked={printPlate}
            onChange={setPrintPlate}
          />
        </ToggleGroup>

        {layout ? (
          <div className="mb-5 grid gap-3">
            {layout.warnings.map((warning) => (
              <Notice key={warning.code} tone="warn">
                {warning.message}
              </Notice>
            ))}
            {printPlate && plate.missing.length > 0 ? (
              <Notice tone="warn">
                Para la placa falta {plate.missing.join(" y ")}.
              </Notice>
            ) : null}
            <p className="text-sm leading-snug text-muted-foreground">
              {layout.devices.length} aparatos, {layout.totalModules} módulos en{" "}
              {layout.rows.length} {layout.rows.length === 1 ? "fila" : "filas"}
              . Imprime al 100 % (sin «Ajustar a la página») para que cada
              etiqueta mida lo mismo que el aparato.
            </p>
          </div>
        ) : (
          <p className="mb-5 text-[0.9375rem] text-muted-foreground">
            Revisa los datos del cuadro: hay algún campo vacío o que no es
            válido.
          </p>
        )}

        {nothingToPrint ? (
          <p className="text-[0.9375rem] text-muted-foreground">
            Marca al menos una cosa para imprimir.
          </p>
        ) : (
          <div
            className="overflow-x-auto rounded-control border border-border bg-white p-4"
            data-testid="vista-previa"
            tabIndex={0}
            role="group"
            aria-label="Vista previa de las etiquetas"
          >
            {printable}
          </div>
        )}
      </Card>

      {/* Lo que sale en papel: fuera de la página, solo visible al imprimir */}
      {isClient && printable
        ? createPortal(<div data-print-root>{printable}</div>, document.body)
        : null}
    </div>
  );
}

function CircuitEditor({
  circuit,
  onChange,
  onRemove,
}: {
  circuit: LabelCircuit;
  onChange: (change: Partial<LabelCircuit>) => void;
  onRemove: () => void;
}) {
  const id = useId();
  const input =
    "h-12 w-full rounded-control border-[1.5px] border-input bg-card px-3 text-[0.9375rem] text-foreground focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none";
  const breakerOptions = STANDARD_BREAKER_RATINGS_A.includes(
    circuit.breakerA as (typeof STANDARD_BREAKER_RATINGS_A)[number],
  )
    ? STANDARD_BREAKER_RATINGS_A
    : [...STANDARD_BREAKER_RATINGS_A, circuit.breakerA].sort((a, b) => a - b);
  const sectionOptions = STANDARD_SECTIONS_MM2.includes(
    circuit.sectionMm2 as (typeof STANDARD_SECTIONS_MM2)[number],
  )
    ? STANDARD_SECTIONS_MM2
    : [...STANDARD_SECTIONS_MM2, circuit.sectionMm2].sort((a, b) => a - b);
  return (
    <li className="grid grid-cols-[4.75rem_minmax(0,1fr)_auto] gap-2 rounded-control border border-border p-2 sm:grid-cols-[4.75rem_minmax(0,1fr)_5.5rem_6.5rem_auto] sm:border-0 sm:p-0 lg:grid-cols-[4.75rem_minmax(0,1fr)_auto] lg:border lg:p-2 2xl:grid-cols-[4.75rem_minmax(0,1fr)_5.5rem_6.5rem_auto] 2xl:border-0 2xl:p-0">
      <label className="sr-only" htmlFor={`${id}-code`}>
        Código del circuito
      </label>
      <input
        id={`${id}-code`}
        value={circuit.code}
        maxLength={8}
        onChange={(event) => onChange({ code: event.target.value })}
        className={`${input} font-mono font-semibold`}
      />
      <label className="sr-only" htmlFor={`${id}-label`}>
        Texto de la etiqueta de {circuit.code}
      </label>
      <input
        id={`${id}-label`}
        value={circuit.label}
        maxLength={40}
        placeholder="Texto de la etiqueta"
        onChange={(event) => onChange({ label: event.target.value })}
        className={input}
      />
      <IconButton
        label={`Quitar ${circuit.code}`}
        onClick={onRemove}
        className="sm:order-last lg:order-none 2xl:order-last"
      />
      <div className="col-span-3 grid grid-cols-2 gap-2 sm:col-span-1 sm:contents lg:col-span-3 lg:grid 2xl:col-span-1 2xl:contents">
        <label className="sr-only" htmlFor={`${id}-breaker`}>
          Magnetotérmico de {circuit.code}
        </label>
        <select
          id={`${id}-breaker`}
          value={circuit.breakerA}
          onChange={(event) =>
            onChange({ breakerA: Number(event.target.value) })
          }
          className={`${input} font-mono`}
        >
          {breakerOptions.map((rating) => (
            <option key={rating} value={rating}>
              {rating} A
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor={`${id}-section`}>
          Sección de {circuit.code}
        </label>
        <select
          id={`${id}-section`}
          value={circuit.sectionMm2}
          onChange={(event) =>
            onChange({ sectionMm2: Number(event.target.value) })
          }
          className={`${input} font-mono`}
        >
          {sectionOptions.map((section) => (
            <option key={section} value={section}>
              {formatCompact(section)} mm²
            </option>
          ))}
        </select>
      </div>
    </li>
  );
}

function TextField({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: "text" | "date";
}) {
  const id = useId();
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 block text-[0.9375rem] font-medium text-foreground"
      >
        {label}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        maxLength={60}
        onChange={(event) => onChange(event.target.value)}
        className="h-[3.25rem] w-full rounded-control border-[1.5px] border-input bg-card px-3.5 text-[0.9375rem] text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none"
      />
    </div>
  );
}
