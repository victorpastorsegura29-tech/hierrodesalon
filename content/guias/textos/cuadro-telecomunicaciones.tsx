// Guía: el cuadro de telecomunicaciones de una vivienda (registro de terminación
// de red, RTR, donde van los PAU).
// BORRADOR pendiente de revisión por el titular. Medidas y reglas del RD
// 346/2011, Anexo III, apdos. 5.9 a 5.13, en /lib/normativa (leídos en el BOE).

import Link from "next/link";
import { sizeText } from "@/lib/calc/canalizaciones-ict";
import type { Faq } from "@/content/preguntas";
import { formatCompact } from "@/lib/formato";
import { DWELLING_OUTLET_RULES, SECONDARY_CANALIZATION, USER_CANALIZATION } from "@/lib/normativa/ict";
import { TERMINATION_REGISTER, TERMINATION_REGISTER_DETAILS } from "@/lib/normativa/ict-canalizaciones";

const register = TERMINATION_REGISTER;
const details = TERMINATION_REGISTER_DETAILS;
const mm = (metres: number) => formatCompact(metres * 1000, 0);
const height = USER_CANALIZATION.enclosureHeightM;

export const faqs: Faq[] = [
  {
    question: "¿Qué medidas tiene el cuadro de telecomunicaciones de una vivienda?",
    answer: `Empotrado en un tabique, ${sizeText(register.vertical)} como mínimo; la última medida es el fondo. También valen dos cajas de ${sizeText(register.pair)} juntas y comunicadas, o una de ${sizeText(register.horizontal)} en una columna o un altillo accesible.`,
  },
  {
    question: "¿PAU y RTR son lo mismo?",
    answer:
      "No. El RTR (registro de terminación de red) es la caja. El PAU (punto de acceso al usuario) es lo que va dentro: el punto donde acaba la red del edificio y empieza la de la vivienda, uno por cada tipo de cable.",
  },
  {
    question: "¿A qué altura se pone?",
    answer: `Entre ${mm(height.min)} y ${mm(height.max)} mm del suelo (RD 346/2011, Anexo III, apdo. 5.11).`,
  },
  {
    question: "¿Lleva enchufes dentro?",
    answer: `Sí, ${register.sockets} bases de enchufe, para el equipo de fibra y el router o el amplificador. Si la televisión va en una caja aparte, esa lleva además ${details.separateRtv.sockets}.`,
  },
];

export function Content() {
  return (
    <>
      <h2>Qué es</h2>
      <p>
        Lo que en obra se llama cuadro o caja de telecomunicaciones es, en el reglamento de ICT, el{" "}
        <strong>registro de terminación de red (RTR)</strong>. Está dentro de la vivienda y en él se juntan los tubos que vienen
        del edificio y los que salen a cada toma. Dentro van los puntos de acceso al usuario (PAU): el de pares, el de fibra y
        los de coaxial.
      </p>

      <h2>Medidas mínimas</h2>
      <p>El RD 346/2011 (Anexo III, apdo. 5.11) admite tres formas. La última medida es siempre el fondo:</p>
      <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">Opción</th>
              <th scope="col" className="num">
                Medida mínima
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Empotrada en tabique</th>
              <td className="num">{sizeText(register.vertical)}</td>
            </tr>
            <tr>
              <th scope="row">Dos cajas juntas</th>
              <td className="num">{sizeText(register.pair)} cada una</td>
            </tr>
            <tr>
              <th scope="row">Columna o altillo</th>
              <td className="num">{sizeText(register.horizontal)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        En la primera los equipos van en vertical y en la tercera, en horizontal. Las dos cajas juntas se comunican entre sí, y
        una queda solo para los equipos activos. La televisión se puede separar en su propia caja, de {sizeText(details.separateRtv.size)} como mínimo, con{" "}
        {details.separateRtv.sockets} base de enchufe y comunicada con la otra, que mantiene sus medidas.
      </p>

      <h2>Qué tiene que llevar</h2>
      <ul>
        <li>
          <strong>{register.sockets} bases de enchufe</strong> dentro de la caja.
        </li>
        <li>
          <strong>Sitio libre para el operador:</strong> con los equipos en vertical, {details.freePanelMm[0]} × {details.freePanelMm[1]} mm
          del panel del fondo, sin cables ni aparatos delante.
        </li>
        <li>
          <strong>Tapa abatible</strong>, fácil de abrir, y <strong>rejilla de ventilación</strong> si va a llevar equipos
          activos: el reglamento calcula {details.activeEquipmentHeatW} W de calor.
        </li>
        <li>
          <strong>Altura:</strong> entre {mm(height.min)} y {mm(height.max)} mm del suelo.
        </li>
      </ul>

      <h2>Los tubos que entran y los que salen</h2>
      <ul>
        <li>
          <strong>Entran {SECONDARY_CANALIZATION.dwellingConduits} tubos de {SECONDARY_CANALIZATION.dwellingConduitMm} mm</strong>{" "}
          desde el rellano: uno para pares y fibra, uno para el coaxial de banda ancha y uno para el de televisión (apdo. 5.9).
        </li>
        <li>
          <strong>Sale un tubo a cada toma</strong>, en estrella, de {USER_CANALIZATION.minConduitMm} mm de diámetro exterior como
          mínimo (apdo. 5.12).
        </li>
        <li>
          <strong>Junto al PAU</strong> va {DWELLING_OUTLET_RULES.configurableNearPau} registro para toma configurable. Cuántas
          tomas más hacen falta lo dice la guía de{" "}
          <Link href="/guias/tomas-tv-y-datos-por-vivienda-ict">tomas de TV y datos por vivienda</Link>.
        </li>
      </ul>

      <h2>Errores frecuentes</h2>
      <ul>
        <li>Poner una caja que solo da para las conexiones, sin sitio para el equipo de fibra ni para el router.</li>
        <li>Olvidar los enchufes, o dejar la caja sin ventilar con equipos dentro.</li>
        <li>Llevar un solo tubo de toma en toma: la red de la vivienda va en estrella.</li>
        <li>Meterla dentro del cuadro eléctrico: es una caja aparte.</li>
      </ul>
      <p>
        Para el resto del edificio, la <Link href="/ict/canalizaciones">calculadora de canalizaciones de la ICT</Link> da los
        tubos, los registros y los recintos según el número de viviendas.
      </p>
    </>
  );
}
