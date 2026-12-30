// Guía: punto de recarga de coche eléctrico en el garaje (ITC-BT-52).
// BORRADOR pendiente de revisión por el titular. Todo sale de
// /lib/normativa/itc-bt-52.ts y itc-bt-04.ts (leídos en el BOE).

import Link from "next/link";
import type { Faq } from "@/content/preguntas";
import { minimumSectionInConduit } from "@/lib/calc/intensidad-cable";
import { formatCompact } from "@/lib/formato";
import { EV_PROJECT_LIMITS } from "@/lib/normativa/itc-bt-04";
import {
  BUILDING_EV_FORECAST,
  COLLECTIVE_EV_STEPS,
  CONNECTOR_RULES,
  DWELLING_EV_STEPS,
  EV_BREAKER_CURVE,
  EV_MAX_VOLTAGE_DROP_PERCENT,
  EV_MIN_ILLUMINANCE_LUX,
  EV_MIN_SECTION_MM2,
  EV_RCD,
  EV_SIMULTANEITY,
  RESERVE_MODULES,
  REFERENCE_STATION_POWER_W,
  SINGLE_PHASE_C13_MAX_W,
  type EvPowerStep,
} from "@/lib/normativa/itc-bt-52";

const watts = (value: number) => `${formatCompact(value, 0)} W`;
const kw = (value: number) => `${formatCompact(value / 1000, 1)} kW`;
const share = formatCompact(BUILDING_EV_FORECAST.shareOfSpaces * 100);
/** Ejemplo de sección: el cargador corriente de 7,4 kW lleva un automático de 32 A. */
const EXAMPLE_BREAKER_A = 32;
const exampleSection = minimumSectionInConduit(EXAMPLE_BREAKER_A, "PVC", 2)!;
const reserveShare = formatCompact(RESERVE_MODULES.shareOfUnassignedSpaces * 100);

