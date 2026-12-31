// Guía: cómo hacer la memoria técnica de diseño en la Comunitat Valenciana.
// BORRADOR pendiente de revisión por el titular. Datos de la ITC-BT-04
// (/lib/normativa/itc-bt-04.ts) y del trámite 440 de la sede de la
// Generalitat (/lib/documentos/modelos/valencia/origen.ts), leídos el
// 14/12/2026. No se dan tasas ni plazos: no se han comprobado.

import Link from "next/link";
import type { Faq } from "@/content/preguntas";
import { MTD_VALENCIA_SOURCE } from "@/lib/documentos/modelos/valencia/origen";
import { CERTIFICATE_MINIMUM_CONTENT, MTD_MINIMUM_CONTENT, PROJECT_GROUPS } from "@/lib/normativa/itc-bt-04";

const groupLimit = (group: string) => PROJECT_GROUPS.find((rule) => rule.group === group)?.limitText ?? "";

export const faqs: Faq[] = [
  {
    question: "¿Quién firma la memoria técnica de diseño?",
    answer:
      "El instalador habilitado de la empresa instaladora que hace la instalación o un técnico titulado competente (ITC-BT-04, apdo. 2.2). Si la instalación necesita proyecto, en lugar de la memoria hace falta un proyecto firmado por un técnico titulado competente.",
  },
  {
    question: "¿Dónde se descarga el impreso de la MTD valenciana?",
    answer: `En la sede electrónica de la Generalitat, en el trámite 440 (instalaciones de baja tensión que requieran memoria técnica de diseño). El impreso es el ${MTD_VALENCIA_SOURCE.form}, de ${MTD_VALENCIA_SOURCE.pages} páginas, edición ${MTD_VALENCIA_SOURCE.edition}.`,
  },
  {
    question: "¿El certificado de instalación (boletín) también es un impreso?",
    answer:
      "En la Comunitat Valenciana el certificado lo genera el propio trámite telemático de la Generalitat a partir de los datos que se rellenan allí. La memoria sí se adjunta con el impreso oficial.",
  },
];

export function Content() {
  return (
    <>
      <h2>Qué es la MTD y cuándo basta</h2>
      <p>
        La <strong>memoria técnica de diseño (MTD)</strong> es el documento con el que se describe y justifica una
        instalación de baja tensión que no necesita proyecto. La regula la <strong>ITC-BT-04</strong> del REBT y la firma el
        instalador o un técnico titulado competente. Cuándo hace falta proyecto lo dice la tabla de su apartado 3.1; los casos más habituales:
      </p>
      <ul>
        <li>Vivienda unifamiliar: proyecto si {groupLimit("f")}.</li>
        <li>Edificio de viviendas, locales y oficinas sin pública concurrencia: proyecto si {groupLimit("e")}.</li>
        <li>Industria en general: proyecto si {groupLimit("a")}.</li>
        <li>Locales de pública concurrencia: proyecto siempre.</li>
        <li>
          Garajes con ventilación forzada: proyecto siempre; con ventilación natural:{" "}
          {groupLimit("h").charAt(0).toLowerCase() + groupLimit("h").slice(1)}.
        </li>
      </ul>
      <p>
        Si dudas, la herramienta <Link href="/electricidad/mtd-o-proyecto">¿MTD o proyecto?</Link> lo comprueba con la tabla
        entera.
      </p>

      <h2>Qué tiene que llevar la memoria</h2>
      <p>Según el apartado 2.2 de la ITC-BT-04, como mínimo:</p>
      <ol>
        {MTD_MINIMUM_CONTENT.map((item) => (
          <li key={item}>{item}.</li>
        ))}
      </ol>

      <h2>Cómo se hace en la Comunitat Valenciana, paso a paso</h2>
      <ol>
        <li>
          <strong>Comprobar que basta la memoria</strong> y si la instalación pasa inspección inicial de un organismo de
          control (ITC-BT-05): ver la guía de{" "}
          <Link href="/guias/inspeccion-periodica-instalacion-electrica">inspecciones</Link>.
        </li>
        <li>
          <strong>Hacer los cálculos</strong>: previsión de cargas (ITC-BT-10), sección e intensidad admisible de cada línea
          (ITC-BT-19), caídas de tensión y, en viviendas, los circuitos de la ITC-BT-25.
        </li>
        <li>
          <strong>Rellenar el impreso oficial</strong> de la Generalitat: {MTD_VALENCIA_SOURCE.form}, {MTD_VALENCIA_SOURCE.pages}{" "}
          páginas bilingües, que se descarga desde el{" "}
          <a href={MTD_VALENCIA_SOURCE.procedureUrl} rel="noopener" target="_blank">
            trámite 440 de la sede electrónica
          </a>
          .
        </li>
        <li>
          <strong>Añadir el esquema unifilar y el croquis del trazado</strong>, que forman parte del contenido mínimo.
        </li>
        <li>
          <strong>Firmar y presentar</strong> por el trámite telemático, donde se genera el certificado de la instalación.
        </li>
      </ol>

      <h2>Lo que recoge el certificado</h2>
      <p>El certificado de instalación (el «boletín») debe comprender al menos (ITC-BT-04, apdo. 5.4):</p>
      <ul>
        {CERTIFICATE_MINIMUM_CONTENT.map((item) => (
          <li key={item}>{item}.</li>
        ))}
      </ul>

      <h2>Hacerla en minutos</h2>
      <p>
        El <Link href="/documentos">generador de memoria y boletín</Link> rellena el impreso valenciano casilla a casilla con
        tus datos, calcula las líneas, dibuja el unifilar y prepara un borrador del certificado para copiarlo al trámite.
        También rellena los impresos oficiales de Andalucía, Aragón, Asturias, Canarias, Cantabria, Castilla-La Mancha, Cataluña, la Comunidad de Madrid, Extremadura, Galicia, las Illes Balears, La Rioja, Melilla, Navarra, el País Vasco y la Región de Murcia; en Castilla y León
        y en Ceuta sale un modelo general con el contenido de la ITC-BT-04. Si partes de un plano, la{" "}
        <Link href="/planos">medición sobre plano</Link> le pasa los metros de cada circuito.
      </p>
    </>
  );
}
