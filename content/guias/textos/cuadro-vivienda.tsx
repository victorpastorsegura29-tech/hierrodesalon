// Guía: qué lleva el cuadro de una vivienda, dónde va y cuántos diferenciales.
// BORRADOR pendiente de revisión por el titular. Todas las cifras salen de
// /lib/normativa/rebt.ts: ITC-BT-17 (altura, caja, poder de corte del IGA),
// ITC-BT-25 (IGA, diferenciales y automático de cada circuito) e ITC-BT-26 y 28
// (placas), comprobadas en el BOE.

import Link from "next/link";
import type { Faq } from "@/content/preguntas";
import { formatCompact } from "@/lib/formato";
import {
  DWELLING_CIRCUITS,
  DWELLING_MAIN_BREAKER_MIN_A,
  DWELLING_RCD,
  MAIN_BREAKER_MIN_BREAKING_CAPACITY_A,
  PANEL_ENCLOSURE,
  PANEL_MARKING,
  type DwellingCircuitCode,
} from "@/lib/normativa/rebt";

const BASIC: DwellingCircuitCode[] = ["C1", "C2", "C3", "C4", "C5"];
/** Diferenciales mínimos para un número de circuitos (uno por cada cinco o fracción). */
const rcdsFor = (circuits: number) => Math.ceil(circuits / DWELLING_RCD.circuitsPerRcd);
const EXAMPLES = [5, 7, 10, 12];
/** Ejemplo de vivienda que además lleva el C13. */
const WITH_EV = 9;
const height = PANEL_ENCLOSURE.dwellingHeightM;

export const faqs: Faq[] = [
  {
    question: "¿Cuántos diferenciales lleva el cuadro de una vivienda?",
    answer: `Uno de ${DWELLING_RCD.sensitivityMa} mA como mínimo por cada ${DWELLING_RCD.circuitsPerRcd} circuitos (ITC-BT-25): con ${EXAMPLES[0]} circuitos, ${rcdsFor(EXAMPLES[0])}; con ${EXAMPLES[1]}, ${rcdsFor(EXAMPLES[1])}; con ${EXAMPLES[3]}, ${rcdsFor(EXAMPLES[3])}. El circuito de recarga del coche (C13) no entra en la cuenta: lleva el suyo aparte.`,
  },
  {
    question: "¿A qué altura se pone el cuadro eléctrico de una vivienda?",
    answer: `Los dispositivos de mando y protección van entre ${formatCompact(height.min)} y ${formatCompact(height.max)} m del suelo en las viviendas, y a ${formatCompact(PANEL_ENCLOSURE.commercialMinHeightM)} m como mínimo en los locales comerciales (${PANEL_ENCLOSURE.reference}).`,
  },
  {
    question: "¿Qué tiene que poner la placa del cuadro?",
    answer: `El nombre o la marca del instalador, la fecha de la instalación y la intensidad asignada del interruptor general automático, en una placa fija e impresa con caracteres indelebles (${PANEL_MARKING.installerPlate.reference}).`,
  },
];

