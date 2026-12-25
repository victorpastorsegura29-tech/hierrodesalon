// Guía: cuántos ohmios tiene que dar la toma de tierra y cuántas picas hacen falta.
// BORRADOR pendiente de revisión por el titular. Las cifras salen de
// /lib/normativa/itc-bt-18.ts y las tablas, de calculateEarth.

import Link from "next/link";
import { calculateEarth } from "@/lib/calc/puesta-a-tierra";
import type { Faq } from "@/content/preguntas";
import { formatCompact, formatNumber } from "@/lib/formato";
import { EARTH_ELECTRODE_DEPTH_M, EARTH_ELECTRODE_MIN_SIZES, EARTH_ROD_MIN_SPACING_RATIO, EARTH_TARGETS, TERRAIN_RANGES } from "@/lib/normativa/itc-bt-18";
import { DWELLING_RCD, TOUCH_VOLTAGE_LIMIT_V } from "@/lib/normativa/rebt";

const ROD_LENGTH_M = 2;
const ROD_COUNTS = [1, 2, 4, 6];
/** Terrenos de la tabla 3 de la ITC-BT-18, con el valor más alto de su margen, como en la calculadora. */
const TERRAINS = ["plasticClay", "compactClay", "softLimestone", "clayeySand"].map((id) => TERRAIN_RANGES.find((terrain) => terrain.id === id)!);
const example = TERRAINS[1];
const { building, lightningBuilding, ict, outdoorLighting } = EARTH_TARGETS;

const resistance = (ohmM: number, rods: number) =>
  calculateEarth({
    terrain: { kind: "resistivity", ohmM },
    rods: { count: rods, lengthM: ROD_LENGTH_M },
    target: { kind: "reference", id: "building" },
  })!.resistanceOhm;
/** Resistencia que admite RA · IΔn ≤ U con un diferencial de esa sensibilidad. */
const rcdLimit = (sensitivityMa: number, voltageV: number) => (1000 * voltageV) / sensitivityMa;
const ohm = (value: number, decimals = 1) => `${formatNumber(value, decimals)} Ω`;

export const faqs: Faq[] = [
  {
    question: "¿Cuántos ohmios debe tener la toma de tierra de una vivienda?",
    answer: `El REBT no fija un número: pide que la tensión de una masa en defecto no pase de ${TOUCH_VOLTAGE_LIMIT_V.normal} V. La guía del Ministerio recomienda menos de ${building.ohm} Ω en edificios sin pararrayos y menos de ${lightningBuilding.ohm} Ω con pararrayos. Si el edificio lleva ICT, el máximo es de ${ict.ohm} Ω.`,
  },
  {
    question: "¿Cuántas picas hacen falta?",
    answer: `Depende del terreno. Con picas de ${ROD_LENGTH_M} m en ${example.name.toLowerCase()} (hasta ${example.maxOhmM} Ω·m), una da unos ${ohm(resistance(example.maxOhmM, 1), 0)} y dos bien separadas, unos ${ohm(resistance(example.maxOhmM, 2), 0)}.`,
  },
  {
    question: "¿A qué distancia se ponen las picas?",
    answer: `Al menos a ${EARTH_ROD_MIN_SPACING_RATIO} veces su longitud: ${EARTH_ROD_MIN_SPACING_RATIO * ROD_LENGTH_M} m entre picas de ${ROD_LENGTH_M} m. Más juntas trabajan sobre el mismo terreno y casi no bajan la resistencia.`,
  },
  {
    question: "¿Cada cuánto se mide la tierra?",
    answer:
      "Al terminar la instalación, antes de ponerla en marcha, y después una vez al año como mínimo, en la época en que el terreno esté más seco (ITC-BT-18).",
  },
];

