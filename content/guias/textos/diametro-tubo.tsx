// Guía: diámetro del tubo según el número de cables y su sección (ITC-BT-21).
// BORRADOR pendiente de revisión por el titular. Las tres tablas son las de
// /lib/normativa/itc-bt-21.ts, comprobadas en el BOE.

import { Fragment } from "react";
import Link from "next/link";
import type { Faq } from "@/content/preguntas";
import { formatCompact } from "@/lib/formato";
import { INDIVIDUAL_LINE } from "@/lib/normativa/edificios";
import { CONDUIT_REGISTERS, CONDUIT_TABLES, minimumConduitDiameter, type ConduitMounting } from "@/lib/normativa/itc-bt-21";
import { DWELLING_CIRCUITS } from "@/lib/normativa/rebt";

/** Secciones que se enseñan: las de casi todas las obras. La calculadora tiene la tabla entera. */
const MAX_SECTION_MM2 = 50;
const MOUNTINGS: ReadonlyArray<{ mounting: ConduitMounting; heading: string }> = [
  { mounting: "embedded", heading: "Tubo empotrado" },
  { mounting: "surface", heading: "Tubo en superficie" },
  { mounting: "buried", heading: "Tubo enterrado" },
];
const diameter = (mounting: ConduitMounting, sectionMm2: number, conductors: number) => `${minimumConduitDiameter(mounting, sectionMm2, conductors)} mm`;
const ratio = (mounting: ConduitMounting) => formatCompact(CONDUIT_TABLES[mounting].fillRatioBeyondTable);

export const faqs: Faq[] = [
  {
    question: "¿Qué tubo hace falta para 3 cables de 2,5 mm²?",
    answer: `Empotrado, de ${diameter("embedded", 2.5, 3)}; en superficie, de ${diameter("surface", 2.5, 3)} (ITC-BT-21, tablas 5 y 2). En los enchufes de una vivienda (C2) la ITC-BT-25 pide ${DWELLING_CIRCUITS.C2.conduitMm} mm.`,
  },
  {
    question: "¿Y para 3 cables de 6 mm²?",
    answer: `Empotrado, de ${diameter("embedded", 6, 3)}; en superficie, de ${diameter("surface", 6, 3)}.`,
  },
  {
    question: "¿Los diámetros son exteriores o interiores?",
    answer:
      "Exteriores, que es la medida con la que se vende el tubo. Cuando la tabla no llega y se calcula por la sección ocupada, lo que sale es la sección interior: el diámetro exterior se mira en el catálogo del fabricante.",
  },
  {
    question: "¿Cada cuántos metros hay que poner una caja de registro?",
    answer: `En tramos rectos, cada ${CONDUIT_REGISTERS.maxStraightM} m como máximo, y con ${CONDUIT_REGISTERS.maxBends} curvas en ángulo como mucho entre dos registros seguidos (${CONDUIT_REGISTERS.reference}).`,
  },
];

export function Content() {
  return (
    <>
      <h2>Antes de mirar la tabla: cuántos conductores son</h2>
      <p>
        Se cuentan <strong>todos los que van dentro del tubo</strong>, también el de protección. Una línea monofásica con su
        tierra son 3; una trifásica con neutro y tierra, 5. Los diámetros son exteriores y mínimos: siempre se puede poner un
        tubo mayor.
      </p>

      {MOUNTINGS.map(({ mounting, heading }) => {
        const table = CONDUIT_TABLES[mounting];
        return (
          <Fragment key={mounting}>
            <h2>
              {heading} ({table.reference})
            </h2>
            <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Sección</th>
                    {table.conductorCounts.map((count, index) => (
                      <th key={count} scope="col" className="num">
                        {mounting === "buried" && index === 0 ? `Hasta ${count}` : count} {count === 1 ? "cable" : "cables"}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows
                    .filter((row) => row.sectionMm2 <= MAX_SECTION_MM2)
                    .map((row) => (
                      <tr key={row.sectionMm2}>
                        <th scope="row">{formatCompact(row.sectionMm2)} mm²</th>
                        {row.diametersMm.map((diameterMm, index) => (
                          <td key={table.conductorCounts[index]} className="num">
                            {diameterMm === null ? "—" : `${diameterMm} mm`}
                          </td>
                        ))}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Fragment>
        );
      })}
      <p>
        Para secciones mayores, la <Link href="/electricidad/diametro-de-tubo">calculadora del diámetro de tubo</Link> tiene las
        tablas enteras.
      </p>

      <h2>Más cables que la tabla, o de secciones distintas</h2>
      <p>
        Entonces manda la sección ocupada. La sección interior del tubo tiene que ser, como mínimo, este número de veces la que
        ocupan los cables con su aislamiento:
      </p>
      <ul>
        <li>En superficie: {ratio("surface")} veces.</li>
        <li>Empotrado: {ratio("embedded")} veces.</li>
        <li>Enterrado: {ratio("buried")} veces.</li>
      </ul>

      <h2>Dos casos con su propio mínimo</h2>
      <ul>
        <li>
          <strong>Circuitos de una vivienda.</strong> La ITC-BT-25 da el tubo de cada uno: {DWELLING_CIRCUITS.C1.conduitMm} mm en
          alumbrado (C1), {DWELLING_CIRCUITS.C2.conduitMm} mm en enchufes (C2) y {DWELLING_CIRCUITS.C3.conduitMm} mm en cocina y
          horno (C3). Están todos en la guía de{" "}
          <Link href="/guias/circuitos-vivienda-electrificacion-basica-elevada">circuitos de una vivienda</Link>.
        </li>
        <li>
          <strong>Derivación individual.</strong> {INDIVIDUAL_LINE.minConduitMm} mm como mínimo, y con sitio para ampliar la
          sección de los conductores un {INDIVIDUAL_LINE.enlargementPercent} % (ITC-BT-15).
        </li>
      </ul>

      <h2>Para que los cables pasen</h2>
      <p>
        El reglamento pide que los conductores se puedan meter y sacar con el tubo ya puesto. Por eso limita los tramos rectos a{" "}
        {CONDUIT_REGISTERS.maxStraightM} m entre registros y a {CONDUIT_REGISTERS.maxBends} las curvas en ángulo entre dos
        seguidos ({CONDUIT_REGISTERS.reference}). Si el recorrido va justo, sube un diámetro: cuesta poco y se nota al pasar el
        cable.
      </p>
      <p>
        Si tienes el plano, la <Link href="/planos">medición sobre plano</Link> saca los metros de tubo de cada circuito.
      </p>
    </>
  );
}
