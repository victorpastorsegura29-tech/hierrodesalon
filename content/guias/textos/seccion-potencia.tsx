// Guía: qué sección de cable hace falta según la potencia y los metros.
// BORRADOR pendiente de revisión por el titular. Cada casilla de las tablas sale
// de calculateCableSection, la misma función de la calculadora de sección.

import Link from "next/link";
import { calculateCableSection, designCurrent, type CableSectionInput } from "@/lib/calc/seccion-cable";
import type { Faq } from "@/content/preguntas";
import { formatCompact, formatNumber } from "@/lib/formato";
import { INDIVIDUAL_LINE } from "@/lib/normativa/edificios";
import { conditionsFor, NORMATIVE_AMPACITY_DATA } from "@/lib/normativa/intensidades";
import { DWELLING_CIRCUITS, NOMINAL_VOLTAGE, VOLTAGE_DROP_LIMITS, type DwellingCircuitCode } from "@/lib/normativa/rebt";

const SINGLE_PHASE_LENGTHS_M = [10, 20, 30, 50];
const THREE_PHASE_LENGTHS_M = [30, 50, 100, 150];
const SINGLE_PHASE_W = [1000, 2300, 3680, 4600, 5750, 7360, 9200, 11500, 14490];
const THREE_PHASE_W = [5000, 10000, 15000, 20000, 30000, 40000, 50000];
const THREE_PHASE_POWER_FACTOR = 0.9;
const CIRCUITS: DwellingCircuitCode[] = ["C1", "C2", "C3", "C4", "C5", "C8", "C9", "C10", "C11"];

const lineInput = (lineType: CableSectionInput["lineType"], powerW: number, lengthM: number): CableSectionInput => ({
  lineType,
  load: { kind: "power", powerW },
  powerFactor: lineType === "singlePhase" ? 1 : THREE_PHASE_POWER_FACTOR,
  lengthM,
  material: "copper",
  insulation: "PVC",
  stretch: lineType === "singlePhase" ? "dwelling" : "otherPower",
  method: "B1",
  ambientC: null,
  groupedCircuits: 1,
});

/**
 * En una vivienda la caída se comprueba con la intensidad del automático, no con
 * la del aparato (ITC-BT-25, apdo. 3): primero sale el automático de la potencia
 * y luego la sección con esa intensidad.
 */
function calculate(lineType: CableSectionInput["lineType"], powerW: number, lengthM: number) {
  const input = lineInput(lineType, powerW, lengthM);
  const outcome = calculateCableSection(input, NORMATIVE_AMPACITY_DATA);
  if (!outcome.ok) return null;
  const { breakerA } = outcome.result;
  if (input.stretch !== "dwelling" || breakerA === null) return outcome.result;
  const atBreaker = calculateCableSection({ ...input, load: { kind: "current", currentA: breakerA } }, NORMATIVE_AMPACITY_DATA);
  return atBreaker.ok ? atBreaker.result : null;
}

const section = (lineType: CableSectionInput["lineType"], powerW: number, lengthM: number) => {
  const result = calculate(lineType, powerW, lengthM);
  return result ? `${formatCompact(result.sectionMm2)} mm²` : "—";
};
/** Temperatura del aire con la que está hecha la tabla de intensidades. */
const referenceC = conditionsFor(NORMATIVE_AMPACITY_DATA, "B1")?.referenceC;
const kw = (powerW: number) => `${formatCompact(powerW / 1000, 2)} kW`;
const dwellingLimit = formatCompact(VOLTAGE_DROP_LIMITS.dwelling.percent);
const otherLimit = formatCompact(VOLTAGE_DROP_LIMITS.otherPower.percent);

export const faqs: Faq[] = [
  {
    question: `¿Qué cable hace falta para ${kw(SINGLE_PHASE_W[2])}?`,
    answer: `En monofásica son ${formatNumber(designCurrent(lineInput("singlePhase", SINGLE_PHASE_W[2], 10)), 1)} A. En cobre con PVC en tubo empotrado, ${section("singlePhase", SINGLE_PHASE_W[2], 10)} a 10 m y ${section("singlePhase", SINGLE_PHASE_W[2], 30)} a 30 m, para no pasar del ${dwellingLimit} % de caída.`,
  },
  {
    question: `¿Y para ${kw(SINGLE_PHASE_W[5])}?`,
    answer: `Son ${formatNumber(designCurrent(lineInput("singlePhase", SINGLE_PHASE_W[5], 10)), 1)} A en monofásica: ${section("singlePhase", SINGLE_PHASE_W[5], 30)} hasta 30 m y ${section("singlePhase", SINGLE_PHASE_W[5], 50)} a 50 m, con el mismo cable y el mismo montaje.`,
  },
  {
    question: "¿Por qué cambia la sección con los metros si la potencia es la misma?",
    answer:
      "Porque la caída de tensión crece con la longitud. En tramos cortos manda la intensidad que aguanta el cable; en los largos, la caída de tensión, y hay que subir de sección aunque el cable no se caliente.",
  },
  {
    question: "¿Vale la tabla para la derivación individual?",
    answer: `No. Tiene un límite de caída más bajo (del ${formatCompact(VOLTAGE_DROP_LIMITS.diMultiple.percent)} al ${formatCompact(VOLTAGE_DROP_LIMITS.diSingleUser.percent)} % según dónde estén los contadores) y una sección mínima de ${INDIVIDUAL_LINE.minSectionMm2} mm² en cobre (ITC-BT-15). Calcúlala eligiendo ese tramo en la calculadora.`,
  },
];

