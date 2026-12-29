// Guía: cómo se hace una ICT de principio a fin: quién firma cada papel, en qué
// orden se monta y qué se mide al acabar.
// BORRADOR pendiente de revisión por el titular. Leído en el BOE el 26/12/2026:
// RD 346/2011 (arts. 3 y 8 a 10 y anexos I a III), Orden ITC/1644/2011 (arts. 2,
// 3 y 6 a 9, disposiciones adicionales primera y segunda y anexo I), Real
// Decreto-ley 1/1998 (art. 3), RD 244/2010 (art. 2) y Orden ITC/1142/2010
// (arts. 4 y 5). Las cifras salen de /lib/normativa.
// La frase del art. 9.1 del reglamento que obligaba a verificar el proyecto está
// anulada por el Tribunal Supremo (sentencia de 9/10/2012, BOE-A-2012-13532); la
// Orden, que es anterior, sigue nombrando el «ejemplar verificado».
// No se dan tasas ni el nombre del ministerio, que cambia.

import Link from "next/link";
import { sizeText } from "@/lib/calc/canalizaciones-ict";
import type { Faq } from "@/content/preguntas";
import { formatCompact, formatNumber } from "@/lib/formato";
import { RTV_IMPEDANCE_OHM, RTV_OUTLET_LEVEL_DBUV, SECONDARY_CANALIZATION, USER_CANALIZATION } from "@/lib/normativa/ict";
import { ENTRY_CHAMBER, EXTERNAL_CONDUIT, MAIN_CONDUIT } from "@/lib/normativa/ict-canalizaciones";
import {
  GUIDE_WIRE,
  INSTALLER_COMPANY,
  MODIFIED_PROJECT,
  OPERATOR_CONSULTATION_DAYS,
  REPLANTEO_FILING_DAYS,
  TELECOM_EARTH,
  TELECOM_ROOM_LIGHTING_LUX,
  TELECOM_ROOM_PANEL,
  TELECOM_ROOM_SOCKETS,
  WORKS_DIRECTION_ABOVE_DWELLINGS,
} from "@/lib/normativa/ict-ejecucion";
import { BUILDING_FIBER_ATTENUATION } from "@/lib/normativa/ict-fibra";
import { RTV_CAPTURE, RTV_DTT_OUTLET_QUALITY, RTV_HEADEND, RTV_NETWORK, RTV_OTHER_OUTLET_LEVELS_DBUV } from "@/lib/normativa/ict-rtv";

const [smallChamber, mediumChamber, largeChamber] = ENTRY_CHAMBER;
const panel = TELECOM_ROOM_PANEL;
const levels = RTV_OUTLET_LEVEL_DBUV;
const quality = RTV_DTT_OUTLET_QUALITY;
const radio = RTV_OTHER_OUTLET_LEVELS_DBUV;
const insurance = `${formatNumber(INSTALLER_COMPANY.insuranceEur, 0)} €`;
const registerTypes = INSTALLER_COMPANY.registerTypes.join(" y el ");

export const faqs: Faq[] = [
  {
    question: "¿Quién firma el proyecto de una ICT?",
    answer:
      "Un titulado universitario con competencias en la materia por su plan de estudios: ingeniero, ingeniero técnico, máster o grado (Real Decreto-ley 1/1998, art. 3.1). La empresa instaladora no firma el proyecto: firma el boletín de instalación y el protocolo de pruebas.",
  },
  {
    question: "¿Cuándo es obligatorio el director de obra?",
    answer: `En edificios de más de ${WORKS_DIRECTION_ABOVE_DWELLINGS} viviendas, en edificios de uso residencial con elementos activos en la red de distribución, cuando el proyecto incluye Hogar Digital y en edificios de uso no residencial (Orden ITC/1644/2011, art. 6.5).`,
  },
  {
    question: "¿Qué entrega la empresa instaladora al acabar?",
    answer:
      "El boletín de instalación y el protocolo de pruebas, rellenos y firmados. Si la obra tiene director, el protocolo lo supervisa y lo entrega él con su certificado de fin de obra. Si no lo tiene, la empresa entrega también el manual de usuario (Orden ITC/1644/2011, arts. 6.4 y 7).",
  },
  {
    question: "¿Hay que pasar el proyecto por una entidad de verificación?",
    answer:
      "El reglamento ya no lo exige: el Tribunal Supremo anuló en 2012 la frase que decía que el proyecto «debe ser verificado». Sigue en pie que el proyecto verificado por una entidad acreditada se presume conforme (RD 346/2011, art. 9.3).",
  },
  {
    question: "¿Qué empresa puede montar una ICT?",
    answer: `Una empresa instaladora de telecomunicación: la que ha presentado su declaración responsable en el Registro de empresas instaladoras de telecomunicación y tiene un seguro de ${insurance} por siniestro como mínimo (RD 244/2010, art. 2).`,
  },
];

