"use client";

import { useState } from "react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { FromQuery } from "@/components/calculadora/from-query";
import { fieldIssue } from "@/components/calculadora/field-issue";
import { NumberField } from "@/components/calculadora/number-field";
import { ResultPanel, type SecondaryValue } from "@/components/calculadora/result-panel";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { POWER_UNITS, usePowerField } from "@/components/calculadora/use-power-field";
import { calculateCompensation, compensationInputSchema, type CompensationResult } from "@/lib/calc/factor-potencia";
import { readSavedFields, savedFieldsQuery, savedOption } from "@/lib/enlaces/campos-guardados";
import { formatCompact, formatNumber, parseDecimal } from "@/lib/formato";
import { CAPACITOR_RULES, REACTIVE_BILLING } from "@/lib/normativa/reactiva";

const lineOptions = [
  { value: "threePhase", label: "Trifásica", detail: "400 V" },
  { value: "singlePhase", label: "Monofásica", detail: "230 V" },
] as const;
const sourceOptions = [
  { value: "power", label: "Potencia y cos φ", detail: "medidos o de placa" },
  { value: "bill", label: "Con la factura", detail: "consumos del mes" },
] as const;
const mountingOptions = [
  { value: "automatic", label: "Automática", detail: "para toda la instalación" },
  { value: "fixed", label: "Fija", detail: "junto a su receptor" },
] as const;

const start = {
  line: "threePhase",
  source: "power",
  power: "40",
  powerUnit: "kW",
  cos: "0,8",
  active: "8000",
  reactive: "6000",
  hours: "200",
  target: "0,95",
  mounting: "automatic",
  step: "2,5",
};
type Fields = typeof start;

function fromSaved(saved: Record<string, string | undefined>): Fields {
  return {
    ...start,
    ...Object.fromEntries((["power", "cos", "active", "reactive", "hours", "target", "step"] as const).map((key) => [key, saved[key] ?? start[key]])),
    line: savedOption(saved.line, ["threePhase", "singlePhase"], "threePhase"),
    source: savedOption(saved.source, ["power", "bill"], "power"),
    powerUnit: savedOption(saved.powerUnit, POWER_UNITS, "kW"),
    mounting: savedOption(saved.mounting, ["automatic", "fixed"], "automatic"),
  };
}

/** Calculadora E7 · Corrección del factor de potencia. Los datos pueden venir de un cálculo guardado. */
export function CompensationCalculator() {
  return (
    <FromQuery fallback={<CompensationForm />}>
      {(params) => {
        const saved = readSavedFields(params);
        return <CompensationForm initial={saved ? fromSaved(saved) : undefined} />;
      }}
    </FromQuery>
  );
}

