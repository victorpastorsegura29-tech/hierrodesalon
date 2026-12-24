// Texto explicativo de la calculadora de fibra óptica.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).
//
// Las cifras del texto salen de /lib/normativa y de las mismas funciones que usa
// la calculadora, así que nunca se desajustan.

import type { Faq } from "@/content/preguntas";
import { calculateBuildingFiber, calculateFiberCount, calculateFiberLink, splitterLossDb } from "@/lib/calc/fibra-optica";
import { formatCompact, formatNumber } from "@/lib/formato";
import { BUILDING_FIBER_ATTENUATION, FIBER_DEMAND, FIBER_MIN_BEND_MM, FIBER_TYPICAL, SC_APC_CONNECTION_DB } from "@/lib/normativa/ict-fibra";

const { maxDb, recommendedDb } = BUILDING_FIBER_ATTENUATION;
const { attenuationDbPerKm, spliceDb, receiverDbm, transmitterDbm, marginDb } = FIBER_TYPICAL;
const db = (value: number) => `${formatNumber(value, 2)} dB`;

const path = { attenuationDbPerKm: attenuationDbPerKm[1310], connectionDb: SC_APC_CONNECTION_DB.mean, splices: 2, spliceDb };
const building = calculateBuildingFiber({ ...path, lengthM: 60, connections: 2 });
const link = calculateFiberLink({
  ...path,
  lengthM: 2500,
  connections: 2,
  splittersDb: [splitterLossDb(4), splitterLossDb(16)],
  transmitterDbm,
  sensitivityDbm: receiverDbm.sensitivity,
  overloadDbm: receiverDbm.overload,
  marginDb,
});
const count = calculateFiberCount({ dwellings: 24, premises: 1, undefinedPremisesM2: 0, undefinedFloors: 1, commonAreas: true });

export const fiberFaqs: Faq[] = [
  {
    question: "¿Cuánta atenuación admite la fibra de una ICT?",
    answer: `Entre el recinto de telecomunicaciones y la roseta de cada vivienda, nunca más de ${formatCompact(maxDb)} dB, y el reglamento recomienda no pasar de ${formatCompact(recommendedDb)} dB. Se mide a 1310, 1490 y 1550 nm (RD 346/2011, Anexo II, apartado 6.6.2).`,
  },
  {
    question: "¿Cuánto pierde un conector SC/APC?",
    answer: `En la ICT, una conexión SC/APC debe perder ${formatCompact(SC_APC_CONNECTION_DB.mean)} dB de media y ${formatCompact(SC_APC_CONNECTION_DB.max)} dB como máximo. Si mides más, casi siempre está sucia: límpiala con su limpiador antes de rehacerla.`,
  },
  {
    question: "¿Cuánto pierde un divisor óptico?",
    answer: `Como mínimo, 10 · log N: al repartir la luz entre 2, cada salida se queda con la mitad, 3 dB menos. Los de verdad pierden algo más. Con la estimación de esta calculadora, uno de 1:8 pierde ${formatNumber(splitterLossDb(8), 1)} dB y uno de 1:64, ${formatNumber(splitterLossDb(64), 1)} dB. Pon el dato de la ficha si lo tienes.`,
  },
  {
    question: "¿Qué potencia tengo que medir en la roseta?",
    answer:
      "La que da el modo «Con divisores» con los datos de tu red: la que emite el equipo menos todas las pérdidas. Tiene que quedar entre la sensibilidad del receptor y la potencia máxima que admite, con algo de margen. Muchas operadoras fijan además su propio mínimo: si trabajas para una, usa el suyo.",
  },
  {
    question: "¿Cuántas fibras lleva el cable de un edificio?",
    answer: `Dos por vivienda, dos por local y cuatro para las zonas comunes, más un 20 % de reserva. En un edificio de oficinas o locales son cuatro por local. Con ${FIBER_DEMAND.directDropsMaxPau.flats} usuarios o menos se puede ir sin cable multifibra, con un cable de dos fibras del recinto a cada vivienda.`,
  },
];

export function FiberContent() {
  return (
    <>
      <h2>Qué calcula</h2>
      <p>Tres cosas, según lo que necesites en la obra:</p>
      <ul>
        <li>
          <strong>Red del edificio:</strong> lo que pierde la fibra del recinto a la roseta, comparado con el máximo del reglamento
          de ICT.
        </li>
        <li>
          <strong>Con divisores:</strong> la potencia que llega al equipo del cliente en una red con divisores ópticos, y el margen
          que queda.
        </li>
        <li>
          <strong>Cuántas fibras:</strong> las del cable que reparte por el edificio, con la reserva obligatoria.
        </li>
      </ul>

      <h2>Fórmulas</h2>
      <pre tabIndex={0}>{`Atenuación (dB) = km · α + conexiones · Lc + empalmes · Le + divisores

Potencia recibida (dBm) = potencia emitida (dBm) − atenuación (dB)

Fibras = acometidas · 2 · 1,2`}</pre>
      <p>
        En decibelios las pérdidas se suman y se restan. Por eso la potencia, en dBm, se calcula con una simple resta.
      </p>

      <h2>Ejemplos resueltos</h2>
      <p>
        <strong>Red del edificio.</strong> Una vivienda a 60 m del recinto, con dos conexiones y dos empalmes:{" "}
        {db(building.loss.fiberDb)} de fibra, {db(building.loss.connectionsDb)} de conexiones y {db(building.loss.splicesDb)} de empalmes. En
        total <strong>{db(building.loss.totalDb)}</strong>, por debajo de los {formatCompact(recommendedDb)} dB recomendados. A estas distancias la
        fibra casi no pierde: lo que cuenta son los conectores.
      </p>
      <p>
        <strong>Con divisores.</strong> A 2,5 km, con un divisor 1:4 y otro 1:16, un equipo que emite {formatCompact(transmitterDbm)} dBm deja{" "}
        <strong>{formatNumber(link.receivedDbm, 1)} dBm</strong> en la vivienda. Con un receptor de {formatCompact(receiverDbm.sensitivity)} dBm de
        sensibilidad sobran {formatNumber(link.slackDb, 1)} dB.
      </p>
      <p>
        <strong>Cuántas fibras.</strong> Para 24 viviendas, un local y zonas comunes hacen falta {count.drops} acometidas, que son{" "}
        {count.demand} fibras, y con la reserva <strong>{count.fibers} fibras</strong>.
      </p>

      <h2>De dónde salen los datos</h2>
      <p>
        El máximo de atenuación, los conectores y el número de fibras son del Anexo II del <strong>RD 346/2011</strong>. La atenuación del
        cable, la de los empalmes y la de los divisores, y los datos de los equipos, son valores habituales de catálogo puestos como punto
        de partida: cámbialos por los de tus fichas.
      </p>

      <h2>Errores frecuentes</h2>
      <ul>
        <li>
          Doblar demasiado la fibra. El radio mínimo es de {FIBER_MIN_BEND_MM.segregationBox} mm en la caja de segregación y de{" "}
          {FIBER_MIN_BEND_MM.outlet} mm en la roseta. A 1550 nm una curva cerrada se nota mucho más que a 1310 nm.
        </li>
        <li>Conectar sin limpiar. Es la causa más común de una mala medida.</li>
        <li>Mezclar conectores APC (verdes) con PC (azules): pierden mucho y se pueden dañar.</li>
        <li>Mirar la punta de una fibra conectada: la luz no se ve, pero daña la vista.</li>
      </ul>
    </>
  );
}
