import { useState } from "react";
import type { LinePrefill } from "@/lib/enlaces/encadenar";
import type { AnyDwellingCircuitCode, InstallationStretch } from "@/lib/normativa/rebt";
import { AUTO_BREAKER } from "./breaker-field";

/** El circuito del ejemplo con el que se abren las calculadoras: tomas de uso general, 16 A y 2,5 mm². */
const EXAMPLE = { circuit: "C2", breakerA: 16 } as const;

interface DwellingCircuitOptions {
  /** `true` si la pantalla se abre con el ejemplo, y no con datos traídos o guardados. */
  opensWithExample: boolean;
  prefill: LinePrefill | null;
  stretch: InstallationStretch;
  /**
   * Lo demás que se ve en la pantalla, para saber si sigue siendo el ejemplo.
   * También la unidad y lo que se pregunta: al cambiarlos, el cálculo ya se
   * apunta en el historial, y el C2 supuesto no puede ir ahí.
   */
  data: ReadonlyArray<unknown>;
}

/**
 * Circuito de la vivienda y su automático, en las calculadoras de una línea.
 *
 * El ejemplo es un C2, pero solo mientras sea el ejemplo: en cuanto se cambia
 * un dato pasa a «Sin indicar» y ya no vuelve solo. Si el C2 se quedara puesto,
 * a quien calcula un C4 le saldría «Cumple» con el mínimo de otro circuito.
 */
export function useDwellingCircuit({ opensWithExample, prefill, stretch, data }: DwellingCircuitOptions) {
  const [example, setExample] = useState(opensWithExample);
  const [choice, setChoice] = useState<AnyDwellingCircuitCode | undefined>(opensWithExample ? EXAMPLE.circuit : prefill?.circuit);
  const [breaker, setBreaker] = useState(String((opensWithExample ? EXAMPLE.breakerA : prefill?.breakerA) ?? AUTO_BREAKER));

  const key = JSON.stringify(data);
  const [initialKey] = useState(key);
  if (example && key !== initialKey) {
    setExample(false);
    setChoice(undefined);
    setBreaker(AUTO_BREAKER);
  }

  return {
    choice,
    /** El que cuenta en el cálculo: fuera de una vivienda, ninguno. */
    circuit: stretch === "dwelling" ? choice : undefined,
    breaker,
    /** Cada circuito trae su automático: con el que toca por la carga, la caída saldría menor (ITC-BT-25, apdo. 3). */
    chooseCircuit: (code: AnyDwellingCircuitCode | undefined, breakerA: number | undefined) => {
      setExample(false);
      setChoice(code);
      setBreaker(breakerA === undefined ? AUTO_BREAKER : String(breakerA));
    },
    chooseBreaker: (value: string) => {
      if (example) setChoice(undefined);
      setExample(false);
      setBreaker(value);
    },
  };
}
