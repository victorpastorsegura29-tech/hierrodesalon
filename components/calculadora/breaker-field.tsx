import { SelectField } from "./select-field";
import { STANDARD_BREAKER_RATINGS_A } from "@/lib/normativa/rebt";

/** «El que toca por la carga»: la calculadora elige el menor calibre normalizado. */
export const AUTO_BREAKER = "auto";

/** Calibre elegido, en A, o `undefined` si lo pone la calculadora. */
export function chosenBreaker(value: string): number | undefined {
  return value === AUTO_BREAKER ? undefined : Number(value);
}

interface BreakerFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** Calibre que toca por la carga, en A. */
  autoA: number | null;
  /** Añadido a la ayuda: de dónde sale el calibre. */
  note?: string;
  className?: string;
}

/**
 * Automático de un circuito de vivienda. La ITC-BT-25 (apdo. 3) calcula la
 * caída de tensión con su intensidad nominal, no con la de la carga.
 */
export function BreakerField({ value, onChange, autoA, note, className }: BreakerFieldProps) {
  return (
    <SelectField
      label="Automático del circuito"
      options={[
        { value: AUTO_BREAKER, label: autoA === null ? "El que toca por la carga" : `${autoA} A, el que toca por la carga` },
        ...STANDARD_BREAKER_RATINGS_A.map((rating) => ({ value: String(rating), label: `${rating} A` })),
      ]}
      value={value}
      onChange={onChange}
      hint={`En una vivienda la caída se calcula con la intensidad del automático, no con la de la carga (ITC-BT-25).${note ? ` ${note}` : ""}`}
      className={className}
    />
  );
}
