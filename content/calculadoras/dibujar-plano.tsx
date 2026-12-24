// Texto explicativo de «Dibuja tu plano».
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).

import Link from "next/link";
import type { Faq } from "@/content/preguntas";
import { formatCompact } from "@/lib/formato";
import {
  CORRIDOR_M_PER_LIGHT,
  CORRIDOR_ONE_SOCKET_UP_TO_M,
  KITCHEN_COOKER_SOCKETS,
  KITCHEN_WASHER_SOCKETS,
  LIVING_M2_PER_SOCKET,
  LIVING_MIN_SOCKETS,
  ROOM_TWO_POINTS_ABOVE_M2,
  roomMinimum,
  WORKTOP_SOCKET_CLEARANCE_M,
} from "@/lib/normativa/itc-bt-25";

export const drawPlanFaqs: Faq[] = [
  {
    question: "¿Es gratis?",
    answer:
      "Sí. Dibujar, calcar, colocar los mecanismos, repasar los mínimos y descargar el plano en PDF y en DXF es gratis y sin cuenta. El PDF gratis lleva escrito «Hecho con InstalaCalc»; con Pro sale sin esa marca y con tu logo. Para verlo en 3D hace falta una cuenta gratuita, que incluye un plano. Los metros de cable, el material y el paso a la memoria y al presupuesto van con Pro con planos.",
  },
  {
    question: "Solo tengo una foto del plano, o un PDF escaneado. ¿Sirve?",
    answer:
      "Sí: elige «Calcar un plano». La herramienta busca la hoja en la foto y la endereza, tú le dices cuánto mide algo que conozcas y trazas las estancias encima. Los trazos se pegan a las paredes de la imagen, así que basta con arrastrar de esquina a esquina.",
  },
  {
    question: "¿Qué precisión tiene un plano calcado?",
    answer:
      "La de la foto y la de la medida con la que lo pones a escala. Usa la cota más larga que tengas y, si puedes, una segunda en el otro sentido. Después, cualquier pared se corrige escribiendo lo que mide de verdad.",
  },
  {
    question: "¿Puedo dibujar un local, una oficina o un edificio?",
    answer:
      "El dibujo es para viviendas de una planta, porque los mínimos que comprueba son los de la ITC-BT-25. Para locales, oficinas, casas de varias plantas y edificios, sube el DXF o el PDF a la medición sobre plano.",
  },
  {
    question: "¿Vale para el croquis de la memoria técnica?",
    answer:
      "Sí. La ITC-BT-04 pide que la memoria técnica de diseño lleve un croquis del trazado. Al pasar el plano medido a la memoria, sale dibujado a escala con el recorrido de cada circuito: dentro del impreso oficial, si tiene sitio para él, o en una hoja adjunta. Va con Pro con planos.",
  },
  {
    question: "¿Funciona sin cobertura?",
    answer:
      "Sí. Con la web ya abierta alguna vez en ese dispositivo, puedes dibujar, calcar una foto y sacar el PDF y el DXF sin conexión. Para ver tu plano en 3D sí hace falta, porque se comprueba tu cuenta.",
  },
  {
    question: "¿Dónde se guardan mis planos?",
    answer:
      "En tu dispositivo, en el navegador con el que los haces, y no se envían a ningún servidor. Van también en la copia de seguridad, menos la imagen que calques. Si borras los datos del navegador, se borran.",
  },
];

/** «1» o «1 hasta 10 m², 2 si es mayor». */
const twoIfLarge = `1 hasta ${formatCompact(ROOM_TWO_POINTS_ABOVE_M2)} m², 2 si es mayor`;
const perArea = `1 por cada ${formatCompact(LIVING_M2_PER_SOCKET)} m², ${LIVING_MIN_SOCKETS} como mínimo`;
const none = <span aria-label="No se piden">–</span>;

const rows: ReadonlyArray<{ room: string; light: React.ReactNode; general: React.ReactNode; other: React.ReactNode }> = [
  { room: "Recibidor", light: roomMinimum("hall", 1).light, general: roomMinimum("hall", 1).general, other: none },
  { room: "Salón y dormitorios", light: twoIfLarge, general: perArea, other: none },
  {
    room: "Cocina",
    light: twoIfLarge,
    general: `${roomMinimum("kitchen", 1).general} (extractor y frigorífico)`,
    other: `${roomMinimum("kitchen", 1).wet} sobre la encimera, ${KITCHEN_COOKER_SOCKETS} de cocina y horno, ${KITCHEN_WASHER_SOCKETS} de lavadora, lavavajillas y termo`,
  },
  { room: "Baño", light: roomMinimum("bathroom", 1).light, general: none, other: `${roomMinimum("bathroom", 1).wet} de baño` },
  {
    room: "Pasillo",
    light: `1 cada ${CORRIDOR_M_PER_LIGHT} m, con interruptor en cada acceso`,
    general: `1 hasta ${CORRIDOR_ONE_SOCKET_UP_TO_M} m, 2 si es más largo`,
    other: none,
  },
  { room: "Terraza y vestidor", light: twoIfLarge, general: none, other: none },
  { room: "Garaje y otros cuartos", light: twoIfLarge, general: twoIfLarge, other: none },
];

