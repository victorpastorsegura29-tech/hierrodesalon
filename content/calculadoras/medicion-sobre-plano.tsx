// Texto explicativo de la medición sobre plano.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).

import type { Faq } from "@/content/preguntas";
import { formatNumber } from "@/lib/formato";
import { DEFAULT_PLAN_OPTIONS } from "@/lib/planos/parametros";

export const planMeasureFaqs: Faq[] = [
  {
    question: "Mi plano está en DWG o en PDF. ¿Puedo usarlo?",
    answer:
      "En DWG sí, con un paso previo: ábrelo en tu programa de CAD y usa «Guardar como» DXF. Cualquier versión de DXF de texto vale. Un PDF o una foto no sirven, porque no guardan las líneas del dibujo con sus medidas.",
  },
  {
    question: "¿Se sube mi plano a algún servidor?",
    answer:
      "No. El archivo se lee y se calcula dentro de tu navegador, en tu ordenador o en tu móvil. No se envía ni se guarda en ningún sitio, y al cerrar la página desaparece.",
  },
  {
    question: "¿Cómo sabe qué es un enchufe y qué es una luz?",
    answer:
      "Por el nombre del bloque y de la capa. Reconoce los nombres habituales en castellano y en inglés (enchufe, toma, base, interruptor, conmutador, punto de luz, luminaria, cuadro, horno, lavadora…) y también un circuito escrito a mano en el nombre, como «TOMA_C5». Los bloques que no reconoce aparecen en una lista para que digas tú qué son.",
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
        Lee la planta de una vivienda dibujada en CAD y saca de ella, sin medir a mano, los metros de tubo y de conductor de cada circuito. Encuentra los muros y las estancias, localiza el
        cuadro y los mecanismos, reparte los puntos en circuitos según la ITC-BT-25 y traza el recorrido desde el cuadro hasta cada punto.
      </p>

      <h2>Cómo preparar el plano</h2>
      <ul>
        <li>
          <strong>Una planta por archivo.</strong> Si el dibujo trae varias plantas o detalles, deja solo la que quieres medir.
        </li>
        <li>
          <strong>Capas con nombre.</strong> Los muros en una capa que se llame «muros», «tabiquería» o parecido, y la instalación en otra que se llame «electricidad», «alumbrado» o
          «fuerza». Si todo está en una sola capa también funciona, pero con menos seguridad.
        </li>
        <li>
          <strong>Los mecanismos, como bloques.</strong> Cada enchufe, interruptor o punto de luz debe ser un bloque con un nombre que diga lo que es. Un cuadro general es imprescindible:
          de él salen todos los recorridos.
        </li>
        <li>
          <strong>El nombre de cada estancia, escrito dentro.</strong> Sirve para saber cuáles son baño y cocina (sus bases van a otro circuito) y para separar bien las estancias.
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

      <h2>Circuitos y secciones</h2>
      <p>
        Cada punto va al circuito que le corresponde en la tabla 1 de la ITC-BT-25: alumbrado, tomas de uso general, cocina y horno, lavadora y termo, baños y cocina, y los adicionales.
        Cuando un circuito supera el número máximo de puntos de la tabla, se desdobla en dos. La sección de partida y el tubo son los mínimos de esa tabla; si con ellos la caída de tensión
        hasta el punto más alejado pasa del límite de la instalación interior, se sube la sección y se avisa.
      </p>

      <h2>Lo que no hace</h2>
      <ul>
        <li>No comprueba la intensidad admisible del cable según cómo está instalado ni el agrupamiento de circuitos.</li>
        <li>No calcula la derivación individual ni la recarga de vehículo eléctrico, y las tomas de telecomunicaciones se cuentan pero no se cablean.</li>
        <li>Está pensada para viviendas. En locales y oficinas los circuitos no siguen la ITC-BT-25.</li>
        <li>No sustituye al proyecto ni a la memoria técnica: es una ayuda para medir y presupuestar.</li>
      </ul>
    </>
  );
}
