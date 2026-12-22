// Guía: qué apuntar en un parte de trabajo y cómo hacerlo firmar.
// BORRADOR pendiente de revisión por el titular. No hay ninguna norma que fije
// el contenido de un parte: es práctica de obra. No se afirma ninguna
// obligación legal; solo se cuenta qué conviene apuntar y qué hace /partes.

import Link from "next/link";
import type { Faq } from "@/content/preguntas";

export const faqs: Faq[] = [
  {
    question: "¿Hay un modelo oficial de parte de trabajo?",
    answer:
      "No hay un modelo fijado por el REBT para el parte de trabajo de una obra: cada empresa usa el suyo. Lo importante es que diga qué se hizo, cuánto tiempo, con qué material y que el cliente lo haya visto.",
  },
  {
    question: "¿Sirve la firma con el dedo en el móvil?",
    answer:
      "Deja constancia de que el cliente vio el parte y su conformidad, con su nombre, su DNI y la fecha y hora de la firma. Si un cliente o un contrato pide otra forma de firma, usa esa.",
  },
  {
    question: "¿Se puede hacer el parte sin cobertura?",
    answer:
      "Sí. Los partes se guardan en tu dispositivo; si instalas la web como app, funciona sin conexión y el PDF se descarga igual.",
  },
];

export function Content() {
  return (
    <>
      <p>
        El parte de trabajo deja por escrito lo que se hizo cada día en una obra. Sirve para facturar sin olvidar horas ni
        material, para que el compañero que vuelva mañana sepa qué falta y para que el cliente vea lo que se ha hecho.
      </p>

      <h2>Qué apuntar</h2>
      <ul>
        <li>
          <strong>Obra y cliente</strong>: nombre, dirección de la obra, teléfono y, si lo hay, el presupuesto al que va el
          trabajo.
        </li>
        <li>
          <strong>Fecha y horas</strong>: hora de entrada, de salida y cuántos operarios, para sacar las horas de mano de
          obra.
        </li>
        <li>
          <strong>Qué se ha hecho</strong>, con palabras que entienda el cliente, y si el trabajo queda terminado.
        </li>
        <li>
          <strong>Qué queda pendiente</strong> para la próxima visita.
        </li>
        <li>
          <strong>Material puesto</strong> ese día, con cantidad y unidad: los metros de cable y de tubo, los mecanismos y lo
          que se haya cambiado en el cuadro.
        </li>
        <li>
          <strong>Firma del cliente</strong>, con su nombre y DNI.
        </li>
      </ul>

      <h2>Errores que salen caros</h2>
      <ul>
        <li>Rellenarlo días después: se olvidan horas y material que luego no se cobran.</li>
        <li>Apuntar el material del presupuesto en vez del que de verdad se ha puesto.</li>
        <li>No apuntar lo pendiente: el cliente cree que la obra está acabada.</li>
        <li>Irse sin la firma: si luego hay dudas, solo queda tu palabra.</li>
      </ul>

      <h2>Hacerlo en el móvil</h2>
      <p>
        En <Link href="/partes">partes de trabajo</Link> eliges la obra de la <Link href="/agenda">agenda</Link> y sus datos
        salen solos. Con «Traer del presupuesto» marcas las partidas que has puesto hoy y escribes la cantidad real. El
        cliente firma con el dedo y descargas el parte en PDF para mandárselo.
      </p>
      <p>
        Al terminar la obra, las pruebas van en el <Link href="/acta-pruebas">acta de pruebas</Link>. Si ha salido trabajo
        que no estaba presupuestado, añádelo al <Link href="/presupuesto">presupuesto</Link> para que el cliente lo vea antes
        de facturar.
      </p>
    </>
  );
}
