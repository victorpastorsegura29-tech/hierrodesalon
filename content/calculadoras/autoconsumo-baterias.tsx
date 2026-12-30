// Texto explicativo de la calculadora de autoconsumo fotovoltaico y baterías.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).
//
// Los números de los ejemplos se calculan con las mismas funciones que la
// calculadora, así que nunca se desajustan.

import { calculateInverterConnection, calculateSelfConsumption } from "@/lib/calc/autoconsumo";
import type { Faq } from "@/content/preguntas";
import { formatCompact, formatNumber } from "@/lib/formato";
import {
  ACCESS_PERMIT_EXEMPT_MAX_KW,
  COMPENSATION_MAX_KW,
  DEDICATED_CIRCUIT,
  GENERATOR_CABLE,
  PROJECT_REQUIRED_ABOVE_KW,
  REGISTRY_EX_OFFICIO_BELOW_KW,
  SPECIALIST_INSTALLER_FROM_KW,
  THREE_PHASE_REQUIRED_ABOVE_KW,
} from "@/lib/normativa/autoconsumo";

/** Vivienda de ejemplo: 4.000 kWh al año, 40 % con sol, 3 kWp, 1.500 kWh/kWp, con compensación. */
const base = {
  annualConsumptionKWh: 4000,
  daytimeSharePercent: 40,
  pvPeakKWp: 3,
  specificYieldKWhPerKWp: 1500,
  mode: "compensation" as const,
  batteryCapacityKWh: 0,
  batteryDepthOfDischargePercent: 90,
  batteryEfficiencyPercent: 90,
  energyPriceEurKWh: null,
  surplusPriceEurKWh: null,
  pvCostEur: null,
  batteryCostEur: null,
};
const noBattery = calculateSelfConsumption(base);
const withBattery = calculateSelfConsumption({ ...base, batteryCapacityKWh: 5 });

const line = calculateInverterConnection({
  inverterPowerKW: 5,
  lineType: "singlePhase",
  supplyType: "singlePhase",
  powerFactor: 1,
  lengthM: 20,
  sectionMm2: 4,
  material: "copper",
  insulation: "PVC",
  mode: "compensation",
  urbanLand: true,
});

const kwh = (value: number) => `${formatNumber(value, 0)} kWh`;
const pct = (value: number) => `${formatNumber(value, 0)} %`;
const kw = (value: number) => `${formatCompact(value)} kW`;

export const selfConsumptionFaqs: Faq[] = [
  {
    question: "¿Qué potencia cuenta para los trámites, la de los paneles o la del inversor?",
    answer:
      "La del inversor. En fotovoltaica, la potencia instalada es la potencia máxima del inversor o la suma de los inversores (RD 244/2019, art. 3.h). Por eso se puede poner algo más de potencia en paneles que en inversor sin cambiar de escalón de trámites.",
  },
  {
    question: "¿Cuándo hace falta pedir permisos de acceso y conexión?",
    answer: `Sin excedentes, nunca para la generación. Con excedentes, están exentas las de ${kw(ACCESS_PERMIT_EXEMPT_MAX_KW)} o menos en suelo urbanizado con dotaciones y servicios; el resto tiene que pedirlos a la distribuidora (RD 244/2019, art. 7).`,
  },
  {
    question: "¿Cuánto me pagan por los excedentes con compensación?",
    answer:
      "Lo que diga el contrato con la comercializadora (o el precio del mercado si tienes PVPC), pero con un tope: en cada factura, que como mucho es de un mes, lo compensado no puede pasar del valor de la energía que has comprado. Lo que sobra por encima de ese tope se pierde, salvo que la comercializadora ofrezca algo aparte (RD 244/2019, art. 14).",
  },
  {
    question: "¿Necesito proyecto para una instalación de autoconsumo?",
    answer: `Los generadores de más de ${kw(PROJECT_REQUIRED_ABOVE_KW)} necesitan proyecto (ITC-BT-04, grupo c). Hasta ${kw(PROJECT_REQUIRED_ABOVE_KW)} basta la memoria técnica de diseño. Y desde ${kw(SPECIALIST_INSTALLER_FROM_KW)} la empresa instaladora tiene que ser de categoría especialista (ITC-BT-03).`,
  },
  {
    question: "¿Por qué la batería que recomienda es más pequeña que la que pensaba?",
    answer:
      "Porque una batería solo sirve si se llena con lo que sobra de día y se vacía con lo que se gasta de noche. Si es más grande que eso, en un día normal se queda a medias y la parte de más no se usa. En invierno sobra menos y en verano más, así que conviene repasar el resultado con la curva real.",
  },
  {
    question: "¿Hay que registrar la instalación?",
    answer: `En baja tensión y por debajo de ${kw(REGISTRY_EX_OFFICIO_BELOW_KW)}, la comunidad autónoma la inscribe de oficio en el registro de autoconsumo con el certificado de instalación (RD 244/2019, art. 20). No hay que pedirlo aparte.`,
  },
];

