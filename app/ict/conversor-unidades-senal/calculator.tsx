"use client";

import { useState } from "react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { NumberField } from "@/components/calculadora/number-field";
import { ResultPanel, type SecondaryValue } from "@/components/calculadora/result-panel";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import {
  convertSignalUnits,
  scalePower,
  signalUnitsInputSchema,
  SIGNAL_UNITS,
  type SignalUnit,
} from "@/lib/calc/unidades-senal";
import { formatCompact, formatNumber, parseDecimal } from "@/lib/formato";
import { RTV_IMPEDANCE_OHM } from "@/lib/normativa/ict";

const unitOptions = SIGNAL_UNITS.map((unit) => ({ value: unit, label: unit }));

/** Tensión eficaz escrita en µV, mV o V según su tamaño. */
function formatVoltage(microvolts: number): string {
  if (microvolts >= 1e6) return `${formatCompact(microvolts / 1e6, 3)} V`;
  if (microvolts >= 1e3) return `${formatCompact(microvolts / 1e3, 3)} mV`;
  return `${formatCompact(microvolts, 3)} µV`;
}

/** Calculadora T5 · Conversor de unidades de señal. El resultado se recalcula al escribir. */
export function SignalUnitsCalculator() {
  const [value, setValue] = useState("60");
  const [from, setFrom] = useState<SignalUnit>("dBµV");
  const [to, setTo] = useState<SignalUnit>("dBm");

  const numeric = parseDecimal(value);
  const parsed = signalUnitsInputSchema.safeParse({ value: numeric, from, to });
  const result = parsed.success ? convertSignalUnits(parsed.data) : null;

  const secondary: SecondaryValue[] = [];
  if (result) {
    const power = scalePower(result.mW);
    const all: Array<{ unit: SignalUnit; text: string }> = [
      { unit: "dBµV", text: `${formatNumber(result.dBuV, 2)} dBµV` },
      { unit: "dBmV", text: `${formatNumber(result.dBmV, 2)} dBmV` },
      { unit: "dBm", text: `${formatNumber(result.dBm, 2)} dBm` },
      { unit: "mW", text: `${formatNumber(power.value, 3)} ${power.unit}` },
    ];
    for (const item of all) {
      if (item.unit !== to) secondary.push({ label: item.unit === "mW" ? "Potencia" : `En ${item.unit}`, value: item.text });
    }
    secondary.push({ label: `Tensión sobre ${RTV_IMPEDANCE_OHM} Ω`, value: formatVoltage(result.microvolts) });
  }

  // Un número escrito que no se puede convertir (0 mW, o un nivel imposible): el porqué, junto al campo
  const problem = numeric !== null && !parsed.success ? parsed.error.issues[0]?.message : undefined;

  return (
    <CalculatorWorkspace
      inputs={parsed.data}
      form={
        <>
          <NumberField
            label="Nivel de señal"
            unit={from}
            value={value}
            onChange={setValue}
            signed={from !== "mW"}
            help="Nivel que quieres convertir. En decibelios puede ser negativo; en mW tiene que ser mayor que cero."
            warning={problem}
          />

          <SegmentedField label="Unidad de partida" options={unitOptions} value={from} onChange={setFrom} />

          <SegmentedField label="Convertir a" options={unitOptions} value={to} onChange={setTo} />

          <p className="text-sm leading-snug text-muted-foreground">
            Las conversiones a dBm y a mW dependen de la impedancia. Aquí se usa la de la red de RTV:{" "}
            <strong className="font-mono font-semibold whitespace-nowrap text-foreground">{RTV_IMPEDANCE_OHM} Ω</strong>.
          </p>
        </>
      }
      result={
        <ResultPanel
          result={result}
          secondary={secondary}
          emptyMessage="Escribe un nivel de señal para ver la conversión."
        />
      }
    />
  );
}
