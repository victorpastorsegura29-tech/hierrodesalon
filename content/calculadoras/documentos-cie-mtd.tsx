// Texto explicativo del generador de la memoria técnica de diseño y del
// certificado de instalación.
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).

import type { Faq } from "@/content/preguntas";
import { METHOD_REFERENCES } from "@/lib/documentos/metodos";
import { MTD_VALENCIA_SOURCE } from "@/lib/documentos/modelos/valencia/origen";
import { BT19_AMBIENT_TEMPERATURE_C } from "@/lib/normativa/itc-bt-19";

export const documentFaqs: Faq[] = [
  {
    question: "¿La memoria que sale es la oficial?",
    answer: `En la Comunitat Valenciana, Andalucía, Aragón, Asturias, Canarias, Cantabria, Castilla-La Mancha, Cataluña, la Comunidad de Madrid, Extremadura, Galicia, las Illes Balears, La Rioja, Melilla, Navarra, el País Vasco y la Región de Murcia, sí: los datos se escriben sobre el impreso oficial de la memoria técnica de diseño de cada comunidad (en Valencia, la edición ${MTD_VALENCIA_SOURCE.edition}; en Cataluña, los modelos ELEC-3 y ELEC-2; en Aragón, el modelo C0001), casilla a casilla, y el PDF queda listo para firmar. En Castilla y León y en Ceuta sale un modelo general con el contenido mínimo que pide la ITC-BT-04, que sirve de base pero no es un impreso oficial: no hemos encontrado un modelo propio publicado.`,
  },
  {
    question: "¿Y el certificado de instalación o boletín?",
    answer:
      "En Andalucía, Aragón, Canarias, Cantabria, Castilla-La Mancha, Cataluña, Ceuta, la Comunidad de Madrid, Extremadura, Galicia, las Illes Balears, La Rioja, Melilla, Navarra, el País Vasco y la Región de Murcia sale el modelo oficial del certificado, relleno casilla a casilla y listo para firmar. En la Comunitat Valenciana, Asturias y Castilla y León no hay un impreso que rellenar: el certificado se hace en la aplicación o en el trámite telemático de cada una. Allí sale un borrador con todos los datos en el orden del certificado, que no es el documento oficial. El borrador sirve para tener los datos y los cálculos preparados antes de entrar en el trámite, y explica cómo es en tu comunidad.",
  },
  {
    question: "¿Tengo que dar instrucciones de uso al titular?",
    answer:
      "Sí, en cualquier instalación. El artículo 19 del REBT pide que la empresa instaladora las entregue como anexo al certificado, con el esquema unifilar y un croquis del trazado como mínimo. Aquí salen hechas con los datos del expediente: qué hay en el cuadro y qué alimenta cada automático, qué hacer si se va la luz y qué revisar, cada cuánto y quién. Si el expediente viene de un plano, el croquis va dibujado; si no, sale una hoja cuadriculada para hacerlo a mano.",
  },
  {
    question: "¿Puedo corregir el PDF después de descargarlo?",
    answer:
      "Sí. En los impresos oficiales, lo que va en cada casilla sale como un campo que se puede cambiar en cualquier lector de PDF (Adobe Acrobat Reader, el navegador o Vista Previa), y las cruces marcadas se pueden quitar (una casilla vacía no se puede marcar desde el lector: márcala en la herramienta). Lo más cómodo es corregir el dato en la herramienta y volver a descargarlo, porque así se rehacen también los cálculos. Las hojas propias (unifilar y cálculos) van sin campos.",
  },
  {
    question: "¿Me dice si necesito proyecto?",
    answer:
      "Sí. Con la clase de instalación, la potencia y lo que marques (local mojado, riesgo de incendio, piscina, recarga de vehículos...) se compara con la tabla del apartado 3.1 de la ITC-BT-04 y se indica si basta la memoria o hace falta proyecto, y si la instalación pasa inspección inicial de un organismo de control (ITC-BT-05).",
  },
  {
    question: "¿Cómo se calculan las secciones y las caídas de tensión?",
    answer: `La intensidad admisible sale de la tabla 1 de la ITC-BT-19 (cobre, ${BT19_AMBIENT_TEMPERATURE_C} °C), según la forma de instalación y el aislamiento. En los cables enterrados sale de otras tablas, también para aluminio: bajo tubo, ${METHOD_REFERENCES.D1}; sin tubo, ${METHOD_REFERENCES.D2}. Se comprueba que el automático protege al cable y la caída de tensión de cada línea con su límite. La intensidad de cortocircuito máxima en el cuadro sale por el método simplificado del Anexo 3 de la Guía Técnica de Aplicación del Ministerio (0,8 · 230 V / R, con la resistencia de la línea general y de la derivación a 20 °C) y se compara con el poder de corte del interruptor general. En las viviendas se siguen la tabla 1 y el apartado 3 de la ITC-BT-25: la caída se calcula con la intensidad del automático y hasta el punto más alejado.`,
  },
  {
    question: "¿Dónde se guardan los datos del titular?",
    answer:
      "En tu dispositivo. El expediente se guarda como borrador en el propio navegador y el PDF se crea ahí mismo. Solo va a tu cuenta si tú lo guardas como proyecto, para tenerlo en todos tus dispositivos. También puedes guardar una copia en un archivo y abrirla después, en este equipo o en otro.",
  },
  {
    question: "¿Puedo hacer la memoria de un edificio entero?",
    answer:
      "De momento se hace un suministro por expediente: una derivación individual y un cuadro. Un edificio con varias derivaciones individuales, o una instalación con cuadros secundarios, todavía no caben en un solo expediente.",
  },
];

