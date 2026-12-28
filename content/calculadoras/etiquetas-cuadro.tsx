// Texto explicativo de las etiquetas del cuadro.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).

import type { Faq } from "@/content/preguntas";
import { formatCompact } from "@/lib/formato";
import { DEFAULT_MODULE_WIDTH_MM } from "@/lib/etiquetas/cuadro";
import { DWELLING_RCD, PANEL_MARKING } from "@/lib/normativa/rebt";

const plateRef = PANEL_MARKING.installerPlate.reference;
const circuitRef = PANEL_MARKING.circuitPlates.reference;

export const panelLabelsFaqs: Faq[] = [
  {
    question: "¿Es obligatorio etiquetar el cuadro eléctrico de una vivienda?",
    answer: `La ${plateRef} obliga a fijar en el cuadro una placa con el nombre o la marca del instalador, la fecha de la instalación y la intensidad del interruptor general. Las etiquetas de cada circuito solo son obligatorias en locales de pública concurrencia (${circuitRef}), pero en viviendas son la práctica habitual y ahorran tiempo en cualquier avería.`,
  },
  {
    question: "¿Qué tiene que poner la placa del instalador?",
    answer: `Según la ${plateRef}: el nombre o la marca comercial del instalador, la fecha en que se hizo la instalación y la intensidad asignada del interruptor general automático. Tiene que estar fija y con caracteres indelebles, así que imprímela en papel adhesivo resistente o plastifícala.`,
  },
  {
    question: "¿Por qué mis etiquetas salen más pequeñas que los aparatos?",
    answer: `Porque la impresora ha reducido la hoja. Al imprimir, elige escala al 100 % o "Tamaño real" y quita "Ajustar a la página". Si tus aparatos no miden ${formatCompact(DEFAULT_MODULE_WIDTH_MM)} mm por módulo, cambia el ancho del módulo.`,
  },
  {
    question: "¿Cómo se reparten los circuitos entre los diferenciales?",
    answer: `Con un diferencial como mínimo por cada ${DWELLING_RCD.circuitsPerRcd} circuitos. De partida, los que más lo hacen saltar (lavadora, calefacción, aire acondicionado y secadora) van juntos en el último, igual que en Cuadro y en Memorias: así, si salta ese, no se va la luz. Si añades o quitas circuitos o cambias el número de diferenciales, se reparten en orden, lo más igualados posible. La recarga de coche (C13) va siempre sola en su diferencial.`,
  },
];

export function PanelLabelsContent() {
  return (
    <>
      <h2>Qué imprime esta herramienta</h2>
      <p>
        A partir de los circuitos de la vivienda saca tres cosas listas para
        imprimir en una hoja A4 apaisada: la tira de etiquetas que va encima de
        los aparatos, a tamaño real y partida por filas del cuadro; la leyenda
        del cuadro para pegar en la tapa, con lo que protege cada diferencial; y
        la placa del instalador.
      </p>

      <h2>Qué dice el REBT</h2>
      <ul>
        <li>
          <strong>{plateRef}.</strong> El instalador fija de forma permanente
          sobre el cuadro una placa, impresa con caracteres indelebles, con su
          nombre o marca comercial, la fecha de la instalación y la intensidad
          asignada del interruptor general automático.
        </li>
        <li>
          <strong>{circuitRef}.</strong> En los locales de pública concurrencia,
          cerca de cada interruptor del cuadro va una placa indicadora del
          circuito al que pertenece.
        </li>
        <li>
          <strong>ITC-BT-25.</strong> Un diferencial, como mínimo, por cada{" "}
          {DWELLING_RCD.circuitsPerRcd} circuitos. La herramienta no deja poner
          menos.
        </li>
      </ul>

      <h2>Cómo imprimir bien</h2>
      <ul>
        <li>Escala al 100 % («Tamaño real»), sin «Ajustar a la página».</li>
        <li>
          Papel adhesivo o cartulina; plastifica la placa si el cuadro está en
          un sitio húmedo.
        </li>
        <li>
          Recorta por la línea de puntos y prueba una tira antes de imprimir
          todas.
        </li>
      </ul>
    </>
  );
}
