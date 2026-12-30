// Guía: caída de tensión máxima que permite el REBT en cada tramo.
// BORRADOR pendiente de revisión por el titular. Los límites salen de
// VOLTAGE_DROP_LIMITS (ITC-BT-14, 15 y 19) y el de recarga, de la ITC-BT-52.

import Link from "next/link";
import type { Faq } from "@/content/preguntas";
import { formatCompact, formatNumber } from "@/lib/formato";
import { EV_MAX_VOLTAGE_DROP_PERCENT } from "@/lib/normativa/itc-bt-52";
import { NOMINAL_VOLTAGE, VOLTAGE_DROP_LIMITS, type InstallationStretch } from "@/lib/normativa/rebt";

const STRETCHES = Object.keys(VOLTAGE_DROP_LIMITS) as InstallationStretch[];
const { singlePhase, threePhase } = NOMINAL_VOLTAGE;
const percent = (stretch: InstallationStretch) => formatCompact(VOLTAGE_DROP_LIMITS[stretch].percent);
const volts = (limitPercent: number, voltageV: number) => `${formatNumber((limitPercent / 100) * voltageV, 2)} V`;
/** Suma de la derivación individual y la instalación interior de una vivienda. */
const total = (stretch: InstallationStretch) => VOLTAGE_DROP_LIMITS[stretch].percent + VOLTAGE_DROP_LIMITS.dwelling.percent;

export const faqs: Faq[] = [
  {
    question: "¿Cuál es la caída de tensión máxima en una vivienda?",
    answer: `El ${percent("dwelling")} % en cualquier circuito interior (ITC-BT-19): ${volts(VOLTAGE_DROP_LIMITS.dwelling.percent, singlePhase)} en una vivienda a ${singlePhase} V. Se mide del cuadro al punto más alejado.`,
  },
  {
    question: "¿Y en la derivación individual?",
    answer: `El ${percent("diConcentrated")} % si los contadores están todos juntos, el ${percent("diMultiple")} % si están concentrados en más de un lugar y el ${percent("diSingleUser")} % con un solo usuario y sin línea general de alimentación (ITC-BT-15).`,
  },
  {
    question: "¿Se puede pasar del límite en un tramo si sobra en otro?",
    answer:
      "Sí, entre la derivación individual y la instalación interior: el reglamento deja compensarlas mientras la caída total quede por debajo de la suma de los dos límites. La línea general de alimentación no entra en esa compensación.",
  },
  {
    question: "¿Con qué intensidad se calcula?",
    answer:
      "En los circuitos de una vivienda, con la del interruptor automático del circuito y la distancia al punto más alejado (ITC-BT-25). En el resto de instalaciones interiores, contando todos los aparatos que pueden funcionar a la vez (ITC-BT-19).",
  },
];

export function Content() {
  return (
    <>
      <h2>Tabla de caídas de tensión máximas</h2>
      <p>
        El REBT da un límite para cada tramo, en porcentaje de la tensión nominal. En voltios, a {singlePhase} V en monofásica
        y a {threePhase} V en trifásica:
      </p>
      <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">Tramo</th>
              <th scope="col" className="num">
                Máximo
              </th>
              <th scope="col" className="num">
                A {singlePhase} V
              </th>
              <th scope="col" className="num">
                A {threePhase} V
              </th>
              <th scope="col">Norma</th>
            </tr>
          </thead>
          <tbody>
            {STRETCHES.map((stretch) => {
              const limit = VOLTAGE_DROP_LIMITS[stretch];
              return (
                <tr key={stretch}>
                  <th scope="row">
                    {limit.group}. {limit.name}
                  </th>
                  <td className="num">{formatCompact(limit.percent)} %</td>
                  <td className="num">{volts(limit.percent, singlePhase)}</td>
                  <td className="num">{volts(limit.percent, threePhase)}</td>
                  <td>{limit.reference}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>
        La recarga de coche eléctrico tiene su propia instrucción: el {EV_MAX_VOLTAGE_DROP_PERCENT} % como máximo desde el
        origen del circuito hasta el punto de recarga (ITC-BT-52).
      </p>

      <h2>Cómo se suman los tramos</h2>
      <p>
        Cada tramo se comprueba por separado. La excepción es la derivación individual con la instalación interior: la
        ITC-BT-19 permite que una pase de su límite si la otra lo compensa, siempre que la suma quede por debajo. En una
        vivienda:
      </p>
      <ul>
        <li>
          Con contadores totalmente concentrados: {percent("diConcentrated")} % + {percent("dwelling")} % ={" "}
          <strong>{formatCompact(total("diConcentrated"))} %</strong>.
        </li>
        <li>
          Con contadores concentrados en más de un lugar: {percent("diMultiple")} % + {percent("dwelling")} % ={" "}
          <strong>{formatCompact(total("diMultiple"))} %</strong>.
        </li>
        <li>
          En una casa con un único usuario, sin LGA: {percent("diSingleUser")} % + {percent("dwelling")} % ={" "}
          <strong>{formatCompact(total("diSingleUser"))} %</strong>.
        </li>
      </ul>
      <p>
        Sirve, por ejemplo, para salvar un circuito algo largo cuando la derivación individual va sobrada. Déjalo escrito en la
        memoria con las dos caídas calculadas.
      </p>

      <h2>Cómo saber si tu línea cumple</h2>
      <ol>
        <li>Elige el tramo y apunta su límite en la tabla.</li>
        <li>
          Calcula la caída con la <Link href="/electricidad/caida-de-tension">calculadora de caída de tensión</Link>: longitud
          solo de ida, sección, material y carga.
        </li>
        <li>
          Si no cumple, sube de sección o acorta la línea. Para ver de un vistazo hasta dónde llega cada cable, mira la guía de{" "}
          <Link href="/guias/longitud-maxima-cable-segun-seccion">longitud máxima según la sección</Link>.
        </li>
      </ol>

      <h2>Errores frecuentes</h2>
      <ul>
        <li>Usar el {percent("otherPower")} % en los enchufes de una vivienda: ese límite es de locales, oficinas e industria.</li>
        <li>Calcular los circuitos de una vivienda con la potencia del aparato en vez de con el automático.</li>
        <li>Olvidar la derivación individual, que tiene un límite más bajo y en un edificio alto puede ser larga.</li>
        <li>Dar por buena la caída y no comprobar que el cable aguanta la intensidad: son dos condiciones distintas.</li>
      </ul>
    </>
  );
}
