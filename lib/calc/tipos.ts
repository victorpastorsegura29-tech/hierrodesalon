// Tipos comunes a todas las calculadoras.
// Cada calculadora es una función pura en /lib/calc que recibe los datos y
// devuelve un `CalcResult`: resultado + pasos intermedios + avisos.
// Aquí no puede haber nada de interfaz (ni React ni el navegador).

/** Estado del semáforo de cumplimiento. */
export type ComplianceStatus =
  | "cumple" // verde: dentro del límite normativo
  | "limite" // ámbar: justo en el límite o muy cerca
  | "no-cumple" // rojo: supera el límite
  | "informativo"; // sin límite normativo que comparar

/** Un paso del desarrollo "Ver cálculo paso a paso". */
export interface CalcStep {
  /** Qué se calcula en este paso, en una línea. */
  title: string;
  /** Fórmula con símbolos: "e = 2 · L · P / (γ · S · U)". */
  formula: string;
  /** La misma fórmula con los valores sustituidos. */
  substitution: string;
  /** Resultado del paso ya escrito con su unidad: "5,4 V". */
  result: string;
}

/** Aviso que no bloquea el cálculo (dato poco habitual, recomendación...). */
export interface CalcWarning {
  /** Identificador estable, útil en los tests. */
  code: string;
  message: string;
}

/** Límite normativo con el que se compara el resultado. */
export interface NormativeLimit {
  value: number;
  unit: string;
  /** Texto corto para la interfaz: "Límite en vivienda". */
  label: string;
  /** Artículo de donde sale: "ITC-BT-19". */
  reference: string;
}

/** Lo que devuelve toda calculadora. */
export interface CalcResult {
  /** Valor principal con precisión completa (se redondea solo al mostrar). */
  value: number;
  unit: string;
  /** Decimales con los que se muestra el valor principal. */
  decimals: number;
  /**
   * Si es `true`, el valor se muestra sin ceros de relleno (6 y no 6,0) y
   * `decimals` pasa a ser el máximo de decimales.
   */
  compactValue?: boolean;
  /** Nombre de la magnitud: "Caída de tensión". */
  label: string;
  status: ComplianceStatus;
  /**
   * Lo que falta por comprobar cuando todo lo demás cumple, dentro de una frase:
   * "el mínimo del circuito". Va con `status: "informativo"`: quien no conozca
   * este campo (una copia de la web guardada sin conexión, por ejemplo) no dice
   * que cumple, y puede leer lo guardado.
   */
  pending?: string;
  limit?: NormativeLimit;
  steps: CalcStep[];
  warnings: CalcWarning[];
  /** Versión de los datos normativos con la que se hizo el cálculo. */
  normativeVersion: string;
}