function SectionTable({ lineType, powers, lengthsM }: { lineType: CableSectionInput["lineType"]; powers: number[]; lengthsM: number[] }) {
  return (
    <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
      <table>
        <thead>
          <tr>
            <th scope="col">Potencia</th>
            <th scope="col" className="num">
              Intensidad
            </th>
            <th scope="col" className="num">
              Automático
            </th>
            {lengthsM.map((lengthM) => (
              <th key={lengthM} scope="col" className="num">
                A {lengthM} m
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {powers.map((powerW) => {
            const breakerA = calculate(lineType, powerW, lengthsM[0])?.breakerA;
            return (
              <tr key={powerW}>
                <th scope="row">{kw(powerW)}</th>
                <td className="num">{formatNumber(designCurrent(lineInput(lineType, powerW, lengthsM[0])), 1)} A</td>
                <td className="num">{breakerA ? `${breakerA} A` : "—"}</td>
                {lengthsM.map((lengthM) => (
                  <td key={lengthM} className="num">
                    {section(lineType, powerW, lengthM)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Content() {
  return (
    <>
      <h2>Tabla en monofásica ({NOMINAL_VOLTAGE.singlePhase} V)</h2>
      <p>
        Sección mínima de cobre con aislamiento de PVC, en tubo empotrado en obra (método B1), un solo circuito por tubo y
        cos φ = 1. Límite de caída del {dwellingLimit} %, el de una vivienda, comprobado con la intensidad del automático, como pide la
        ITC-BT-25. Los metros son de ida, del cuadro al receptor.
      </p>
      <SectionTable lineType="singlePhase" powers={SINGLE_PHASE_W} lengthsM={SINGLE_PHASE_LENGTHS_M} />
      <p>
        Cada casilla cumple las tres condiciones a la vez: el cable aguanta la intensidad (tabla 1 de la ITC-BT-19), la caída
        no pasa del límite y cabe un automático que lo proteja.
      </p>

      <h2>En una vivienda, además, hay un mínimo por circuito</h2>
      <p>
        La ITC-BT-25 fija la sección y el automático de cada circuito, y no se puede bajar de ahí aunque la tabla de arriba dé menos:
      </p>
      <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">Circuito</th>
              <th scope="col" className="num">
                Sección mínima
              </th>
              <th scope="col" className="num">
                Automático
              </th>
            </tr>
          </thead>
          <tbody>
            {CIRCUITS.map((code) => (
              <tr key={code}>
                <th scope="row">
                  {code} · {DWELLING_CIRCUITS[code].name}
                </th>
                <td className="num">{formatCompact(DWELLING_CIRCUITS[code].sectionMm2)} mm²</td>
                <td className="num">{DWELLING_CIRCUITS[code].breakerA} A</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        La guía de{" "}
        <Link href="/guias/longitud-maxima-cable-segun-seccion">longitud máxima</Link> dice hasta cuántos metros llega cada uno.
      </p>

      <h2>Tabla en trifásica ({NOMINAL_VOLTAGE.threePhase} V)</h2>
      <p>
        El mismo cable y el mismo montaje, con cos φ = {formatCompact(THREE_PHASE_POWER_FACTOR)} y el {otherLimit} % de caída, el
        límite de los usos de fuerza en locales e industria:
      </p>
      <SectionTable lineType="threePhase" powers={THREE_PHASE_W} lengthsM={THREE_PHASE_LENGTHS_M} />

      <h2>Cuándo no vale la tabla</h2>
      <ul>
        <li>Varios circuitos cargados en el mismo tubo, o más de {referenceC} °C de ambiente: el cable aguanta menos.</li>
        <li>Motores y lámparas de descarga: se cuentan con más intensidad (ITC-BT-47 e ITC-BT-44).</li>
        <li>Cable enterrado, en bandeja, de aluminio o con aislamiento XLPE: la tabla de intensidades es otra.</li>
        <li>Derivación individual y línea general de alimentación: tienen otros límites y mínimos propios.</li>
      </ul>
      <p>
        En todos esos casos, la <Link href="/electricidad/seccion-de-cable">calculadora de sección de cable</Link> lo resuelve
        con tus datos y enseña cada paso. Con la sección en la mano, el tubo sale de la guía de{" "}
        <Link href="/guias/diametro-de-tubo-segun-cables">diámetro de tubo según los cables</Link>.
      </p>
    </>
  );
}
