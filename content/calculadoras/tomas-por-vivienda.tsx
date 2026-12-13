// Texto explicativo de la calculadora de tomas y registros por vivienda.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).
//
// Los mínimos y los números del ejemplo salen de la misma función y de los
// mismos datos normativos que la calculadora, así que nunca se desajustan si
// cambia un valor en /lib/normativa.

import { calculateOutlets } from "@/lib/calc/tomas-vivienda";
import type { Faq } from "@/content/preguntas";
import { DWELLING_OUTLET_RULES } from "@/lib/normativa/ict";

const rules = DWELLING_OUTLET_RULES;

/** Vivienda del ejemplo: salón, cocina y tres dormitorios. */
const outcome = calculateOutlets({ propertyType: "dwelling", rooms: 5 });
const example = outcome.ok ? outcome.result : null;

const perRooms = (roomsPerOutlet: number) =>
  roomsPerOutlet === 1 ? "una por cada estancia" : `una por cada ${roomsPerOutlet} estancias o fracción`;

export const outletsFaqs: Faq[] = [
  {
    question: "¿Qué cuenta como estancia?",
    answer:
      "El salón, los dormitorios, la cocina y cualquier otra pieza habitable, como un despacho o un comedor. No se cuentan los baños, los aseos ni los trasteros.",
  },
  {
    question: "¿La cocina lleva toma de televisión?",
    answer: `La cocina cuenta como estancia, así que entra en el cómputo. Con la regla de RTV (${perRooms(rules.rtv.roomsPerOutlet)}), le corresponde una toma.`,
  },
  {
    question: "¿Qué diferencia hay entre toma y registro de toma?",
    answer:
      "El registro de toma es la caja empotrada en la pared; la toma (o base de acceso terminal) es el mecanismo que se monta en ella. Cada toma va en su registro. En la red de pares trenzados, un mismo registro puede llevar una base doble con dos conectores RJ45.",
  },
  {
    question: "¿Qué es el registro de terminación de red?",
    answer:
      "Es el registro de la vivienda donde terminan las redes que llegan del edificio y empieza la red interior. En él se alojan los puntos de acceso al usuario (PAU) de cada red, y desde él sale en estrella el cableado hacia las tomas.",
  },
  {
    question: "¿Se pueden poner más tomas que el mínimo?",
    answer:
      "Sí. El reglamento fija mínimos. El proyecto puede prever más tomas, por ejemplo dos de pares trenzados en un despacho, siempre que la red y los registros se dimensionen para ello.",
  },
  {
    question: "¿Y en locales y oficinas?",
    answer:
      "La regla es distinta y depende de si la distribución interior del local está definida en el proyecto. Esta calculadora todavía no la incluye: de momento solo resuelve viviendas.",
  },
];

