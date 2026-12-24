// Preguntas frecuentes de la portada y de la página de precios.
// Cotejadas con Precios, las condiciones y el código el 21-dic-2026.

import { PRO_MONTHLY_DOCUMENT_LIMIT } from "@/config/planes";
import { features, siteConfig } from "@/config/sitio";

export interface Faq {
  question: string;
  answer: string;
  /** Ancla para enlazar a la pregunta (se abre sola al llegar). */
  id?: string;
}

const paymentAnswer = features.payments
  ? // Métodos activos en el Stripe real (elegidos por el titular el 17-dic-2026): tarjeta, Apple Pay,
    // Google Pay y Link; el resto, apagados. Si se cambian en Stripe → Configuración → Métodos de pago,
    // cambiar también este texto.
    "Con tarjeta (también con Apple Pay o Google Pay, si los usas en tu dispositivo), en la página de pago segura de Stripe. Nosotros no vemos ni guardamos los datos de tu tarjeta. Los precios llevan el IVA incluido."
  : "Los planes de pago se activarán próximamente. El pago se hará en la página segura de Stripe, con tarjeta, y nosotros no veremos ni guardaremos los datos de tu tarjeta. Los precios llevarán el IVA incluido.";

const cancelAnswer = features.payments
  ? "No hay permanencia. Cancelas cuando quieras desde tu cuenta, en «Gestionar mi plan y recibos», y mantienes el plan Pro hasta el final del periodo ya pagado. Los documentos sueltos que hayas comprado no caducan."
  : "No habrá permanencia: podrás cancelar cuando quieras desde tu cuenta y mantener el plan Pro hasta el final del periodo ya pagado. Los documentos sueltos que compres no caducarán.";

export const faqs: Faq[] = [
  {
    question: "¿Son fiables los cálculos?",
    answer:
      "Cada calculadora aplica la fórmula que se indica en su página y enseña el cálculo paso a paso, con los valores sustituidos, para que puedas comprobarlo. Además, cada fórmula se prueba de forma automática con ejemplos resueltos a mano. Aun así, es una herramienta de ayuda: la responsabilidad del diseño es del instalador autorizado o del técnico competente.",
  },
  {
    question: "¿Qué normativa se usa?",
    answer:
      "En electricidad, el Reglamento Electrotécnico para Baja Tensión (RD 842/2002) y sus instrucciones técnicas (ITC-BT). En telecomunicaciones, el reglamento de ICT (RD 346/2011) y la Orden ITC/1644/2011, con sus modificaciones posteriores. Cada calculadora muestra a la vista la norma y el artículo en que se basa.",
  },
  {
    id: "norma",
    question: "¿Están comprobados los datos de la norma?",
    answer:
      "Los valores del REBT, de sus instrucciones técnicas y de la ICT que usan las calculadoras se han contrastado con el texto publicado en el BOE. Quedan por comprobar cuatro series que no salen del REBT, sino de normas UNE de pago: las secciones normalizadas de cable (UNE-EN 60228), los calibres normalizados de los magnetotérmicos (UNE-EN 60898), los de los fusibles (UNE-EN 60269) y el tiempo y la corriente de disparo de los diferenciales que usa el acta de pruebas (UNE-EN 61008-1 y 61009-1). Usamos los valores comerciales habituales y, en el acta, esas comprobaciones lo indican al lado. Cuando estén revisadas, el pie de la web lo dirá con la fecha.",
  },
  {
    question: "¿Cuánto cuesta?",
    answer: `Las calculadoras son gratis y no hace falta registrarse. Lo que se paga es ahorrar tiempo: boletines y memorias (hasta ${PRO_MONTHLY_DOCUMENT_LIMIT} obras nuevas al mes; volver a descargar una no cuenta), tu logo, tus presupuestos, actas y partes guardados en tu cuenta y, en Pro con planos, leer planos DXF y PDF con los metros de cable. Tienes los precios en la página de precios de ${siteConfig.name}.`,
  },
  {
    question: "¿Cómo se paga?",
    answer: paymentAnswer,
  },
  {
    question: "¿Cómo se cancela?",
    answer: cancelAnswer,
  },
  ...(features.payments
    ? [
        {
          id: "cambiar-plan",
          question: "¿Puedo pasar de Pro a Pro con planos?",
          answer:
            "Sí, desde Tu cuenta y sin cancelar. Pagas solo la diferencia de los días que te quedan del periodo ya pagado: por ejemplo, si te queda medio mes, la mitad de la diferencia entre los dos planes. Ves el importe exacto antes de pagar y la fecha de renovación no cambia. Si tenías el precio de lanzamiento, lo mantienes.",
        },
      ]
    : []),
  {
    question: "¿Qué pasa con mis datos?",
    answer:
      "Para usar las calculadoras no tienes que dar ningún dato: el cálculo se hace en tu propio navegador. Sin cuenta, lo que guardas se queda en tu dispositivo. Si creas una cuenta, guardamos lo que tú guardes en ella para que lo tengas en todos tus dispositivos. Si descargas el informe PDF de un cálculo se guarda un resumen técnico (sin el cliente ni la dirección de la obra) para que se pueda comprobar con su código. Todo está explicado en la página de privacidad. No hay publicidad ni se venden datos a nadie. Para saber cuántas visitas tiene cada página usamos Cloudflare Web Analytics, que no usa cookies ni sigue a nadie de una web a otra.",
  },
];
