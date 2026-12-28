// Texto explicativo de la calculadora de niveles de señal en tomas.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).
//
// Los números del ejemplo se calculan con la misma función que la
// calculadora, así que nunca se desajustan. Los datos de cable, derivadores,
// PAU y tomas del ejemplo son orientativos, no son valores de norma.

import { calculateSignalLevels, pathLoss, type SignalLevelsInput } from "@/lib/calc/niveles-senal";
import type { Faq } from "@/content/preguntas";
import { formatCompact, formatNumber } from "@/lib/formato";
import { RTV_DEFAULT_FREQUENCIES_MHZ, RTV_OUTLET_LEVEL_DBUV } from "@/lib/normativa/ict";
import { RTV_HEADEND } from "@/lib/normativa/ict-rtv";

const range = RTV_OUTLET_LEVEL_DBUV;
const rangeWidth = range.max - range.min;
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
/** Camino hasta la toma más lejana de la planta 2, a la frecuencia alta. */
const path = pathLoss(exampleInput, 1, "farthest", "high");
const pathLevel = exampleInput.headLevelHighDbuv - path.totalDb;

export const signalLevelsFaqs: Faq[] = [
  {
    question: "¿Qué nivel de señal tiene que haber en una toma de televisión?",
    answer: `Para la televisión digital terrestre, el reglamento de ICT pide entre ${range.min} y ${range.max} dBµV en la toma de usuario. Por debajo, el receptor puede no enganchar la señal; por encima, se puede saturar.`,
  },
  {
    question: "¿Por qué se calcula a dos frecuencias?",
    answer:
      "Porque el cable coaxial atenúa más cuanto más alta es la frecuencia. Si todas las tomas cumplen a la frecuencia más baja y a la más alta de la banda, cumplen también en las intermedias. La toma más desfavorable casi siempre sale a la frecuencia alta, y la más favorable, a la baja.",
  },
  {
    question: "¿Qué diferencia hay entre pérdida de derivación y pérdida de paso?",
    answer:
      "Un derivador tiene una entrada, una salida de paso y una o varias salidas de derivación. La pérdida de derivación es la que sufre la señal que sale hacia la vivienda. La pérdida de paso (o de inserción) es la que sufre la señal que continúa hacia las plantas siguientes, y es mucho menor.",
  },
  {
    question: "¿Cómo se eligen los derivadores?",
    answer:
      "Para compensar la red. Cerca de la cabecera la señal llega con mucho nivel, así que se ponen derivadores con mucha pérdida de derivación. Lejos de la cabecera la señal ya ha perdido nivel en el cable y en los pasos anteriores, y se ponen derivadores con menos pérdida. El objetivo es que todas las tomas queden con niveles parecidos.",
  },
  {
    question: "¿Qué hago si unas tomas se pasan y otras no llegan?",
    answer: `Si la diferencia entre la toma más favorable y la más desfavorable es mayor de ${rangeWidth} dB, no hay ajuste de la cabecera que lo arregle: al subir la ganancia se pasan unas y al bajarla no llegan otras. Hay que cambiar derivadores para acercar los niveles entre plantas.`,
  },
  {
    question: "¿Basta con que el nivel esté dentro del rango?",
    answer:
      "No. El nivel en toma es la primera comprobación, pero el reglamento exige además otros parámetros de calidad de la señal, como la relación portadora-ruido y la respuesta en frecuencia de la red, que esta calculadora no comprueba.",
  },
];