function StepsTable({ steps, caption }: { steps: readonly EvPowerStep[]; caption: string }) {
  return (
    <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Alimentación</th>
            <th scope="col" className="num">
              Automático
            </th>
            <th scope="col" className="num">
              Potencia instalada
            </th>
            <th scope="col" className="num">
              Estaciones máx.
            </th>
          </tr>
        </thead>
        <tbody>
          {steps.map((step) => (
            <tr key={`${step.supply}-${step.breakerA}`}>
              <th scope="row">{step.supply === "singlePhase" ? "Monofásica" : "Trifásica"}</th>
              <td className="num">{step.breakerA} A</td>
              <td className="num">{watts(step.powerW)}</td>
              <td className="num">{step.maxStations}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const faqs: Faq[] = [
  {
    question: "¿Qué sección mínima lleva el circuito del cargador?",
    answer: `${formatCompact(EV_MIN_SECTION_MM2.copper)} mm² de cobre como mínimo (o ${formatCompact(EV_MIN_SECTION_MM2.aluminium)} mm² de aluminio, que no se admite en viviendas ni en garajes colectivos de edificios de viviendas). Pero antes manda la intensidad: el cable tiene que aguantar el automático. Con ${EXAMPLE_BREAKER_A} A y cable de PVC en tubo hacen falta ${formatCompact(exampleSection)} mm² (ITC-BT-19, tabla 1). Después se mira la caída de tensión, que no puede pasar del ${formatCompact(EV_MAX_VOLTAGE_DROP_PERCENT)} % hasta el punto de recarga: en recorridos largos puede pedir más sección.`,
  },
  {
    question: "¿Necesito proyecto para instalar un cargador?",
    answer: `Según la ITC-BT-04, la recarga necesita proyecto si pasa de ${formatCompact(EV_PROJECT_LIMITS.generalAboveKw)} kW, de ${formatCompact(EV_PROJECT_LIMITS.outdoorAboveKw)} kW si está en el exterior, y siempre si hay estaciones de modo 4. Por debajo basta la memoria técnica de diseño.`,
  },
  {
    question: "¿Puedo usar un enchufe normal (schuko) para cargar?",
    answer: `Hasta ${kw(CONNECTOR_RULES.anyTable3UpToW)} en monofásico, en vivienda unifamiliar o garaje de viviendas, se admite la base doméstica con automático de ${CONNECTOR_RULES.domesticSocketBreakerA} A (o de ${CONNECTOR_RULES.domesticSocketBreakerWithGuaranteeA} A si el fabricante de la base garantiza la recarga diaria de 8 horas). Por encima, base o conector tipo 2.`,
  },
];

export function Content() {
  return (
    <>
      <h2>En una vivienda unifamiliar: el circuito C13</h2>
      <p>
        La recarga va en un circuito propio, el <strong>C13</strong>, que sale del cuadro de la vivienda y solo alimenta la
        recarga. La tabla 1 de la ITC-BT-52 fija sus potencias normalizadas. En monofásico no se pasa de{" "}
        {watts(SINGLE_PHASE_C13_MAX_W)}.
      </p>
      <StepsTable steps={DWELLING_EV_STEPS} caption="Circuito C13 de una vivienda unifamiliar (ITC-BT-52, tabla 1)" />
      <p>
        Las estaciones máximas están contadas con estaciones de {watts(REFERENCE_STATION_POWER_W)}. Una vivienda
        unifamiliar con recarga pasa a electrificación elevada.
      </p>

      <h2>En el garaje de un edificio</h2>
      <p>
        Para los circuitos colectivos trifásicos (esquemas 1a, 1b y 4b) la tabla 2 fija estos escalones:
      </p>
      <StepsTable steps={COLLECTIVE_EV_STEPS} caption="Circuitos de recarga colectivos (ITC-BT-52, tabla 2)" />
      <ul>
        <li>
          <strong>Previsión de cargas</strong> (ITC-BT-10, apdo. 5): {watts(BUILDING_EV_FORECAST.powerPerSpaceW)} por el{" "}
          {share} % de las plazas construidas.
        </li>
        <li>
          <strong>Simultaneidad</strong> con el resto del edificio: {formatCompact(EV_SIMULTANEITY.collectiveWithSpl)} en el
          esquema colectivo con sistema de protección de la línea general (SPL) y{" "}
          {formatCompact(EV_SIMULTANEITY.collectiveWithoutSpl)} sin él.
        </li>
        <li>
          <strong>Módulos de reserva</strong> en la centralización de contadores: el {reserveShare} % de las plazas que no
          van asociadas a una vivienda, y al menos {RESERVE_MODULES.minimum}.
        </li>
      </ul>

      <h2>Lo que piden todos los puntos de recarga</h2>
      <ul>
        <li>
          Caída de tensión máxima del {formatCompact(EV_MAX_VOLTAGE_DROP_PERCENT)} % desde el origen del circuito hasta el
          punto de recarga.
        </li>
        <li>
          Un cable que aguante el automático: con {EXAMPLE_BREAKER_A} A, {formatCompact(exampleSection)} mm² de cobre con PVC
          en tubo (ITC-BT-19, tabla 1). Nunca menos de {formatCompact(EV_MIN_SECTION_MM2.copper)} mm².
        </li>
        <li>
          Un diferencial de {EV_RCD.sensitivityMa} mA, clase {EV_RCD.type} como mínimo, por cada punto de conexión, y
          magnetotérmico de curva {EV_BREAKER_CURVE}.
        </li>
        <li>
          Protección contra sobretensiones temporales y transitorias en todos los circuitos (ITC-BT-52, apdo. 6.4).
        </li>
        <li>
          Conector: por encima de {kw(CONNECTOR_RULES.anyTable3UpToW)} y hasta {kw(CONNECTOR_RULES.type2BaseOrConnectorUpToW)},
          base o conector tipo 2; por encima de {kw(CONNECTOR_RULES.type2BaseOrConnectorUpToW)}, conector tipo 2.
        </li>
        <li>
          Iluminación mínima en el suelo de la zona de recarga: {EV_MIN_ILLUMINANCE_LUX.indoor} lux en interior y{" "}
          {EV_MIN_ILLUMINANCE_LUX.outdoor} lux en exterior.
        </li>
      </ul>
      <p>
        La <Link href="/electricidad/recarga-vehiculo-electrico">calculadora de recarga de vehículo eléctrico</Link> comprueba
        con tus datos la potencia, la sección, la intensidad del cable en tubo y la caída del circuito, y la previsión del
        garaje. Si el cable no va en tubo, mira también la{" "}
        <Link href="/electricidad/seccion-de-cable">calculadora de sección de cable</Link>.
      </p>
    </>
  );
}
