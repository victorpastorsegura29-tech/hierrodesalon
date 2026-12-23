// Texto explicativo de la calculadora de previsión de cargas.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).
//
// Los números de los ejemplos y de la tabla se calculan con la misma función
// y los mismos datos normativos que la calculadora, así que nunca se
// desajustan si cambia un valor en /lib/normativa.

import { GRADE_CONDITION_LABELS } from "@/lib/calc/grado-electrificacion";
import { calculateLoadForecast, simultaneityCoefficient } from "@/lib/calc/prevision-cargas";
import type { Faq } from "@/content/preguntas";
import { formatCompact, formatNumber } from "@/lib/formato";
import {
  COMMERCIAL_LOAD,
  DWELLING_SIMULTANEITY_OVER_21,
  DWELLING_SIMULTANEITY_TABLE,
  ELECTRIFICATION_MIN_POWER_W,
  GARAGE_LOAD,
} from "@/lib/normativa/rebt";

const basic = ELECTRIFICATION_MIN_POWER_W.basic;
const high = ELECTRIFICATION_MIN_POWER_W.high;
const w = (value: number) => `${formatCompact(value, 1)} W`;

/** Edificio del ejemplo: el mismo que sale al abrir la calculadora en modo edificio. */
const example = calculateLoadForecast({
  mode: "building",
  basicDwellings: 12,
  highDwellings: 4,
  basicPowerW: basic,
  highPowerW: high,
  commonServicesW: 15000,
  premisesSurfacesM2: [80, 20],
  garageSurfaceM2: 300,
  garageVentilation: "forced",
});

const tableSize = DWELLING_SIMULTANEITY_TABLE.length;
const conditionList = Object.values(GRADE_CONDITION_LABELS);

export const loadForecastFaqs: Faq[] = [
  {
    question: "¿Qué potencia mínima hay que prever en una vivienda?",
    answer: `${w(basic)} a 230 V si la electrificación es básica y ${w(high)} si es elevada. Son mínimos: el promotor puede prever más potencia, y entonces se usa esa.`,
  },
  {
    question: "¿La potencia prevista es la que hay que contratar?",
    answer:
      "No. La previsión de cargas sirve para dimensionar la instalación: la acometida, la línea general de alimentación, las derivaciones individuales y la centralización de contadores. La potencia que cada usuario contrata después con su comercializadora puede ser menor.",
  },
  {
    question: "¿Por qué no se suman sin más las potencias de todas las viviendas?",
    answer: `Porque no todas las viviendas consumen su máximo a la vez. La ITC-BT-10 aplica un coeficiente de simultaneidad que crece más despacio que el número de viviendas: para 10 viviendas es ${formatCompact(simultaneityCoefficient(10))}, no 10.`,
  },
  {
    question: "¿Cómo se calcula con viviendas de los dos grados?",
    answer:
      "Se saca la potencia media por vivienda (la suma de las potencias previstas dividida entre el número de viviendas) y se multiplica por el coeficiente de simultaneidad que corresponde al número total de viviendas.",
  },
  {
    question: "¿Qué entra en los servicios generales?",
    answer:
      "Los ascensores y montacargas, el alumbrado del portal, la escalera y las zonas comunes, los grupos de presión, las centrales de calor y frío, la infraestructura de telecomunicaciones y cualquier otro servicio eléctrico común. Se suman las potencias de todos y no se aplica reducción por simultaneidad.",
  },
  {
    question: "¿Incluye la recarga de vehículos eléctricos?",
    answer:
      "Solo en parte. En una vivienda unifamiliar, prever un punto de recarga obliga a electrificación elevada, y la calculadora lo tiene en cuenta. Pero la potencia de la propia recarga se regula en la ITC-BT-52 y depende del esquema de instalación y de si hay sistema de protección de la línea general: hay que añadirla aparte.",
  },
];

