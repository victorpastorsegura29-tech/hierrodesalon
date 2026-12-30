// Texto explicativo de la medición sobre plano.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).

import Link from "next/link";
import type { Faq } from "@/content/preguntas";
import { formatNumber } from "@/lib/formato";
import { EMERGENCY_LINE, OCCUPANCY_M2_PER_PERSON, PUBLIC_CONCURRENCE_OCCUPANCY, PUBLIC_CONCURRENCE_PARKING_VEHICLES } from "@/lib/normativa/edificios";
import { DEFAULT_PREMISES_CRITERIA } from "@/lib/planos/edificio";
import { DEFAULT_PLAN_OPTIONS } from "@/lib/planos/parametros";

export const planMeasureFaqs: Faq[] = [
  {
    question: "Mi plano está en DWG o en PDF. ¿Puedo usarlo?",
    answer:
      "Sí, los dos. El DWG necesita un paso previo: ábrelo en tu programa de CAD y usa «Guardar como» DXF, o pásalo con ODA File Converter, que es gratuito. El PDF se sube tal cual si sale del programa de CAD («Exportar a PDF» o «Imprimir» a PDF): se leen sus líneas y textos, la escala se busca en el rótulo del plano o se deduce por las puertas, y los símbolos que se repiten se reconocen por la leyenda o los asignas tú. Sale mejor si el PDF trae las capas.",
  },
  {
    question: "¿Y si solo tengo una foto, un escaneo o ningún plano?",
    answer:
      "Una foto o un plano escaneado son una imagen, sin líneas que medir. En «Dibuja tu plano» la calcas: se endereza, la pones a escala y trazas las estancias encima. Y si no hay plano, dibujas la vivienda con las medidas que tomes en la obra. Dibujar es gratis y sin cuenta.",
  },
  {
    question: "¿Puedo medir un edificio entero?",
    answer:
      "Sí. Sube un DXF con todas las plantas dibujadas una al lado de otra, cada una con su título debajo («PLANTA BAJA», «PLANTA 1ª», «ÁTICO»...), o un DXF por planta. Las plantas se separan solas, se ordenan por su título y se montan una encima de otra. Puedes ver el edificio entero, una planta sola o las que quieras a la vez, por ejemplo dos de tres: el resumen, la lista de material y el archivo para Excel se refieren a las plantas elegidas, y el total del edificio sigue a la vista.",
  },
  {
    question: "¿Sirve para locales y oficinas?",
    answer: `Sí. Cada vivienda, local u oficina sale con su tipo, que se deduce del rótulo del plano y se puede cambiar. En locales y oficinas no se aplica la tabla de circuitos de la ITC-BT-25: los puntos se reparten en circuitos de alumbrado, tomas, alumbrado de emergencia y receptores, con un número de puntos por circuito que es criterio de la herramienta y se puede cambiar. Se calcula la ocupación (1 persona por cada ${formatNumber(OCCUPANCY_M2_PER_PERSON, 1)} m² útiles) y, en un comercio con más de ${PUBLIC_CONCURRENCE_OCCUPANCY.commercialAndOffices} personas, se marca como de pública concurrencia y se aplica la ITC-BT-28. Un bar, un restaurante, un hotel y los demás usos que la instrucción incluye sea cual sea su ocupación se marcan por su rótulo. En una oficina con público, o en un garaje cerrado y cubierto para más de ${PUBLIC_CONCURRENCE_PARKING_VEHICLES} vehículos, lo marcas tú.`,
  },
  {
    question: "¿Qué incluye el modelo de telecomunicaciones?",
    answer:
      "Sale con los edificios y va aparte del eléctrico: un símbolo de teleco nunca cuenta como punto eléctrico. Dentro de cada vivienda, local u oficina sale del PAU un cable por toma y por servicio (pares trenzados, coaxial y fibra óptica) y se comprueba que haya los registros de toma mínimos del reglamento de ICT. Del edificio se monta la red entera, de las antenas al RITI: se cuentan los derivadores, los PAU, los distribuidores, las cargas y los registros, se calcula el nivel de la TDT en cada toma y salen el esquema de principio, la lista de material y el montaje paso a paso. Tiene su propio modelo 3D, su planta y su archivo para Excel.",
  },
  {
    question: "¿Se sube mi plano a algún servidor?",
    answer:
      "No. El archivo se lee y se calcula dentro de tu navegador, en tu ordenador o en tu móvil. No se envía ni se guarda en ningún sitio, y al cerrar la página desaparece.",
  },
  {
    question: "¿Cómo sabe qué es un enchufe y qué es una luz?",
    answer:
      "Por el nombre del bloque y de la capa. Reconoce los nombres habituales en castellano y en inglés (enchufe, toma, base, interruptor, conmutador, punto de luz, luminaria, cuadro, horno, lavadora…) y también un circuito escrito a mano en el nombre, como «TOMA_C5». Los bloques que no reconoce aparecen en una lista para que digas tú qué son. Si usas nuestros bloques DXF gratis (en /planos/bloques), se reconocen siempre por su nombre.",
  },
  {
    question: "¿Y si no reconoce bien los muros o las estancias?",
    answer:
      "En los ajustes puedes ver cómo se ha entendido cada capa y cambiarlo. Los muros tienen que formar recintos cerrados; las puertas y ventanas pueden estar dibujadas o ser solo el hueco. Ayuda mucho que cada estancia tenga su nombre escrito dentro: así se distingue una puerta sin dibujar de un pilar pegado a la pared. Un patio o un porche abierto a la calle, sin nombre y sin ningún punto de luz, se toma como exterior.",
  },
  {
    question: "¿Me puedo fiar de los metros que salen?",
    answer:
      "Son una estimación para presupuestar y pedir material, no una medición de obra. El recorrido se traza por dentro de la planta, en ángulo recto y por el camino más corto, atravesando tabiques, que no siempre es por donde irá el tubo en la obra. Por eso se añade un margen, que puedes cambiar.",
  },
];

