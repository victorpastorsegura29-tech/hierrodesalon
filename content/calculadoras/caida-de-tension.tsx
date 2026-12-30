// Texto explicativo de la calculadora de caída de tensión.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).
//
// Los números del ejemplo y la tabla de límites se calculan con la misma
// función y los mismos datos normativos que la calculadora, así que nunca se
// desajustan si cambia un valor en /lib/normativa.

import { calculateVoltageDrop } from "@/lib/calc/caida-tension";
import { LOAD_TYPES } from "@/lib/cargas/tipos-de-carga";
import type { Faq } from "@/content/preguntas";
import { formatCompact, formatNumber } from "@/lib/formato";
import { CONDUCTIVITY, CONDUCTOR_REACTANCE, VOLTAGE_DROP_LIMITS } from "@/lib/normativa/rebt";

/** Automático del circuito del ejemplo: 3.000 W son 13 A, y el primer calibre que los deja pasar es el de 16 A. */
const EXAMPLE_BREAKER_A = 16;

const example = calculateVoltageDrop({
  lineType: "singlePhase",
  load: { kind: "power", powerW: 3000 },
  lengthM: 25,
  sectionMm2: 2.5,
  material: "copper",
  insulation: "PVC",
  stretch: "dwelling",
  breakerA: EXAMPLE_BREAKER_A,
});

const failing = calculateVoltageDrop({
  lineType: "singlePhase",
  load: { kind: "power", powerW: 3000 },
  lengthM: 40,
  sectionMm2: 2.5,
  material: "copper",
  insulation: "PVC",
  stretch: "dwelling",
  breakerA: EXAMPLE_BREAKER_A,
});

const limitRows = Object.values(VOLTAGE_DROP_LIMITS);

/** Pasa a minúscula solo la primera letra (respeta siglas como LGA). */
const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

export const voltageDropFaqs: Faq[] = [
  {
    question: "¿Qué longitud hay que poner: la de ida o la de ida y vuelta?",
    answer:
      "Solo la de ida: la distancia desde el origen de la línea hasta el receptor. En monofásica la fórmula ya multiplica por 2 para contar el conductor de vuelta, así que si pones el doble de longitud la caída te saldrá el doble de la real.",
  },
  {
    question: "¿Por qué en una vivienda se calcula con el automático y no con la potencia?",
    answer:
      "Porque lo pide la ITC-BT-25 en su apartado 3: la caída de un circuito de vivienda se calcula con la intensidad nominal de su automático y hasta el punto más alejado. En un circuito de tomas se puede enchufar cualquier cosa hasta que salte el automático, así que cuenta su calibre. La calculadora pone el calibre que toca por la carga y puedes cambiarlo si ya sabes cuál lleva.",
  },
  {
    question: "¿Por qué se usa la conductividad a 70 °C o a 90 °C y no a 20 °C?",
    answer:
      "Porque es el caso más desfavorable. Un cable en servicio se calienta y, cuanto más caliente, peor conduce. La calculadora usa la conductividad a la temperatura máxima del aislamiento (70 °C con PVC y 90 °C con XLPE o EPR). Con el valor a 20 °C la caída saldría menor de lo que puede llegar a ser.",
  },
  {
    question: "Si la caída de tensión cumple, ¿ya vale esa sección?",
    answer:
      "No. La sección tiene que cumplir dos condiciones: la caída de tensión y la intensidad admisible del cable según cómo está instalado. Se elige la mayor de las dos secciones y después se comprueba que la protección es adecuada. Además, hay tramos con un mínimo fijo: 6 mm² en una derivación individual (ITC-BT-15) y 10 mm² de cobre o 16 mm² de aluminio en la línea general de alimentación (ITC-BT-14). Esta calculadora comprueba la caída y avisa si no llegas a ese mínimo. La intensidad se comprueba en la calculadora de sección de cable.",
  },
  {
    question: "¿Qué cos φ pongo?",
    answer:
      `Solo hace falta si das la carga como intensidad, si quieres ver la intensidad que corresponde a la potencia máxima o si el cable pasa de ${CONDUCTOR_REACTANCE.negligibleUpToMm2} mm². Si das la potencia activa y el cable es de ${CONDUCTOR_REACTANCE.negligibleUpToMm2} mm² o menos, el cos φ no interviene en la fórmula. Si no conoces el del receptor, elige el tipo de carga y se rellena con un valor orientativo: ${formatCompact(LOAD_TYPES.resistive.powerFactor)} en resistencias y halógenas, ${formatCompact(LOAD_TYPES.discharge.powerFactor)} en fluorescentes y en LED de más de 25 W, ${formatCompact(LOAD_TYPES.ledSmall.powerFactor)} en bombillas LED pequeñas y ${formatCompact(LOAD_TYPES.motorSinglePhase.powerFactor)} o ${formatCompact(LOAD_TYPES.motorThreePhase.powerFactor)} en motores. El dato bueno está en la placa del aparato. Con la intensidad, ante la duda, 1 es el lado seguro hasta ${CONDUCTOR_REACTANCE.negligibleUpToMm2} mm²: da la caída más alta.`,
  },
  {
    question: "¿La caída de la derivación individual se suma a la de la instalación interior?",
    answer:
      "Cada tramo tiene su propio límite y se calcula por separado. La ITC-BT-19 permite además compensar la caída entre la instalación interior y la derivación individual, siempre que la caída total sea inferior a la suma de los límites de ambos tramos.",
  },
  {
    question: "¿Cuenta la reactancia del cable?",
    answer: `Sí, en secciones de más de ${CONDUCTOR_REACTANCE.negligibleUpToMm2} mm². Hasta ahí es tan pequeña que la Guía Técnica del Ministerio permite no contarla. Por encima, la calculadora pide el cos φ de la carga y suma su efecto con los valores del Anexo 2 de la guía: en 240 mm² con un cos φ de 0,8, la caída sale casi un 19 % más alta que sin contarla.`,
  },
  {
    question: "¿Sirve para cables de aluminio?",
    answer:
      "Sí. Elige aluminio como material y la calculadora usa su conductividad, que es menor que la del cobre. Por eso, para la misma caída de tensión, un cable de aluminio necesita más sección.",
  },
];

