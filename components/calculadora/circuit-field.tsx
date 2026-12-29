import { SelectField } from "./select-field";
import { formatCompact } from "@/lib/formato";
import { ADDITIONAL_DWELLING_CIRCUITS, DWELLING_CIRCUIT_CODES, dwellingCircuitSpec, type AnyDwellingCircuitCode } from "@/lib/normativa/rebt";

interface CircuitFieldProps {
  /** Circuito elegido, o `undefined` si no se ha indicado. */
  value: AnyDwellingCircuitCode | undefined;
  /** Con el circuito llega su automático de la tabla 1, en A: la caída se calcula con él. */
  onChange: (value: AnyDwellingCircuitCode | undefined, breakerA: number | undefined) => void;
  className?: string;
}

const isAdditional = (code: AnyDwellingCircuitCode): code is keyof typeof ADDITIONAL_DWELLING_CIRCUITS => code in ADDITIONAL_DWELLING_CIRCUITS;

/** Lo que conviene saber de cada elección, bajo el desplegable. */
function hintFor(code: AnyDwellingCircuitCode | undefined): string {
  if (code === undefined) {
    return "Cada circuito tiene una sección mínima (ITC-BT-25, tabla 1). Sin indicarlo, no se comprueba. El C13 va en la calculadora de recarga de vehículo eléctrico.";
  }
  if (code === "C4") return "Cada toma del C4 puede ir con 2,5 mm² desde una caja de derivación; hasta la caja, 4 mm² (ITC-BT-25, tabla 1).";
  if (code === "C12") return "Si es adicional de un C3 o un C4, elige ese: su sección mínima es mayor (ITC-BT-25, tabla 1).";
  return "Su sección mínima cuenta aunque el cálculo permita menos (ITC-BT-25, tabla 1).";
}

const options = [
  { value: "" as const, label: "Sin indicar" },
  ...DWELLING_CIRCUIT_CODES.map((code) => {
    const { name, sectionMm2 } = dwellingCircuitSpec(code);
    // El mínimo va delante para que se vea aunque el texto no quepa entero en el móvil
    return { value: code, label: `${code} · mín. ${formatCompact(sectionMm2)} mm² · ${isAdditional(code) ? `Adicional de ${ADDITIONAL_DWELLING_CIRCUITS[code]}` : name}` };
  }),
];

/**
 * Qué circuito de la vivienda es. La ITC-BT-25 (apdo. 3, tabla 1) da a cada uno
 * una sección mínima, que no se puede bajar aunque el cálculo lo permita.
 */
export function CircuitField({ value, onChange, className }: CircuitFieldProps) {
  return (
    <SelectField
      label="Circuito de la vivienda"
      options={options}
      value={value ?? ""}
      onChange={(code) => (code === "" ? onChange(undefined, undefined) : onChange(code, dwellingCircuitSpec(code).breakerA))}
      hint={hintFor(value)}
      className={className}
    />
  );
}
