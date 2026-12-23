// Texto explicativo del conversor de unidades de señal.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).
//
// Los números de los ejemplos y de la tabla se calculan con la misma función
// que la calculadora, así que nunca se desajustan.

import { convertSignalUnits, DBUV_TO_DBM_OFFSET, scalePower } from "@/lib/calc/unidades-senal";
import type { Faq } from "@/content/preguntas";
import { formatNumber } from "@/lib/formato";
import { RTV_IMPEDANCE_OHM } from "@/lib/normativa/ict";

const Z = RTV_IMPEDANCE_OHM;
const offset = formatNumber(DBUV_TO_DBM_OFFSET, 2);
/** La misma constante en una red de 50 Ω, para la pregunta frecuente. */
const offset50 = formatNumber(90 + 10 * Math.log10(50), 2);

const example = convertSignalUnits({ value: 60, from: "dBµV", to: "dBm" });
const examplePower = scalePower(example.mW);

/** Valores de referencia para la tabla de equivalencias. */
const tableRows = [40, 50, 60, 70, 80, 90, 100, 110].map((level) => {
  const row = convertSignalUnits({ value: level, from: "dBµV", to: "dBm" });
  const power = scalePower(row.mW);
  return { level, dBmV: row.dBmV, dBm: row.dBm, power: `${formatNumber(power.value, 2)} ${power.unit}` };
});

export const signalUnitsFaqs: Faq[] = [
  {
    question: "¿Cuánto es 0 dBm en dBµV?",
    answer: `Sobre ${Z} Ω, 0 dBm (1 mW) equivale a ${offset} dBµV. Por eso la regla rápida es: dBµV = dBm + ${offset}.`,
  },
  {
    question: `¿Vale la misma fórmula en una red de 50 Ω?`,
    answer: `No. El paso entre dBµV y dBmV no depende de la impedancia, pero el paso a dBm sí. Sobre 50 Ω la constante es ${offset50} en lugar de ${offset}. Esta calculadora usa siempre ${Z} Ω, que es la impedancia de las redes de televisión.`,
  },
  {
    question: "¿Por qué hay niveles negativos?",
    answer:
      "Porque el decibelio compara con una referencia. Un nivel negativo solo indica que la señal está por debajo de esa referencia: −10 dBmV es una tensión menor que 1 mV, no una tensión negativa. Lo que no puede ser negativo ni cero es la potencia en mW.",
  },
  {
    question: "¿Qué unidad usa el medidor de campo?",
    answer:
      "En España lo habitual en televisión es el dBµV, que es también la unidad en la que el reglamento de ICT da los niveles en toma. Muchos medidores permiten cambiar a dBmV o a dBm. En fibra óptica se trabaja en dBm.",
  },
  {
    question: "¿Puedo sumar dos niveles en dBµV?",
    answer:
      "No directamente. Los decibelios de ganancia o de pérdida (dB) sí se suman y se restan a un nivel: 80 dBµV menos 12 dB de atenuación son 68 dBµV. Pero dos niveles absolutos no se suman en decibelios: para combinar dos señales hay que pasar a potencia, sumar y volver a decibelios.",
  },
];

