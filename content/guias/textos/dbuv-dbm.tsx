// Guía: pasar de dBµV a dBm y dBmV sobre 75 Ω.
// BORRADOR pendiente de revisión por el titular. Las cifras salen de
// convertSignalUnits (la misma función que el conversor).

import Link from "next/link";
import type { Faq } from "@/content/preguntas";
import { convertSignalUnits, DBUV_TO_DBM_OFFSET, DBUV_TO_DBMV_OFFSET } from "@/lib/calc/unidades-senal";
import { formatNumber } from "@/lib/formato";
import { RTV_IMPEDANCE_OHM, RTV_OUTLET_LEVEL_DBUV } from "@/lib/normativa/ict";

const LEVELS = [40, RTV_OUTLET_LEVEL_DBUV.min, 50, 60, RTV_OUTLET_LEVEL_DBUV.max, 80, 90, 100, 110, 120];
const offset = formatNumber(DBUV_TO_DBM_OFFSET, 2);
const convert = (value: number) => convertSignalUnits({ value, from: "dBµV", to: "dBm" });
const min = convert(RTV_OUTLET_LEVEL_DBUV.min);
const max = convert(RTV_OUTLET_LEVEL_DBUV.max);

export const faqs: Faq[] = [
  {
    question: "¿Cuántos dBm son 60 dBµV?",
    answer: `En ${RTV_IMPEDANCE_OHM} Ω, ${formatNumber(convert(60).dBm, 2)} dBm (60 − ${offset}). En dBmV son ${formatNumber(convert(60).dBmV, 0)} dBmV.`,
  },
  {
    question: "¿Por qué en 50 Ω la cifra es distinta?",
    answer: `Porque la diferencia entre dBµV y dBm depende de la impedancia: 90 + 10 · log₁₀(Z). En ${RTV_IMPEDANCE_OHM} Ω sale ${offset} dB; en 50 Ω, ${formatNumber(90 + 10 * Math.log10(50), 2)} dB. Televisión y satélite usan ${RTV_IMPEDANCE_OHM} Ω; muchos equipos de radio y de medida, 50 Ω.`,
  },
  {
    question: "¿Cuánto es en dBm el rango de TDT en toma?",
    answer: `De ${RTV_OUTLET_LEVEL_DBUV.min} a ${RTV_OUTLET_LEVEL_DBUV.max} dBµV, que en ${RTV_IMPEDANCE_OHM} Ω son de ${formatNumber(min.dBm, 2)} a ${formatNumber(max.dBm, 2)} dBm.`,
  },
];

export function Content() {
  return (
    <>
      <h2>Las fórmulas</h2>
      <pre tabIndex={0}>{`dBmV = dBµV − ${DBUV_TO_DBMV_OFFSET}
dBm  = dBµV − ${offset}        (en ${RTV_IMPEDANCE_OHM} Ω)

${offset} = 90 + 10 · log₁₀(${RTV_IMPEDANCE_OHM})`}</pre>
      <p>
        El paso a dBmV no depende de la impedancia: 1 mV son 1.000 µV, y 20 · log₁₀(1.000) = {DBUV_TO_DBMV_OFFSET} dB. El paso
        a dBm sí, porque compara una tensión con una potencia: P = U² / Z. En las redes de televisión y satélite, Z ={" "}
        {RTV_IMPEDANCE_OHM} Ω.
      </p>

      <h2>Tabla de equivalencias en {RTV_IMPEDANCE_OHM} Ω</h2>
      <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">dBµV</th>
              <th scope="col" className="num">
                dBmV
              </th>
              <th scope="col" className="num">
                dBm
              </th>
            </tr>
          </thead>
          <tbody>
            {LEVELS.map((level) => {
              const result = convert(level);
              return (
                <tr key={level}>
                  <th scope="row">
                    {level}
                    {level === RTV_OUTLET_LEVEL_DBUV.min ? " (mínimo TDT en toma)" : ""}
                    {level === RTV_OUTLET_LEVEL_DBUV.max ? " (máximo TDT en toma)" : ""}
                  </th>
                  <td className="num">{formatNumber(result.dBmV, 0)}</td>
                  <td className="num">{formatNumber(result.dBm, 2)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>
        Para cualquier otro valor, o para pasar a milivatios, usa el{" "}
        <Link href="/ict/conversor-unidades-senal">conversor de unidades de señal</Link>. Y para saber qué nivel llega a
        cada toma del edificio, la guía del <Link href="/guias/nivel-de-senal-tdt-en-la-toma">nivel de TDT en la toma</Link>.
      </p>
    </>
  );
}
