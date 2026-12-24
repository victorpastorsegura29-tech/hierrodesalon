// Texto explicativo de la calculadora de puesta a tierra.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).
//
// Las cifras del texto salen de /lib/normativa y de la misma función que usa la
// calculadora, así que nunca se desajustan.

import type { Faq } from "@/content/preguntas";
import { calculateEarth, type EarthInput } from "@/lib/calc/puesta-a-tierra";
import { formatCompact, formatNumber } from "@/lib/formato";
import {
  EARTH_ELECTRODE_DEPTH_M,
  EARTH_ELECTRODE_MIN_SIZES,
  EARTH_ROD_MIN_SPACING_RATIO,
  EARTH_TARGETS,
  TERRAIN_MEANS,
  TERRAIN_RANGES,
} from "@/lib/normativa/itc-bt-18";
import { TOUCH_VOLTAGE_LIMIT_V } from "@/lib/normativa/rebt";

const sizes = EARTH_ELECTRODE_MIN_SIZES;
const depth = EARTH_ELECTRODE_DEPTH_M;
const { building, lightningBuilding, ict, outdoorLighting } = EARTH_TARGETS;
const poorSoil = TERRAIN_MEANS[1];

const example: EarthInput = {
  terrain: { kind: "type", id: poorSoil.id },
  conductor: { lengthM: 40, ring: true },
  rods: { count: 2, lengthM: 2 },
  target: { kind: "reference", id: "building" },
};
const result = calculateEarth(example)!;
const onlyRod = calculateEarth({ ...example, conductor: undefined, rods: { count: 1, lengthM: 2 } })!;
const ohm = (value: number) => `${formatNumber(value, 1)} Ω`;
const limit30 = (1000 * TOUCH_VOLTAGE_LIMIT_V.normal) / 30;

export const earthFaqs: Faq[] = [
  {
    question: "¿Cuántos ohmios tiene que tener la toma de tierra?",
    answer: `El REBT no da un número único para una vivienda: exige que una masa en defecto no pase de ${TOUCH_VOLTAGE_LIMIT_V.normal} V (${TOUCH_VOLTAGE_LIMIT_V.conductive} V en locales húmedos o mojados, a la intemperie y en obras). La guía técnica del Ministerio recomienda en edificios menos de ${building.ohm} Ω, o menos de ${lightningBuilding.ohm} Ω si hay pararrayos. Con telecomunicaciones (ICT), el máximo es de ${ict.ohm} Ω, y en alumbrado exterior con diferenciales de 300 mA, de ${outdoorLighting.ohm} Ω.`,
  },
  {
    question: "¿Por qué no basta con lo que admite el diferencial?",
    answer: `Con un diferencial de 30 mA, la fórmula RA · IΔn ≤ ${TOUCH_VOLTAGE_LIMIT_V.normal} V admite hasta ${formatNumber(limit30, 0)} Ω. Pero la resistencia sube cuando el terreno se seca y cuando el electrodo se corroe, y una tierra tan alta puede dejar de servir en verano. Por eso se buscan valores mucho más bajos.`,
  },
  {
    question: "¿Sirve de algo poner las picas muy juntas?",
    answer: `De poco. Dos picas muy próximas reparten la corriente por el mismo trozo de terreno. Para contarlas enteras hay que separarlas al menos ${EARTH_ROD_MIN_SPACING_RATIO} veces su longitud: ${EARTH_ROD_MIN_SPACING_RATIO * 2} m entre picas de 2 m. La calculadora avisa si no caben en el conductor que has puesto.`,
  },
  {
    question: "¿Cómo sé la resistividad del terreno?",
    answer:
      "Lo mejor es medirla con el telurómetro o clavar una pica de prueba en la obra: con su resistencia y su longitud, la calculadora saca la resistividad. Si no puedes medir, elige el terreno de la tabla del REBT, sabiendo que el dato real puede ser varias veces mayor o menor.",
  },
  {
    question: "¿Vale esta estimación para el certificado?",
    answer:
      "No. En el certificado va la resistencia medida con el telurómetro al terminar la obra. El propio reglamento dice que el cálculo da solo un valor muy aproximado.",
  },
  {
    question: "¿Cada cuánto se revisa la toma de tierra?",
    answer:
      "Una vez al año, en la época en que el terreno esté más seco. Si el terreno no es bueno para conservar los electrodos, además hay que descubrirlos para examinarlos al menos una vez cada cinco años (ITC-BT-18, apartado 12).",
  },
];

