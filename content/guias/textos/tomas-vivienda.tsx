// Guía: registros de toma mínimos de una vivienda (ICT).
// BORRADOR pendiente de revisión por el titular. Reglas de
// /lib/normativa/ict.ts (RD 346/2011 con la Orden ECE/983/2019, comprobado en
// el BOE); los recuentos salen de calculateOutlets.

import Link from "next/link";
import { calculateOutlets } from "@/lib/calc/tomas-vivienda";
import type { Faq } from "@/content/preguntas";
import { formatCompact } from "@/lib/formato";
import { DWELLING_OUTLET_RULES, PREMISES_OUTLET_RULES, USER_CANALIZATION } from "@/lib/normativa/ict";

const ROOM_COUNTS = [2, 3, 4, 5, 6, 7];
const outlets = (rooms: number) => calculateOutlets({ propertyType: "dwelling", rooms }).result;
/** Piso de 3 dormitorios: salón, cocina y 3 dormitorios (sin contar baños). */
const example = outlets(5);

export const faqs: Faq[] = [
  {
    question: "¿Cuántas tomas de televisión lleva un piso de 3 dormitorios?",
    answer: `Contando salón, cocina y tres dormitorios (5 estancias, sin baños ni trasteros): ${example.rtvRegisters} registros de coaxial de RTV, ${example.twistedPairRegisters} de pares trenzados, ${example.tbaRegisters} de coaxial de TBA, ${example.fiberRegisters} de fibra y ${example.configurableRegisters} configurable junto al PAU.`,
  },
  {
    question: "¿Los baños cuentan como estancia?",
    answer: "No. Las estancias se cuentan sin baños ni trasteros.",
  },
  {
    question: "¿Y en un local u oficina?",
    answer: `Si la distribución está definida, un registro de pares trenzados por estancia (sin baños ni trasteros) y uno de cada coaxial, TBA y RTV (${PREMISES_OUTLET_RULES.withLayout.tba} + ${PREMISES_OUTLET_RULES.withLayout.rtv}). Si no está definida, no se instala red interior de usuario: la diseña la propiedad cuando la defina.`,
  },
];

export function Content() {
  return (
    <>
      <h2>La regla</h2>
      <p>
        El reglamento de ICT (RD 346/2011, Anexo III, apdo. 5.13, en la redacción de la Orden ECE/983/2019) fija los
        registros de toma mínimos de cada vivienda. Las estancias se cuentan <strong>sin baños ni trasteros</strong>:
      </p>
      <ul>
        <li>
          <strong>En cada una de las {DWELLING_OUTLET_RULES.mainRooms} estancias principales</strong>:{" "}
          {DWELLING_OUTLET_RULES.perMainRoom.twistedPair} registros de pares trenzados, {DWELLING_OUTLET_RULES.perMainRoom.tba}{" "}
          de coaxial de TBA y {DWELLING_OUTLET_RULES.perMainRoom.rtv} de coaxial de RTV.
        </li>
        <li>
          <strong>En una de ellas, preferiblemente el salón</strong>: {DWELLING_OUTLET_RULES.fiber} registro para toma de
          fibra óptica.
        </li>
        <li>
          <strong>En cada una del resto de estancias</strong>: {DWELLING_OUTLET_RULES.perOtherRoom.twistedPair} de pares
          trenzados y {DWELLING_OUTLET_RULES.perOtherRoom.rtv} de coaxial de RTV.
        </li>
        <li>
          <strong>Junto al PAU</strong>: {DWELLING_OUTLET_RULES.configurableNearPau} registro para toma configurable.
        </li>
      </ul>
      <p>
        Cada registro de toma lleva una base de enchufe a {formatCompact(USER_CANALIZATION.socketMaxDistanceM * 1000)} mm como
        máximo, y la red interior va en estrella con tubos de {USER_CANALIZATION.minConduitMm} mm de diámetro exterior como
        mínimo.
      </p>

      <h2>Tabla por número de estancias</h2>
      <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">Estancias</th>
              <th scope="col" className="num">
                Pares trenzados
              </th>
              <th scope="col" className="num">
                Coaxial RTV
              </th>
              <th scope="col" className="num">
                Coaxial TBA
              </th>
              <th scope="col" className="num">
                Fibra
              </th>
              <th scope="col" className="num">
                Configurable
              </th>
              <th scope="col" className="num">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {ROOM_COUNTS.map((rooms) => {
              const result = outlets(rooms);
              return (
                <tr key={rooms}>
                  <th scope="row">{rooms}</th>
                  <td className="num">{result.twistedPairRegisters}</td>
                  <td className="num">{result.rtvRegisters}</td>
                  <td className="num">{result.tbaRegisters}</td>
                  <td className="num">{result.fiberRegisters}</td>
                  <td className="num">{result.configurableRegisters}</td>
                  <td className="num">{result.totalRegisters}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>
        Un piso de tres dormitorios con salón y cocina tiene 5 estancias: {example.totalRegisters} registros de toma en
        total. La <Link href="/ict/tomas-por-vivienda">calculadora de tomas por vivienda</Link> lo saca para viviendas,
        locales y oficinas, con el paso a paso.
      </p>
    </>
  );
}