export function DrawPlanContent() {
  return (
    <>
      <h2>Para cuando no hay plano</h2>
      <p>
        En una reforma casi nunca hay un archivo de CAD: hay una vivienda, un medidor y, con suerte, una foto del plano. Aquí dibujas la planta con las medidas que tomas en la obra, o calcas esa
        foto, y sales con un plano eléctrico a escala.
      </p>

      <h2>Cómo se dibuja</h2>
      <ol>
        <li>
          <strong>Las estancias.</strong> Elige qué es, arrástrala a su sitio y escribe el ancho y el largo de pared a pared, como te los da el medidor. Los tabiques y los muros salen solos entre
          unas y otras. Si no es un rectángulo, quítale una esquina, ponle un pilar o mueve sus esquinas.
        </li>
        <li>
          <strong>Las puertas y las ventanas.</strong> Elige una y toca la pared, o pulsa «Ponerlas solas»: una puerta para llegar a cada estancia, la de entrada y una ventana en las que dan a la
          calle. Después cambias el ancho, la mano o el sitio.
        </li>
        <li>
          <strong>La instalación.</strong> El cuadro, los puntos de luz, los interruptores y los enchufes, uno a uno o todos los que pide la norma de una vez. Cada uno va a su circuito, y se
          puede cambiar.
        </li>
        <li>
          <strong>El repaso.</strong> Antes de darlo por bueno, avisa de lo que no cuadra: estancias que se pisan, una habitación sin puerta o un mecanismo que falta.
        </li>
      </ol>

      <h2>Los mínimos de la ITC-BT-25</h2>
      <p>
        La tabla 2 de la instrucción dice cuántos puntos lleva como mínimo cada estancia de una vivienda. Al dibujar ves los que faltan, y «Poner lo que pide la norma» los coloca donde irían en la
        obra: el interruptor junto a la puerta, por el lado de la manilla, y las bases de la encimera a más de {formatCompact(WORKTOP_SOCKET_CLEARANCE_M)} m del fregadero y de la placa.
      </p>
      <div className="tabla" tabIndex={0} role="group" aria-label="Puntos mínimos de cada estancia">
        <table>
          <caption>Puntos mínimos por estancia (ITC-BT-25, tabla 2)</caption>
          <thead>
            <tr>
              <th scope="col">Estancia</th>
              <th scope="col">Puntos de luz</th>
              <th scope="col">Enchufes de uso general</th>
              <th scope="col">Otras tomas</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ room, light, general, other }) => (
              <tr key={room}>
                <th scope="row">{room}</th>
                <td className="min-w-32 whitespace-normal!">{light}</td>
                <td className="min-w-36 whitespace-normal!">{general}</td>
                <td className="min-w-48 whitespace-normal!">{other}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Además, un pulsador de timbre en la entrada y las tomas de calefacción y de aire acondicionado, si se prevén. Los circuitos, sus secciones y sus automáticos están en{" "}
        <Link href="/electricidad/circuitos-vivienda">circuitos de una vivienda</Link>.
      </p>

      <h2>Calcar una foto, un escaneo o un PDF</h2>
      <ul>
        <li>
          <strong>La foto.</strong> Desde arriba y con el plano entero. Da igual que salga torcida: se busca la hoja y se endereza. Si alguna esquina no cae en su sitio, la arrastras.
        </li>
        <li>
          <strong>La escala.</strong> Pon la línea sobre una medida que conozcas y escribe cuánto es. Cuanto más larga, mejor sale.
        </li>
        <li>
          <strong>El trazo.</strong> Elige la estancia y arrastra de esquina a esquina. Se ajusta solo a la pared más cercana.
        </li>
      </ul>
      <p>
        Si el PDF sale de un programa de CAD, no hace falta calcarlo: súbelo a la <Link href="/planos">medición sobre plano</Link>, que lee sus líneas.
      </p>

      <h2>Qué sale del dibujo</h2>
      <ul>
        <li>
          <strong>El plano en PDF</strong>, a escala en A4 o A3: la distribución con cotas y superficies, y la instalación con su leyenda. Con cajetín para la obra, el promotor y tu empresa.
        </li>
        <li>
          <strong>El DXF</strong>, a tamaño real y en metros, por capas y con bloques, para seguir en AutoCAD o en otro CAD.
        </li>
        <li>
          <strong>El modelo en 3D</strong> y, con Pro con planos, los circuitos, los metros de tubo y de cable, la lista de material, el presupuesto, la memoria con su croquis del trazado y el cuadro.
        </li>
      </ul>

      <h2>Lo que no hace</h2>
      <ul>
        <li>Dibuja una planta por plano, y solo viviendas. No hace alzados ni instalaciones de agua, gas o climatización.</li>
        <li>Los mínimos son los de la norma. Lo que pida el cliente de más lo pones tú.</li>
        <li>Es un plano para tu instalación. No sustituye al proyecto de un arquitecto ni al de un ingeniero.</li>
      </ul>
    </>
  );
}