export function OutletsContent() {
  return (
    <>
      <h2>Qué tomas exige la ICT en una vivienda</h2>
      <p>
        El reglamento de infraestructuras comunes de telecomunicaciones (ICT, <strong>RD 346/2011</strong>) obliga a
        que cada vivienda de un edificio nuevo tenga un número mínimo de tomas de tres redes: la de radio y
        televisión (RTV), la de cable de pares trenzados y la de cable coaxial de banda ancha. El mínimo depende del
        número de estancias de la vivienda.
      </p>
      <p>
        Esta calculadora te da esos mínimos y el número de registros de toma que hay que prever en la red interior
        de usuario.
      </p>

      <h2>Reglas de mínimos</h2>
      <p>Las estancias se cuentan sin baños ni trasteros.</p>
      <ul>
        <li>
          <strong>RTV:</strong> {perRooms(rules.rtv.roomsPerOutlet)}, con un mínimo de {rules.rtv.minimum}.
        </li>
        <li>
          <strong>Cable de pares trenzados:</strong> un registro de toma por{" "}
          {rules.twistedPairRegisters.roomsPerOutlet === 1 ? "cada estancia" : `cada ${rules.twistedPairRegisters.roomsPerOutlet} estancias`}
          , con un mínimo de {rules.twistedPairRegisters.minimum}. De ellos, {rules.twistedPairDoubleRegisters} llevan
          base doble, con dos conectores RJ45.
        </li>
        <li>
          <strong>Cable coaxial de banda ancha:</strong> {perRooms(rules.coaxial.roomsPerOutlet)}, con un mínimo de{" "}
          {rules.coaxial.minimum}.
        </li>
        <li>
          <strong>Registro de terminación de red:</strong> {rules.networkTerminationRegisters} por vivienda.
        </li>
      </ul>

      <h2>Fórmulas</h2>
      <pre>{`Tomas de RTV            = máx(estancias; ${rules.rtv.minimum})
Registros de pares      = máx(estancias; ${rules.twistedPairRegisters.minimum})
Conectores RJ45         = registros de pares + ${rules.twistedPairDoubleRegisters}
Tomas de coaxial        = máx(⌈estancias / ${rules.coaxial.roomsPerOutlet}⌉; ${rules.coaxial.minimum})

Registros de toma       = RTV + pares + coaxial`}</pre>
      <p>El símbolo ⌈ ⌉ significa redondear hacia arriba: 5 estancias entre 2 son 2,5, que pasan a 3.</p>

      {example ? (
        <>
          <h2>Ejemplo resuelto</h2>
          <p>Una vivienda con salón, cocina y tres dormitorios: 5 estancias. Los dos baños no cuentan.</p>
          <pre>{`Tomas de RTV       = máx(5; ${rules.rtv.minimum}) = ${example.rtvOutlets}
Registros de pares = máx(5; ${rules.twistedPairRegisters.minimum}) = ${example.twistedPairRegisters}
Conectores RJ45    = ${example.twistedPairRegisters} + ${example.twistedPairDoubleRegisters} = ${example.rj45Connectors}
Tomas de coaxial   = máx(⌈5 / ${rules.coaxial.roomsPerOutlet}⌉; ${rules.coaxial.minimum}) = ${example.coaxialOutlets}

Registros de toma  = ${example.rtvOutlets} + ${example.twistedPairRegisters} + ${example.coaxialOutlets} = ${example.outletRegisters}`}</pre>
          <p>
            A eso se suma el registro de terminación de red, que suele ir cerca de la entrada de la vivienda.
          </p>
        </>
      ) : null}

      <h2>Dónde termina cada red</h2>
      <p>
        Las tres redes llegan al registro de terminación de red de la vivienda y de ahí se reparten en estrella: un
        cable independiente desde el registro hasta cada toma. La fibra óptica del edificio también llega a ese
        registro, pero el reglamento no exige tomas de fibra en las estancias.
      </p>
      <p>
        El reparto de las tomas entre las estancias lo decide el proyecto. Lo habitual es que cada estancia tenga su
        toma de RTV y su registro de pares trenzados, que las bases dobles de RJ45 vayan en el salón y en el
        dormitorio principal, y que las tomas de coaxial se pongan donde es más probable que se instale un equipo de
        un operador de cable.
      </p>

      <h2>Errores frecuentes</h2>
      <ul>
        <li>
          <strong>Contar los baños.</strong> Ni los baños ni los trasteros son estancias a estos efectos.
        </li>
        <li>
          <strong>Olvidar la cocina.</strong> Sí cuenta como estancia.
        </li>
        <li>
          <strong>Olvidar los mínimos.</strong> Un estudio de una sola estancia necesita igualmente{" "}
          {rules.rtv.minimum} tomas de RTV, {rules.twistedPairRegisters.minimum} registros de pares trenzados y{" "}
          {rules.coaxial.minimum} tomas de coaxial.
        </li>
        <li>
          <strong>Confundir registros con conectores.</strong> En pares trenzados, el número de conectores RJ45 es
          mayor que el de registros, porque {rules.twistedPairDoubleRegisters} de ellos son dobles.
        </li>
        <li>
          <strong>Redondear hacia abajo en el coaxial.</strong> La regla dice «o fracción»: con 5 estancias son 3
          tomas, no 2.
        </li>
        <li>
          <strong>Conectar tomas en serie.</strong> La red interior va en estrella desde el registro de terminación
          de red.
        </li>
      </ul>
    </>
  );
}
