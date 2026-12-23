// Texto explicativo de la calculadora de potencia, intensidad y tensión.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).
//
// Los números de los ejemplos se calculan con la misma función que la
// calculadora, así que nunca se desajustan.

import { calculatePower } from "@/lib/calc/potencia";
import { LOAD_TYPES } from "@/lib/cargas/tipos-de-carga";
import type { Faq } from "@/content/preguntas";
import { formatCompact, formatNumber } from "@/lib/formato";
import { DISCHARGE_LAMP_VA_PER_W, MOTOR_CABLE_CURRENT_FACTOR } from "@/lib/normativa/receptores";
import { NOMINAL_VOLTAGE } from "@/lib/normativa/rebt";

const U1 = NOMINAL_VOLTAGE.singlePhase;
const U3 = NOMINAL_VOLTAGE.threePhase;

/** Termo de 2.000 W en monofásica, carga resistiva. */
const heater = calculatePower({ solveFor: "current", lineType: "singlePhase", voltageV: U1, powerW: 2000, powerFactor: 1 });

/** Motor trifásico de 7,5 kW con cos φ 0,85. */
const motor = calculatePower({ solveFor: "current", lineType: "threePhase", voltageV: U3, powerW: 7500, powerFactor: 0.85 });

/** Lo mismo que el motor, pero olvidando el cos φ. */
const motorWithoutCos = calculatePower({ solveFor: "current", lineType: "threePhase", voltageV: U3, powerW: 7500, powerFactor: 1 });

/** Potencia que puede dar un magnetotérmico de 25 A en monofásica. */
const breaker = calculatePower({ solveFor: "power", lineType: "singlePhase", voltageV: U1, currentA: 25, powerFactor: 1 });

export const powerFaqs: Faq[] = [
  {
    question: "¿Cuántos amperios son 1 kW?",
    answer: `Depende de la tensión y del cos φ. En monofásica a ${U1} V con cos φ = 1 son ${formatNumber(1000 / U1, 2)} A por cada kilovatio. En trifásica a ${U3} V con cos φ = 1 son ${formatNumber(1000 / (Math.sqrt(3) * U3), 2)} A por kilovatio. Con un cos φ menor que 1, la intensidad sube.`,
  },
  {
    question: "En trifásica, ¿qué tensión pongo: 230 V o 400 V?",
    answer: `La tensión entre fases, que en una red normal es de ${U3} V. La fórmula con √3 ya está pensada para esa tensión. Si pones ${U1} V en una línea trifásica de ${U3} V, la intensidad te saldrá mucho mayor que la real.`,
  },
  {
    question: "¿Qué diferencia hay entre kW y kVA?",
    answer:
      "Los kW miden la potencia activa (P), que es la que hace trabajo útil. Los kVA miden la potencia aparente (S), que es la que de verdad circula por los cables y por la que se dimensionan transformadores y grupos electrógenos. Se relacionan con el cos φ: P = S · cos φ. Con cos φ = 1 coinciden.",
  },
  {
    question: "¿Qué cos φ pongo si no lo sé?",
    answer:
      `Mira primero la placa de características del receptor. Si no la tienes, elige el tipo de carga y se rellena con un valor orientativo: ${formatCompact(LOAD_TYPES.resistive.powerFactor)} en cargas resistivas (calefacción, termo, horno) y halógenas, ${formatCompact(LOAD_TYPES.discharge.powerFactor)} en fluorescentes y en LED de más de 25 W, ${formatCompact(LOAD_TYPES.ledSmall.powerFactor)} en bombillas LED pequeñas y ${formatCompact(LOAD_TYPES.motorSinglePhase.powerFactor)} o ${formatCompact(LOAD_TYPES.motorThreePhase.powerFactor)} en motores. Ante la duda, un valor más bajo da una intensidad mayor, que es el lado seguro para dimensionar.`,
  },
  {
    question: "¿La intensidad que sale es la que tiene que aguantar el cable?",
    answer:
      `Es la intensidad de la carga, que es el punto de partida. Para elegir el cable hay que comparar esa intensidad con la que admite el cable según cómo está instalado, y comprobar además la caída de tensión y la protección. Con un motor, la ITC-BT-47 pide que el cable aguante el ${formatCompact(MOTOR_CABLE_CURRENT_FACTOR * 100)} % de su intensidad a plena carga; con lámparas de descarga, la ITC-BT-44 pide prever ${formatCompact(DISCHARGE_LAMP_VA_PER_W)} veces su potencia en voltamperios. Si calculas la intensidad y eliges ese tipo de carga, la calculadora te da esa cifra.`,
  },
];