export function Content() {
  return (
    <>
      <h2>Qué valor hay que buscar</h2>
      <p>
        El reglamento no da un número único. Lo que exige es que, si falla el aislamiento, la tensión de contacto no pase de{" "}
        {TOUCH_VOLTAGE_LIMIT_V.normal} V, o de {TOUCH_VOLTAGE_LIMIT_V.conductive} V en locales húmedos, a la intemperie y en
        obras. En la práctica se trabaja con estos valores:
      </p>
      <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">Instalación</th>
              <th scope="col" className="num">
                Resistencia
              </th>
              <th scope="col">De dónde sale</th>
            </tr>
          </thead>
          <tbody>
            {[building, lightningBuilding, ict, outdoorLighting].map((target) => (
              <tr key={target.name}>
                <th scope="row">{target.name}</th>
                <td className="num">{target === building || target === lightningBuilding ? `menos de ${target.ohm} Ω` : `${target.ohm} Ω como máximo`}</td>
                <td>{target.reference}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Los dos primeros son una recomendación de la guía técnica del Ministerio; los otros dos, máximos del reglamento
        correspondiente.
      </p>

      <h2>Por qué no basta con lo que admite el diferencial</h2>
      <pre tabIndex={0}>{`RA · IΔn ≤ U
Con ${DWELLING_RCD.sensitivityMa} mA y ${TOUCH_VOLTAGE_LIMIT_V.normal} V:  RA ≤ ${formatNumber(rcdLimit(DWELLING_RCD.sensitivityMa, TOUCH_VOLTAGE_LIMIT_V.normal), 0)} Ω
Con ${DWELLING_RCD.sensitivityMa} mA y ${TOUCH_VOLTAGE_LIMIT_V.conductive} V:  RA ≤ ${formatNumber(rcdLimit(DWELLING_RCD.sensitivityMa, TOUCH_VOLTAGE_LIMIT_V.conductive), 0)} Ω`}</pre>
      <p>
        La cuenta sale con una tierra malísima, pero la resistencia sube cuando el terreno se seca y cuando el electrodo se
        corroe. Con un valor bajo de partida queda margen.
      </p>

      <h2>Cuántas picas, según el terreno</h2>
      <p>
        Resistencia estimada con picas de {ROD_LENGTH_M} m unidas entre sí y separadas {EARTH_ROD_MIN_SPACING_RATIO * ROD_LENGTH_M} m
        o más, con la fórmula de la ITC-BT-18 (R = ρ / L para cada pica). De cada terreno se usa la resistividad más alta que da la
        tabla 3 de esa instrucción, la más desfavorable:
      </p>
      <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">Terreno</th>
              {ROD_COUNTS.map((rods) => (
                <th key={rods} scope="col" className="num">
                  {rods} {rods === 1 ? "pica" : "picas"}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {TERRAINS.map(({ id, name, maxOhmM }) => (
              <tr key={id}>
                <th scope="row">
                  {name} ({maxOhmM} Ω·m)
                </th>
                {ROD_COUNTS.map((rods) => (
                  <td key={rods} className="num">
                    {ohm(resistance(maxOhmM, rods))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        El propio reglamento avisa de que el cálculo es muy aproximado. La{" "}
        <Link href="/electricidad/puesta-a-tierra">calculadora de puesta a tierra</Link> añade el conductor enterrado y las
        placas, y dice cuántas picas faltan para llegar al valor que buscas.
      </p>

      <h2>Cómo se hace en un edificio</h2>
      <ul>
        <li>
          <strong>Obra nueva:</strong> un anillo de cobre desnudo en el fondo de las zanjas de cimentación, por todo el
          perímetro, antes de hormigonar. Si no baja lo suficiente, se le añaden picas (ITC-BT-26, apdo. 3.1).
        </li>
        <li>
          <strong>Reforma:</strong> uno o varios electrodos en un patio de luces o en un jardín del edificio.
        </li>
        <li>
          <strong>Electrodos:</strong> la guía recomienda picas de acero recubierto de cobre de{" "}
          {formatCompact(EARTH_ELECTRODE_MIN_SIZES.rodCopperSteelMm)} mm de diámetro como mínimo y cobre desnudo de{" "}
          {EARTH_ELECTRODE_MIN_SIZES.bareCopperMm2} mm².
        </li>
        <li>
          <strong>Profundidad:</strong> la parte de arriba, nunca a menos de {formatCompact(EARTH_ELECTRODE_DEPTH_M.min)} m, y
          mejor a {formatCompact(EARTH_ELECTRODE_DEPTH_M.recommended)} m.
        </li>
      </ul>

      <h2>Lo que vale es la medida</h2>
      <p>
        El cálculo sirve para preparar la obra. Al terminar se mide con el telurómetro, y ese es el dato que va al certificado.
        El <Link href="/acta-pruebas">acta de pruebas</Link> lo compara con tu diferencial al apuntarlo, y la guía del{" "}
        <Link href="/guias/acta-de-pruebas-instalacion-electrica">acta de pruebas</Link> repasa las demás medidas.
      </p>
    </>
  );
}
