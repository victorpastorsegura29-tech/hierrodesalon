// Guía: longitud máxima de cada circuito de una vivienda por caída de tensión.
// BORRADOR pendiente de revisión por el titular. Las cifras salen de
// calculateMaxLength y de la tabla 1 de la ITC-BT-25 (/lib/normativa/rebt.ts).

import Link from "next/link";
import { calculateMaxLength } from "@/lib/calc/caida-tension";
import type { Faq } from "@/content/preguntas";
import { formatCompact, formatNumber } from "@/lib/formato";
import { CONDUCTIVITY, DWELLING_CIRCUITS, NOMINAL_VOLTAGE, VOLTAGE_DROP_LIMITS, type DwellingCircuitCode } from "@/lib/normativa/rebt";

const limit = VOLTAGE_DROP_LIMITS.dwelling.percent;
const CIRCUITS: DwellingCircuitCode[] = ["C1", "C2", "C3", "C4", "C5", "C8", "C9", "C10"];
const SECTIONS = [1.5, 2.5, 4, 6, 10];

const maxLength = (sectionMm2: number, currentA: number) =>
  calculateMaxLength({
    lineType: "singlePhase",
    load: { kind: "current", currentA, powerFactor: 1 },
    sectionMm2,
    material: "copper",
    insulation: "PVC",
    stretch: "dwelling",
  });

const circuitLength = (code: DwellingCircuitCode) => maxLength(DWELLING_CIRCUITS[code].sectionMm2, DWELLING_CIRCUITS[code].breakerA).maxLengthM;
/** Metros por amperio: la longitud máxima con 1 A. Dividida por la intensidad da la longitud máxima. */
const amperesMetres = (sectionMm2: number) => maxLength(sectionMm2, 1).maxLengthM;
const maxDropV = maxLength(2.5, 1).maxDropV;

export const faqs: Faq[] = [
  {
    question: "¿Cuál es la longitud máxima de un circuito de 1,5 mm² de alumbrado?",
    answer: `Con su automático de ${DWELLING_CIRCUITS.C1.breakerA} A y el ${formatCompact(limit)} % de una vivienda, unos ${formatNumber(circuitLength("C1"), 1)} m hasta el punto de luz más alejado (cobre, PVC, monofásica).`,
  },
  {
    question: "¿Y la de un circuito de 2,5 mm² de enchufes?",
    answer: `Con ${DWELLING_CIRCUITS.C2.breakerA} A, unos ${formatNumber(circuitLength("C2"), 1)} m. Si la toma más alejada está más lejos, se sube a 4 mm² o se parte el circuito.`,
  },
  {
    question: "¿Estas longitudes valen para un local o una nave?",
    answer: `No del todo: fuera de las viviendas el límite es del ${formatCompact(VOLTAGE_DROP_LIMITS.otherLighting.percent)} % en alumbrado y del ${formatCompact(VOLTAGE_DROP_LIMITS.otherPower.percent)} % en los demás usos, así que en fuerza se llega más lejos. Calcúlalo en la calculadora eligiendo el tramo.`,
  },
];

export function Content() {
  return (
    <>
      <h2>Longitud máxima de cada circuito de una vivienda</h2>
      <p>
        Con la sección y el automático que fija la tabla 1 de la ITC-BT-25 para cada circuito, esta es la distancia máxima
        del cuadro al punto más alejado para no pasar del {formatCompact(limit)} % de caída que permite la ITC-BT-19 en una
        vivienda. Cobre, PVC, monofásica a {NOMINAL_VOLTAGE.singlePhase} V, cos φ = 1 y la intensidad del automático (el
        lado seguro).
      </p>
      <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">Circuito</th>
              <th scope="col" className="num">
                Sección
              </th>
              <th scope="col" className="num">
                Automático
              </th>
              <th scope="col" className="num">
                Longitud máxima
              </th>
            </tr>
          </thead>
          <tbody>
            {CIRCUITS.map((code) => (
              <tr key={code}>
                <th scope="row">
                  {code} · {DWELLING_CIRCUITS[code].name}
                </th>
                <td className="num">{formatCompact(DWELLING_CIRCUITS[code].sectionMm2)} mm²</td>
                <td className="num">{DWELLING_CIRCUITS[code].breakerA} A</td>
                <td className="num">{formatNumber(circuitLength(code), 1)} m</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>La regla rápida: metros por amperio</h2>
      <p>
        En monofásica, la longitud máxima por la intensidad es un número fijo para cada sección:
      </p>
      <pre tabIndex={0}>{`L máx · I = e máx · γ · S / 2      (cos φ = 1)
e máx = ${formatCompact(limit)} % de ${NOMINAL_VOLTAGE.singlePhase} V = ${formatNumber(maxDropV, 2)} V   ·   γ = ${CONDUCTIVITY.copper[70]} m/(Ω·mm²)`}</pre>
      <p>Divide el valor de la tabla por la intensidad de tu línea y te sale la longitud máxima en metros.</p>
      <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">Sección (cobre, PVC)</th>
              <th scope="col" className="num">
                Metros × amperios
              </th>
              <th scope="col" className="num">
                Con 10 A
              </th>
              <th scope="col" className="num">
                Con 16 A
              </th>
            </tr>
          </thead>
          <tbody>
            {SECTIONS.map((sectionMm2) => (
              <tr key={sectionMm2}>
                <th scope="row">{formatCompact(sectionMm2)} mm²</th>
                <td className="num">{formatNumber(amperesMetres(sectionMm2), 0)} m·A</td>
                <td className="num">{formatNumber(amperesMetres(sectionMm2) / 10, 1)} m</td>
                <td className="num">{formatNumber(amperesMetres(sectionMm2) / 16, 1)} m</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Por ejemplo, un 4 mm² con 20 A: {formatNumber(amperesMetres(4), 0)} / 20 = {formatNumber(amperesMetres(4) / 20, 1)} m.
        La tabla no dice si la sección aguanta esa intensidad: por ejemplo, un 1,5 mm² con 16 A puede no valer según cómo vaya
        instalado.
      </p>

      <h2>Qué hacer si el circuito es más largo</h2>
      <ul>
        <li>Subir de sección: al doble de sección, el doble de longitud.</li>
        <li>Partir el circuito en dos, cada uno con su automático (si son de tomas, el C7 o el C12 de la ITC-BT-25).</li>
        <li>Acercar el cuadro o poner un cuadro secundario.</li>
        <li>
          Calcular con la carga real en lugar de la del automático: la{" "}
          <Link href="/electricidad/caida-de-tension">calculadora de caída de tensión</Link> tiene el modo «al revés» para
          sacar la longitud o la potencia máxima.
        </li>
      </ul>
    </>
  );
}
