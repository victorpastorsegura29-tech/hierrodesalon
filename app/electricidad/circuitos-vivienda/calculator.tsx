"use client";

import { useState } from "react";
import Link from "next/link";
import { Tags } from "lucide-react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { DataTable } from "@/components/calculadora/data-table";
import { NumberField } from "@/components/calculadora/number-field";
import {
  ResultPanel,
  type Recommendation,
} from "@/components/calculadora/result-panel";
import {
  ToggleField,
  ToggleGroup,
} from "@/components/calculadora/toggle-field";
import {
  calculateDwellingCircuits,
  dwellingCircuitsInputSchema,
} from "@/lib/calc/circuitos-vivienda";
import { GRADE_CONDITION_LABELS } from "@/lib/calc/grado-electrificacion";
import { dwellingToQuery } from "@/lib/etiquetas/enlace";
import { formatCompact, formatNumber, parseDecimal } from "@/lib/formato";
import {
  DWELLING_CIRCUITS,
  HIGH_ELECTRIFICATION_SURFACE_M2,
} from "@/lib/normativa/rebt";

const MUST_BE_POSITIVE = "Tiene que ser mayor que cero.";
const MUST_BE_COUNT = "Tiene que ser un número entero, sin decimales.";

const columns = [
  { header: "Circuito" },
  { header: "Uso", className: "max-sm:hidden" },
  {
    header: "Uds",
    numeric: true,
    title: "Número de circuitos de este tipo",
    className: "max-sm:hidden",
  },
  {
    header: "PIA",
    numeric: true,
    title: "Calibre del interruptor automático (magnetotérmico)",
  },
  { header: "Sección", numeric: true, title: "Sección mínima del conductor" },
  {
    header: "Máx.",
    numeric: true,
    title: "Número máximo de puntos de luz o de tomas por circuito",
  },
  {
    header: "Tubo",
    numeric: true,
    title: "Diámetro del tubo o conducto",
    className: "max-sm:hidden",
  },
];