export function LoadForecastContent() {
  return (
    <>
      <h2>Qué es la previsión de cargas</h2>
      <p>
        La previsión de cargas es el cálculo de la potencia que va a necesitar una vivienda o un edificio. Se hace
        al principio del proyecto, porque de ella depende todo lo que viene aguas arriba: la acometida, la caja
        general de protección, la línea general de alimentación, la centralización de contadores y las derivaciones
        individuales. La regula la <strong>ITC-BT-10</strong> del Reglamento Electrotécnico para Baja Tensión.
      </p>

      <h2>Grado de electrificación de una vivienda</h2>
      <p>
        Cada vivienda tiene un grado de electrificación, que marca la potencia mínima que hay que prever en ella:
      </p>
      <ul>
        <li>
          <strong>Electrificación básica:</strong> mínimo {w(basic)} a 230 V. Cubre los usos normales de una vivienda.
        </li>
        <li>
          <strong>Electrificación elevada:</strong> mínimo {w(high)} a 230 V.
        </li>
      </ul>
      <p>La electrificación es elevada cuando se cumple al menos una de estas condiciones:</p>
      <ul>
        {conditionList.map((condition) => (
          <li key={condition}>{condition}.</li>
        ))}
      </ul>
      <p>
        Las tres condiciones sobre puntos de luz y tomas vienen de la ITC-BT-25: si hacen falta más circuitos que los
        cinco básicos, la vivienda pasa a electrificación elevada.
      </p>

      <h2>Cómo se calcula la carga de un edificio</h2>
      <p>La potencia total del edificio es la suma de cuatro partes:</p>
      <pre tabIndex={0}>{`P total = P viviendas + P servicios generales + P locales + P garaje

P viviendas = potencia media por vivienda · coeficiente de simultaneidad`}</pre>
      <ul>
        <li>
          <strong>Viviendas.</strong> La potencia media por vivienda se multiplica por el coeficiente de simultaneidad
          de la tabla 1 de la ITC-BT-10. Hasta {tableSize} viviendas se lee de la tabla; a partir de ahí vale{" "}
          {formatCompact(DWELLING_SIMULTANEITY_OVER_21.base)} + (n − {tableSize}) ·{" "}
          {formatCompact(DWELLING_SIMULTANEITY_OVER_21.perExtraDwelling)}.
        </li>
        <li>
          <strong>Servicios generales.</strong> La suma de sus potencias, sin reducción.
        </li>
        <li>
          <strong>Locales comerciales y oficinas.</strong> {COMMERCIAL_LOAD.wPerM2} W por metro cuadrado, con un mínimo
          de {w(COMMERCIAL_LOAD.minPerPremisesW)} por local.
        </li>
        <li>
          <strong>Garaje.</strong> {GARAGE_LOAD.naturalVentilationWPerM2} W/m² con ventilación natural y{" "}
          {GARAGE_LOAD.forcedVentilationWPerM2} W/m² con ventilación forzada, con un mínimo de {w(GARAGE_LOAD.minW)}.
        </li>
      </ul>

      <h3>Coeficiente de simultaneidad</h3>
      <div className="mb-4 overflow-x-auto" tabIndex={0} role="group" aria-label="Tabla">
        <table className="w-full min-w-[20rem] border-collapse text-left font-mono text-sm">
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th scope="col" className="py-2 pr-4 font-semibold">Viviendas</th>
              <th scope="col" className="py-2 pr-4 font-semibold">Coeficiente</th>
              <th scope="col" className="py-2 pr-4 font-semibold">Viviendas</th>
              <th scope="col" className="py-2 font-semibold">Coeficiente</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: Math.ceil(tableSize / 2) }, (_, row) => {
              const left = row + 1;
              const right = row + 1 + Math.ceil(tableSize / 2);
              return (
                <tr key={left} className="border-b border-border last:border-b-0">
                  <th scope="row" className="py-1.5 pr-4 font-semibold text-foreground">{left}</th>
                  <td className="py-1.5 pr-4">{formatCompact(simultaneityCoefficient(left))}</td>
                  <td className="py-1.5 pr-4 font-semibold text-foreground">{right <= tableSize ? right : ""}</td>
                  <td className="py-1.5">{right <= tableSize ? formatCompact(simultaneityCoefficient(right)) : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h2>Ejemplo resuelto</h2>
      <p>
        Un edificio con 12 viviendas de electrificación básica y 4 de elevada, 15 kW de servicios generales, dos
        locales de 80 m² y 20 m², y un garaje de 300 m² con ventilación forzada.
      </p>
      <pre tabIndex={0}>{`Potencia media = (12 · ${formatCompact(basic)} + 4 · ${formatCompact(high)}) / 16 = ${w(example.meanDwellingPowerW)}
Coeficiente para 16 viviendas = ${formatCompact(example.simultaneity)}
Viviendas = ${formatCompact(example.meanDwellingPowerW, 1)} · ${formatCompact(example.simultaneity)} = ${w(example.dwellingsLoadW)}

Servicios generales = ${w(example.commonServicesW)}
Locales = ${formatCompact(80 * COMMERCIAL_LOAD.wPerM2)} + ${formatCompact(COMMERCIAL_LOAD.minPerPremisesW)} = ${w(example.premisesLoadW)}
Garaje = ${GARAGE_LOAD.forcedVentilationWPerM2} · 300 = ${w(example.garageLoadW)}

Total = ${w(example.totalW)} = ${formatNumber(example.totalW / 1000, 2)} kW`}</pre>
      <p>
        El local de 20 m² daría {formatCompact(20 * COMMERCIAL_LOAD.wPerM2)} W por superficie, pero se le aplica el
        mínimo de {w(COMMERCIAL_LOAD.minPerPremisesW)}.
      </p>

      <h2>Errores frecuentes</h2>
      <ul>
        <li>
          <strong>Multiplicar la potencia por el número de viviendas.</strong> Hay que usar el coeficiente de
          simultaneidad, que es menor que el número de viviendas a partir de la cuarta.
        </li>
        <li>
          <strong>Aplicar simultaneidad a los servicios generales.</strong> Se cuentan enteros.
        </li>
        <li>
          <strong>Olvidar el mínimo por local.</strong> Un local pequeño no baja de {w(COMMERCIAL_LOAD.minPerPremisesW)}
          .
        </li>
        <li>
          <strong>Tratar todos los locales como uno solo.</strong> El mínimo se aplica local a local, no a la suma de
          superficies.
        </li>
        <li>
          <strong>Dar por básica una vivienda con aire acondicionado o calefacción eléctrica.</strong> Cualquiera de
          las condiciones de la lista la convierte en elevada.
        </li>
        <li>
          <strong>Dejar fuera la recarga de vehículos.</strong> No forma parte de este cálculo y hay que sumarla
          según la ITC-BT-52.
        </li>
      </ul>
    </>
  );
}
