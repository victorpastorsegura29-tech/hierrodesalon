// Texto explicativo de la calculadora de corrección del factor de potencia.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).
//
// Las cifras del texto salen de /lib/normativa y de la misma función que usa la
// calculadora, así que nunca se desajustan.

import type { Faq } from "@/content/preguntas";
import { calculateCompensation } from "@/lib/calc/factor-potencia";
import { formatCompact, formatNumber } from "@/lib/formato";
import { AUTOMATIC_COMPENSATION_MAX_VARIATION, CAPACITOR_RULES, REACTIVE_BILLING } from "@/lib/normativa/reactiva";

const { minContractedKw, freeRatio, freePowerFactor, year, prices } = REACTIVE_BILLING;
const { switchgearFactor, overloadFactor, unmarkedMaxAmbientC } = CAPACITOR_RULES;
const freePercent = formatCompact(freeRatio * 100);
const cos = (value: number) => formatNumber(value, 2);
const price = (value: number) => formatNumber(value, 6);

const example = calculateCompensation({
  lineType: "threePhase",
  load: { kind: "bill", activeKwh: 8000, reactiveKvarh: 6000, hours: 200 },
  targetPowerFactor: freePowerFactor,
  stepKvar: 2.5,
});
const bill = example.bill!;

export const compensationFaqs: Faq[] = [
  {
    question: "¿A partir de qué cos φ se paga la energía reactiva?",
    answer: `Por debajo de ${cos(freePowerFactor)}. Se cobra la reactiva que pasa del ${freePercent} % de la activa en los periodos 1 a 5, y solo en suministros con más de ${minContractedKw} kW contratados. En ${year} el precio es de ${price(prices[1].eurPerKvarh)} €/kVArh con un cos φ de ${cos(prices[1].minPowerFactor)} o más, y de ${price(prices[2].eurPerKvarh)} €/kVArh por debajo, antes de impuestos.`,
  },
  {
    question: "¿En una vivienda hace falta corregir el factor de potencia?",
    answer: `Casi nunca. Con ${minContractedKw} kW o menos contratados no se cobra la reactiva, así que la batería no se amortiza. Cuidado con los aparatos que prometen ahorrar luz en casa corrigiendo el cos φ: el contador de una vivienda cobra la energía activa, y esa no baja.`,
  },
  {
    question: "¿Batería fija o automática?",
    answer: `La fija va junto a un receptor o a un grupo que trabaja siempre a la vez, y se conecta y desconecta con él. La automática se pone en el cuadro general y mete los escalones que hacen falta en cada momento. El reglamento pide que el factor de potencia no varíe más de un ${formatCompact(AUTOMATIC_COMPENSATION_MAX_VARIATION * 100)} % sobre su valor medio.`,
  },
  {
    question: "¿Puedo poner condensadores de más?",
    answer:
      "No. Si te pasas, la instalación queda capacitiva, sube la tensión y el reglamento lo prohíbe (ITC-BT-43). Por eso la calculadora no recomienda nunca más kvar que la reactiva que tienes.",
  },
  {
    question: "¿Qué interruptor lleva una batería de condensadores?",
    answer: `Uno que soporte en permanencia de ${formatCompact(switchgearFactor.min)} a ${formatCompact(switchgearFactor.max)} veces la intensidad nominal de la batería, por los armónicos y las tolerancias de fabricación (ITC-BT-48). La calculadora te da ese margen en amperios.`,
  },
];

export function CompensationContent() {
  return (
    <>
      <h2>Qué es corregir el factor de potencia</h2>
      <p>
        Los motores, los transformadores y las reactancias de las luminarias necesitan <strong>energía reactiva</strong> para
        funcionar. No hace trabajo, pero circula por los cables: ocupa sección, calienta y, en un negocio, se paga aparte. Unos
        condensadores puestos en la propia instalación dan esa reactiva, y la línea deja de traerla.
      </p>

      <h2>Fórmula</h2>
      <pre tabIndex={0}>{`Qc = P · (tan φ1 − tan φ2)

Con la factura:  tan φ1 = kVArh / kWh     P = kWh / horas

Qc  potencia de los condensadores (kvar)
P   potencia activa (kW)
φ1  el de ahora        φ2  el que se quiere`}</pre>

      <h2>Ejemplo resuelto con una factura</h2>
      <p>
        Un taller trifásico consume al mes {formatCompact(8000)} kWh de activa y {formatCompact(6000)} kVArh de reactiva, y trabaja 200 horas.
      </p>
      <ul>
        {example.steps.slice(0, 5).map((step) => (
          <li key={step.title}>
            {step.title}: {step.substitution} → <strong>{step.result}</strong>
          </li>
        ))}
      </ul>
      <p>
        Hoy paga unos {formatNumber(bill.before.cost, 0)} € al mes de recargo, antes de impuestos. Con la batería, el cos φ sube de{" "}
        {cos(example.powerFactor)} a {cos(example.finalPowerFactor)}, el recargo {bill.after.cost === 0 ? "desaparece" : "baja"} y por la línea pasan{" "}
        {formatNumber(example.currentAfterA, 0)} A en vez de {formatNumber(example.currentBeforeA, 0)} A.
      </p>
      <p>
        El recargo es una estimación: la compañía lo calcula periodo a periodo y no cobra el periodo 6, que es el de la noche y
        los fines de semana.
      </p>

      <h2>Qué pide el reglamento</h2>
      <ul>
        <li>La red no puede quedar capacitiva en ningún momento.</li>
        <li>
          Si el condensador va con un motor, se tiene que desconectar a la vez que él. El fabricante del motor da los kvar máximos
          que admite.
        </li>
        <li>Los condensadores llevan resistencias de descarga, o un cartel que avise de que pueden quedar cargados.</li>
        <li>
          Hay que protegerlos si pueden pasar de {formatCompact(overloadFactor)} veces su intensidad nominal, y no ponerlos donde se llegue a{" "}
          {unmarkedMaxAmbientC} °C si no indican su temperatura máxima.
        </li>
        <li>En las lámparas de descarga y en el alumbrado exterior, cada punto de luz debe quedar con un cos φ de {cos(0.9)} o más.</li>
      </ul>

      <h2>Errores frecuentes</h2>
      <ul>
        <li>Calcular la batería con la potencia contratada en vez de con la que funciona de verdad.</li>
        <li>Poner una batería fija grande en una instalación que para por la noche: queda capacitiva.</li>
        <li>
          Olvidar los armónicos. Con muchos variadores de frecuencia o fuentes electrónicas, los condensadores se sobrecargan: pide
          la batería con filtros.
        </li>
        <li>Meter en el cálculo solo la reactiva que te cobran, y no toda la que mide el contador.</li>
      </ul>
    </>
  );
}