/** Calculadora E5 · Circuitos mínimos de una vivienda. El resultado se recalcula al escribir. */
export function DwellingCircuitsCalculator() {
  // Valores por defecto: un piso habitual, para que haya resultado al abrir.
  const [surface, setSurface] = useState("90");
  const [lightPoints, setLightPoints] = useState("20");
  const [generalSockets, setGeneralSockets] = useState("18");
  const [wetSockets, setWetSockets] = useState("5");
  const [electricHeating, setElectricHeating] = useState(false);
  const [airConditioning, setAirConditioning] = useState(false);
  const [dryer, setDryer] = useState(false);
  const [automation, setAutomation] = useState(false);
  const [evCharging, setEvCharging] = useState(false);

  const surfaceM2 = parseDecimal(surface);
  const lights = parseDecimal(lightPoints);
  const general = parseDecimal(generalSockets);
  const wet = parseDecimal(wetSockets);

  const parsed = dwellingCircuitsInputSchema.safeParse({
    surfaceM2,
    lightPoints: lights,
    generalSockets: general,
    wetSockets: wet,
    electricHeating,
    airConditioning,
    dryer,
    automation,
    evCharging,
  });
  const result = parsed.success ? calculateDwellingCircuits(parsed.data) : null;

  let recommendation: Recommendation | undefined;
  if (result) {
    recommendation =
      result.grade === "high"
        ? {
            text: `Electrificación elevada por: ${result.reasons.map((reason) => GRADE_CONDITION_LABELS[reason].toLowerCase()).join("; ")}.`,
          }
        : {
            text: "Electrificación básica: bastan los cinco circuitos obligatorios.",
          };
  }

  const notCount = (value: number | null) =>
    value !== null && (value < 0 || !Number.isInteger(value))
      ? MUST_BE_COUNT
      : undefined;

  return (
    <CalculatorWorkspace
      form={
        <>
          <NumberField
            label="Superficie útil"
            unit="m²"
            value={surface}
            onChange={setSurface}
            help={`Superficie útil de la vivienda. Por encima de ${formatCompact(HIGH_ELECTRIFICATION_SURFACE_M2)} m² hace falta un circuito más de tomas de uso general.`}
            warning={
              surfaceM2 !== null && surfaceM2 <= 0
                ? MUST_BE_POSITIVE
                : undefined
            }
          />

          <NumberField
            label="Puntos de luz"
            unit="uds"
            value={lightPoints}
            onChange={setLightPoints}
            help={`Puntos de luz previstos en toda la vivienda. Cada circuito de iluminación admite ${DWELLING_CIRCUITS.C1.maxPoints} como máximo.`}
            warning={notCount(lights)}
          />

          <NumberField
            label="Tomas de uso general"
            unit="uds"
            value={generalSockets}
            onChange={setGeneralSockets}
            help={`Bases de 16 A de salón, dormitorios, pasillo y demás estancias, incluida la del frigorífico. Cada circuito admite ${DWELLING_CIRCUITS.C2.maxPoints} como máximo.`}
            warning={notCount(general)}
          />

          <NumberField
            label="Tomas de baños y cocina"
            unit="uds"
            value={wetSockets}
            onChange={setWetSockets}
            help={`Bases auxiliares de los baños y del cuarto de cocina (encimera, extractor...). Cada circuito admite ${DWELLING_CIRCUITS.C5.maxPoints} como máximo. No cuentes aquí la cocina, el horno, la lavadora, el lavavajillas ni el termo.`}
            warning={notCount(wet)}
          />

          <ToggleGroup label="Equipos previstos">
            <ToggleField
              label="Calefacción eléctrica"
              detail="Circuito C8"
              checked={electricHeating}
              onChange={setElectricHeating}
            />
            <ToggleField
              label="Aire acondicionado"
              detail="Circuito C9"
              checked={airConditioning}
              onChange={setAirConditioning}
            />
            <ToggleField
              label="Secadora independiente"
              detail="Circuito C10"
              checked={dryer}
              onChange={setDryer}
            />
            <ToggleField
              label="Domótica o seguridad"
              detail="Circuito C11"
              checked={automation}
              onChange={setAutomation}
            />
            <ToggleField
              label="Recarga de vehículo eléctrico"
              detail="Unifamiliar · circuito C13 (ITC-BT-52)"
              checked={evCharging}
              onChange={setEvCharging}
            />
          </ToggleGroup>
        </>
      }
      detailTitle="Tabla de circuitos"
      detail={
        result ? (
          <>
            <DataTable
              caption="Circuitos de la vivienda con su magnetotérmico, sección, número máximo de puntos y tubo"
              columns={columns}
              rows={result.circuits.map((circuit) => ({
                key: circuit.code,
                cells: [
                  <span key="code" className="block">
                    <span className="font-mono">{circuit.code}</span>
                    {/* En el móvil, el uso, las unidades y el tubo van aquí debajo */}
                    <span className="mt-0.5 block text-[0.8125rem] leading-snug font-normal text-muted-foreground sm:hidden">
                      {circuit.name}
                      {circuit.count > 1
                        ? ` · ${circuit.count} circuitos`
                        : ""}{" "}
                      · tubo de {circuit.conduitMm} mm
                    </span>
                  </span>,
                  <span key="use" className="block max-w-[15rem] min-w-[9rem]">
                    {circuit.name}
                    {circuit.reason ? (
                      <span className="block text-xs text-muted-foreground">
                        {circuit.reason}
                      </span>
                    ) : null}
                  </span>,
                  circuit.count,
                  `${circuit.breakerA} A`,
                  `${formatCompact(circuit.sectionMm2)} mm²`,
                  circuit.maxPoints ?? "—",
                  `${circuit.conduitMm} mm`,
                ],
              }))}
            />
            <p className="mt-4 text-sm leading-snug text-muted-foreground">
              PIA: calibre del interruptor automático. Máx.: número máximo de
              puntos de luz o de tomas por circuito. Las secciones son las
              mínimas de la tabla; hay que comprobar además la caída de tensión
              de cada circuito.
            </p>
            {parsed.success ? (
              <Link
                href={`/electricidad/etiquetas-cuadro?${dwellingToQuery(parsed.data)}`}
                className="mt-4 inline-flex min-h-12 items-center gap-2 rounded-control border-[1.5px] border-input bg-card px-4 text-[0.9375rem] font-semibold text-foreground transition-colors hover:bg-muted"
              >
                <Tags aria-hidden className="size-5" />
                Hacer las etiquetas del cuadro
              </Link>
            ) : null}
          </>
        ) : (
          <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">
            Completa los datos para ver la tabla de circuitos.
          </p>
        )
      }
      result={
        <ResultPanel
          result={result}
          recommendation={recommendation}
          secondary={
            result
              ? [
                  {
                    label: "Grado de electrificación",
                    value: result.gradeName,
                  },
                  {
                    label: "Potencia mínima a prever",
                    value: `${formatCompact(result.minPowerW)} W`,
                  },
                  {
                    label: "Intensidad a 230 V",
                    value: `${formatNumber(result.mainBreakerA, 0)} A`,
                  },
                  {
                    label: "Diferenciales (mínimo)",
                    value: `${result.rcdCount} de ${result.rcdSensitivityMa} mA`,
                  },
                ]
              : []
          }
          emptyMessage="Revisa los datos: hay algún campo vacío o con un valor que no es válido."
        />
      }
    />
  );
}
