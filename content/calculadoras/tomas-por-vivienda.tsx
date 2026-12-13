// Texto explicativo de la calculadora de registros de toma por vivienda.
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
const example = calculateOutlets({ propertyType: "dwelling", rooms: 5 }).result;
const studio = calculateOutlets({ propertyType: "dwelling", rooms: 1 }).result;

export const outletsFaqs: Faq[] = [
  {
    question: "¿Qué cuenta como estancia?",
    answer:
      "El salón, los dormitorios, la cocina y cualquier otra pieza habitable, como un despacho o un comedor. No se cuentan los baños, los aseos ni los trasteros.",
  },
  {
    question: "¿Cuáles son las dos estancias principales?",
    answer:
      "El reglamento no las nombra: las elige el proyecto. Lo habitual es el salón y el dormitorio principal, que es donde más probable es que se conecten un router, un televisor o un equipo de un operador de cable.",
  },
  {
    question: "¿Qué diferencia hay entre toma y registro de toma?",
    answer:
      "El registro de toma es la caja empotrada en la pared; la toma (o base de acceso terminal) es el mecanismo que se monta en ella. En las estancias principales se piden dos registros de pares trenzados, pero se admite uno solo con una base doble de dos conectores RJ45.",
  },
  {
    question: "¿Para qué sirve el registro configurable?",
    answer:
      "Es un registro de toma de reserva junto al punto de acceso al usuario (PAU), dentro de la vivienda. Sirve para conectar ahí el equipo que haga falta, por ejemplo el terminal de fibra o el router del operador, sin ocupar las tomas de las estancias.",
  },
  {
    question: "¿Se pueden poner más registros que el mínimo?",
    answer:
      "Sí. El reglamento fija mínimos. El proyecto puede prever más tomas, por ejemplo dos de pares trenzados en un despacho, siempre que la red y las canalizaciones se dimensionen para ello.",
  },
  {
    question: "¿Y en locales y oficinas?",
    answer:
      "Si la distribución en planta está definida, se pone como mínimo un registro para cada tipo de cable: pares trenzados, coaxial de TBA y coaxial de RTV. Si no está definida, la ICT llega hasta el registro de terminación de red y los registros de toma los pone después la propiedad.",
  },
];

export function OutletsContent() {
  return (
    <>
      <h2>Qué registros de toma exige la ICT en una vivienda</h2>
      <p>
        El reglamento de infraestructuras comunes de telecomunicaciones (ICT, <strong>RD 346/2011</strong>, y su
        desarrollo en la <strong>Orden ITC/1644/2011</strong>) obliga a que cada vivienda de un edificio nuevo tenga
        un número mínimo de registros de toma para tres tipos de cable: pares trenzados (las tomas RJ45 de datos y
        telefonía), coaxial para los servicios de TBA (banda ancha por cable) y coaxial para radio y televisión (RTV).
      </p>
      <p>
        El mínimo depende del número de estancias de la vivienda y distingue entre las dos estancias principales y
        el resto. Esta calculadora te da el número de registros de cada red y el total.
      </p>

      <h2>Reglas de mínimos</h2>
      <p>Las estancias se cuentan sin baños ni trasteros.</p>
      <ul>
        <li>
          <strong>En cada una de las {rules.mainRooms} estancias principales:</strong>{" "}
          {rules.perMainRoom.twistedPair} registros de pares trenzados (o uno con base doble),{" "}
          {rules.perMainRoom.tba} de coaxial para TBA y {rules.perMainRoom.rtv} de coaxial para RTV.
        </li>
        <li>
          <strong>En cada una de las demás estancias:</strong> {rules.perOtherRoom.twistedPair} de pares trenzados y{" "}
          {rules.perOtherRoom.rtv} de coaxial para RTV.
        </li>
        <li>
          <strong>Junto al punto de acceso al usuario (PAU):</strong> {rules.configurableNearPau} registro configurable.
        </li>
        <li>
          <strong>Tomas de RTV:</strong> como mínimo {rules.rtvMinimum} en la vivienda (RD 346/2011, Anexo I).
        </li>
      </ul>

      <h2>Fórmulas</h2>
      <pre>{`principales  = mín(estancias; ${rules.mainRooms})
resto        = estancias − principales

Pares        = ${rules.perMainRoom.twistedPair} × principales + ${rules.perOtherRoom.twistedPair} × resto
TBA          = ${rules.perMainRoom.tba} × principales
RTV          = máx(principales + resto; ${rules.rtvMinimum})
Configurable = ${rules.configurableNearPau}

Total        = Pares + TBA + RTV + Configurable`}</pre>

      <h2>Ejemplo resuelto</h2>
      <p>Una vivienda con salón, cocina y tres dormitorios: 5 estancias. Los dos baños no cuentan.</p>
      <pre>{`principales  = mín(5; ${rules.mainRooms}) = ${example.mainRooms}
resto        = 5 − ${example.mainRooms} = ${example.otherRooms}

Pares        = ${rules.perMainRoom.twistedPair} × ${example.mainRooms} + ${rules.perOtherRoom.twistedPair} × ${example.otherRooms} = ${example.twistedPairRegisters}
TBA          = ${rules.perMainRoom.tba} × ${example.mainRooms} = ${example.tbaRegisters}
RTV          = máx(${example.mainRooms} + ${example.otherRooms}; ${rules.rtvMinimum}) = ${example.rtvRegisters}
Configurable = ${example.configurableRegisters}

Total        = ${example.twistedPairRegisters} + ${example.tbaRegisters} + ${example.rtvRegisters} + ${example.configurableRegisters} = ${example.totalRegisters} registros de toma`}</pre>
      <p>
        Además, la vivienda tiene su registro de terminación de red, donde llegan las redes del edificio y se alojan
        los PAU. Ese registro no cuenta como registro de toma.
      </p>

      <h2>Dónde termina cada red</h2>
      <p>
        Las redes llegan al registro de terminación de red de la vivienda y de ahí se reparten en estrella: un cable
        independiente desde el registro hasta cada toma. La fibra óptica del edificio termina en su PAU, dentro de ese
        registro; el reglamento no pide tomas de fibra en las estancias.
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
          <strong>Poner TBA en todas las estancias.</strong> El coaxial de TBA solo se exige en las dos estancias
          principales; en el resto basta con pares trenzados y RTV.
        </li>
        <li>
          <strong>Olvidar el registro configurable</strong> junto al PAU.
        </li>
        <li>
          <strong>Olvidar los mínimos.</strong> Un estudio de una sola estancia necesita igualmente{" "}
          {studio.rtvRegisters} tomas de RTV: {studio.totalRegisters} registros de toma en total.
        </li>
        <li>
          <strong>Conectar tomas en serie.</strong> La red interior va en estrella desde el registro de terminación
          de red.
        </li>
      </ul>
    </>
  );
}