export function EarthContent() {
  return (
    <>
      <h2>Qué es la resistencia de tierra</h2>
      <p>
        Es la que encuentra la corriente para pasar del electrodo al terreno. Cuanto más baja, menos tensión aparece en una
        lavadora o en una reja cuando falla su aislamiento, y antes corta el diferencial. Depende sobre todo de dos cosas:
        del <strong>terreno</strong> y de los <strong>metros de electrodo</strong> en contacto con él. El grueso de la pica
        apenas cuenta.
      </p>

      <h2>Fórmulas</h2>
      <pre tabIndex={0}>{`Pica vertical          R = ρ / L
Conductor enterrado    R = 2 · ρ / L
Placa vertical         R = 0,8 · ρ / P
Unidos en paralelo     1 / R = 1 / R1 + 1 / R2 + …

ρ  resistividad del terreno (Ω·m)
L  longitud de la pica o del conductor (m)
P  perímetro de la placa (m)`}</pre>
      <p>
        Son las de la tabla 5 de la <strong>ITC-BT-18</strong>. Para una placa tumbada, la guía técnica del Ministerio usa el
        doble que para una vertical.
      </p>

      <h2>Ejemplo resuelto</h2>
      <p>
        Un edificio en terreno poco fértil ({formatCompact(poorSoil.maxOhmM)} Ω·m). Una sola pica de 2 m daría{" "}
        {ohm(onlyRod.resistanceOhm)}, demasiado. Con un anillo de 40 m de cobre desnudo bajo la cimentación y dos picas de 2 m:
      </p>
      <ul>
        {result.steps.slice(1, 4).map((step) => (
          <li key={step.title}>
            {step.title}: {step.substitution} = <strong>{step.result}</strong>
          </li>
        ))}
      </ul>
      <p>
        Queda por debajo de los {building.ohm} Ω que recomienda la guía para un edificio sin pararrayos, pero no serviría con
        una ICT, que pide {ict.ohm} Ω.
      </p>

      <h2>Resistividad según el terreno</h2>
      <p>
        Valores orientativos de la tabla 3 de la ITC-BT-18. Cuando hay un margen, la calculadora usa el más alto y enseña
        también lo que saldría con el más bajo.
      </p>
      <div className="mb-4 overflow-x-auto" tabIndex={0} role="group" aria-label="Tabla">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th scope="col" className="py-2 pr-4 font-semibold">Terreno</th>
              <th scope="col" className="py-2 text-right font-semibold">Resistividad (Ω·m)</th>
            </tr>
          </thead>
          <tbody>
            {TERRAIN_RANGES.map((terrain) => (
              <tr key={terrain.id} className="border-b border-border last:border-b-0">
                <th scope="row" className="py-2 pr-4 font-normal">{terrain.name}</th>
                <td className="py-2 text-right font-mono whitespace-nowrap">
                  {terrain.minOhmM === terrain.maxOhmM ? formatCompact(terrain.maxOhmM) : `${formatCompact(terrain.minOhmM)} a ${formatCompact(terrain.maxOhmM)}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Qué electrodos valen</h2>
      <ul>
        <li>
          <strong>Picas:</strong> de acero recubierto de cobre, de {formatCompact(sizes.rodCopperSteelMm)} mm de diámetro o más; de acero
          galvanizado, de {sizes.rodGalvanisedMm} mm o más.
        </li>
        <li>
          <strong>Conductor desnudo:</strong> de cobre, de {sizes.bareCopperMm2} mm² como mínimo.
        </li>
        <li>
          <strong>Placas:</strong> de {formatCompact(sizes.plateRectangleM[0])} × {formatCompact(sizes.plateRectangleM[1])} m o de{" "}
          {sizes.plateSquareM[0]} × {sizes.plateSquareM[1]} m, con {sizes.plateThicknessMm.copper} mm de grueso si son de cobre y{" "}
          {sizes.plateThicknessMm.steel} mm si son de acero galvanizado.
        </li>
        <li>
          <strong>Profundidad:</strong> la parte de arriba del electrodo nunca a menos de {formatCompact(depth.min)} m, y mejor a{" "}
          {formatCompact(depth.recommended)} m, donde el terreno guarda humedad y no se hiela.
        </li>
      </ul>

      <h2>Errores frecuentes</h2>
      <ul>
        <li>Clavar varias picas juntas y contarlas como si estuvieran separadas.</li>
        <li>Medir la tierra después de llover y darla por buena para todo el año.</li>
        <li>Usar tuberías de gas o de agua como toma de tierra: el reglamento no lo permite.</li>
        <li>Unir la tierra del edificio con la de un centro de transformación sin comprobar la separación.</li>
      </ul>
    </>
  );
}
