// Guía: caída de tensión de un cable de 2,5 mm² según la longitud.
// BORRADOR pendiente de revisión por el titular. Todas las cifras salen de
// calculateVoltageDrop / calculateMaxLength y de /lib/normativa.

import Link from "next/link";
import { calculateMaxLength, calculateVoltageDrop } from "@/lib/calc/caida-tension";
import type { Faq } from "@/content/preguntas";
import { lineToQuery, VOLTAGE_DROP_PATH } from "@/lib/enlaces/encadenar";
import { formatCompact, formatNumber } from "@/lib/formato";
import { CONDUCTIVITY, DWELLING_CIRCUITS, NOMINAL_VOLTAGE, VOLTAGE_DROP_LIMITS } from "@/lib/normativa/rebt";
import { StepsBlock } from "./pasos";

const SECTION = 2.5;
const LENGTHS = [10, 15, 20, 25, 30, 35, 40, 50];
/** 10 A (alumbrado) y 16 A (automático de C2 y C5, que llevan 2,5 mm²). */
const CURRENTS = [10, DWELLING_CIRCUITS.C2.breakerA];
const limit = VOLTAGE_DROP_LIMITS.dwelling.percent;
const otherPowerLimit = VOLTAGE_DROP_LIMITS.otherPower.percent;

const drop = (lengthM: number, currentA: number) =>
  calculateVoltageDrop({
    lineType: "singlePhase",
    load: { kind: "current", currentA, powerFactor: 1 },
    lengthM,
    sectionMm2: SECTION,
    material: "copper",
    insulation: "PVC",
    stretch: "dwelling",
  });

const maxLength = (currentA: number, stretch: "dwelling" | "otherPower" = "dwelling") =>
  calculateMaxLength({
    lineType: "singlePhase",
    load: { kind: "current", currentA, powerFactor: 1 },
    sectionMm2: SECTION,
    material: "copper",
    insulation: "PVC",
    stretch,
  }).maxLengthM;

const example = drop(30, DWELLING_CIRCUITS.C2.breakerA);
const exampleLow = drop(30, 10);
const pct = (value: number) => `${formatNumber(value, 2)} %`;

export const faqs: Faq[] = [
  {
    question: "¿Cuánto cae la tensión en 30 m de cable de 2,5 mm²?",
    answer: `En monofásica, con cobre y PVC, ${pct(example.dropPercent)} con ${DWELLING_CIRCUITS.C2.breakerA} A (${formatNumber(example.dropV, 1)} V) y ${pct(exampleLow.dropPercent)} con 10 A. En una vivienda el límite es el ${formatCompact(limit)} %, así que con ${DWELLING_CIRCUITS.C2.breakerA} A no cumple y con 10 A sí.`,
  },
  {
    question: "¿Hasta cuántos metros puedo llevar un cable de 2,5 mm²?",
    answer: `Con ${DWELLING_CIRCUITS.C2.breakerA} A y el ${formatCompact(limit)} % de una vivienda, unos ${formatNumber(maxLength(DWELLING_CIRCUITS.C2.breakerA), 1)} m. Con 10 A, unos ${formatNumber(maxLength(10), 1)} m. En un local, para fuerza (límite del ${formatCompact(otherPowerLimit)} %), con ${DWELLING_CIRCUITS.C2.breakerA} A llega a unos ${formatNumber(maxLength(DWELLING_CIRCUITS.C2.breakerA, "otherPower"), 1)} m. Solo cuenta la caída de tensión: el cable también tiene que aguantar la intensidad.`,
  },
  {
    question: "¿Por qué la tabla usa la intensidad del automático y no la de los aparatos?",
    answer:
      "Porque en una vivienda lo pide la ITC-BT-25 (apdo. 3): la caída se calcula con la intensidad nominal del automático, aunque el aparato consuma menos. La calculadora lo hace así y te enseña también la que saldría con la carga escrita.",
  },
  {
    question: "¿Y si el cable es de XLPE (RZ1-K) y no de PVC?",
    answer: `Un aislamiento de XLPE trabaja hasta 90 °C y a esa temperatura el cobre conduce peor (${CONDUCTIVITY.copper[90]} en lugar de ${CONDUCTIVITY.copper[70]} m/(Ω·mm²)), así que la caída sale algo mayor. Elige XLPE en la calculadora.`,
  },
];

