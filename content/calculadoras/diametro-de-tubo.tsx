// Texto explicativo de la calculadora del diámetro de tubo (E11).
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).
// Los números salen de las tablas de /lib/normativa/itc-bt-21.ts.

import type { Faq } from "@/content/preguntas";
import { formatCompact } from "@/lib/formato";
import { CONDUIT_TABLES, minimumConduitDiameter } from "@/lib/normativa/itc-bt-21";

const embedded3x25 = minimumConduitDiameter("embedded", 2.5, 3);
const surface3x25 = minimumConduitDiameter("surface", 2.5, 3);

export const conduitFaqs: Faq[] = [
  {
    question: "¿Cuento el conductor de protección?",
    answer:
      "Sí. Se cuentan todos los conductores que van dentro del tubo: fases, neutro y protección. Una línea monofásica con su tierra son 3 conductores; una trifásica con neutro y tierra, 5.",
  },
  {
    question: "¿Por qué empotrado pide más diámetro que en superficie?",
    answer: `Porque el tubo empotrado no se puede cambiar y los cables tienen que poder meterse y sacarse sin dañarlos. Por ejemplo, 3 conductores de 2,5 mm² piden ${surface3x25} mm en superficie y ${embedded3x25} mm empotrado.`,
  },
  {
    question: "¿Y si llevo cables de secciones distintas o más de los que da la tabla?",
    answer: `Entonces se usa la regla de la sección ocupada: la sección interior del tubo tiene que ser al menos ${formatCompact(CONDUIT_TABLES.surface.fillRatioBeyondTable)} veces la de los cables en superficie, ${formatCompact(CONDUIT_TABLES.embedded.fillRatioBeyondTable)} veces empotrado y ${formatCompact(CONDUIT_TABLES.buried.fillRatioBeyondTable)} veces enterrado. Elige «Por sección ocupada» y pon el diámetro exterior de cada cable.`,
  },
];

export function ConduitContent() {
  return (
    <>
      <h2>Qué diámetro de tubo pide el REBT</h2>
      <p>
        La <strong>ITC-BT-21</strong> fija el diámetro exterior mínimo de los tubos protectores según dónde van y según el
        número y la sección de los conductores. Hay una tabla para tubos en superficie (tabla 2), otra para tubos
        empotrados (tabla 5) y otra para tubos enterrados (tabla 9).
      </p>
      <p>
        En el tubo enterrado la tabla empieza en 6 conductores: para 6 o menos se usa esa primera columna.
      </p>
      <h2>Cuando la tabla no llega</h2>
      <p>
        Para más conductores de los que recoge la tabla, o para conductores de secciones distintas, la norma pide que
        la sección interior del tubo sea un número de veces la sección que ocupan los cables. La calculadora da el
        diámetro interior mínimo; el exterior depende del modelo de tubo, así que hay que mirarlo en el catálogo del
        fabricante.
      </p>
    </>
  );
}