export function DocumentContent() {
  return (
    <>
      <h2>Qué hace</h2>
      <p>
        Rellenas los datos del titular, del emplazamiento y de la instalación, y la herramienta calcula las líneas, comprueba lo que exige el Reglamento electrotécnico para baja tensión
        y prepara los documentos: la memoria técnica de diseño, el esquema unifilar, los cálculos justificativos y el certificado de instalación (sobre su modelo oficial en catorce comunidades, Ceuta y Melilla; en las demás, un borrador). También las instrucciones de uso y mantenimiento que hay que dar al titular.
      </p>
      <p>
        Al lado del formulario (debajo, en el móvil) ves cada documento tal como saldrá en el PDF, y cambia mientras escribes. Las comprobaciones que no se cumplen aparecen arriba: al pulsar una, se abre el apartado
        del formulario donde se corrige.
      </p>

      <h2>Qué documentos salen</h2>
      <ul>
        <li>
          <strong>Memoria técnica de diseño.</strong> En la Comunitat Valenciana, Andalucía, Aragón, Asturias, Canarias, Cantabria, Castilla-La Mancha, Cataluña, la Comunidad de Madrid, Extremadura, Galicia, las Illes Balears, La Rioja, Melilla, Navarra, el País Vasco y la Región de Murcia, sobre el impreso oficial de
          cada una. En Castilla y León y en Ceuta, un modelo general con el contenido de la ITC-BT-04.
        </li>
        <li>
          <strong>Esquema unifilar.</strong> Del contador al último circuito, con las protecciones, las secciones y los tubos. Si cabe, va también dentro de su recuadro del impreso; si
          no, el impreso lleva un diagrama de bloques y el unifilar va en hoja aparte.
        </li>
        <li>
          <strong>Cálculos justificativos.</strong> Las fórmulas, cada línea con su intensidad, su intensidad admisible y su caída de tensión, y la lista de comprobaciones con el
          artículo de cada una.
        </li>
        <li>
          <strong>Certificado de instalación.</strong> En Andalucía, Aragón, Canarias, Cantabria, Castilla-La Mancha, Cataluña, Ceuta, la Comunidad de Madrid, Extremadura, Galicia, las Illes Balears, La Rioja, Melilla, Navarra, el País Vasco y la Región de Murcia, sobre el modelo oficial. En las demás, un borrador con los datos en el orden del certificado, para copiarlos al trámite de tu comunidad.
        </li>
        <li>
          <strong>Instrucciones de uso y mantenimiento.</strong> El anexo para el titular que pide el artículo 19 del REBT, en lenguaje claro: su cuadro circuito a circuito, qué hacer si se
          va la luz, el mantenimiento, el unifilar y el croquis del trazado.
        </li>
      </ul>

      <h2>Qué comprueba</h2>
      <ul>
        <li>Que la intensidad de cada línea no supera la de su protección, ni esta la admisible del cable.</li>
        <li>La caída de tensión de la derivación individual y de cada circuito, y la suma de las dos.</li>
        <li>En viviendas, los mínimos de la ITC-BT-25: interruptor general, diferenciales, sección, automático y número de puntos de cada circuito.</li>
        <li>La resistencia de la puesta a tierra que admite el diferencial instalado.</li>
        <li>Si la instalación precisa proyecto y si pasa inspección inicial.</li>
      </ul>

      <h2>Qué tienes que revisar tú</h2>
      <p>
        La herramienta no ve la obra. Los factores de corrección por agrupamiento o por temperatura, el poder de corte necesario en el cuadro y la selectividad entre protecciones los
        decide quien firma. Revisa siempre el PDF antes de firmarlo y presentarlo.
      </p>
    </>
  );
}
