// Texto explicativo de la calculadora de recarga de vehículo eléctrico.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).
//
// Las cifras de las tablas y de los ejemplos salen de /lib/normativa/itc-bt-52.ts
// y de la misma función que usa la calculadora, así que no se desajustan.

import type { Faq } from "@/content/preguntas";
import { calculateEvCharging } from "@/lib/calc/recarga-ve";
import { formatCompact, formatNumber } from "@/lib/formato";
import {
  BUILDING_EV_FORECAST,
  COLLECTIVE_EV_STEPS,
  CONNECTOR_HEIGHT_CM,
  DWELLING_EV_STEPS,
  EV_MAX_VOLTAGE_DROP_PERCENT,
  EV_MIN_ILLUMINANCE_LUX,
  EV_MIN_SECTION_MM2,
  EV_SIMULTANEITY,
  REFERENCE_STATION_POWER_W,
  SINGLE_PHASE_C13_MAX_W,
} from "@/lib/normativa/itc-bt-52";
import { ELECTRIFICATION_MIN_POWER_W } from "@/lib/normativa/rebt";

const w = (value: number) => `${formatCompact(value, 1)} W`;

/** Vivienda del ejemplo: la misma que sale al abrir la calculadora. */
const dwellingExample = calculateEvCharging({
  mode: "dwelling",
  supply: "singlePhase",
  stationPowerW: 7360,
  stations: 1,
  dwellingPowerW: ELECTRIFICATION_MIN_POWER_W.high,
  supplyLimitW: null,
  cable: { lengthM: 15, sectionMm2: 6, material: "copper", insulation: "PVC" },
});

/** Garaje del ejemplo: el que sale al abrir el modo edificio. */
const buildingExample = calculateEvCharging({
  mode: "building",
  spaces: 40,
  unassignedSpaces: 4,
  scheme: "collective-spl",
  plannedEvPowerW: null,
  restOfBuildingW: 0,
  stationsToInstall: 0,
  stationPowerW: REFERENCE_STATION_POWER_W,
  collectiveBreakerA: 32,
  lgaLimitW: null,
});

const share = formatCompact(BUILDING_EV_FORECAST.shareOfSpaces * 100);

export const evChargingFaqs: Faq[] = [
  {
    question: "¿Qué circuito lleva el cargador de coche eléctrico en una vivienda?",
    answer:
      "El circuito C13, exclusivo para la recarga. Sale del cuadro general de la vivienda con su propio magnetotérmico (curva C) y su propio diferencial de 30 mA clase A, y no puede alimentar nada más que la recarga y sus consumos auxiliares.",
  },
  {
    question: "¿Qué potencia puede tener un cargador monofásico?",
    answer: `Como máximo ${w(SINGLE_PHASE_C13_MAX_W)} (40 A a 230 V). La norma lo limita para no desequilibrar la red. Para más potencia, el circuito tiene que ser trifásico.`,
  },
  {
    question: "¿Puedo cargar el coche en un enchufe normal (Schuko)?",
    answer:
      "En una vivienda unifamiliar o en el garaje de un edificio de viviendas, sí, si es monofásico de 3,7 kW o menos: se admite la base doméstica UNE 20315 protegida con un automático de 10 A (de 16 A solo si el fabricante de la base garantiza recargas diarias de 8 horas a 16 A). Por encima de 3,7 kW hace falta una base o conector tipo 2.",
  },
  {
    question: "¿Cuánto hay que prever para la recarga en un edificio nuevo?",
    answer: `${w(BUILDING_EV_FORECAST.powerPerSpaceW)} por el ${share} % de las plazas de aparcamiento construidas (ITC-BT-10, apartado 5.2). Esa potencia se multiplica por el factor de simultaneidad del esquema: ${formatCompact(EV_SIMULTANEITY.collectiveWithSpl)} con esquema colectivo y SPL, y ${formatCompact(EV_SIMULTANEITY.collectiveWithoutSpl)} en los demás casos.`,
  },
  {
    question: "¿Qué es el SPL?",
    answer:
      "El sistema de protección de la línea general de alimentación. Mide la intensidad de la LGA y, si se acerca al límite, baja o corta la recarga para que no salten los fusibles de la caja general de protección. Es opcional, pero con él la recarga solo cuenta un 30 % en la previsión del edificio.",
  },
  {
    question: "¿La calculadora sirve para cargadores rápidos de corriente continua?",
    answer:
      "No. La potencia y el circuito para el modo de carga 4 (corriente continua) se determinan en cada proyecto, y la norma no da escalones para ellos.",
  },
];

