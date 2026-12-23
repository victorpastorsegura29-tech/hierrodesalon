// Texto explicativo de la calculadora de circuitos mínimos de una vivienda.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).
//
// La tabla y los números de los ejemplos salen de la misma función y de los
// mismos datos normativos que la calculadora, así que nunca se desajustan si
// cambia un valor en /lib/normativa.

import { calculateDwellingCircuits } from "@/lib/calc/circuitos-vivienda";
import type { Faq } from "@/content/preguntas";
import { formatCompact } from "@/lib/formato";
import {
  DWELLING_CIRCUITS,
  DWELLING_RCD,
  ELECTRIFICATION_MIN_POWER_W,
  HIGH_ELECTRIFICATION_SURFACE_M2,
  VOLTAGE_DROP_LIMITS,
  type DwellingCircuitCode,
} from "@/lib/normativa/rebt";

const C = DWELLING_CIRCUITS;
const surfaceLimit = formatCompact(HIGH_ELECTRIFICATION_SURFACE_M2);
const tableCodes = Object.keys(C) as DwellingCircuitCode[];

/** Piso de 110 m² con aire acondicionado y secadora. */
const example = calculateDwellingCircuits({
  surfaceM2: 110,
  lightPoints: 34,
  generalSockets: 22,
  wetSockets: 6,
  electricHeating: false,
  airConditioning: true,
  dryer: true,
  automation: false,
  evCharging: false,
});
const exampleCodes = example.circuits.map((circuit) => circuit.code).join(", ");

export const dwellingCircuitsFaqs: Faq[] = [
  {
    question: "¿Cuántos circuitos tiene como mínimo una vivienda?",
    answer: `Cinco: C1 (iluminación), C2 (tomas de uso general y frigorífico), C3 (cocina y horno), C4 (lavadora, lavavajillas y termo eléctrico) y C5 (tomas de baños y cocina). Son los de la electrificación básica y son obligatorios aunque la vivienda sea pequeña.`,
  },
  {
    question: "¿Cuándo hace falta un segundo circuito de iluminación o de enchufes?",
    answer: `Cuando se supera el máximo de puntos por circuito: más de ${C.C1.maxPoints} puntos de luz obligan a un C6, y más de ${C.C2.maxPoints} tomas de uso general, o una superficie útil mayor de ${surfaceLimit} m², obligan a un C7. En cuanto aparece uno de ellos, la vivienda pasa a electrificación elevada.`,
  },
  {
    question: "¿Cuántos diferenciales hay que poner?",
    answer: `Como mínimo, uno de ${DWELLING_RCD.sensitivityMa} mA por cada ${DWELLING_RCD.circuitsPerRcd} circuitos. Una vivienda con los cinco circuitos básicos puede llevar uno solo; con seis a diez circuitos hacen falta dos. Poner más de los mínimos mejora la continuidad del servicio: si salta uno, no se queda toda la casa sin luz.`,
  },
  {
    question: "¿Se puede dividir el circuito C4 en tres?",
    answer:
      "Sí. La ITC-BT-25 permite desdoblar el C4 en circuitos independientes para la lavadora, el lavavajillas y el termo, cada uno con su propio interruptor automático. Ese desdoblamiento no convierte la electrificación en elevada. La calculadora muestra el C4 como un solo circuito.",
  },
  {
    question: "¿La sección de la tabla vale siempre?",
    answer: `Es la sección mínima. En circuitos largos hay que comprobar la caída de tensión, que en una vivienda no puede pasar del ${formatCompact(VOLTAGE_DROP_LIMITS.dwelling.percent)} %, y subir de sección si hace falta.`,
  },
  {
    question: "¿Qué circuito lleva la vitrocerámica de inducción?",
    answer: `La cocina y el horno van en el C3, con conductor de ${formatCompact(C.C3.sectionMm2)} mm² e interruptor de ${C.C3.breakerA} A. Si la potencia de los aparatos previstos lo exige, se pueden prever circuitos adicionales de ese tipo.`,
  },
];

