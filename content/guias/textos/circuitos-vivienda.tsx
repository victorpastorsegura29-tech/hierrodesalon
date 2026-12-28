// Guía: circuitos de una vivienda y grado de electrificación.
// BORRADOR pendiente de revisión por el titular. Datos de la tabla 1 de la
// ITC-BT-25 y de la ITC-BT-10 tal como están en /lib/normativa/rebt.ts.

import Link from "next/link";
import { GRADE_CONDITION_LABELS } from "@/lib/calc/grado-electrificacion";
import type { Faq } from "@/content/preguntas";
import { formatCompact } from "@/lib/formato";
import {
  DWELLING_CIRCUITS,
  DWELLING_MAIN_BREAKER_MIN_A,
  DWELLING_RCD,
  ELECTRIFICATION_MIN_POWER_W,
  HIGH_ELECTRIFICATION_SURFACE_M2,
  type DwellingCircuitCode,
} from "@/lib/normativa/rebt";

const BASIC: DwellingCircuitCode[] = ["C1", "C2", "C3", "C4", "C5"];
const HIGH_EXTRA: DwellingCircuitCode[] = ["C8", "C9", "C10", "C11"];
const watts = (value: number) => `${formatCompact(value)} W`;

function CircuitTable({ codes }: { codes: DwellingCircuitCode[] }) {
  return (
    <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
      <table>
        <thead>
          <tr>
            <th scope="col">Circuito</th>
            <th scope="col" className="num">
              Automático
            </th>
            <th scope="col" className="num">
              Sección
            </th>
            <th scope="col" className="num">
              Tubo
            </th>
            <th scope="col" className="num">
              Puntos máx.
            </th>
          </tr>
        </thead>
        <tbody>
          {codes.map((code) => {
            const circuit = DWELLING_CIRCUITS[code];
            return (
              <tr key={code}>
                <th scope="row">
                  {code} · {circuit.name}
                </th>
                <td className="num">{circuit.breakerA} A</td>
                <td className="num">{formatCompact(circuit.sectionMm2)} mm²</td>
                <td className="num">{circuit.conduitMm} mm</td>
                <td className="num">{circuit.maxPoints ?? "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export const faqs: Faq[] = [
  {
    question: "¿Cuántos circuitos lleva una vivienda con electrificación básica?",
    answer: `Cinco: ${BASIC.map((code) => `${code} (${DWELLING_CIRCUITS[code].name.toLowerCase()})`).join(", ")}. Si se pasa del número de puntos de un circuito, se añaden los adicionales C6, C7 o C12.`,
  },
  {
    question: "¿Cuántos diferenciales hacen falta?",
    answer: `Al menos un interruptor diferencial de ${DWELLING_RCD.sensitivityMa} mA por cada ${DWELLING_RCD.circuitsPerRcd} circuitos instalados (ITC-BT-25). Con 7 circuitos, por ejemplo, dos diferenciales. El C13 de la recarga del coche no entra en la cuenta, porque lleva uno solo para él. Y si partes el C4 en circuitos de 16 A, uno para cada aparato, la norma no te pide otro diferencial por eso.`,
  },
  {
    question: `¿La potencia mínima de una vivienda es ${watts(ELECTRIFICATION_MIN_POWER_W.basic)}?`,
    answer: `Es la mínima a prever con electrificación básica (ITC-BT-10). Con electrificación elevada, ${watts(ELECTRIFICATION_MIN_POWER_W.high)}. El promotor puede prever más.`,
  },
];

export function Content() {
  return (
    <>
      <h2>Los dos grados de electrificación</h2>
      <p>
        La ITC-BT-10 distingue dos grados. La <strong>electrificación básica</strong> cubre los usos normales de una
        vivienda y obliga a prever al menos <strong>{watts(ELECTRIFICATION_MIN_POWER_W.basic)}</strong>. La{" "}
        <strong>electrificación elevada</strong> exige al menos <strong>{watts(ELECTRIFICATION_MIN_POWER_W.high)}</strong>.
        En los dos casos el interruptor general automático es de {DWELLING_MAIN_BREAKER_MIN_A} A como mínimo.
      </p>
      <p>Una vivienda pasa a electrificación elevada si se da cualquiera de estas condiciones:</p>
      <ul>
        {Object.values(GRADE_CONDITION_LABELS).map((label) => (
          <li key={label}>{label}.</li>
        ))}
      </ul>

      <h2>Circuitos de la electrificación básica</h2>
      <p>Tabla 1 de la ITC-BT-25 (cobre, PVC, dos conductores y tierra bajo tubo empotrado):</p>
      <CircuitTable codes={BASIC} />
      <p>
        En el C4 cada toma puede ir con 2,5 mm² desde una caja de derivación de 4 mm², como recoge la propia tabla.
      </p>

      <h2>Circuitos que añade la electrificación elevada</h2>
      <CircuitTable codes={HIGH_EXTRA} />
      <p>Y los adicionales, cuando se supera el número de puntos de un circuito básico:</p>
      <ul>
        <li>
          <strong>C6</strong>: otro del tipo C1, por cada {DWELLING_CIRCUITS.C1.maxPoints} puntos de luz.
        </li>
        <li>
          <strong>C7</strong>: otro del tipo C2, por cada {DWELLING_CIRCUITS.C2.maxPoints} tomas o si la superficie útil
          pasa de {formatCompact(HIGH_ELECTRIFICATION_SURFACE_M2)} m².
        </li>
        <li>
          <strong>C12</strong>: otro del tipo C3, C4 o C5; el más habitual, cuando las tomas de baño y cocina pasan de{" "}
          {DWELLING_CIRCUITS.C5.maxPoints}.
        </li>
      </ul>
      <p>
        La recarga del coche eléctrico va en un circuito propio, el C13, con su propio diferencial, que se rige por la ITC-BT-52: lo explica la guía
        del <Link href="/guias/punto-de-recarga-coche-electrico-garaje">punto de recarga en el garaje</Link>.
      </p>

      <h2>Sacar los circuitos de una vivienda concreta</h2>
      <p>
        La <Link href="/electricidad/circuitos-vivienda">calculadora de circuitos de vivienda</Link> pide los puntos de luz,
        las tomas y los equipos, decide el grado y devuelve los circuitos, los diferenciales y la carga prevista de cada
        uno. Desde ahí cada circuito pasa con un toque a la caída de tensión.
      </p>
    </>
  );
}