/** Apartados de la guía, en orden. Es la más larga de todas y se viene a buscar una parte: por eso empieza con su índice. */
const SECTIONS = [
  { id: "que-es", title: "Qué es una ICT y cuándo hace falta" },
  { id: "quien", title: "Quién hace cada cosa" },
  { id: "papeles", title: "Los papeles, en orden" },
  { id: "director", title: "Cuándo hace falta director de obra" },
  { id: "montaje", title: "El montaje, en el orden de la obra" },
  { id: "medidas", title: "Qué se mide al acabar" },
  { id: "reforma", title: "Si el edificio ya tiene ICT" },
  { id: "errores", title: "Errores frecuentes" },
  { id: "plano", title: "Con el plano del edificio" },
] as const;

/** Título de un apartado, con el identificador al que salta el índice. */
function SectionTitle({ id }: { id: (typeof SECTIONS)[number]["id"] }) {
  const section = SECTIONS.find((item) => item.id === id);
  return (
    <h2 id={id} className="scroll-mt-4">
      {section?.title}
    </h2>
  );
}

export function Content() {
  return (
    <>
      <nav aria-label="En esta guía" className="mb-10 rounded-control border border-border bg-card px-4 py-3.5 sm:px-5">
        <p className="mb-1.5! text-[0.9375rem] font-semibold text-foreground!">En esta guía</p>
        <ol className="mb-0! text-[0.9375rem] leading-snug sm:columns-2 sm:gap-x-10">
          {SECTIONS.map((section) => (
            <li key={section.id} className="break-inside-avoid">
              {/* El enlace ocupa toda su fila: en el móvil se acierta con el dedo. */}
              <a href={`#${section.id}`} className="block py-1.5">
                {section.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <SectionTitle id="que-es" />
      <p>
        La <strong>infraestructura común de telecomunicaciones (ICT)</strong> es todo lo que lleva la televisión, la radio, el
        teléfono y la banda ancha hasta cada toma de un edificio. Por arriba, de las antenas a la cabecera y de ahí a cada
        vivienda. Por abajo, de la arqueta de la calle al recinto inferior y de ahí a cada vivienda. La regula el reglamento
        aprobado por el RD 346/2011, que se aplica (art. 3):
      </p>
      <ul>
        <li>
          A los edificios y conjuntos inmobiliarios en régimen de propiedad horizontal, sean o no de viviendas y sean o no de
          nueva construcción.
        </li>
        <li>A los edificios alquilados, enteros o en parte, por más de un año, salvo los que tienen una sola vivienda.</li>
      </ul>
      <p>
        En obra nueva y en rehabilitación integral no se concede la licencia si al proyecto del edificio no se une el de la
        ICT (Real Decreto-ley 1/1998, art. 3.1), y las obras no pueden empezar sin haberlo presentado (Orden ITC/1644/2011,
        disposición adicional primera).
      </p>

      <SectionTitle id="quien" />
      <ul>
        <li>
          <strong>Promotor o propiedad.</strong> Encarga el proyecto y el replanteo, entrega al instalador una copia del
          proyecto y del acta, presenta los papeles y los guarda en el Libro del Edificio.
        </li>
        <li>
          <strong>Proyectista.</strong> Firma el proyecto técnico y hace la consulta a los operadores. Es un titulado
          universitario con competencias en la materia por su plan de estudios: ingeniero, ingeniero técnico, máster o grado
          (Real Decreto-ley 1/1998, art. 3.1). La empresa instaladora no firma el proyecto.
        </li>
        <li>
          <strong>Director de obra.</strong> Cuando lo hay, hace el replanteo, dirige la ejecución, firma el certificado de
          fin de obra y supervisa el protocolo de pruebas.
        </li>
        <li>
          <strong>Empresa instaladora.</strong> Monta la instalación siguiendo el proyecto, la mide y firma el boletín de
          instalación y el protocolo de pruebas. Tiene que haber presentado su declaración responsable en el Registro de
          empresas instaladoras de telecomunicación y tener un seguro de {insurance} por siniestro como mínimo (RD 244/2010,
          art. 2).
        </li>
      </ul>
      <p>
        El Registro se ordena por tipos de instalación. Los de las infraestructuras de un edificio son el {registerTypes};
        el F es el de las que se hacen con fibra óptica, coaxial y pares trenzados de categoría 6 o superior (Orden
        ITC/1142/2010, art. 4.3).
      </p>
      <p>
        <strong>Verificar el proyecto</strong> en una entidad independiente ya no es obligatorio: el Tribunal Supremo anuló
        en 2012 la frase del reglamento que lo exigía. Sigue en pie que el proyecto verificado por una entidad acreditada se
        presume conforme (RD 346/2011, art. 9.3).
      </p>

      <SectionTitle id="papeles" />
      <ol>
        <li>
          <strong>Proyecto técnico.</strong> Lleva memoria, planos con los esquemas de principio, pliego de condiciones y
          presupuesto (RD 346/2011, art. 9.1). La propiedad presenta un ejemplar por vía electrónica y guarda otro.
        </li>
        <li>
          <strong>Consulta a los operadores.</strong> Justo antes de empezar la obra, el proyectista pregunta a los
          operadores con red en la zona qué redes no piensan usar y dónde conviene la arqueta de entrada. Tienen{" "}
          {OPERATOR_CONSULTATION_DAYS} días para contestar (art. 8.5).
        </li>
        <li>
          <strong>Acta de replanteo.</strong> Al empezar la obra de la ICT, el director de obra o, si no lo hay, otro
          titulado con sus mismos requisitos hace el replanteo y lo deja escrito en un acta que firma con el promotor. El
          acta dice si el proyecto vale tal cual o cómo se actualiza, recoge el resultado de la consulta y se presenta en{" "}
          {REPLANTEO_FILING_DAYS} días naturales desde su firma (Orden ITC/1644/2011, art. 6.1).
        </li>
        <li>
          <strong>Copia para el instalador.</strong> La propiedad entrega a la empresa instaladora una copia del proyecto y
          del acta de replanteo, y la instalación se ejecuta con sujeción a ellos (art. 6.3). Si no te las han dado, pídelas
          antes de empezar.
        </li>
        <li>
          <strong>Cambios durante la obra.</strong> Hace falta un proyecto modificado si se añaden servicios, si el número
          de PAU sube o baja más de un {MODIFIED_PROJECT.pauChangePercent} %, si los canales nuevos de televisión ocupan más
          del {MODIFIED_PROJECT.bandwidthPercent} % del ancho de banda de algún cable de la red de distribución o si cambia
          el número de recintos. También si se modifica el proyecto del edificio, salvo que solo cambie la distribución
          interior de las viviendas o locales sin variar su número. Lo demás va como anexo (art. 6.2).
        </li>
        <li>
          <strong>Boletín de instalación y protocolo de pruebas.</strong> Al terminar, la empresa instaladora rellena y
          firma los dos y se los entrega a la propiedad. Sin director de obra, el protocolo va unido al boletín (art. 6.4).
        </li>
        <li>
          <strong>Certificado de fin de obra.</strong> Solo si hay director de obra: lo firma él, y supervisa y entrega el
          protocolo de pruebas que ha hecho la empresa instaladora.
        </li>
        <li>
          <strong>Presentación.</strong> La propiedad presenta por vía electrónica el boletín, el protocolo y, si lo hay, el
          certificado, con los anexos. Le devuelven una copia sellada, que en obra nueva hace falta para la licencia de
          primera ocupación (art. 6, apdos. 7 y 8).
        </li>
        <li>
          <strong>Manual de usuario.</strong> Lo entrega a la propiedad el director de obra o, si no lo hay, la empresa
          instaladora. El promotor da un ejemplar a cada propietario con su vivienda (art. 7). Todos los papeles pasan al
          Libro del Edificio.
        </li>
      </ol>
      <p>
        Los papeles se presentan en la sede electrónica del ministerio que lleva las telecomunicaciones, o en la de la
        comunidad autónoma si tiene transferida esa competencia (Orden ITC/1644/2011, disposición adicional segunda).
      </p>

      <SectionTitle id="director" />
      <p>La dirección de obra es obligatoria, al menos, en estos casos (Orden ITC/1644/2011, art. 6.5):</p>
      <ul>
        <li>Edificios o conjuntos de más de {WORKS_DIRECTION_ABOVE_DWELLINGS} viviendas.</li>
        <li>Edificios de uso residencial con elementos activos en la red de distribución.</li>
        <li>Proyectos que incluyen instalaciones de Hogar Digital.</li>
        <li>Edificios o conjuntos de uso no residencial.</li>
      </ul>

      <SectionTitle id="montaje" />
      <p>
        Primero se deja hecho el camino: tubos, registros y recintos. Después se tienden los cables. Al final, antenas,
        cabecera y medidas.
      </p>
      <ol>
        <li>
          <strong>Arqueta de entrada y canalización externa.</strong> La arqueta va en la calle y mide por dentro{" "}
          {sizeText(smallChamber.size)} como mínimo hasta {smallChamber.upToPau} PAU, {sizeText(mediumChamber.size)} hasta{" "}
          {mediumChamber.upToPau} y {sizeText(largeChamber.size)} con más. De ella al edificio van tubos de{" "}
          {EXTERNAL_CONDUIT.diameterMm} mm.
        </li>
        <li>
          <strong>Recintos.</strong> El inferior (RITI), donde llegan los operadores, y el superior (RITS), donde va la
          cabecera de televisión; en los edificios pequeños puede ser uno solo (RITU). Cada uno lleva su cuadro: interruptor
          general de {panel.mainBreakerA} A, diferencial de {panel.rcd.ratedA} A y {panel.rcd.sensitivityMa} mA, un
          magnetotérmico de {panel.lightingBreakerA} A para el alumbrado y otro de {panel.socketsBreakerA} A para los
          enchufes; en el de la cabecera, otro de {panel.headendBreakerA} A para ella. Además, {TELECOM_ROOM_SOCKETS.count}{" "}
          bases de enchufe de {TELECOM_ROOM_SOCKETS.ratedA} A, alumbrado de {TELECOM_ROOM_LIGHTING_LUX} lux y de emergencia,
          y un anillo de tierra de {TELECOM_EARTH.ringSectionMm2} mm².
        </li>
        <li>
          <strong>Canalización principal y registros secundarios.</strong> Tubos de {MAIN_CONDUIT.diameterMm} mm que unen
          los recintos y pasan por un registro secundario en cada planta.
        </li>
        <li>
          <strong>Canalización secundaria y de interior.</strong> Del registro de la planta a cada vivienda,{" "}
          {SECONDARY_CANALIZATION.dwellingConduits} tubos de {SECONDARY_CANALIZATION.dwellingConduitMm} mm hasta su{" "}
          <Link href="/guias/cuadro-de-telecomunicaciones-vivienda">cuadro de telecomunicaciones</Link>. Dentro, un tubo de{" "}
          {USER_CANALIZATION.minConduitMm} mm como mínimo a cada toma, en estrella. Todos los tubos, también los de reserva,
          se dejan con hilo guía: alambre de acero galvanizado de {GUIDE_WIRE.steelMm} mm o cuerda plástica de{" "}
          {GUIDE_WIRE.ropeMm} mm, que sobresalga {GUIDE_WIRE.overhangMm} mm por cada extremo. El de
          acero vale solo para los tubos vacíos: en los que ya llevan cables, el hilo guía no puede ser metálico.
        </li>
        <li>
          <strong>Captación.</strong> El mástil va en lo alto, sujeto a un elemento de fábrica resistente y accesible. Vale
          hasta {RTV_CAPTURE.maxMastM} m; por encima, torreta. Se pone a {RTV_CAPTURE.minObstacleDistanceM} m como mínimo
          del obstáculo o mástil más cercano y a {formatCompact(RTV_CAPTURE.powerLineMastLengths)} veces su longitud de las
          líneas eléctricas, y se une a la tierra del edificio con cable de {RTV_CAPTURE.earthSectionMm2} mm². Tiene que
          aguantar un viento de {RTV_CAPTURE.wind.belowKmh} km/h si queda a menos de {RTV_CAPTURE.wind.heightM} m del suelo
          y de {RTV_CAPTURE.wind.aboveKmh} km/h si queda más alto.
        </li>
        <li>
          <strong>Cabecera.</strong> Amplifica, iguala y mezcla. A su salida no puede haber más de{" "}
          {RTV_HEADEND.maxChannelDifferenceDb} dB entre canales de la misma naturaleza, y los amplificadores de banda ancha
          se limitan, en general, a instalaciones de menos de {RTV_HEADEND.broadbandBelowOutlets} tomas.
        </li>
        <li>
          <strong>Red de distribución.</strong> Dos cables coaxiales con la misma señal recorren la vertical. En el registro
          secundario de cada planta, un derivador en cada cable saca la señal para los usuarios de esa planta. Las salidas
          que quedan libres se cierran con una carga de {RTV_IMPEDANCE_OHM} Ω.
        </li>
        <li>
          <strong>Red de dispersión y PAU.</strong> A cada usuario le llegan {RTV_NETWORK.cablesPerPau} cables, uno de cada
          derivador. Su PAU, dentro de la vivienda, deja elegir cuál se usa. En las viviendas lleva además un distribuidor
          con una salida para cada estancia, sin contar baños ni trasteros.
        </li>
        <li>
          <strong>Redes de los operadores.</strong> Pares trenzados, coaxial y fibra óptica, de los registros principales
          del recinto inferior al PAU de cada usuario. Cuáles se tienden lo dice el proyecto, con las respuestas de la
          consulta.
        </li>
        <li>
          <strong>Red interior.</strong> En estrella desde el PAU: un cable a cada toma, sin tomas en serie. En las
          viviendas, una toma de televisión por estancia, sin contar baños ni trasteros, y {RTV_NETWORK.minDwellingOutlets}{" "}
          como mínimo. Las demás tomas, en la guía de{" "}
          <Link href="/guias/tomas-tv-y-datos-por-vivienda-ict">tomas de TV y datos por vivienda</Link>.
        </li>
      </ol>
      <p>
        Cuántos tubos y qué medidas de registros y recintos le tocan a un edificio según su número de PAU lo da la{" "}
        <Link href="/ict/canalizaciones">calculadora de canalizaciones de la ICT</Link>.
      </p>

      <SectionTitle id="medidas" />
      <p>
        El proyecto trae calculado el nivel en la mejor y en la peor toma (Orden ITC/1644/2011, anexo I): son las dos que
        conviene medir primero. La televisión y la radio se miden en la toma, y lo medido se apunta en el protocolo de
        pruebas.
      </p>
      <div className="tabla" tabIndex={0} role="group" aria-label="Tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">Medida</th>
              <th scope="col" className="num">
                Valor
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Nivel de TDT</th>
              <td className="num">
                {levels.min} a {levels.max} dBµV
              </td>
            </tr>
            <tr>
              <th scope="row">Portadora/ruido de TDT</th>
              <td className="num">{quality.minCnDb} dB o más</td>
            </tr>
            <tr>
              <th scope="row">MER de TDT</th>
              <td className="num">{quality.minMerDb} dB o más</td>
            </tr>
            <tr>
              <th scope="row">MER de TDT en DVB-T2</th>
              <td className="num">{quality.minMerDvbT2Db} dB o más</td>
            </tr>
            <tr>
              <th scope="row">Nivel de radio FM</th>
              <td className="num">
                {radio.fmRadio.min} a {radio.fmRadio.max} dBµV
              </td>
            </tr>
            <tr>
              <th scope="row">Nivel de radio DAB</th>
              <td className="num">
                {radio.dabRadio.min} a {radio.dabRadio.max} dBµV
              </td>
            </tr>
            <tr>
              <th scope="row">Atenuación de la fibra</th>
              <td className="num">{formatCompact(BUILDING_FIBER_ATTENUATION.maxDb)} dB o menos</td>
            </tr>
            <tr>
              <th scope="row">Resistencia de tierra</th>
              <td className="num">{TELECOM_EARTH.maxResistanceOhm} Ω o menos</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        Los niveles y la calidad de la televisión y la radio son del Anexo I del RD 346/2011, apdo. 4.5. La fibra se mide
        del registro principal a la roseta de cada PAU, y se recomienda que no pase de{" "}
        {formatCompact(BUILDING_FIBER_ATTENUATION.recommendedDb)} dB (Anexo II, apdo. 6.6.2). La tierra es del Anexo III,
        apdo. 7.1.
      </p>
      <p>
        Cómo se calcula la toma peor y la mejor, en la guía del{" "}
        <Link href="/guias/nivel-de-senal-tdt-en-la-toma">nivel de TDT en la toma</Link>. La empresa instaladora guarda el
        registro de sus instalaciones al menos {INSTALLER_COMPANY.recordsYears} años y verifica sus equipos de medida cada
        año como mucho (Orden ITC/1142/2010, art. 5).
      </p>

      <SectionTitle id="reforma" />
      <p>
        Para modificarla hace falta proyecto cuando el cambio es de los de la lista de arriba (servicios nuevos, más de un{" "}
        {MODIFIED_PROJECT.pauChangePercent} % de PAU, más del {MODIFIED_PROJECT.bandwidthPercent} % del ancho de banda u
        otro número de recintos), o cuando varios cambios menores sumados pasan esos límites. Al acabar, la empresa
        instaladora entrega igual su boletín y su protocolo de pruebas, y la dirección de obra es obligatoria en los mismos
        casos (Orden ITC/1644/2011, art. 8).
      </p>

      <SectionTitle id="errores" />
      <ul>
        <li>Empezar a tender cable sin haber visto el proyecto ni el acta de replanteo.</li>
        <li>Llevar un solo cable de televisión a cada vivienda: tienen que llegar {RTV_NETWORK.cablesPerPau}.</li>
        <li>Dejar salidas de derivadores o distribuidores sin su carga de {RTV_IMPEDANCE_OHM} Ω.</li>
        <li>Dejar tubos sin hilo guía.</li>
        <li>Poner las tomas de la vivienda en serie: la red interior va en estrella.</li>
        <li>Medir solo el nivel: el reglamento pide también calidad de la señal.</li>
        <li>Entregar el boletín sin el protocolo de pruebas cuando no hay director de obra.</li>
      </ul>

      <SectionTitle id="plano" />
      <p>
        La <Link href="/planos">medición sobre plano</Link> saca la red entera del plano de un edificio: cuántos derivadores,
        PAU, distribuidores y cargas lleva, qué derivador conviene en cada planta para que todas las tomas queden entre{" "}
        {levels.min} y {levels.max} dBµV, los metros de cada cable y de cada tubo, el esquema de principio y este paso a
        paso con las cantidades de tu edificio. También se ve en 3D, de las antenas a la arqueta. Sirve para preparar la
        obra y el pedido: en la obra manda el proyecto.
      </p>
    </>
  );
}
