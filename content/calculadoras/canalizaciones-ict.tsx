// Texto explicativo de la calculadora de canalizaciones de la ICT.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).
//
// Las cifras del texto salen de /lib/normativa y de la misma función que usa la
// calculadora, así que nunca se desajustan.

import type { Faq } from "@/content/preguntas";
import { calculateIctConduits, mainConduits, sizeText } from "@/lib/calc/canalizaciones-ict";
import {
  BRANCH_REGISTER_WAIVER,
  EXTERNAL_CONDUIT,
  LINK_CONDUIT,
  MAIN_CONDUIT,
  MODULAR_ROOM_MAX_PAU,
  SECONDARY_REGISTER,
  SINGLE_ROOM,
} from "@/lib/normativa/ict-canalizaciones";

const example = calculateIctConduits({
  building: "flats",
  pau: 14,
  floors: 5,
  pauPerFloor: 3,
  verticals: 1,
  externalM: 10,
  linkM: 12,
  linkMounting: "embedded",
  secondaryM: 8,
});
const inExample = (id: string) => example.items.find((item) => item.id === id)!;
const { main } = example;

export const ictConduitsFaqs: Faq[] = [
  {
    question: "¿Qué cuenta como usuario o PAU?",
    answer:
      "Cada vivienda, cada local, cada oficina y cada estancia común de la edificación. Aunque cada servicio tenga su propio punto de acceso, para dimensionar las canalizaciones el reglamento cuenta uno por vivienda, local, oficina o estancia común (nota 1 del Anexo III).",
  },
  {
    question: "¿Cuántos tubos lleva la canalización principal?",
    answer: `Tubos de ${MAIN_CONDUIT.diameterMm} mm: ${mainConduits(10).total} hasta 10 usuarios, ${mainConduits(20).total} hasta 20 y ${mainConduits(30).total} hasta 30. Con más de 30 el proyecto lleva un cálculo específico, que como mínimo tiene un tubo de RTV, uno de pares por cada ${MAIN_CONDUIT.specific.pauPerPairsConduit} usuarios, uno de coaxial, uno de fibra y uno de reserva por cada ${MAIN_CONDUIT.specific.pauPerSpareConduit}, con ${MAIN_CONDUIT.specific.minSpare} de reserva como poco.`,
  },
  {
    question: "¿Cuándo vale un recinto único en vez de RITI y RITS?",
    answer: `En pisos, con hasta tres alturas y planta baja y ${SINGLE_ROOM.flats.maxPau} usuarios como mucho. En conjuntos de unifamiliares, siempre. Si el edificio es más alto, o tiene entre 17 y 30 usuarios, se puede hacer un recinto único ampliado (RITU-A), del doble de ancho.`,
  },
  {
    question: "¿Se puede poner un armario en lugar de un cuarto?",
    answer: `Sí. Los recintos pueden ser armarios modulares no propagadores de la llama (RITM) en edificios de pisos de hasta ${MODULAR_ROOM_MAX_PAU.flats} usuarios y en conjuntos de hasta ${MODULAR_ROOM_MAX_PAU.houses} unifamiliares.`,
  },
  {
    question: "¿Hace falta el registro de paso a la entrada de cada vivienda?",
    answer: `Se puede quitar si hay menos de ${BRANCH_REGISTER_WAIVER.lessThanPerFloor} viviendas por planta y no más de ${BRANCH_REGISTER_WAIVER.maxDistanceM} m entre el registro secundario y la vivienda. Entonces los tres tubos de 25 mm van directos.`,
  },
];

export function IctConduitsContent() {
  return (
    <>
      <h2>Qué son las canalizaciones de la ICT</h2>
      <p>
        Son los tubos, registros y recintos por los que pasan la televisión, la fibra y los cables de datos desde la calle y desde
        las antenas hasta cada vivienda. El <strong>RD 346/2011</strong> fija en su Anexo III los mínimos según el número de
        usuarios del edificio, y son los que da esta calculadora.
      </p>

      <h2>El recorrido, tramo a tramo</h2>
      <ol>
        <li>
          <strong>Arqueta de entrada y canalización externa:</strong> de la calle al edificio, con tubos de {EXTERNAL_CONDUIT.diameterMm} mm.
        </li>
        <li>
          <strong>Canalización de enlace:</strong> de la entrada al recinto inferior (RITI) y, por arriba, de las antenas al
          recinto superior (RITS).
        </li>
        <li>
          <strong>Canalización principal:</strong> une los dos recintos por la vertical del edificio, con tubos de{" "}
          {MAIN_CONDUIT.diameterMm} mm.
        </li>
        <li>
          <strong>Registros secundarios y canalización secundaria:</strong> en cada planta, reparten hacia las viviendas.
        </li>
        <li>
          <strong>Registro de terminación de red e interior de usuario:</strong> dentro de la vivienda, un tubo a cada toma.
        </li>
      </ol>

      <h2>Ejemplo resuelto</h2>
      <p>
        Un bloque de 5 plantas contando la baja, con 14 usuarios entre viviendas y un local, y 3 por planta como mucho:
      </p>
      <ul>
        <li>
          Arqueta de entrada de <strong>{inExample("entry").minimum}</strong> y canalización externa de{" "}
          <strong>{inExample("external").minimum}</strong>.
        </li>
        <li>
          Canalización principal de <strong>{inExample("main").minimum}</strong>: {main.rtv} para RTV, {main.pairs} para pares, {main.coax}{" "}
          para coaxial, {main.fiber} para fibra y {main.spare} de reserva.
        </li>
        <li>
          RITI y RITS de <strong>{sizeText(example.rooms.double!)}</strong> cada uno. Como pasa de tres alturas, no vale un RITU, pero sí un
          RITU-A de {sizeText(example.rooms.extended!)}.
        </li>
        <li>
          Registros secundarios de <strong>{sizeText(example.secondaryRegister)}</strong> y, en cada planta,{" "}
          <strong>{inExample("secondary").minimum}</strong>.
        </li>
      </ul>

      <h2>Reglas que se olvidan</h2>
      <ul>
        <li>
          Los tubos de la canalización principal y de la de enlace van ocupados al {MAIN_CONDUIT.maxOccupancy * 100} % como mucho.
        </li>
        <li>
          Hay que poner un registro en cada cambio de dirección, y además cada {LINK_CONDUIT.lower.everyM.embedded} m en la de enlace
          empotrada, cada {SECONDARY_REGISTER.everyM} m en la principal y cada {BRANCH_REGISTER_WAIVER.maxDistanceM} m en la secundaria y en el interior.
        </li>
        <li>Los tubos de reserva cuentan: no son opcionales.</li>
        <li>Con más de {MAIN_CONDUIT.maxPauPerFloor} usuarios por planta conviene otra vertical, con su propia canalización principal.</li>
        <li>Las canalizaciones se dejan a 100 mm como mínimo de cualquier encuentro entre dos paramentos.</li>
      </ul>

      <h2>Para qué no sirve</h2>
      <p>
        No sustituye al proyecto técnico de la ICT, que lo firma un profesional titulado. Si el proyecto pide más, manda el
        proyecto. Tampoco calcula canales ni bandejas, que dependen del diámetro de cada cable.
      </p>
    </>
  );
}
