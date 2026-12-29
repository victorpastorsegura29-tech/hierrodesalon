import { SelectField } from "./select-field";
import { formatCompact } from "@/lib/formato";
import { DWELLING_CIRCUIT_CODES, dwellingCircuitSpec, type AnyDwellingCircuitCode } from "@/lib/normativa/rebt";

interface CircuitFieldProps {
  /** Circuito elegido, o `undefined` si no se ha indicado. */
  value: AnyDwellingCircuitCode | undefined;
  onChange: (value: AnyDwellingCircuitCode | undefined) => void;
  className?: string;
}

const options = [
  { value: "" as const, label: "Sin indicar" },
  ...DWELLING_CIRCUIT_CODES.map((code) => {
    const { name, sectionMm2 } = dwellingCircuitSpec(code);
    // El mínimo va delante para que se vea aunque el texto no quepa entero en el móvil
    return { value: code, label: `${code} · mín. ${formatCompact(sectionMm2)} mm² · ${name}` };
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
      onChange={(code) => onChange(code === "" ? undefined : code)}
      hint={
        value === undefined
          ? "Cada circuito tiene una sección mínima (ITC-BT-25, tabla 1). Sin indicarlo, no se comprueba."
          : value === "C4"
            ? "Cada toma del C4 puede ir con 2,5 mm² desde una caja de derivación; hasta la caja, 4 mm² (ITC-BT-25, tabla 1)."
            : "Su sección mínima cuenta aunque el cálculo permita menos (ITC-BT-25, tabla 1)."
      }
      className={className}
    />
  );
}