export function Content() {
  return (
    <>
      <h2>Qué aparatos lleva</h2>
      <p>De la entrada a la salida, el cuadro general de una vivienda tiene tres niveles:</p>
      <ul>
        <li>
          <strong>Interruptor general automático (IGA)</strong>, de {DWELLING_MAIN_BREAKER_MIN_A} A como mínimo
          (ITC-BT-25) y con un poder de corte de {formatCompact(MAIN_BREAKER_MIN_BREAKING_CAPACITY_A)} A como mínimo
          (ITC-BT-17).
        </li>
        <li>
          <strong>Interruptores diferenciales</strong> de {DWELLING_RCD.sensitivityMa} mA, que cortan si hay una fuga a
          tierra.
        </li>
        <li>
          <strong>Un interruptor automático (PIA) por circuito</strong>, con el calibre que fija la tabla 1 de la
          ITC-BT-25 para cada uno.
        </li>
      </ul>
      <p>Los de la electrificación básica:</p>
      <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">Circuito</th>
              <th scope="col" className="num">
                PIA
              </th>
              <th scope="col" className="num">
                Sección
              </th>
            </tr>
          </thead>
          <tbody>
            {BASIC.map((code) => {
              const circuit = DWELLING_CIRCUITS[code];
              return (
                <tr key={code}>
                  <th scope="row">
                    {code} · {circuit.name}
                  </th>
                  <td className="num">{circuit.breakerA} A</td>
                  <td className="num">{formatCompact(circuit.sectionMm2)} mm²</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>
        Cuándo pasa a electrificación elevada y qué circuitos se añaden lo explica la guía de{" "}
        <Link href="/guias/circuitos-vivienda-electrificacion-basica-elevada">circuitos de una vivienda</Link>.
      </p>

      <h2>Cuántos diferenciales hacen falta</h2>
      <p>
        La ITC-BT-25 pide, como mínimo, un diferencial por cada {DWELLING_RCD.circuitsPerRcd} circuitos instalados. Se
        cuenta cada circuito, también los adicionales, con dos salvedades:
      </p>
      <ul>
        <li>
          <strong>El C13, de recarga del coche eléctrico, va aparte</strong>: lleva un diferencial solo para él (ITC-BT-25,
          apdo. 2.3.2). Con {WITH_EV} circuitos y además el C13 hacen falta {rcdsFor(WITH_EV)} para los {WITH_EV} y otro para
          el C13: {rcdsFor(WITH_EV) + 1} en total.
        </li>
        <li>
          <strong>El C4 partido cuenta como un solo circuito</strong>. Si pones la lavadora, el lavavajillas y el termo cada
          uno con su automático de 16 A, la norma no te pide otro diferencial por eso (nota 8 de la tabla 1).
        </li>
      </ul>
      <p>La cuenta, sin el C13:</p>
      <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">Circuitos</th>
              <th scope="col" className="num">
                Diferenciales como mínimo
              </th>
            </tr>
          </thead>
          <tbody>
            {EXAMPLES.map((circuits) => (
              <tr key={circuits}>
                <th scope="row">{circuits}</th>
                <td className="num">{rcdsFor(circuits)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Cuando hay más de uno, cómo repartir los circuitos lo decide el instalador. Lo habitual es que, si salta uno, no
        se quede sin servicio toda la casa: por ejemplo, que la iluminación y las tomas de uso general no vayan en el mismo.
      </p>

      <h2>Dónde va y qué caja pide</h2>
      <ul>
        <li>
          <strong>Altura</strong>: los dispositivos de mando y protección, medidos desde el suelo, entre{" "}
          {formatCompact(height.min)} y {formatCompact(height.max)} m en las viviendas. En los locales comerciales, a{" "}
          {formatCompact(PANEL_ENCLOSURE.commercialMinHeightM)} m como mínimo.
        </li>
        <li>
          <strong>Caja (envolvente)</strong>: grado de protección {PANEL_ENCLOSURE.minIp} e {PANEL_ENCLOSURE.minIk} como
          mínimo.
        </li>
      </ul>
      <p>Las dos cosas están en la {PANEL_ENCLOSURE.reference}.</p>

      <h2>La placa del instalador y las etiquetas</h2>
      <p>
        El instalador fija sobre el cuadro una placa permanente, impresa con caracteres indelebles, con su nombre o marca, la
        fecha de la instalación y la intensidad asignada del interruptor general automático ({PANEL_MARKING.installerPlate.reference}).
      </p>
      <p>
        Una etiqueta con el nombre de cada circuito junto a su interruptor solo es obligatoria en los locales de{" "}
        {PANEL_MARKING.circuitPlates.mandatoryIn} ({PANEL_MARKING.circuitPlates.reference}); en una vivienda es la práctica
        habitual y la agradece el cliente. Las{" "}
        <Link href="/electricidad/etiquetas-cuadro">etiquetas del cuadro</Link> salen a tamaño real con la placa incluida.
      </p>

      <h2>Montarlo antes de ir a la obra</h2>
      <p>
        En el <Link href="/cuadro">simulador de cuadros</Link> eliges la vivienda por estancias, un local o tu plano medido y
        salen el IGA, los diferenciales y los PIA. Cableas tocando las bornas, compruebas el reparto y te llevas el
        presupuesto, las etiquetas y la hoja del cuadro.
      </p>
    </>
  );
}
