// Texto explicativo de la calculadora de sección de cable.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).
//
// El ejemplo se calcula con la misma función que la calculadora, con las
// intensidades de la tabla 1 de la ITC-BT-19. Si algún día no hubiera tablas
// cargadas, el ejemplo explicaría el paso sin dar valores.

import { calculateVoltageDrop } from "@/lib/calc/caida-tension";
import { calculateCableSection, designCurrent, type CableSectionInput } from "@/lib/calc/seccion-cable";
import type { Faq } from "@/content/preguntas";
import { formatCompact, formatNumber } from "@/lib/formato";
import { AMPACITY_SCOPE_NOTE, NORMATIVE_AMPACITY_DATA } from "@/lib/normativa/intensidades";
import { PROTECTIVE_CONDUCTOR, STANDARD_BREAKER_RATINGS_A, VOLTAGE_DROP_LIMITS } from "@/lib/normativa/rebt";

/** Circuito del ejemplo: monofásico de vivienda, 3.680 W a 30 m, cobre con PVC en tubo empotrado. */
const exampleInput: CableSectionInput = {
  lineType: "singlePhase",
  load: { kind: "power", powerW: 3680 },
  powerFactor: 1,
  lengthM: 30,
  material: "copper",
  insulation: "PVC",
  stretch: "dwelling",
  method: "B1",
  ambientC: null,
  groupedCircuits: 1,
};

const ib = designCurrent(exampleInput);
const limit = VOLTAGE_DROP_LIMITS.dwelling.percent;
const dropWith = (sectionMm2: number) =>
  calculateVoltageDrop({
    lineType: "singlePhase",
    load: { kind: "power", powerW: 3680 },
    lengthM: 30,
    sectionMm2,
    material: "copper",
    insulation: "PVC",
    stretch: "dwelling",
  });
const drop25 = dropWith(2.5);
const drop4 = dropWith(4);

/** Solo hay resultado completo cuando hay tablas cargadas. */
const outcome = calculateCableSection(exampleInput, NORMATIVE_AMPACITY_DATA);
const full = outcome.ok ? outcome.result : null;

const pe = PROTECTIVE_CONDUCTOR;
const breakers = STANDARD_BREAKER_RATINGS_A.join(", ");

export const cableSectionFaqs: Faq[] = [
  {
    question: "¿Qué manda más, la intensidad o la caída de tensión?",
    answer:
      "Depende de la longitud. En líneas cortas suele mandar la intensidad admisible; en líneas largas, la caída de tensión. Por eso hay que calcular las dos secciones y quedarse siempre con la mayor.",
  },
  {
    question: "¿Qué es el método de instalación?",
    answer:
      "Es la forma en que va colocado el cable: en tubo empotrado, en tubo en superficie, directamente sobre la pared, en bandeja, enterrado... Cada forma disipa el calor de una manera y por eso admite una corriente distinta. La tabla 1 de la ITC-BT-19 recoge las formas A, A2, B, B2, C, E, F y G; la norma UNE-HD 60364-5-52 llama A1 y B1 a las que la tabla llama A y B, y añade los cables enterrados (D).",
  },
  {
    question: "¿Por qué baja la intensidad admisible con la temperatura y el agrupamiento?",
    answer:
      "Porque el límite de un cable es la temperatura que aguanta su aislamiento. Si el ambiente está más caliente que el de referencia de la tabla, o si varios circuitos cargados comparten el mismo tubo o bandeja y se calientan entre sí, el cable puede llevar menos corriente. Los factores de corrección reducen la intensidad de la tabla para tenerlo en cuenta.",
  },
  {
    question: "¿De dónde salen las intensidades admisibles?",
    answer:
      "De la tabla 1 de la ITC-BT-19 del Reglamento Electrotécnico para Baja Tensión, publicada en el BOE: conductores de cobre, aire a 40 °C y un solo circuito. Para aluminio, cables enterrados, otras temperaturas o varios circuitos juntos, la propia ITC-BT-19 remite a la norma UNE-HD 60364-5-52, que esta calculadora no incluye.",
  },
  {
    question: "¿Cómo se elige el magnetotérmico?",
    answer: `Su calibre (In) tiene que quedar entre la intensidad de cálculo (Ib) y la intensidad admisible del cable ya corregida (Iz): Ib ≤ In ≤ Iz. Así el interruptor no salta en funcionamiento normal y protege el cable antes de que se sobrecargue. Los calibres habituales son ${breakers} A.`,
  },
  {
    question: "¿Qué sección lleva el conductor de protección?",
    answer: `Según la ITC-BT-18: la misma que la fase hasta ${pe.sameUpToMm2} mm²; ${pe.fixedSectionMm2} mm² para fases de más de ${pe.sameUpToMm2} y hasta ${pe.fixedUpToMm2} mm²; y la mitad de la fase por encima de ${pe.fixedUpToMm2} mm².`,
  },
  {
    question: "¿Y si la calculadora sube de sección por la protección?",
    answer:
      "Ocurre cuando entre la intensidad de cálculo y la admisible del cable no cabe ningún calibre normalizado. En ese caso la sección que cumplía por intensidad y por caída de tensión no se puede proteger bien, y se pasa a la siguiente.",
  },
];