export function VoltageDropContent() {
  return (
    <>
      <h2>Qué es la caída de tensión</h2>
      <p>
        Todo cable tiene resistencia. Al circular corriente, una parte de la tensión se queda por el camino, y al
        receptor le llega menos tensión de la que sale del cuadro. Esa diferencia es la <strong>caída de tensión</strong>,
        y se expresa en voltios o en porcentaje de la tensión nominal.
      </p>
      <p>
        Una caída excesiva hace que los motores arranquen peor, que las luces den menos y que los equipos electrónicos
        fallen. Por eso el Reglamento Electrotécnico para Baja Tensión (REBT) fija un máximo para cada tramo de la
        instalación, y es uno de los dos criterios para elegir la sección de un cable.
      </p>

      <h2>Límites de caída de tensión según el REBT</h2>
      <p>El límite depende del tramo de la instalación al que pertenece la línea:</p>
      <ul>
        {limitRows.map((limit) => (
          <li key={`${limit.group}-${limit.name}`}>
            <strong>
              {limit.group} · {lowerFirst(limit.name)}:
            </strong>{" "}
            {formatCompact(limit.percent)} % ({limit.reference}).
          </li>
        ))}
      </ul>

      <h2>Fórmula de la caída de tensión</h2>
      <p>La fórmula cambia según la línea sea monofásica o trifásica, y según conozcas la potencia o la intensidad:</p>
      <pre tabIndex={0}>{`Monofásica:  e = 2 · L · P / (γ · S · U)    o    e = 2 · L · I · cos φ / (γ · S)
Trifásica:   e = L · P / (γ · S · U)        o    e = √3 · L · I · cos φ / (γ · S)

En porcentaje:  e (%) = 100 · e / U`}</pre>
      <p>
        En cables de más de {CONDUCTOR_REACTANCE.negligibleUpToMm2} mm² cuenta también la reactancia: el resultado se
        multiplica por 1 + (X / R) · tan φ, con la relación X / R de la {CONDUCTOR_REACTANCE.reference}:{" "}
        {CONDUCTOR_REACTANCE.ratios.map((row) => `${formatNumber(row.ratio, 2)} en ${row.sectionMm2} mm²`).join(", ")}.
      </p>
      <ul>
        <li>
          <strong>e</strong>: caída de tensión, en voltios.
        </li>
        <li>
          <strong>L</strong>: longitud de la línea, en metros (solo ida).
        </li>
        <li>
          <strong>P</strong>: potencia activa, en vatios. <strong>I</strong>: intensidad, en amperios.
        </li>
        <li>
          <strong>S</strong>: sección del conductor, en mm².
        </li>
        <li>
          <strong>U</strong>: tensión nominal: 230 V en monofásica y 400 V en trifásica.
        </li>
        <li>
          <strong>γ</strong>: conductividad del conductor a su temperatura de servicio, en m/(Ω·mm²). Para el cobre,{" "}
          {CONDUCTIVITY.copper[70]} a 70 °C (PVC) y {CONDUCTIVITY.copper[90]} a 90 °C (XLPE o EPR). Para el aluminio,{" "}
          {CONDUCTIVITY.aluminium[70]} y {CONDUCTIVITY.aluminium[90]}.
        </li>
      </ul>

      <h2>Ejemplo resuelto</h2>
      <p>
        Un circuito monofásico de una vivienda alimenta 3.000 W a 25 m del cuadro, con cable de cobre de 2,5 mm² y
        aislamiento de PVC. Son 13 A, así que lleva un automático de {EXAMPLE_BREAKER_A} A, y en una vivienda la caída se
        calcula con esa intensidad (ITC-BT-25, apdo. 3):
      </p>
      <pre tabIndex={0}>{`e = 2 · 25 · ${EXAMPLE_BREAKER_A} / (${formatCompact(example.conductivity)} · 2,5) = ${formatNumber(example.dropV, 2)} V
e (%) = 100 · ${formatNumber(example.dropV, 2)} / 230 = ${formatNumber(example.dropPercent, 2)} %`}</pre>
      <p>
        El límite en una vivienda es del {formatCompact(example.limit?.value ?? 0)} %, así que la línea{" "}
        <strong>cumple</strong>, casi sin margen. Si el receptor estuviera a 40 m, la caída subiría al{" "}
        {formatNumber(failing.dropPercent, 2)} % y ya no cumpliría
        {failing.minimumSection
          ? `: habría que pasar a ${formatCompact(failing.minimumSection.sectionMm2)} mm², con lo que quedaría en el ${formatNumber(failing.minimumSection.dropPercent, 2)} %.`
          : "."}
      </p>

      <h2>Errores frecuentes</h2>
      <ul>
        <li>
          <strong>Poner la longitud de ida y vuelta.</strong> La fórmula monofásica ya lleva el 2. Se pone solo la
          distancia hasta el receptor.
        </li>
        <li>
          <strong>Usar la conductividad a 20 °C.</strong> Con el cable en carga la conductividad es menor. Calcular con
          56 en lugar de {CONDUCTIVITY.copper[70]} da una caída más baja que la real.
        </li>
        <li>
          <strong>Mezclar vatios y kilovatios.</strong> En la fórmula la potencia va en vatios. Un error aquí cambia el
          resultado mil veces.
        </li>
        <li>
          <strong>Aplicar el límite de otro tramo.</strong> Una derivación individual no tiene el 3 % de un circuito
          interior, sino un límite bastante más bajo.
        </li>
        <li>
          <strong>Calcular un circuito de vivienda con la potencia del aparato.</strong> Se calcula con el calibre del
          automático: con 3.000 W a 25 m saldría un {formatNumber(example.loadDropPercent ?? 0, 2)} %, pero con sus{" "}
          {EXAMPLE_BREAKER_A} A es un {formatNumber(example.dropPercent, 2)} %.
        </li>
        <li>
          <strong>Dar por buena la sección solo con la caída de tensión.</strong> También hay que comprobar la intensidad
          admisible del cable, su protección y el mínimo del tramo: una derivación individual nunca baja de 6 mm².
        </li>
      </ul>
    </>
  );
}