export function Content() {
  return (
    <>
      <h2>La respuesta corta</h2>
      <p>
        Un cable de cobre de 2,5 mm² con aislamiento de PVC, en una línea monofásica a {NOMINAL_VOLTAGE.singlePhase} V,
        tiene una caída del <strong>{pct(example.dropPercent)}</strong> a 30 m con {DWELLING_CIRCUITS.C2.breakerA} A, y del{" "}
        <strong>{pct(exampleLow.dropPercent)}</strong> con 10 A. En una vivienda la ITC-BT-19 permite como máximo el{" "}
        {formatCompact(limit)} %: a 30 m y {DWELLING_CIRCUITS.C2.breakerA} A ya no cumple. Con esa intensidad, el 2,5 mm²
        llega hasta unos <strong>{formatNumber(maxLength(DWELLING_CIRCUITS.C2.breakerA), 1)} m</strong>.
      </p>

      <h2>Tabla de caída de tensión del 2,5 mm² por metros</h2>
      <p>
        Cobre, PVC (conductividad a 70 °C: {CONDUCTIVITY.copper[70]} m/(Ω·mm²)), monofásica, cos φ = 1 y longitud solo de
        ida. Se marca si cumple el {formatCompact(limit)} % de una vivienda.
      </p>
      <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">Longitud</th>
              {CURRENTS.map((currentA) => (
                <th key={currentA} scope="col" className="num">
                  Con {currentA} A
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {LENGTHS.map((lengthM) => (
              <tr key={lengthM}>
                <th scope="row">{lengthM} m</th>
                {CURRENTS.map((currentA) => {
                  const result = drop(lengthM, currentA);
                  const ok = result.dropPercent <= limit;
                  return (
                    <td key={currentA} className={`num ${ok ? "cumple" : "no-cumple"}`}>
                      <span className="block">{pct(result.dropPercent)}</span>
                      <span className="block text-[0.85em] font-normal">
                        {formatNumber(result.dropV, 2)} V · {ok ? "cumple" : "no cumple"}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Ejemplo: 2,5 mm² a 30 m con {DWELLING_CIRCUITS.C2.breakerA}{"\u00a0"}A</h2>
      <p>
        Un circuito de tomas de uso general (C2) con su automático de {DWELLING_CIRCUITS.C2.breakerA} A y la toma más alejada
        a 30 m del cuadro:
      </p>
      <StepsBlock steps={example.steps} />
      <p>
        Sale un {pct(example.dropPercent)}, por encima del {formatCompact(limit)} %.
        {example.minimumSection
          ? ` La primera sección que cumple es ${formatCompact(example.minimumSection.sectionMm2)} mm², con un ${pct(example.minimumSection.dropPercent)}.`
          : ""}{" "}
        Otra salida es acercar el circuito: con {DWELLING_CIRCUITS.C2.breakerA} A el 2,5 mm² cumple hasta unos{" "}
        {formatNumber(maxLength(DWELLING_CIRCUITS.C2.breakerA), 1)} m.
      </p>
      <p>
        <Link
          href={`${VOLTAGE_DROP_PATH}?${lineToQuery({ lineType: "singlePhase", powerW: NOMINAL_VOLTAGE.singlePhase * DWELLING_CIRCUITS.C2.breakerA, lengthM: 30, sectionMm2: SECTION, stretch: "dwelling" })}`}
        >
          Abrir este caso en la calculadora de caída de tensión
        </Link>{" "}
        y cambiar la longitud, la carga o el material.
      </p>

      <h2>Qué tener en cuenta</h2>
      <ul>
        <li>
          <strong>La longitud es solo la de ida.</strong> La fórmula monofásica ya multiplica por 2 para contar el neutro.
        </li>
        <li>
          <strong>El límite depende del tramo.</strong> {formatCompact(limit)} % en cualquier circuito de una vivienda;
          en otras instalaciones, {formatCompact(VOLTAGE_DROP_LIMITS.otherLighting.percent)} % para alumbrado y{" "}
          {formatCompact(otherPowerLimit)} % para los demás usos (ITC-BT-19).
        </li>
        <li>
          <strong>La caída no es el único criterio.</strong> El cable también tiene que aguantar la intensidad según cómo va
          instalado, y el automático tiene que protegerlo. Eso lo comprueba la{" "}
          <Link href="/electricidad/seccion-de-cable">calculadora de sección de cable</Link>.
        </li>
      </ul>
    </>
  );
}