export function SignalUnitsContent() {
  return (
    <>
      <h2>Para qué sirve convertir unidades de señal</h2>
      <p>
        En una red de televisión el nivel de señal se puede expresar de cuatro maneras: en <strong>dBµV</strong>, en{" "}
        <strong>dBmV</strong>, en <strong>dBm</strong> o directamente como potencia en <strong>mW</strong>. El
        reglamento de ICT y los medidores de campo usan sobre todo dBµV, muchos catálogos de amplificadores dan la
        salida en dBµV o en dBmV, y la fibra óptica y la radiofrecuencia profesional trabajan en dBm.
      </p>
      <p>
        Todas describen lo mismo. Este conversor pasa de una a otra sobre una impedancia de {Z} Ω, que es la de las
        redes de RTV.
      </p>

      <h2>Qué mide cada unidad</h2>
      <ul>
        <li>
          <strong>dBµV</strong>: tensión, en decibelios respecto a 1 microvoltio. 0 dBµV es 1 µV.
        </li>
        <li>
          <strong>dBmV</strong>: tensión, en decibelios respecto a 1 milivoltio. 0 dBmV es 1 mV.
        </li>
        <li>
          <strong>dBm</strong>: potencia, en decibelios respecto a 1 milivatio. 0 dBm es 1 mW.
        </li>
        <li>
          <strong>mW</strong>: potencia en milivatios, sin decibelios.
        </li>
      </ul>

      <h2>Fórmulas de conversión</h2>
      <pre tabIndex={0}>{`dBmV = dBµV − 60
dBm  = dBµV − ${offset}        (sobre ${Z} Ω)
mW   = 10 ^ (dBm / 10)

Al revés:
dBµV = dBmV + 60
dBµV = dBm + ${offset}
dBm  = 10 · log10(mW)`}</pre>
      <p>
        El 60 sale de que 1 mV son 1.000 µV, y 20 · log10(1.000) = 60 dB. El {offset} sale de la relación entre
        tensión y potencia, P = U² / Z: al pasarla a decibelios queda 90 + 10 · log10(Z), que con Z = {Z} Ω da{" "}
        {offset}.
      </p>

      <h2>Ejemplo resuelto</h2>
      <p>Un medidor marca 60 dBµV en una toma. En las demás unidades:</p>
      <pre tabIndex={0}>{`dBmV = 60 − 60 = ${formatNumber(example.dBmV, 2)} dBmV
dBm  = 60 − ${offset} = ${formatNumber(example.dBm, 2)} dBm
P    = 10 ^ (${formatNumber(example.dBm, 2)} / 10) = ${formatNumber(examplePower.value, 2)} ${examplePower.unit}`}</pre>
      <p>
        Es decir, 60 dBµV son exactamente 1 mV de tensión, y sobre {Z} Ω eso es una potencia de solo{" "}
        {formatNumber(examplePower.value, 1)} {examplePower.unit}. Las señales de televisión en toma son muy pequeñas,
        y por eso se manejan en decibelios.
      </p>

      <h2>Tabla de equivalencias sobre {Z} Ω</h2>
      <div className="mb-4 overflow-x-auto" tabIndex={0} role="group" aria-label="Tabla">
        <table className="w-full min-w-[26rem] border-collapse text-left font-mono text-sm">
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th scope="col" className="py-2 pr-4 font-semibold">dBµV</th>
              <th scope="col" className="py-2 pr-4 font-semibold">dBmV</th>
              <th scope="col" className="py-2 pr-4 font-semibold">dBm</th>
              <th scope="col" className="py-2 font-semibold">Potencia</th>
            </tr>
          </thead>
          <tbody>
            {tableRows.map((row) => (
              <tr key={row.level} className="border-b border-border last:border-b-0">
                <th scope="row" className="py-2 pr-4 font-semibold text-foreground">{row.level}</th>
                <td className="py-2 pr-4">{formatNumber(row.dBmV, 0)}</td>
                <td className="py-2 pr-4">{formatNumber(row.dBm, 2)}</td>
                <td className="py-2">{row.power}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Errores frecuentes</h2>
      <ul>
        <li>
          <strong>Confundir dBµV con dBmV.</strong> Hay 60 dB de diferencia entre uno y otro. Un amplificador que da
          50 dBmV está dando 110 dBµV.
        </li>
        <li>
          <strong>Usar la constante de 50 Ω.</strong> La de 50 Ω es {offset50} y aparece en mucha documentación de
          radiofrecuencia. En televisión, con {Z} Ω, es {offset}.
        </li>
        <li>
          <strong>Sumar niveles absolutos.</strong> A un nivel se le suman ganancias y se le restan pérdidas, pero dos
          niveles en dBµV no se suman entre sí.
        </li>
        <li>
          <strong>Mezclar dB con dBµV.</strong> El dB a secas es una relación (ganancia o atenuación). El dBµV es un
          nivel concreto.
        </li>
        <li>
          <strong>Tomar por error un nivel negativo.</strong> En dBmV y en dBm los niveles de una toma suelen ser
          negativos o cercanos a cero, y es correcto.
        </li>
      </ul>
    </>
  );
}
