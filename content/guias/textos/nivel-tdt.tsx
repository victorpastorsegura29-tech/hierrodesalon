// Guía: nivel de señal de TDT en la toma de usuario.
// BORRADOR pendiente de revisión por el titular. Datos de /lib/normativa/ict.ts
// (RD 346/2011, comprobado en el BOE). Los datos de la red del ejemplo son
// orientativos, no de norma.

import Link from "next/link";
import { calculateSignalLevels, type SignalLevelsInput } from "@/lib/calc/niveles-senal";
import type { Faq } from "@/content/preguntas";
import { formatNumber } from "@/lib/formato";
import { RTV_DEFAULT_FREQUENCIES_MHZ, RTV_IMPEDANCE_OHM, RTV_OUTLET_LEVEL_DBUV } from "@/lib/normativa/ict";

const range = RTV_OUTLET_LEVEL_DBUV;
const fLow = RTV_DEFAULT_FREQUENCIES_MHZ.low;
const fHigh = RTV_DEFAULT_FREQUENCIES_MHZ.high;

const common = { dropLengthM: 6, pauLossDb: 7.5, nearestOutletM: 4, farthestOutletM: 14, outletLossDb: 1 };
/** La misma red de tres plantas que sale al abrir la calculadora. */
const exampleInput: SignalLevelsInput = {
  headLevelLowDbuv: 92,
  headLevelHighDbuv: 92,
  lowFrequencyMhz: fLow,
  highFrequencyMhz: fHigh,
  cableLossLowDbPer100m: 12,
  cableLossHighDbPer100m: 15,
  extraLossDb: 0,
  floors: [
    { name: "Planta 3", trunkLengthM: 6, tapLossDb: 20, throughLossDb: 1.5, ...common },
    { name: "Planta 2", trunkLengthM: 3, tapLossDb: 16, throughLossDb: 1.5, ...common },
    { name: "Planta 1", trunkLengthM: 3, tapLossDb: 12, throughLossDb: 0, ...common },
  ],
};
const example = calculateSignalLevels(exampleInput);
const dbuv = (value: number) => `${formatNumber(value, 1)} dBµV`;

export const faqs: Faq[] = [
  {
    question: "¿Cuál es el nivel mínimo de TDT en una toma?",
    answer: `${range.min} dBµV, y el máximo ${range.max} dBµV (RD 346/2011, Anexo I, apdo. 4.5). Se mide en la toma de usuario, sobre ${RTV_IMPEDANCE_OHM} Ω.`,
  },
  {
    question: "¿A qué frecuencias se comprueba?",
    answer: `A la más baja y a la más alta de la banda de TDT, ${fLow} y ${fHigh} MHz. Desde el segundo dividendo digital la banda de televisión terrestre acaba en ${fHigh} MHz.`,
  },
  {
    question: "¿Basta con medir el nivel?",
    answer:
      "No. El reglamento pide también otros parámetros de calidad, como la relación portadora-ruido. El nivel en toma es solo la primera comprobación.",
  },
];

export function Content() {
  return (
    <>
      <h2>La respuesta corta</h2>
      <p>
        En una instalación de ICT, la televisión digital terrestre tiene que llegar a <strong>todas</strong> las tomas con un
        nivel <strong>entre {range.min} y {range.max} dBµV</strong> (RD 346/2011, Anexo I, apdo. 4.5). Por debajo, el
        televisor puede no sintonizar; por encima, se satura.
      </p>

      <h2>Qué tomas hay que mirar</h2>
      <p>No hace falta calcular todas. Basta con las dos que marcan los extremos:</p>
      <ul>
        <li>
          <strong>La más desfavorable</strong>: la toma más alejada, en la planta con más pérdidas, a la frecuencia más alta (
          {fHigh} MHz), porque el coaxial atenúa más cuanto más alta es la frecuencia. Tiene que quedar por encima de{" "}
          {range.min} dBµV.
        </li>
        <li>
          <strong>La más favorable</strong>: la más cercana, a la frecuencia más baja ({fLow} MHz). Tiene que quedar por
          debajo de {range.max} dBµV.
        </li>
      </ul>
      <p>
        Si entre una y otra hay más de {range.max - range.min} dB de diferencia, ningún ajuste de la cabecera las mete a las
        dos: hay que cambiar derivadores para igualar las plantas.
      </p>

      <h2>Ejemplo</h2>
      <p>
        Un edificio de tres plantas con la cabecera a 92 dBµV, derivadores de 20, 16 y 12 dB y un PAU de 7,5 dB (datos de
        catálogo de ejemplo):
      </p>
      <ul>
        <li>
          Toma más desfavorable: <strong>{dbuv(example.worst.levelDbuv)}</strong> ({example.worst.floorName}, a{" "}
          {example.worst.band === "high" ? fHigh : fLow} MHz).
        </li>
        <li>
          Toma más favorable: <strong>{dbuv(example.best.levelDbuv)}</strong> ({example.best.floorName}, a{" "}
          {example.best.band === "high" ? fHigh : fLow} MHz).
        </li>
      </ul>
      <p>
        La <Link href="/ict/niveles-de-senal">calculadora de niveles de señal</Link> hace el recorrido planta a planta con tu
        cabecera, tus derivadores y tu cable, y te dice el ajuste si alguna toma queda fuera. Para pasar los niveles a dBm o
        dBmV, la guía de <Link href="/guias/pasar-dbuv-a-dbm">dBµV a dBm</Link>.
      </p>
    </>
  );
}
