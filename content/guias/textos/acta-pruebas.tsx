// Guía: pruebas de la instalación antes de firmar el certificado.
// BORRADOR pendiente de revisión por el titular. Cifras de /lib/normativa:
// ITC-BT-19 tabla 3 (aislamiento, itc-bt-19.ts), ITC-BT-18 apdo. 9 e ITC-BT-24
// apdo. 4.1.2 (tensión de contacto y RA · IΔn ≤ U, rebt.ts). Los valores del
// diferencial (pruebas.ts) son de las normas de producto, sin leer: se dice.

import Link from "next/link";
import type { Faq } from "@/content/preguntas";
import { formatCompact } from "@/lib/formato";
import { BT19_INSULATION_RESISTANCE, BT19_INSULATION_MIN_MEGAOHM_LV } from "@/lib/normativa/itc-bt-19";
import { RCD_MAX_TRIP_TIME_MS, RCD_TRIP_CURRENT_RANGE } from "@/lib/normativa/pruebas";
import { TOUCH_VOLTAGE_LIMIT_V } from "@/lib/normativa/rebt";

/** Resistencia de tierra máxima con un diferencial de esta sensibilidad: RA ≤ U / IΔn. */
const maxEarthOhm = (sensitivityMa: number, touchVoltageV: number) => touchVoltageV / (sensitivityMa / 1000);
const LOW_VOLTAGE_ROW = BT19_INSULATION_RESISTANCE[1];
const ohm = (value: number) => `${formatCompact(value, 0)} Ω`;

export const faqs: Faq[] = [
  {
    question: "¿Cuál es la resistencia de aislamiento mínima de una vivienda?",
    answer: `${formatCompact(BT19_INSULATION_MIN_MEGAOHM_LV)} MΩ, medidos con ${LOW_VOLTAGE_ROW.testVoltageV} V en continua, para una instalación de 230/400 V (ITC-BT-19, apdo. 2.9, tabla 3).`,
  },
  {
    question: "¿Qué resistencia de tierra hace falta con un diferencial de 30 mA?",
    answer: `Con la condición RA · IΔn ≤ U del esquema TT: ${ohm(maxEarthOhm(30, TOUCH_VOLTAGE_LIMIT_V.normal))} como máximo con ${TOUCH_VOLTAGE_LIMIT_V.normal} V, y ${ohm(maxEarthOhm(30, TOUCH_VOLTAGE_LIMIT_V.conductive))} en un local o emplazamiento conductor, donde U es ${TOUCH_VOLTAGE_LIMIT_V.conductive} V (ITC-BT-24 e ITC-BT-18).`,
  },
  {
    question: "¿Con qué corriente tiene que saltar un diferencial?",
    answer: `Con su sensibilidad (1 × IΔn) tiene que saltar, y con la mitad o menos no debería. Son los valores habituales de las normas de producto de los diferenciales, no del REBT: la herramienta los marca como pendientes de comprobar con la norma UNE.`,
  },
];

export function Content() {
  return (
    <>
      <p>
        Antes de poner la instalación en servicio y firmar el certificado, se mide y se comprueba. Estas son las cuatro
        pruebas que recoge el acta, con el valor con el que se compara cada una.
      </p>

      <h2>1. Resistencia de aislamiento</h2>
      <p>
        Se mide con el medidor de aislamiento y la instalación sin tensión. La tabla 3 de la ITC-BT-19 fija el mínimo según
        la tensión de la instalación:
      </p>
      <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">Tensión de la instalación</th>
              <th scope="col" className="num">
                Ensayo (V c.c.)
              </th>
              <th scope="col" className="num">
                Mínimo
              </th>
            </tr>
          </thead>
          <tbody>
            {BT19_INSULATION_RESISTANCE.map((row) => (
              <tr key={row.name}>
                <th scope="row" style={{ whiteSpace: "normal" }}>
                  {row.name}
                </th>
                <td className="num">{row.testVoltageV}</td>
                <td className="num">{formatCompact(row.minMegaohm)} MΩ</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Una vivienda o un local de 230/400 V va en la fila del medio: {formatCompact(BT19_INSULATION_MIN_MEGAOHM_LV)} MΩ
        como mínimo, con {LOW_VOLTAGE_ROW.testVoltageV} V.
      </p>

      <h2>2. Continuidad de los conductores de protección</h2>
      <p>
        Se comprueba que el conductor de tierra llega a cada toma y a cada punto de luz que lo necesita. No hay una cifra
        que cumplir: o hay continuidad o no la hay, circuito por circuito.
      </p>

      <h2>3. Resistencia de tierra</h2>
      <p>
        En el esquema TT tiene que cumplirse <strong>RA · IΔn ≤ U</strong> (ITC-BT-24, apdo. 4.1.2), donde RA es la
        resistencia de la toma de tierra, IΔn la sensibilidad del diferencial y U la tensión de contacto límite:{" "}
        {TOUCH_VOLTAGE_LIMIT_V.normal} V en general y {TOUCH_VOLTAGE_LIMIT_V.conductive} V en locales o emplazamientos
        conductores (ITC-BT-18, apdo. 9). Si hay diferenciales de varias sensibilidades, manda el de la mayor.
      </p>
      <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">Diferencial</th>
              <th scope="col" className="num">
                RA máx. con {TOUCH_VOLTAGE_LIMIT_V.normal} V
              </th>
              <th scope="col" className="num">
                RA máx. con {TOUCH_VOLTAGE_LIMIT_V.conductive} V
              </th>
            </tr>
          </thead>
          <tbody>
            {[30, 300].map((sensitivityMa) => (
              <tr key={sensitivityMa}>
                <th scope="row">{sensitivityMa} mA</th>
                <td className="num">{ohm(maxEarthOhm(sensitivityMa, TOUCH_VOLTAGE_LIMIT_V.normal))}</td>
                <td className="num">{ohm(maxEarthOhm(sensitivityMa, TOUCH_VOLTAGE_LIMIT_V.conductive))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>4. Disparo de los diferenciales</h2>
      <p>
        Se prueba cada diferencial con su botón de prueba y con el comprobador. Con la corriente diferencial asignada (1 ×
        IΔn) tiene que saltar en {RCD_MAX_TRIP_TIME_MS} ms como mucho, y con {formatCompact(RCD_TRIP_CURRENT_RANGE.minRatio)} ×
        IΔn o menos no debería saltar.
      </p>
      <p>
        Ojo: estos dos valores no los fija el REBT, sino las normas de producto de los diferenciales (UNE-EN 61008-1 y
        61009-1), que no hemos podido leer. Son los que dan los fabricantes y en el acta salen marcados como pendientes de
        comprobar. Valen para diferenciales de tipo general, no para los selectivos.
      </p>

      <h2>Del acta al certificado</h2>
      <p>
        El <Link href="/acta-pruebas">acta de pruebas</Link> se rellena en el móvil en la obra, compara cada medida al
        escribirla y la deja en PDF. Si sale de un expediente de{" "}
        <Link href="/documentos">memoria y certificado</Link>, trae sus circuitos y sus diferenciales, y las medidas vuelven
        solas al certificado.
      </p>
    </>
  );
}