export function CableSectionContent() {
  return (
    <>
      <h2>Cómo se calcula la sección de un cable</h2>
      <p>
        La sección de un cable no se elige con un solo criterio. Tiene que cumplir <strong>tres condiciones a la vez</strong>:
        que el cable aguante la corriente sin calentarse de más, que la caída de tensión no supere el límite del
        reglamento, y que exista una protección que lo proteja de verdad. Esta calculadora comprueba las tres y te da
        la sección más pequeña que las cumple.
      </p>

      <h2>Los pasos del cálculo</h2>
      <ol>
        <li>
          <strong>Intensidad de cálculo (Ib).</strong> La corriente que va a circular por la línea, a partir de la
          potencia y del cos φ.
        </li>
        <li>
          <strong>Sección por intensidad admisible.</strong> En la tabla del método de instalación se busca la menor
          sección cuya intensidad admisible, multiplicada por los factores de corrección de temperatura y de
          agrupamiento, sea mayor o igual que Ib.
        </li>
        <li>
          <strong>Sección por caída de tensión.</strong> La menor sección con la que la caída no supera el límite del
          tramo.
        </li>
        <li>
          <strong>Se elige la mayor de las dos.</strong>
        </li>
        <li>
          <strong>Protección.</strong> Se busca el calibre normalizado que cumple Ib ≤ In ≤ Iz. Si no cabe ninguno, se
          sube de sección.
        </li>
        <li>
          <strong>Conductor de protección.</strong> Su sección mínima sale de la sección de fase.
        </li>
      </ol>

      <h2>Fórmulas</h2>
      <pre tabIndex={0}>{`Intensidad de cálculo
Monofásica:  Ib = P / (U · cos φ)
Trifásica:   Ib = P / (√3 · U · cos φ)

Intensidad admisible corregida
Iz = I tabla · k temperatura · k agrupamiento

Condición de la protección
Ib ≤ In ≤ Iz`}</pre>
      <ul>
        <li>
          <strong>Ib</strong>: intensidad de cálculo de la línea, en amperios.
        </li>
        <li>
          <strong>I tabla</strong>: intensidad admisible de la tabla 1 de la ITC-BT-19 para el método de
          instalación, el aislamiento y el número de conductores cargados (2 en monofásica, 3 en trifásica).
        </li>
        <li>
          <strong>Iz</strong>: intensidad admisible del cable en sus condiciones reales.
        </li>
        <li>
          <strong>In</strong>: calibre del interruptor automático.
        </li>
      </ul>
      <p>La caída de tensión se calcula con las mismas fórmulas que en la calculadora de caída de tensión.</p>

      <h2>De dónde salen las intensidades</h2>
      <p>{AMPACITY_SCOPE_NOTE}</p>
      <p>
        El aislamiento decide la columna: los cables termoplásticos, como los de PVC o los de poliolefina de 70 °C,
        van por la columna de PVC; los termoestables de 90 °C, como los de XLPE o EPR, por la de XLPE.
      </p>

      <h2>Ejemplo resuelto</h2>
      <p>
        Un circuito monofásico de una vivienda alimenta 3.680 W a 30 m del cuadro, con conductores de cobre con
        aislamiento de PVC en tubo empotrado en obra (método B1, la fila B de la tabla), sin otros circuitos en el
        mismo tubo.
      </p>
      <pre tabIndex={0}>{`Ib = 3.680 / (230 · 1) = ${formatNumber(ib, 2)} A`}</pre>
      {full ? (
        <>
          <p>
            <strong>Por intensidad admisible:</strong> en la tabla 1 de la ITC-BT-19, la primera sección que admite
            al menos {formatNumber(ib, 0)} A es la de {formatCompact(full.sectionByAmpacityMm2)} mm².
          </p>
          <p>
            <strong>Por caída de tensión</strong> (límite del {formatCompact(limit)} %): la primera sección que cumple
            es la de {formatCompact(full.sectionByVoltageDropMm2)} mm².
          </p>
          <p>
            La sección elegida es la de <strong>{formatCompact(full.sectionMm2)} mm²</strong>, con una intensidad
            admisible de {formatNumber(full.correctedAmpacityA, 1)} A y una caída de tensión del{" "}
            {formatNumber(full.voltageDropPercent, 2)} %.
            {full.breakerA !== null ? ` El magnetotérmico es de ${full.breakerA} A.` : ""} El conductor de protección
            es de {formatCompact(full.protectiveConductorMm2)} mm².
          </p>
        </>
      ) : (
        <>
          <p>
            <strong>Por intensidad admisible:</strong> en la tabla del método B1 para cobre con PVC y 2 conductores
            cargados se busca la primera sección que admite al menos {formatNumber(ib, 0)} A.
          </p>
          <p>
            <strong>Por caída de tensión</strong> (límite del {formatCompact(limit)} %):
          </p>
          <pre tabIndex={0}>{`Con 2,5 mm²:  e = 2 · 30 · 3.680 / (${formatCompact(drop25.conductivity)} · 2,5 · 230) = ${formatNumber(drop25.dropV, 2)} V = ${formatNumber(drop25.dropPercent, 2)} %   ${drop25.compliant ? "cumple" : "no cumple"}
Con 4 mm²:    e = 2 · 30 · 3.680 / (${formatCompact(drop4.conductivity)} · 4 · 230) = ${formatNumber(drop4.dropV, 2)} V = ${formatNumber(drop4.dropPercent, 2)} %   ${drop4.compliant ? "cumple" : "no cumple"}`}</pre>
          <p>
            {!drop25.compliant && drop4.compliant
              ? "Aunque la tabla admitiera esa corriente con 2,5 mm², a 30 m la caída de tensión obliga a pasar a 4 mm². "
              : ""}
            Con la sección elegida se comprueba que cabe un magnetotérmico entre Ib y la intensidad admisible, y se
            saca el conductor de protección.
          </p>
        </>
      )}

      <h2>Errores frecuentes</h2>
      <ul>
        <li>
          <strong>Mirar solo la intensidad.</strong> En una tirada larga, la sección que aguanta la corriente puede
          no cumplir la caída de tensión.
        </li>
        <li>
          <strong>Usar la tabla de otro método de instalación.</strong> El mismo cable admite intensidades distintas
          en tubo empotrado, en bandeja o enterrado.
        </li>
        <li>
          <strong>Olvidar el agrupamiento.</strong> Varios circuitos cargados en el mismo tubo o bandeja reducen la
          intensidad admisible de todos.
        </li>
        <li>
          <strong>Elegir el magnetotérmico solo por la carga.</strong> Si su calibre es mayor que la intensidad
          admisible del cable, el cable queda sin proteger.
        </li>
        <li>
          <strong>Contar mal los conductores cargados.</strong> En una línea trifásica equilibrada son 3; el neutro y
          el conductor de protección no cuentan.
        </li>
      </ul>
    </>
  );
}
