// Guía: previsión de cargas de un edificio de viviendas (ITC-BT-10).
// BORRADOR pendiente de revisión por el titular. El ejemplo se calcula con
// calculateLoadForecast; los datos del edificio (número de viviendas,
// servicios generales, superficies) son un caso inventado para el ejemplo.

import Link from "next/link";
import { calculateLoadForecast, simultaneityCoefficient } from "@/lib/calc/prevision-cargas";
import type { Faq } from "@/content/preguntas";
import { formatCompact, formatNumber } from "@/lib/formato";
import {
  COMMERCIAL_LOAD,
  DWELLING_SIMULTANEITY_OVER_21,
  ELECTRIFICATION_MIN_POWER_W,
  GARAGE_LOAD,
} from "@/lib/normativa/rebt";
import { StepsBlock } from "./pasos";

const BASIC = 10;
const HIGH = 4;
const COMMON_W = 15000;
const PREMISES = [80, 120];
const GARAGE_M2 = 400;

const example = calculateLoadForecast({
  mode: "building",
  basicDwellings: BASIC,
  highDwellings: HIGH,
  basicPowerW: ELECTRIFICATION_MIN_POWER_W.basic,
  highPowerW: ELECTRIFICATION_MIN_POWER_W.high,
  commonServicesW: COMMON_W,
  premisesSurfacesM2: PREMISES,
  garageSurfaceM2: GARAGE_M2,
  garageVentilation: "forced",
});

const watts = (value: number) => `${formatCompact(value, 1)} W`;
const SAMPLE_COUNTS = [1, 2, 3, 4, 5, 10, 15, 20, 21, 25, 30];

export const faqs: Faq[] = [
  {
    question: "¿Qué coeficiente de simultaneidad tienen 30 viviendas?",
    answer: `${formatCompact(simultaneityCoefficient(30))}. A partir de 21 viviendas se suma ${formatCompact(DWELLING_SIMULTANEITY_OVER_21.perExtraDwelling)} por cada vivienda más sobre ${formatCompact(DWELLING_SIMULTANEITY_OVER_21.base)} (ITC-BT-10, tabla 1).`,
  },
  {
    question: "¿Qué potencia se pone a un local sin uso definido?",
    answer: `${formatCompact(COMMERCIAL_LOAD.wPerM2)} W por m² y planta, con un mínimo de ${watts(COMMERCIAL_LOAD.minPerPremisesW)} por local (ITC-BT-10, apdo. 3.3).`,
  },
  {
    question: "¿Se suma la recarga de vehículos eléctricos del garaje?",
    answer:
      "En edificios nuevos con aparcamiento hay que prever la recarga según la ITC-BT-10 (apdo. 5) y la ITC-BT-52. Esta calculadora no la suma: calcúlala aparte en la de recarga de vehículo eléctrico.",
  },
];

export function Content() {
  return (
    <>
      <h2>Cómo se suma la potencia de un edificio</h2>
      <p>La ITC-BT-10 suma cuatro partes:</p>
      <ol>
        <li>
          <strong>Viviendas</strong>: la potencia media por vivienda multiplicada por el coeficiente de simultaneidad de la
          tabla 1, que depende del número de viviendas.
        </li>
        <li>
          <strong>Servicios generales</strong>: ascensores, alumbrado de portal y escaleras, grupos de presión... sin
          coeficiente de simultaneidad.
        </li>
        <li>
          <strong>Locales y oficinas</strong>: {formatCompact(COMMERCIAL_LOAD.wPerM2)} W/m² y planta, mínimo{" "}
          {watts(COMMERCIAL_LOAD.minPerPremisesW)} por local.
        </li>
        <li>
          <strong>Garaje</strong>: {formatCompact(GARAGE_LOAD.naturalVentilationWPerM2)} W/m² y planta con ventilación natural o{" "}
          {formatCompact(GARAGE_LOAD.forcedVentilationWPerM2)} W/m² y planta con ventilación forzada, mínimo{" "}
          {watts(GARAGE_LOAD.minW)}. Si tiene varias plantas, se suman las superficies de todas.
        </li>
      </ol>

      <h2>Coeficiente de simultaneidad por número de viviendas</h2>
      <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">Viviendas</th>
              <th scope="col" className="num">
                Coeficiente
              </th>
            </tr>
          </thead>
          <tbody>
            {SAMPLE_COUNTS.map((count) => (
              <tr key={count}>
                <th scope="row">{count}</th>
                <td className="num">{formatCompact(simultaneityCoefficient(count))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Por encima de 21 viviendas: {formatCompact(DWELLING_SIMULTANEITY_OVER_21.base)} +{" "}
        {formatCompact(DWELLING_SIMULTANEITY_OVER_21.perExtraDwelling)} · (n − 21).
      </p>

      <h2>Ejemplo resuelto</h2>
      <p>
        Un edificio con {BASIC} viviendas de electrificación básica y {HIGH} de elevada, {formatCompact(COMMON_W / 1000)} kW
        de servicios generales, dos locales de {PREMISES.join(" y ")} m² y un garaje de {GARAGE_M2} m² con ventilación
        forzada (datos de ejemplo):
      </p>
      <StepsBlock steps={example.steps} />
      <p>
        Potencia total prevista del edificio: <strong>{formatNumber(example.totalW / 1000, 2)} kW</strong>. Con esa potencia
        se dimensiona la línea general de alimentación y se decide si el edificio necesita proyecto (ITC-BT-04).
      </p>
      <p>
        <Link href="/electricidad/prevision-de-cargas">Hacer la previsión de tu edificio</Link> con tus viviendas, locales y
        garaje.
      </p>
    </>
  );
}