export function DwellingCircuitsContent() {
  return (
    <>
      <h2>Qué circuitos necesita una vivienda</h2>
      <p>
        La instalación interior de una vivienda se reparte en circuitos independientes, cada uno con su interruptor
        automático en el cuadro. La <strong>ITC-BT-25</strong> del REBT fija cuáles son obligatorios, qué puede
        alimentar cada uno, su sección mínima y cuántos puntos admite. Con esos datos se monta el cuadro general de
        mando y protección.
      </p>
      <p>
        Esta calculadora parte de la superficie, del número de puntos de luz y de tomas y de los equipos previstos, y
        devuelve la lista de circuitos, el grado de electrificación y los diferenciales necesarios.
      </p>

      <h2>Tabla de circuitos de la ITC-BT-25</h2>
      <div className="mb-4 overflow-x-auto" tabIndex={0} role="group" aria-label="Tabla">
        <table className="w-full min-w-[34rem] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th scope="col" className="py-2 pr-3 font-semibold">Circuito</th>
              <th scope="col" className="py-2 pr-3 font-semibold">Uso</th>
              <th scope="col" className="py-2 pr-3 text-right font-semibold">Interruptor</th>
              <th scope="col" className="py-2 pr-3 text-right font-semibold">Sección</th>
              <th scope="col" className="py-2 text-right font-semibold">Puntos máx.</th>
            </tr>
          </thead>
          <tbody>
            {tableCodes.map((code) => (
              <tr key={code} className="border-b border-border last:border-b-0">
                <th scope="row" className="py-2 pr-3 font-mono font-semibold text-foreground">{code}</th>
                <td className="py-2 pr-3">{C[code].name}</td>
                <td className="py-2 pr-3 text-right font-mono">{C[code].breakerA} A</td>
                <td className="py-2 pr-3 text-right font-mono">{formatCompact(C[code].sectionMm2)} mm²</td>
                <td className="py-2 text-right font-mono">{C[code].maxPoints ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>Los circuitos adicionales repiten las características del circuito del que derivan:</p>
      <ul>
        <li>
          <strong>C6:</strong> otro circuito como el C1, por cada {C.C1.maxPoints} puntos de luz.
        </li>
        <li>
          <strong>C7:</strong> otro circuito como el C2, por cada {C.C2.maxPoints} tomas de uso general o si la
          superficie útil supera los {surfaceLimit} m².
        </li>
        <li>
          <strong>C12:</strong> otro circuito como el C5, cuando sus tomas pasan de {C.C5.maxPoints}. También sirve
          para circuitos adicionales del tipo C3 o C4.
        </li>
      </ul>

      <h2>Cómo se cuentan los circuitos</h2>
      <pre tabIndex={0}>{`C6  = ⌈puntos de luz / ${C.C1.maxPoints}⌉ − 1
C7  = ⌈tomas de uso general / ${C.C2.maxPoints}⌉ − 1     (al menos 1 si S > ${surfaceLimit} m²)
C12 = ⌈tomas de baños y cocina / ${C.C5.maxPoints}⌉ − 1

Diferenciales = ⌈número de circuitos / ${DWELLING_RCD.circuitsPerRcd}⌉`}</pre>
      <p>
        El símbolo ⌈ ⌉ significa redondear hacia arriba. A eso se suman los cinco circuitos básicos y uno más por cada
        equipo previsto: calefacción eléctrica (C8), aire acondicionado (C9), secadora (C10) y automatización (C11).
        Si una vivienda unifamiliar tiene previsto un punto de recarga de vehículo eléctrico, la electrificación pasa a
        ser elevada y hace falta además el circuito C13, con su propio diferencial; sus características salen de la
        ITC-BT-52 y la calculadora lo indica aparte.
      </p>

      <h2>Ejemplo resuelto</h2>
      <p>
        Un piso de 110 m² con 34 puntos de luz, 22 tomas de uso general, 6 tomas entre baños y cocina, aire
        acondicionado y secadora.
      </p>
      <pre tabIndex={0}>{`C6  = ⌈34 / ${C.C1.maxPoints}⌉ − 1 = 1
C7  = ⌈22 / ${C.C2.maxPoints}⌉ − 1 = 1
C12 = ⌈6 / ${C.C5.maxPoints}⌉ − 1 = 0

Circuitos: ${exampleCodes}
Total: ${example.totalCircuits} circuitos
Diferenciales: ⌈${example.totalCircuits} / ${DWELLING_RCD.circuitsPerRcd}⌉ = ${example.rcdCount}`}</pre>
      <p>
        La electrificación es <strong>{example.gradeName.toLowerCase()}</strong>, así que la potencia mínima a prever
        es de {formatCompact(example.minPowerW)} W en lugar de los {formatCompact(ELECTRIFICATION_MIN_POWER_W.basic)}{" "}
        W de la básica.
      </p>

      <h2>Errores frecuentes</h2>
      <ul>
        <li>
          <strong>Contar los puntos de luz por estancias.</strong> Lo que cuenta es el número de puntos de luz, no el
          de habitaciones. Un salón con cuatro puntos son cuatro.
        </li>
        <li>
          <strong>Meter el frigorífico en el C5.</strong> La toma del frigorífico es del C2. El C5 es para las bases
          auxiliares de baños y cocina.
        </li>
        <li>
          <strong>Olvidar que el aire acondicionado cambia el grado.</strong> Con C8, C9, C10 o C11 la vivienda es de
          electrificación elevada y la potencia mínima sube.
        </li>
        <li>
          <strong>Poner un solo diferencial con más de {DWELLING_RCD.circuitsPerRcd} circuitos.</strong> Hace falta
          uno, como mínimo, por cada {DWELLING_RCD.circuitsPerRcd}.
        </li>
        <li>
          <strong>Dar por buena la sección mínima sin mirar la longitud.</strong> En tiradas largas manda la caída de
          tensión.
        </li>
      </ul>
    </>
  );
}
