// Guía: inspección inicial y periódica de las instalaciones eléctricas (ITC-BT-05).
// BORRADOR pendiente de revisión por el titular. Datos de
// /lib/normativa/itc-bt-05.ts (leído en el BOE el 15/12/2026).

import Link from "next/link";
import type { Faq } from "@/content/preguntas";
import {
  COMMON_AREAS_INSPECTION_YEARS,
  COMMON_AREAS_MIN_POWER_KW,
  CONDITIONAL_FIX_MONTHS,
  INSTALLATION_KINDS,
  PERIODIC_INSPECTION_YEARS,
} from "@/lib/normativa/itc-bt-05";

/** Un renglón por letra del apdo. 4.1 (la «c» sale en dos tipos de la agenda: se deja el texto completo, con la excepción de los aparcamientos). */
const withInitial = Object.values(INSTALLATION_KINDS)
  .flatMap((kind) => (kind.initial ? [kind.initial] : []))
  .filter((initial, index, all) => all.findIndex((other) => other.letter === initial.letter) === index)
  .sort((a, b) => a.letter.localeCompare(b.letter));

export const faqs: Faq[] = [
  {
    question: "¿Una vivienda pasa inspección periódica?",
    answer: `La ITC-BT-05 no la pide para una vivienda: la periódica es para las instalaciones que pasaron inspección inicial (cada ${PERIODIC_INSPECTION_YEARS} años) y para las zonas comunes de edificios de viviendas de más de ${COMMON_AREAS_MIN_POWER_KW} kW (cada ${COMMON_AREAS_INSPECTION_YEARS} años). Algunas comunidades autónomas tienen normas propias: compruébalo en la tuya.`,
  },
  {
    question: "¿Cada cuánto se inspecciona un local de pública concurrencia?",
    answer: `Cada ${PERIODIC_INSPECTION_YEARS} años, porque pasa inspección inicial siempre, sea cual sea su potencia.`,
  },
  {
    question: "¿Qué pasa si la inspección sale «condicionada»?",
    answer: `En una instalación que ya está en servicio, el titular tiene un plazo máximo de ${CONDITIONAL_FIX_MONTHS} meses para corregir los defectos (ITC-BT-05, apdo. 5.2.2).`,
  },
];

export function Content() {
  return (
    <>
      <h2>Inspección inicial: antes de poner en servicio</h2>
      <p>
        Algunas instalaciones, además del certificado del instalador, tienen que pasar una inspección de un{" "}
        <strong>organismo de control</strong> antes de ponerse en servicio. Son las del apartado 4.1 de la ITC-BT-05:
      </p>
      <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">Letra</th>
              <th scope="col">Instalación</th>
            </tr>
          </thead>
          <tbody>
            {withInitial.map((initial) => (
              <tr key={initial.letter}>
                <th scope="row">{initial.letter})</th>
                <td style={{ whiteSpace: "normal" }}>{initial.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Inspecciones periódicas: cada cuánto</h2>
      <ul>
        <li>
          <strong>Cada {PERIODIC_INSPECTION_YEARS} años</strong>: todas las instalaciones que necesitaron inspección inicial.
        </li>
        <li>
          <strong>Cada {COMMON_AREAS_INSPECTION_YEARS} años</strong>: las instalaciones comunes de edificios de viviendas de
          más de {COMMON_AREAS_MIN_POWER_KW} kW de potencia instalada.
        </li>
      </ul>
      <p>
        Si el resultado es <strong>condicionado</strong>, en una instalación ya en servicio hay como máximo{" "}
        {CONDITIONAL_FIX_MONTHS} meses para corregir los defectos.
      </p>

      <h2>Que no se te pase ninguna</h2>
      <p>
        La <Link href="/agenda">agenda de clientes e inspecciones</Link> calcula la fecha de la próxima inspección de cada
        instalación con estos plazos, avisa con antelación y te deja mandar la oferta al cliente por WhatsApp. Se guarda en
        tu propio dispositivo, sin cuenta; con Pro, también en tu cuenta, y te avisa por correo.
      </p>
    </>
  );
}