export function EvChargingContent() {
  const singlePhaseSteps = DWELLING_EV_STEPS.filter((step) => step.supply === "singlePhase");
  const threePhaseSteps = DWELLING_EV_STEPS.filter((step) => step.supply === "threePhase");

  return (
    <>
      <h2>Qué regula la ITC-BT-52</h2>
      <p>
        La <strong>ITC-BT-52</strong> del Reglamento Electrotécnico para Baja Tensión fija cómo se instala la recarga
        de vehículos eléctricos: en viviendas unifamiliares, en garajes de edificios de viviendas, en aparcamientos de
        empresa y públicos y en la vía pública. Esta calculadora cubre los dos casos más habituales para un
        instalador: el circuito C13 de una vivienda unifamiliar y la previsión de cargas del garaje de un edificio.
      </p>

      <h2>Vivienda unifamiliar: el circuito C13</h2>
      <p>
        Toda vivienda unifamiliar nueva con aparcamiento lleva un circuito exclusivo para la recarga, el C13, con el
        esquema 4a. La potencia del circuito se elige entre los escalones de la tabla 1 de la ITC-BT-52:
      </p>
      <div className="mb-4 overflow-x-auto" tabIndex={0} role="group" aria-label="Tabla">
        <table className="w-full min-w-[20rem] border-collapse text-left font-mono text-sm">
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th scope="col" className="py-2 pr-4 font-semibold">Tensión</th>
              <th scope="col" className="py-2 pr-4 font-semibold">Automático</th>
              <th scope="col" className="py-2 pr-4 font-semibold">Potencia</th>
              <th scope="col" className="py-2 font-semibold">Estaciones</th>
            </tr>
          </thead>
          <tbody>
            {[...singlePhaseSteps, ...threePhaseSteps].map((step) => (
              <tr key={`${step.supply}-${step.breakerA}`} className="border-b border-border last:border-b-0">
                <td className="py-1.5 pr-4">{step.supply === "singlePhase" ? "230 V" : "230/400 V"}</td>
                <td className="py-1.5 pr-4">{step.breakerA} A</td>
                <td className="py-1.5 pr-4">{w(step.powerW)}</td>
                <td className="py-1.5">{step.maxStations === 1 ? "1" : `de 1 a ${step.maxStations}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        El número de estaciones de los circuitos trifásicos está calculado con estaciones monofásicas de{" "}
        {w(REFERENCE_STATION_POWER_W)}. Con cargadores trifásicos de otra potencia, la calculadora cuenta los que caben
        enteros en la potencia del escalón. Con cargadores monofásicos de más potencia los reparte entre las tres fases y
        comprueba que ninguna pase del automático: uno de 7.360 W ya pide 32 A, aunque el circuito sea trifásico. El proyectista puede justificar una potencia mayor que la de la tabla; en
        ese caso dimensiona el circuito para esa potencia.
      </p>
      <p>Además, el C13 tiene que cumplir:</p>
      <ul>
        <li>
          <strong>Un cable que aguante el automático.</strong> La calculadora lo compara con la tabla 1 de la ITC-BT-19 para
          un circuito solo, en tubo empotrado en obra o en superficie. Si va de otra forma, compruébalo en la calculadora de
          sección de cable.
        </li>
        <li>
          <strong>Caída de tensión</strong> de {EV_MAX_VOLTAGE_DROP_PERCENT} % como máximo desde el origen del circuito
          hasta el punto de recarga.
        </li>
        <li>
          <strong>Sección mínima</strong> de {formatCompact(EV_MIN_SECTION_MM2.copper)} mm² de cobre. El aluminio
          (mínimo {formatCompact(EV_MIN_SECTION_MM2.aluminium)} mm²) no se admite en viviendas ni en garajes de
          edificios de viviendas.
        </li>
        <li>
          <strong>Diferencial</strong> de 30 mA, clase A, para cada punto de conexión, y exclusivo del C13.
        </li>
        <li>
          <strong>Magnetotérmico omnipolar curva C</strong> y protección contra sobretensiones.
        </li>
        <li>
          <strong>Derivación individual suficiente:</strong> la recarga se suma entera a la potencia de la vivienda
          (simultaneidad 1), y una vivienda con recarga es de electrificación elevada (
          {w(ELECTRIFICATION_MIN_POWER_W.high)} como mínimo).
        </li>
        <li>
          <strong>Tomas</strong> a {CONNECTOR_HEIGHT_CM.min} cm del suelo como mínimo, y de tipo 2 por encima de 3,7
          kW.
        </li>
      </ul>

      <h2>Garaje de un edificio de viviendas</h2>
      <p>
        En un edificio nuevo en propiedad horizontal, la previsión para la recarga (P5) es de{" "}
        {w(BUILDING_EV_FORECAST.powerPerSpaceW)} por el {share} % de las plazas construidas, como mínimo. Si las
        estaciones que se instalan suman más, cuenta lo que suman (ITC-BT-52, apdo. 4.1). Esa potencia se suma al
        resto del edificio con un factor de simultaneidad que depende del esquema:
      </p>
      <pre tabIndex={0}>{`P edificio = (P1 + P2 + P3 + P4) + ${formatCompact(EV_SIMULTANEITY.collectiveWithSpl)} · P5   (esquema colectivo con SPL)
P edificio = (P1 + P2 + P3 + P4) + P5         (sin SPL y resto de esquemas)`}</pre>
      <p>
        P1 son las viviendas, P2 los servicios generales, P3 los locales y oficinas y P4 el garaje sin la recarga:
        todo eso sale de la calculadora de previsión de cargas. Además, la centralización de contadores lleva módulos
        de reserva para el 20 % de las plazas no asociadas a una vivienda, y como mínimo uno.
      </p>
      <p>
        Si se instalan ya estaciones con un esquema colectivo (1a, 1b o 4b), cada circuito colectivo trifásico sale de
        uno de los escalones de la tabla 2:
      </p>
      <div className="mb-4 overflow-x-auto" tabIndex={0} role="group" aria-label="Tabla">
        <table className="w-full min-w-[20rem] border-collapse text-left font-mono text-sm">
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th scope="col" className="py-2 pr-4 font-semibold">Automático</th>
              <th scope="col" className="py-2 pr-4 font-semibold">Potencia</th>
              <th scope="col" className="py-2 font-semibold">Estaciones máx.</th>
            </tr>
          </thead>
          <tbody>
            {COLLECTIVE_EV_STEPS.map((step) => (
              <tr key={step.breakerA} className="border-b border-border last:border-b-0">
                <td className="py-1.5 pr-4">{step.breakerA} A</td>
                <td className="py-1.5 pr-4">{w(step.powerW)}</td>
                <td className="py-1.5">{step.maxStations}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        En un edificio ya construido, el {share} % de las plazas no se aplica: esa previsión es para obra nueva
        (ITC-BT-10, apdo. 5). Cuenta la suma de las estaciones que se instalan, y la norma pide calcular cuántas se
        pueden alimentar con la potencia que queda libre en la línea general de alimentación. Elige «Existente» y
        escribe la potencia máxima de la LGA y la del resto del edificio.
      </p>

      <h2>Ejemplos resueltos</h2>
      <p>Vivienda unifamiliar con un wallbox monofásico de 7.360 W a 15 m del cuadro, con cable de 6 mm² de PVC:</p>
      <pre tabIndex={0}>{`Escalón de la tabla 1: ${dwellingExample.breakerA} A → ${w(dwellingExample.installedPowerW)}
Intensidad = ${formatCompact(dwellingExample.installedPowerW)} / 230 = ${formatNumber(dwellingExample.currentA, 1)} A
Derivación individual = ${formatCompact(ELECTRIFICATION_MIN_POWER_W.high)} + ${formatCompact(dwellingExample.installedPowerW)} = ${w(dwellingExample.totalW)}
Caída de tensión = 2 · 15 · ${formatCompact(dwellingExample.installedPowerW)} / (48 · 6 · 230) = ${formatNumber(dwellingExample.dropPercent ?? 0, 2)} %  (máx. ${EV_MAX_VOLTAGE_DROP_PERCENT} %)`}</pre>
      <p>Garaje de 40 plazas, 4 de ellas sin vivienda asociada, con esquema colectivo y SPL:</p>
      <pre tabIndex={0}>{`P5 = ${formatCompact(BUILDING_EV_FORECAST.powerPerSpaceW)} · ${formatCompact(BUILDING_EV_FORECAST.shareOfSpaces)} · 40 = ${w(buildingExample.evPowerW)}
Recarga en la LGA = ${formatCompact(buildingExample.evPowerW)} · ${formatCompact(buildingExample.simultaneity)} = ${w(buildingExample.evLoadW)}
Módulos de reserva = máx(1; 0,2 · 4) = ${buildingExample.reserveModules}`}</pre>

      <h2>Errores frecuentes</h2>
      <ul>
        <li>
          <strong>Colgar el cargador de un circuito de enchufes.</strong> El circuito de recarga es exclusivo.
        </li>
        <li>
          <strong>Compartir diferencial con el resto de la vivienda.</strong> El C13 lleva el suyo, de 30 mA y clase A.
        </li>
        <li>
          <strong>Pasar de {w(SINGLE_PHASE_C13_MAX_W)} en monofásico.</strong> Por encima, el circuito tiene que ser
          trifásico.
        </li>
        <li>
          <strong>No sumar la recarga en la derivación individual.</strong> En la vivienda cuenta entera.
        </li>
        <li>
          <strong>Olvidar la iluminación.</strong> La zona de recarga necesita {EV_MIN_ILLUMINANCE_LUX.indoor} lux en
          interior y {EV_MIN_ILLUMINANCE_LUX.outdoor} lux en exterior, a nivel del suelo.
        </li>
      </ul>
    </>
  );
}