export function SignalLevelsContent() {
  return (
    <>
      <h2>Qué es el nivel de señal en toma</h2>
      <p>
        En una instalación colectiva de televisión, la señal sale del amplificador de cabecera con un nivel alto y
        va perdiendo nivel por el camino: en el cable, en cada derivador, en el punto de acceso al usuario (PAU) y en
        la propia toma. Lo que queda al final es el <strong>nivel de señal en toma</strong>, y el reglamento de ICT
        (<strong>RD 346/2011</strong>) exige que esté dentro de un rango en todas las tomas del edificio: entre{" "}
        {range.min} y {range.max} dBµV para la televisión digital terrestre.
      </p>
      <p>
        Esta calculadora recorre la red planta a planta y te dice qué nivel llega a cada toma, cuál es la más
        favorable y cuál la más desfavorable, y qué ajuste hace falta si alguna queda fuera.
      </p>

      <h2>Fórmula</h2>
      <pre tabIndex={0}>{`Nivel en toma = nivel de salida de cabecera − atenuación total del camino

Atenuación del camino =
    cable (metros · dB/100 m / 100)
  + pérdida de paso de los derivadores anteriores
  + pérdida de derivación del derivador de la planta
  + pérdida del PAU y de su distribuidor
  + pérdida de la toma
  + otras pérdidas a la salida de la cabecera`}</pre>
      <p>
        Todo va en decibelios, así que las atenuaciones se suman y se restan del nivel de cabecera. El cable se
        cuenta entero: desde la cabecera hasta el derivador de la planta, de ahí al PAU y del PAU a la toma.
      </p>

      <h2>Cómo montar la red en la calculadora</h2>
      <ol>
        <li>
          Escribe el nivel de salida de la cabecera y la atenuación del cable a las dos frecuencias. Los dos datos
          salen de los catálogos del amplificador y del cable. La cabecera puede salir como mucho a{" "}
          {RTV_HEADEND.maxOutputDbuv.digital} dBµV con señales digitales de TDT, y a {RTV_HEADEND.maxOutputDbuv.satellite}{" "}
          dBµV en la banda de satélite.
        </li>
        <li>
          Añade las plantas en el orden en que las recorre el cable, empezando por la más cercana a la cabecera. En
          un edificio con la cabecera en la cubierta, la primera es la planta más alta.
        </li>
        <li>
          En cada planta, indica los metros de cable, el derivador (pérdida de derivación y de paso), el PAU y la
          distancia a la toma más cercana y a la más lejana de la vivienda.
        </li>
        <li>Si varias plantas son iguales, rellena una y usa el botón de duplicar.</li>
      </ol>

      <h2>Ejemplo resuelto</h2>
      <p>
        Un edificio de tres plantas con la cabecera en la cubierta, que sale a {formatCompact(exampleInput.headLevelHighDbuv)}{" "}
        dBµV. El cable atenúa {formatCompact(exampleInput.cableLossLowDbPer100m)} dB/100 m a {fLow} MHz y{" "}
        {formatCompact(exampleInput.cableLossHighDbPer100m)} dB/100 m a {fHigh} MHz. Los derivadores son de 20, 16 y 12
        dB, con 1,5 dB de paso. Para la toma más lejana de la planta 2, a {fHigh} MHz:
      </p>
      <pre tabIndex={0}>{`Cable: 6 + 3 + 6 + 14 = ${formatCompact(path.cableLengthM)} m  →  ${formatCompact(path.cableLengthM)} · ${formatCompact(exampleInput.cableLossHighDbPer100m)} / 100 = ${formatNumber(path.cableLossDb, 2)} dB
Paso del derivador de la planta 3: ${formatCompact(path.throughLossDb)} dB
Derivación: ${formatCompact(path.tapLossDb)} dB · PAU: ${formatCompact(path.pauLossDb)} dB · Toma: ${formatCompact(path.outletLossDb)} dB

Atenuación total = ${formatNumber(path.totalDb, 2)} dB
Nivel en toma = ${formatCompact(exampleInput.headLevelHighDbuv)} − ${formatNumber(path.totalDb, 2)} = ${formatNumber(pathLevel, 2)} dBµV`}</pre>
      <p>
        Repitiendo la cuenta en todas las tomas, los niveles van de {formatNumber(example.worst.levelDbuv, 1)} dBµV (
        {example.worst.floorName}) a {formatNumber(example.best.levelDbuv, 1)} dBµV ({example.best.floorName}). Todas
        quedan dentro del rango, con solo {formatNumber(example.spreadDb, 1)} dB de diferencia entre la mejor y la
        peor: la red está bien compensada.
      </p>

      <h2>Errores frecuentes</h2>
      <ul>
        <li>
          <strong>Calcular solo a una frecuencia.</strong> A la frecuencia alta el cable atenúa más, y una toma que
          cumple a la baja puede no llegar a la alta.
        </li>
        <li>
          <strong>Olvidar las pérdidas de paso.</strong> Cada derivador por el que pasa la señal resta un poco, y en
          un edificio alto la suma pesa.
        </li>
        <li>
          <strong>Poner el mismo derivador en todas las plantas.</strong> Las plantas cercanas a la cabecera se pasan
          de nivel y las lejanas se quedan cortas.
        </li>
        <li>
          <strong>Contar solo el cable de la vertical.</strong> También atenúan el tramo hasta el PAU y el de la red
          interior hasta la toma.
        </li>
        <li>
          <strong>Mirar solo la toma más desfavorable.</strong> El rango tiene máximo: una toma con demasiada señal
          tampoco cumple.
        </li>
        <li>
          <strong>Usar atenuaciones genéricas.</strong> La del cable y las de los derivadores cambian de un modelo a
          otro. Hay que usar las del catálogo del material que se va a instalar.
        </li>
      </ul>
    </>
  );
}