export function PlanMeasureContent() {
  const heights = DEFAULT_PLAN_OPTIONS.heightsM;
  return (
    <>
      <h2>Qué hace</h2>
      <p>
        Lee el plano de una vivienda, de un local o de un edificio entero dibujado en CAD y saca de él, sin medir a mano, los metros de tubo y de conductor de cada circuito. Encuentra los
        muros y las estancias, localiza los cuadros y los mecanismos, reparte los puntos en circuitos y traza el recorrido desde el cuadro hasta cada punto.
      </p>
      <p>
        En un edificio, además, separa las plantas, reconoce cada vivienda, local u oficina y las zonas comunes, y calcula las derivaciones individuales y la línea general de
        alimentación. La electricidad y las telecomunicaciones son dos modelos separados, cada uno con su resumen, su modelo 3D, su planta, su lista de material y su archivo para Excel.
      </p>

      <h2>Cómo preparar el plano</h2>
      <ul>
        <li>
          <strong>Una planta o todas.</strong> Puedes subir una planta sola, un DXF con todas las plantas una al lado de otra o varios DXF, uno por planta. Pon a cada planta su título
          («PLANTA BAJA», «PLANTA 1ª», «ÁTICO»...): de ahí salen su nombre y su orden. Una planta tipo se puede repetir las veces que haga falta.
        </li>
        <li>
          <strong>Capas con nombre.</strong> Los muros en una capa que se llame «muros», «tabiquería» o parecido, y la instalación en otra que se llame «electricidad», «alumbrado» o
          «fuerza». Si todo está en una sola capa también funciona, pero con menos seguridad.
        </li>
        <li>
          <strong>Los mecanismos, como bloques.</strong> Cada enchufe, interruptor o punto de luz debe ser un bloque con un nombre que diga lo que es. Cada vivienda, local u oficina
          necesita su cuadro: de él salen todos sus recorridos. En un edificio dibuja también la centralización de contadores y la caja general de protección y, para la parte de
          telecomunicaciones, el PAU de cada unidad y sus tomas (datos, televisión, banda ancha, fibra). Los registros secundarios, el mástil de las antenas y la arqueta de entrada se usan
          si están dibujados; si no, se suponen y se dice.
        </li>
        <li>
          <strong>El nombre de cada estancia, escrito dentro.</strong> Sirve para saber cuáles son baño y cocina (sus bases van a otro circuito) y para separar bien las estancias. En un
          edificio, escribe también el nombre de cada unidad («VIVIENDA 1ºA», «LOCAL 1», «OFICINA») y de las zonas comunes («PORTAL», «RELLANO», «ESCALERA», «CONTADORES» y, para las
          telecomunicaciones, «RITI» y «RITS», o «RITU»).
        </li>
        <li>
          <strong>La escala real.</strong> El plano debe estar dibujado a tamaño real, en milímetros, centímetros o metros. La unidad se toma del archivo o se deduce del tamaño, y se puede
          corregir.
        </li>
      </ul>

      <h2>Cómo se mide</h2>
      <p>
        Los tubos se llevan por el techo (o por el suelo, si lo eliges) en tramos rectos y en ángulo. Pueden atravesar tabiques, pero nunca salen de la planta. Cada circuito sale del
        cuadro y va ramificándose hasta sus puntos, compartiendo tubo mientras puede. A esa medida en planta se le suman las subidas y bajadas por la pared: del cuadro al techo y del
        techo a cada mecanismo.
      </p>
      <p>
        Las alturas de partida son {formatNumber(heights.panel, 2)} m para el cuadro, {formatNumber(heights.switch, 2)} m para los interruptores y {formatNumber(heights.socket, 2)} m para las
        bases de enchufe, con el techo a {formatNumber(DEFAULT_PLAN_OPTIONS.ceilingHeightM, 2)} m. Son criterios de la herramienta que puedes cambiar. Al total se le añade un margen del{" "}
        {formatNumber(DEFAULT_PLAN_OPTIONS.marginPercent, 0)} % para puntas, conexiones y recortes, y el conductor se cuenta tres veces: fase, neutro y protección.
      </p>
      <p>
        En un edificio, cada punto se cablea solo desde el cuadro de su vivienda, local u oficina, sin cruzar a la del vecino. Una vivienda en dos plantas se alimenta desde su cuadro
        subiendo por un montante. Las derivaciones individuales van desde la centralización de contadores hasta cada cuadro, por la canaladura si está dibujada, con la sección que piden la
        caída de tensión de la ITC-BT-15 y la intensidad admisible de la ITC-BT-19, y nunca menos de 6 mm².
      </p>

      <h2>Circuitos y secciones</h2>
      <p>
        Cada punto va al circuito que le corresponde en la tabla 1 de la ITC-BT-25: alumbrado, tomas de uso general, cocina y horno, lavadora y termo, baños y cocina, y los adicionales.
        Cuando un circuito supera el número máximo de puntos de la tabla, se desdobla en dos. La sección de partida y el tubo son los mínimos de esa tabla; si con ellos la caída de tensión
        hasta el punto más alejado pasa del límite de la instalación interior, se sube la sección y se avisa.
      </p>
      <p>
        En locales y oficinas no se aplica esa tabla: los puntos se reparten en circuitos de alumbrado (de partida, {DEFAULT_PREMISES_CRITERIA.maxLighting} puntos como máximo), de tomas (
        {DEFAULT_PREMISES_CRITERIA.maxSockets} como máximo), de alumbrado de emergencia y de receptores. Esos números son criterio de la herramienta y se pueden cambiar. En un local de
        pública concurrencia (ITC-BT-28) el alumbrado se reparte en líneas de forma que el corte de una no apague más de la tercera parte de las lámparas, y las líneas de alumbrado de
        emergencia llevan {EMERGENCY_LINE.maxPoints} puntos como máximo y van protegidas a {EMERGENCY_LINE.maxBreakerA} A, como pide la instrucción cuando hay fuente central (la herramienta lo
        aplica también con aparatos autónomos).
      </p>

      <h2>Telecomunicaciones</h2>
      <p>
        Es un modelo aparte, que sale con los edificios. Dentro de cada vivienda, local u oficina, del PAU sale un cable por toma y por servicio, en estrella: pares trenzados para datos y
        teléfono, coaxial para televisión y banda ancha, y fibra óptica. Se comprueba que haya los registros de toma mínimos del reglamento de ICT (RD 346/2011 con los cambios de la Orden
        ECE/983/2019).
      </p>
      <p>
        Del edificio se monta además la red entera, de las antenas al RITI. La radio y la televisión bajan desde las antenas: la cabecera, dos bajantes con un derivador cada una en el
        registro secundario de cada planta, dos cables hasta el PAU de cada usuario y, en las viviendas, un distribuidor con una salida por estancia, sin contar baños ni trasteros. Los
        servicios de los operadores suben desde la arqueta de entrada: canalización externa y de enlace, registros principales y acometidas de pares, de coaxial y de fibra hasta cada
        PAU. La página lo enseña en este orden, con un índice arriba para saltar a cada parte:
      </p>
      <ul>
        <li>
          <strong>La red y su esquema.</strong> El recuento de antenas, derivadores, PAU, distribuidores, tomas, cargas, registros secundarios y tubos de la canalización principal, y el
          esquema de principio del edificio, que se puede descargar.
        </li>
        <li>
          <strong>Los niveles de señal.</strong> El nivel de la TDT en las tomas de cada usuario frente al que pide el reglamento, con el derivador de cada planta elegido para que las
          tomas queden parejas. Las pérdidas de derivadores, distribuidores, cable y tomas no las fija el reglamento: son valores orientativos de catálogo. Puedes poner las de tu cable y
          tus tomas y elegir el derivador de cada planta.
        </li>
        <li>
          <strong>La parte común.</strong> Los recintos, las canalizaciones, las redes de los operadores y las medidas mínimas de arqueta, tubos, registros y recintos para ese edificio.
        </li>
        <li>
          <strong>Las redes interiores.</strong> Lo de dentro de cada vivienda, local u oficina: sus tomas frente al mínimo y sus metros de cable y de tubo.
        </li>
        <li>
          <strong>La lista de material y el montaje paso a paso</strong>, con las cantidades de ese edificio y el apartado del reglamento de cada paso.
        </li>
      </ul>
      <p>
        La obra entera, papeles incluidos, está contada en la guía <Link href="/guias/como-se-hace-una-ict-paso-a-paso">Cómo se hace una ICT paso a paso</Link>.
      </p>

      <h2>El modelo en 3D</h2>
      <p>
        Las estancias, los muros, los huecos, los mecanismos, los tubos y los cables salen del plano y de la medición, a su medida. Lo giras, lo recorres por dentro, mides entre dos puntos
        y guardas una imagen para el cliente. Al elegir un circuito ves por dónde va, desde el cuadro hasta cada punto.
      </p>
      <p>
        Una planta no dice la altura de las puertas ni la de las ventanas: ahí se dibujan las habituales. Los muebles y los aparatos son de ejemplo, para situarse; se quitan con un botón y
        no cambian ninguna medida.
      </p>

      <h2>Lo que no hace</h2>
      <ul>
        <li>
          Las derivaciones individuales y la línea general se calculan por caída de tensión y por intensidad, con los conductores en tubo o conducto de obra y un solo circuito en cada uno. Si van de otra
          forma o varias juntas, repásalas en la calculadora de sección de cable.
        </li>
        <li>No calcula la recarga de vehículo eléctrico.</li>
        <li>
          En una vivienda suelta no calcula la derivación individual: para eso hace falta el edificio, con la centralización de contadores dibujada.
        </li>
        <li>En el plano de una sola vivienda en una planta no se miden las telecomunicaciones: salen con un edificio, un local o una oficina.</li>
        <li>
          Los niveles de señal son un cálculo de la TDT con pérdidas de catálogo: no sustituyen a la medida en la toma ni al proyecto técnico de la ICT, que es el que manda.
        </li>
        <li>No sustituye al proyecto ni a la memoria técnica: es una ayuda para medir y presupuestar.</li>
      </ul>
    </>
  );
}
