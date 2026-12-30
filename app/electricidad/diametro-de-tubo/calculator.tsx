"use client";

import { useRef, useState } from "react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { AddButton, IconButton } from "@/components/calculadora/list-buttons";
import { Notice } from "@/components/calculadora/notice";
import { fieldIssue } from "@/components/calculadora/field-issue";
import { NumberField } from "@/components/calculadora/number-field";
import { ResultPanel } from "@/components/calculadora/result-panel";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { calculateConduit, conduitInputSchema } from "@/lib/calc/diametro-tubo";
import { formatCompact, formatNumber, parseDecimal } from "@/lib/formato";
import { CONDUIT_TABLES, type ConduitMounting } from "@/lib/normativa/itc-bt-21";

type Mode = "table" | "fill";

const mountingOptions = (["surface", "embedded", "buried"] as const).map((value) => ({
  value,
  label: value === "surface" ? "Superficie" : value === "embedded" ? "Empotrado" : "Enterrado",
  detail: CONDUIT_TABLES[value].reference.replace("ITC-BT-21, ", ""),
}));

const modeOptions = [
  { value: "table", label: "Por tabla", detail: "conductores iguales" },
  { value: "fill", label: "Por sección ocupada", detail: "cables distintos" },
] as const;

const sectionSuggestions = ["1,5", "2,5", "4", "6", "10", "16", "25"];
const conductorSuggestions = ["2", "3", "4", "5"];

/** Calculadora E11 · Diámetro de tubo. El resultado se recalcula al escribir. */
export function ConduitCalculator() {
  const [mounting, setMounting] = useState<ConduitMounting>("embedded");
  const [mode, setMode] = useState<Mode>("table");
  const [section, setSection] = useState("2,5");
  const [conductors, setConductors] = useState("3");
  const nextId = useRef(2);
  const [cables, setCables] = useState([{ id: 1, diameter: "10", count: "2" }]);

  const raw =
    mode === "table"
      ? { mode, mounting, sectionMm2: parseDecimal(section), conductors: parseDecimal(conductors) }
      : {
          mode,
          mounting,
          cables: cables.map((cable) => ({ outerDiameterMm: parseDecimal(cable.diameter), count: parseDecimal(cable.count) })),
        };
  const parsed = conduitInputSchema.safeParse(raw);
  const outcome = parsed.success ? calculateConduit(parsed.data) : null;
  const result = outcome?.ok ? outcome.result : null;
  const table = CONDUIT_TABLES[mounting];

  return (
    <CalculatorWorkspace
      inputs={parsed.data}
      notice={
        outcome && !outcome.ok ? (
          <Notice tone="warn" title="Fuera de la tabla">
            {outcome.message}
          </Notice>
        ) : undefined
      }
      form={
        <>
          <SegmentedField label="Dónde va el tubo" options={mountingOptions} value={mounting} onChange={setMounting} />
          <SegmentedField label="Cómo calcularlo" options={modeOptions} value={mode} onChange={setMode} />
          {mode === "table" ? (
            <>
              <NumberField
                label="Sección de cada conductor"
                unit="mm²"
                value={section}
                onChange={setSection}
                help="Todos los conductores del tubo con la misma sección. Si son distintas, usa «Por sección ocupada»."
                suggestions={sectionSuggestions}
                suggestionsLabel="Secciones de la tabla en mm²"
                warning={fieldIssue(parsed, "sectionMm2")}
              />
              <NumberField
                label="Número de conductores"
                unit="uds"
                value={conductors}
                onChange={setConductors}
                help="Todos los que van dentro del tubo: fases, neutro y protección. Una línea monofásica con tierra son 3."
                suggestions={conductorSuggestions}
                suggestionsLabel="Número de conductores habitual"
                warning={fieldIssue(parsed, "conductors")}
              />
            </>
          ) : (
            <div className="grid gap-3">
              <p className="text-[0.9375rem] font-medium text-foreground">Cables que van dentro del tubo</p>
              {cables.map((cable, index) => (
                <div key={cable.id} className="flex items-end gap-2">
                  <NumberField
                    className="min-w-0 flex-1"
                    label={`Diámetro exterior del cable ${index + 1}`}
                    unit="mm"
                    value={cable.diameter}
                    onChange={(value) =>
                      setCables((list) => list.map((item) => (item.id === cable.id ? { ...item, diameter: value } : item)))
                    }
                    help="Diámetro exterior del cable con su aislamiento o cubierta. Viene en la ficha del fabricante."
                    warning={fieldIssue(parsed, `cables.${index}.outerDiameterMm`)}
                  />
                  <NumberField
                    className="w-28 shrink-0"
                    label="Cuántos"
                    unit="uds"
                    value={cable.count}
                    onChange={(value) =>
                      setCables((list) => list.map((item) => (item.id === cable.id ? { ...item, count: value } : item)))
                    }
                    help="Número de cables iguales a este."
                    warning={fieldIssue(parsed, `cables.${index}.count`)}
                  />
                  <IconButton
                    label={`Quitar el cable ${index + 1}`}
                    disabled={cables.length === 1}
                    onClick={() => setCables((list) => list.filter((item) => item.id !== cable.id))}
                    className="mb-0.5"
                  />
                </div>
              ))}
              <AddButton onClick={() => setCables((list) => [...list, { id: nextId.current++, diameter: "", count: "1" }])}>
                Añadir otro cable
              </AddButton>
            </div>
          )}
        </>
      }
      result={
        <ResultPanel
          result={result}
          recommendation={
            result
              ? {
                  text:
                    result.kind === "outer"
                      ? `Tubo de ${formatCompact(result.value)} mm de diámetro exterior como mínimo (${table.reference}).`
                      : `La sección interior del tubo debe ser al menos ${formatCompact(table.fillRatioBeyondTable)} veces la que ocupan los cables.`,
                }
              : undefined
          }
          secondary={
            result
              ? result.kind === "outer"
                ? [
                    { label: "Tabla", value: table.reference.replace("ITC-BT-21, ", "") },
                    { label: "Montaje", value: table.name },
                  ]
                : [
                    { label: "Sección de los cables", value: `${formatNumber(result.occupiedMm2 ?? 0, 1)} mm²` },
                    { label: "Sección interior mínima", value: `${formatNumber(result.requiredMm2 ?? 0, 1)} mm²` },
                    { label: "Factor", value: `× ${formatCompact(table.fillRatioBeyondTable)}` },
                  ]
              : []
          }
          emptyMessage={
            outcome && !outcome.ok ? "Fuera de la tabla: mira el aviso de arriba." : "Revisa los datos: hay algún campo vacío o que no es válido."
          }
        />
      }
    />
  );
}

