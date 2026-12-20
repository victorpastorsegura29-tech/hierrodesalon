"use client";

import { useState } from "react";
import {
  LOAD_TYPE_ORDER,
  LOAD_TYPES,
  dischargeMinimumVA,
  loadTypeHint,
  type LoadRule,
  type LoadTypeId,
} from "@/lib/cargas/tipos-de-carga";
import { formatCompact, formatNumber, parseDecimal } from "@/lib/formato";
import { DISCHARGE_LAMP_VA_PER_W, MOTOR_CABLE_CURRENT_FACTOR } from "@/lib/normativa/receptores";
import { Notice } from "./notice";
import { NumberField } from "./number-field";
import { SelectField } from "./select-field";

/** Tipo elegido en el desplegable; "" = ninguno (el cos φ se escribe a mano). */
type LoadTypeChoice = LoadTypeId | "";

const loadTypeOptions: ReadonlyArray<{ value: LoadTypeChoice; label: string }> = [
  { value: "", label: "Elige el aparato (opcional)" },
  ...LOAD_TYPE_ORDER.map((id) => ({ value: id, label: LOAD_TYPES[id].label })),
];

const powerFactorSuggestions = ["1", "0,9", "0,85", "0,8"];

/**
 * Estado del cos φ con su tipo de carga. Elegir un tipo escribe su cos φ
 * típico en el campo; escribir otro número a mano no borra el tipo, porque
 * sigue siendo ese aparato (y sus reglas de la norma siguen valiendo).
 */
export function usePowerFactorField(initialText = "0,9", initialChoice?: string | null) {
  const [text, setText] = useState(initialText);
  const [choice, setChoice] = useState<LoadTypeChoice>(() => LOAD_TYPE_ORDER.find(id => id === initialChoice) ?? "");
  const choose = (next: LoadTypeChoice) => {
    setChoice(next);
    if (next !== "") setText(formatCompact(LOAD_TYPES[next].powerFactor));
  };
  const loadType = choice === "" ? null : LOAD_TYPES[choice];
  return { text, setText, value: parseDecimal(text), choice, choose, loadType, rule: loadType?.rule ?? null };
}

export type PowerFactorFieldState = ReturnType<typeof usePowerFactorField>;

/**
 * Desplegable «Tipo de carga» y, debajo, el campo del cos φ, que se puede
 * seguir escribiendo a mano. Bajo el desplegable se dice de dónde sale el
 * valor y que es orientativo.
 */
export function PowerFactorField({ field, help }: { field: PowerFactorFieldState; help: string }) {
  const cos = field.value;
  return (
    <>
      <SelectField
        label="Tipo de carga"
        options={loadTypeOptions}
        value={field.choice}
        onChange={field.choose}
        hint={loadTypeHint(field.loadType?.id ?? null, cos)}
      />
      <NumberField
        label="Factor de potencia (cos φ)"
        unit=""
        value={field.text}
        onChange={field.setText}
        help={help}
        warning={cos !== null && (cos <= 0 || cos > 1) ? "El cos φ tiene que estar entre 0 y 1." : undefined}
        suggestions={powerFactorSuggestions}
        suggestionsLabel="Valores habituales de cos φ"
      />
    </>
  );
}

const EXAMPLE_LAMPS_W = 1000;

/**
 * Aviso de la regla de la norma que va con el tipo de carga elegido.
 * `extra` añade una frase propia de cada calculadora.
 */
export function LoadRuleNotice({ rule, extra }: { rule: LoadRule | null; extra?: string }) {
  if (rule === "discharge") {
    return (
      <Notice tone="warn" title={`Lámparas de descarga: ${formatCompact(DISCHARGE_LAMP_VA_PER_W)} veces la potencia`}>
        La ITC-BT-44 pide prever la línea para, como mínimo, {formatCompact(DISCHARGE_LAMP_VA_PER_W)} veces la
        potencia de las lámparas, en voltamperios: {formatNumber(EXAMPLE_LAMPS_W, 0)} W de fluorescentes son{" "}
        {formatNumber(dischargeMinimumVA(EXAMPLE_LAMPS_W), 0)} VA. Los LED no son lámparas de descarga.
        {extra ? ` ${extra}` : null}
      </Notice>
    );
  }
  if (rule === "motor") {
    const percent = `${formatCompact(MOTOR_CABLE_CURRENT_FACTOR * 100)} %`;
    return (
      <Notice title={`Motores: ${percent} para la sección`}>
        La ITC-BT-47 pide que el cable de un motor se calcule para el {percent} de su intensidad a plena carga. Con
        varios motores, el {percent} del mayor más la intensidad de los demás.
        {extra ? ` ${extra}` : null}
      </Notice>
    );
  }
  return null;
}