export function PowerContent() {
  return (
    <>
      <h2>Cómo se relacionan potencia, intensidad y tensión</h2>
      <p>
        En corriente alterna, la <strong>potencia activa</strong> que consume un receptor depende de tres cosas: la
        tensión a la que está conectado, la intensidad que absorbe y su factor de potencia (cos φ). Si conoces tres de
        esas cuatro magnitudes, la cuarta sale despejando. Es la cuenta más repetida del oficio: saber cuántos amperios
        pide una máquina, qué potencia admite un circuito o qué magnetotérmico corresponde a una carga.
      </p>
      <p>
        Esta calculadora hace las tres conversiones, en monofásica y en trifásica, y además te da la potencia aparente
        y la reactiva.
      </p>

      <h2>Fórmulas</h2>
      <pre tabIndex={0}>{`Monofásica:  P = U · I · cos φ
Trifásica:   P = √3 · U · I · cos φ

Despejando la intensidad:
Monofásica:  I = P / (U · cos φ)
Trifásica:   I = P / (√3 · U · cos φ)`}</pre>
      <ul>
        <li>
          <strong>P</strong>: potencia activa, en vatios (W). 1 kW = 1.000 W.
        </li>
        <li>
          <strong>U</strong>: tensión, en voltios. En monofásica es la tensión entre fase y neutro ({U1} V). En
          trifásica es la tensión entre fases ({U3} V).
        </li>
        <li>
          <strong>I</strong>: intensidad por cada conductor de fase, en amperios.
        </li>
        <li>
          <strong>cos φ</strong>: factor de potencia, entre 0 y 1.
        </li>
        <li>
          <strong>√3</strong>: vale 1,732. Aparece en trifásica porque la potencia se reparte entre tres fases.
        </li>
      </ul>
      <p>La potencia aparente (S, en VA) y la reactiva (Q, en var) salen de la activa y del cos φ:</p>
      <pre tabIndex={0}>{`S = P / cos φ
Q = √(S² − P²)`}</pre>

      <h2>Ejemplos resueltos</h2>
      <h3>Un termo eléctrico en monofásica</h3>
      <p>
        Un termo de 2.000 W a {U1} V. Es una resistencia, así que su cos φ es 1.
      </p>
      <pre tabIndex={0}>{`I = 2.000 / (${U1} · 1) = ${formatNumber(heater.currentA, 2)} A`}</pre>

      <h3>Un motor trifásico</h3>
      <p>
        Un motor de 7,5 kW a {U3} V con cos φ = 0,85.
      </p>
      <pre tabIndex={0}>{`I = 7.500 / (1,732 · ${U3} · 0,85) = ${formatNumber(motor.currentA, 2)} A
S = 7.500 / 0,85 = ${formatNumber(motor.apparentVA, 0)} VA`}</pre>
      <p>
        Si se olvida el cos φ, la cuenta da {formatNumber(motorWithoutCos.currentA, 2)} A: un{" "}
        {formatNumber((1 - motorWithoutCos.currentA / motor.currentA) * 100, 0)} % menos de lo que el motor absorbe en
        realidad.
      </p>

      <h3>Qué potencia admite un circuito</h3>
      <p>
        Un circuito monofásico protegido con un magnetotérmico de 25 A, con carga resistiva, puede alimentar como
        máximo:
      </p>
      <pre tabIndex={0}>{`P = ${U1} · 25 · 1 = ${formatNumber(breaker.powerW, 0)} W`}</pre>

      <h2>Errores frecuentes</h2>
      <ul>
        <li>
          <strong>Usar la fórmula monofásica en una línea trifásica.</strong> Sin el √3, la intensidad sale un 73 % más
          alta de lo que es.
        </li>
        <li>
          <strong>Poner {U1} V en trifásica.</strong> En la fórmula con √3 la tensión es la que hay entre fases: {U3}{" "}
          V.
        </li>
        <li>
          <strong>Olvidar el cos φ en motores.</strong> La intensidad real es mayor que la que sale con cos φ = 1, y el
          cable y la protección se quedan cortos.
        </li>
        <li>
          <strong>Mezclar vatios y kilovatios.</strong> En las fórmulas la potencia va en vatios. La calculadora te
          deja escribirla en kW y la convierte.
        </li>
        <li>
          <strong>Confundir potencia activa y aparente.</strong> Un grupo electrógeno o un transformador de 10 kVA no
          dan 10 kW si la carga tiene un cos φ menor que 1.
        </li>
        <li>
          <strong>Tomar la potencia del motor como potencia eléctrica.</strong> La placa de un motor suele indicar la
          potencia mecánica en el eje. La eléctrica que absorbe es mayor, porque hay que dividir por el rendimiento.
          Lo más fiable es usar la intensidad nominal de la placa.
        </li>
      </ul>

      <h2>Para qué sirve el resultado</h2>
      <p>
        La intensidad es el dato de partida para casi todo lo demás: con ella se elige la sección del cable, se
        comprueba la caída de tensión y se decide el calibre de la protección. Y la potencia que sale de la suma de
        receptores es la base de la previsión de cargas de una vivienda o de un edificio.
      </p>
    </>
  );
}