export function SelfConsumptionContent() {
  return (
    <>
      <h2>Qué calcula esta herramienta</h2>
      <p>
        Tiene dos partes. La primera estima cuánta energía de los paneles se aprovecha en casa, cuánta sobra y cuánta
        se sigue comprando, con y sin batería, y si le das los precios, el ahorro y los años para recuperar la
        inversión. La segunda comprueba la línea del inversor según la ITC-BT-40 y te dice qué trámites le tocan según
        la potencia y la modalidad de autoconsumo.
      </p>

      <h2>Cómo se estima la energía</h2>
      <p>
        Se usa un <strong>día medio</strong> del año. La producción es la potencia pico por la producción específica
        del sitio (kWh por kWp y año, que da PVGIS) entre 365. El consumo se reparte entre las horas de sol y el resto.
        Mientras hay sol, la casa gasta primero lo que producen los paneles: eso es el <strong>autoconsumo
        directo</strong>. Lo que sobra carga la batería, que lo devuelve por la noche con sus pérdidas. Lo que aún
        sobra se vierte a la red (o se recorta, si es sin excedentes).
      </p>
      <p>
        Ejemplo: una vivienda que gasta 4.000 kWh al año, el 40 % con sol, con 3 kWp en un sitio de 1.500 kWh/kWp.
        Produce {kwh(noBattery.withBattery.productionKWh)} al año, aprovecha directamente{" "}
        {kwh(noBattery.withBattery.directKWh)} y le sobran {kwh(noBattery.withBattery.surplusKWh)}: cubre el{" "}
        {pct(noBattery.value)} de su consumo. Con una batería de 5 kWh (90 % de descarga útil y 90 % de rendimiento)
        recupera {kwh(withBattery.withBattery.fromBatteryKWh)} por la noche y cubre el {pct(withBattery.value)}.
      </p>
      <p>
        El día medio no ve el invierno ni los días nublados, así que el resultado real suele ser algo menor. Para un
        estudio fino hace falta la curva de consumo horaria de la distribuidora y la producción hora a hora.
      </p>

      <h2>Modalidades de autoconsumo</h2>
      <ul>
        <li>
          <strong>Sin excedentes.</strong> Lleva un antivertido que impide verter a la red (anexo I de la ITC-BT-40).
          Lo que sobra se pierde, pero los trámites son los más sencillos.
        </li>
        <li>
          <strong>Con excedentes acogida a compensación.</strong> Hasta {kw(COMPENSATION_MAX_KW)}, renovable y con
          contrato de compensación. Los excedentes se descuentan en la factura cada mes, con el tope del valor de lo
          comprado.
        </li>
        <li>
          <strong>Con excedentes no acogida a compensación.</strong> Se vende la energía como productor, con sus
          obligaciones fiscales y de mercado.
        </li>
        <li>
          <strong>Con excedentes compartidos.</strong> Nueva desde el 28 de noviembre de 2026 (RD 1063/2026) y solo para
          autoconsumo colectivo: un consumidor principal gasta primero lo que produce la instalación y el resto se reparte
          entre los demás asociados. Esta calculadora es para un solo suministro y no la calcula.
        </li>
      </ul>

      <h2>La línea del inversor</h2>
      <p>
        La ITC-BT-40 pide que los cables de conexión aguanten al menos el {formatCompact(GENERATOR_CABLE.currentFactor * 100)} % de
        la intensidad máxima del generador y que la caída de tensión hasta el punto de conexión no pase del{" "}
        {formatCompact(GENERATOR_CABLE.maxVoltageDropPercent)} % con la intensidad nominal. Es un límite más estricto que
        el 3 % de un circuito de vivienda.
      </p>
      <p>
        Por ejemplo, un inversor de 5 kW monofásico a 20 m del cuadro con 4 mm² de cobre da{" "}
        {formatNumber(line.maxCurrentA, 1)} A, el cable tiene que admitir {formatNumber(line.designCurrentA, 1)} A y la
        caída es del {formatNumber(line.dropPercent, 2)} %: no cumple. Con{" "}
        {line.minimumSectionMm2 !== null ? `${formatCompact(line.minimumSectionMm2)} mm²` : "más sección"} sí.
      </p>
      <p>
        Además, por encima de {kw(THREE_PHASE_REQUIRED_ABOVE_KW)} la conexión tiene que ser trifásica, y si el
        suministro es trifásico, la generación también (RD 1699/2011, art. 12).
      </p>
      <p>
        Conectado a la instalación interior, el inversor va por un <strong>circuito independiente y dedicado</strong>,
        desde un cuadro con <strong>diferencial tipo {DEDICATED_CIRCUIT.rcdType}</strong>, de{" "}
        {DEDICATED_CIRCUIT.dwellingSensitivityMa} mA en viviendas, en zonas residenciales o análogas y si está al alcance
        del público. Solo se libran del circuito propio los de sin excedentes de hasta {DEDICATED_CIRCUIT.noSurplusAboveVA} VA ({DEDICATED_CIRCUIT.reference}).
      </p>

      <h2>Errores habituales</h2>
      <ul>
        <li>
          <strong>Poner tantos paneles como tejado.</strong> Lo que pase del consumo de día solo sirve si hay batería o
          compensación, y la compensación tiene tope.
        </li>
        <li>
          <strong>Comprar la batería más grande.</strong> Si no se llena ni se vacía cada día, la capacidad de más no
          aporta nada y alarga mucho el retorno.
        </li>
        <li>
          <strong>Calcular la línea del inversor al 3 %.</strong> Para el generador el límite es el 1,5 %.
        </li>
      </ul>
    </>
  );
}
