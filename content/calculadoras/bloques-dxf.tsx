// Texto de la página de bloques DXF gratis.
// BORRADOR pendiente de revisión por el titular (redacción y condiciones de uso).

import type { Faq } from "@/content/preguntas";

export const blockLibraryFaqs: Faq[] = [
  {
    question: "¿Son gratis de verdad?",
    answer:
      "Sí. Se descargan sin registro y puedes usarlos en tus planos y proyectos, también en los que entregas a tus clientes.",
  },
  {
    question: "¿En qué programas funcionan?",
    answer:
      "En cualquiera que abra DXF: AutoCAD, BricsCAD, ZWCAD, GstarCAD, DraftSight, LibreCAD, QCAD o FreeCAD. Elige las mismas unidades en las que dibujas (milímetros, centímetros o metros) para insertarlos a escala 1.",
  },
  {
    question: "¿Por qué la medición sobre plano los reconoce siempre?",
    answer:
      "Porque los busca por su nombre exacto, en cualquier capa, también dentro de una referencia externa. Con tus bloques de siempre se fija en palabras del nombre y de la capa y a veces tiene que preguntarte qué es cada uno; con estos no.",
  },
  {
    question: "¿Puedo cambiar el dibujo de un bloque?",
    answer:
      "Sí: redefine el bloque con el dibujo que prefieras y se seguirá reconociendo. Lo que no hay que cambiar es el nombre.",
  },
  {
    question: "¿Por qué el nombre no lleva el circuito (C1, C2…)?",
    answer:
      "Para que la herramienta decida el circuito por la estancia: una base de enchufe en un baño o en la cocina va al C5 sin que tengas que usar otro bloque. Si quieres forzar un circuito, escribe el código en un atributo o en la capa (por ejemplo, la capa «ELEC-C7»).",
  },
];

export function BlockLibraryContent() {
  return (
    <>
      <h2>Qué hay en la biblioteca</h2>
      <p>
        Los símbolos que se dibujan en una planta de instalaciones: el cuadro, los puntos de luz, los apliques y el alumbrado de emergencia, los interruptores, conmutadores,
        cruzamientos y pulsadores, las bases de enchufe (de uso general y de baño o encimera), las tomas de cocina, lavadora, lavavajillas, termo, secadora, calefacción y aire
        acondicionado, la domótica y la recarga del vehículo eléctrico. En telecomunicaciones, el PAU y las tomas de RTV, TBA, RJ45 sencilla y doble, fibra óptica y configurable. Y
        para edificios, la caja general de protección, la centralización de contadores, los recintos RITI, RITS y RITU y el registro secundario.
      </p>
      <h2>Cómo se usan</h2>
      <p>
        Inserta cada mecanismo de pared con su punto de inserción en la cara del muro y gíralo para que mire hacia dentro de la estancia; los puntos de luz de techo, en su centro. Así
        la altura de montaje y el recorrido del tubo salen bien. Los bloques están dibujados en la capa 0, de modo que toman el color y el tipo de línea de la capa en la que los
        insertes.
      </p>
      <p>
        Cuando subas el plano a la medición, cada bloque se cuenta como lo que es: los eléctricos van a su circuito según la tabla de la ITC-BT-25 en viviendas, y los de teleco
        al modelo de telecomunicaciones, con el servicio de cada toma (pares trenzados, coaxial o fibra). Los de edificio no se cuentan como puntos: sirven para situar la
        centralización de contadores y los recintos de telecomunicaciones.
      </p>
    </>
  );
}