function CompensationForm({ initial }: { initial?: Fields }) {
  const [fields, setFields] = useState<Fields>(initial ?? start);
  const power = usePowerField(fields.power, fields.powerUnit === "W" ? "W" : "kW");
  const set = (key: keyof Fields) => (value: string) => setFields((current) => ({ ...current, [key]: value }));
  const { source, mounting } = fields;

  const parsed = compensationInputSchema.safeParse({
    lineType: fields.line,
    load:
      source === "bill"
        ? { kind: "bill", activeKwh: parseDecimal(fields.active), reactiveKvarh: parseDecimal(fields.reactive), hours: parseDecimal(fields.hours) }
        : { kind: "power", powerW: power.watts, powerFactor: parseDecimal(fields.cos) },
    targetPowerFactor: parseDecimal(fields.target),
    stepKvar: parseDecimal(fields.step),
  });
  const result = parsed.success ? calculateCompensation(parsed.data) : null;

  const { active, reactive, hours, line, target, step } = fields;
  const reopenQuery = savedFieldsQuery({
    line,
    source,
    target,
    mounting,
    step,
    ...(source === "bill" ? { active, reactive, hours } : { power: power.text, powerUnit: power.unit, cos: fields.cos }),
  });

  return (
    <CalculatorWorkspace
      inputs={parsed.data}
      origin={initial ? "Guardado" : "Ejemplo"}
      clearExample={() => {
        power.setText("");
        setFields((current) => ({ ...current, cos: "", active: "", reactive: "", hours: "" }));
      }}
      form={
        <>
          <SegmentedField label="Instalación" options={lineOptions} value={fields.line as "threePhase" | "singlePhase"} onChange={set("line")} />
          <SegmentedField label="De dónde sacas los datos" options={sourceOptions} value={source as "power" | "bill"} onChange={set("source")} />
          {source === "bill" ? (
            <>
              <div className="grid gap-5 sm:grid-cols-2 sm:gap-4">
                <NumberField label="Energía activa del mes" unit="kWh" value={active} onChange={set("active")} help="La suma de todos los periodos de la factura." warning={fieldIssue(parsed, "load.activeKwh")} />
                <NumberField
                  label="Energía reactiva del mes"
                  unit="kVArh"
                  value={reactive}
                  onChange={set("reactive")}
                  help="La suma de la reactiva medida en todos los periodos, no solo la que te cobran."
                  warning={fieldIssue(parsed, "load.reactiveKvarh")}
                />
              </div>
              <NumberField
                label="Horas de funcionamiento al mes"
                unit="h"
                value={hours}
                onChange={set("hours")}
                help="Horas en que la instalación trabaja de verdad. Una jornada de 8 h durante 22 días son 176 h."
                suggestions={["176", "352", "730"]}
                suggestionsLabel="Horas habituales al mes"
                warning={(parseDecimal(hours) ?? 0) > 744 ? "Un mes tiene como mucho 744 horas." : fieldIssue(parsed, "load.hours")}
              />
            </>
          ) : (
            <>
              <NumberField
                label="Potencia que funciona a la vez"
                unit={power.unit}
                unitOptions={POWER_UNITS}
                onUnitChange={power.changeUnit}
                value={power.text}
                onChange={power.setText}
                help="Potencia activa de los receptores que trabajan al mismo tiempo."
                warning={fieldIssue(parsed, "load.powerW")}
              />
              <NumberField
                label="cos φ actual"
                unit="cos φ"
                value={fields.cos}
                onChange={set("cos")}
                help="El que mide el analizador de redes o el contador, o el de la placa del motor."
                suggestions={["0,7", "0,75", "0,8", "0,85", "0,9"]}
                suggestionsLabel="Factores de potencia habituales"
                warning={(parseDecimal(fields.cos) ?? 0) > 1 ? "El factor de potencia no puede ser mayor que 1." : fieldIssue(parsed, "load.powerFactor")}
              />
            </>
          )}
          <NumberField
            label="cos φ que quieres conseguir"
            unit="cos φ"
            value={target}
            onChange={set("target")}
            help="Con 0,95 dejas de pagar reactiva en la factura."
            suggestions={["0,9", "0,95", "0,98"]}
            suggestionsLabel="Factores de potencia que se suelen buscar"
            warning={(parseDecimal(target) ?? 0) > 1 ? "El factor de potencia no puede ser mayor que 1." : fieldIssue(parsed, "targetPowerFactor")}
          />
          <SegmentedField label="Batería de condensadores" options={mountingOptions} value={mounting as "automatic" | "fixed"} onChange={set("mounting")} />
          <NumberField
            label={mounting === "fixed" ? "Tamaños de condensador, de" : "Escalón de la batería"}
            unit="kvar"
            value={step}
            onChange={set("step")}
            help="El resultado se redondea a escalones enteros. Mira en el catálogo del fabricante los que tiene."
            suggestions={["1", "2,5", "5", "10", "12,5", "25"]}
            suggestionsLabel="Escalones de catálogo en kvar"
            warning={fieldIssue(parsed, "stepKvar")}
          />
        </>
      }
      result={
        <ResultPanel
          result={result}
          reopenQuery={reopenQuery}
          recommendation={result ? { text: recommend(result, mounting === "fixed") } : undefined}
          secondary={result ? secondaryValues(result, fields.line === "threePhase") : []}
          emptyMessage="Revisa los datos: hay algún campo vacío o que no es válido."
        />
      }
    />
  );
}

function recommend(result: CompensationResult, fixed: boolean): string {
  if (result.neededKvar === 0) return `Ya tienes un cos φ de ${formatNumber(result.powerFactor, 2)}. No hace falta corregirlo.`;
  if (result.bankKvar === 0) return "Elige un escalón más pequeño para saber qué batería poner.";
  const bank = `${formatCompact(result.bankKvar, 2)} kvar`;
  const final = `El cos φ queda en ${formatNumber(result.finalPowerFactor, 2)}.`;
  return fixed
    ? `Condensador de ${bank}, conectado y desconectado con el mismo interruptor que su receptor. ${final}`
    : `Batería automática de ${bank}${result.bankSteps > 1 ? ` en ${result.bankSteps} escalones` : ""}. ${final}`;
}

function secondaryValues(result: CompensationResult, threePhase: boolean): SecondaryValue[] {
  const { bill, switchgearA } = result;
  const billing = bill
    ? [
        { label: `Reactiva que pagas ahora (precios de ${REACTIVE_BILLING.year})`, value: `${formatNumber(bill.before.cost, 2)} €/mes` },
        ...(result.bankKvar > 0 ? [{ label: `Reactiva con la batería (precios de ${REACTIVE_BILLING.year})`, value: `${formatNumber(bill.after.cost, 2)} €/mes` }] : []),
      ]
    : [];
  if (result.bankKvar === 0) return [{ label: "cos φ actual", value: formatNumber(result.powerFactor, 2) }, ...billing];
  return [
    { label: "Batería recomendada", value: `${formatCompact(result.bankKvar, 2)} kvar` },
    { label: "cos φ, antes y después", value: `${formatNumber(result.powerFactor, 2)} → ${formatNumber(result.finalPowerFactor, 2)}` },
    { label: "Intensidad de la línea", value: `${formatNumber(result.currentBeforeA, 1)} → ${formatNumber(result.currentAfterA, 1)} A` },
    ...billing,
    { label: "Intensidad de la batería", value: `${formatNumber(result.bankCurrentA, 1)} A` },
    {
      label: `Aparamenta para (${formatCompact(CAPACITOR_RULES.switchgearFactor.min)} a ${formatCompact(CAPACITOR_RULES.switchgearFactor.max)} · In)`,
      value: `${formatNumber(switchgearA.min, 1)} a ${formatNumber(switchgearA.max, 1)} A`,
    },
    { label: threePhase ? "Capacidad por fase (triángulo)" : "Capacidad", value: `${formatNumber(result.capacitanceUf, 0)} µF` },
  ];
}
