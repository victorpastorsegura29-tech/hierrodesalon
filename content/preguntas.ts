// Preguntas frecuentes de la portada y de la página de precios.
// BORRADOR: textos pendientes de revisión por el titular.

import { features, siteConfig } from "@/config/sitio";

export interface Faq {
  question: string;
  answer: string;
}

const paymentAnswer = features.payments
  ? "Con tarjeta, Apple Pay o Google Pay, en la página de pago segura de Stripe. Nosotros no vemos ni guardamos los datos de tu tarjeta. Los precios llevan el IVA incluido."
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
      "En electricidad, el Reglamento Electrotécnico para Baja Tensión (RD 842/2002) y sus instrucciones técnicas (ITC-BT). En telecomunicaciones, el reglamento de ICT (RD 346/2011) y la Orden ITC/1644/2011. Cada calculadora muestra a la vista la norma y el artículo en que se basa.",
  },
  {
    question: "¿Cuánto cuesta?",
    answer: `Las calculadoras son gratis y no hace falta registrarse. Lo que se paga es ahorrar tiempo: boletines y memorias sin límite, tu logo, tus presupuestos, actas y partes guardados en tu cuenta y, en Pro con planos, leer planos DXF y PDF con los metros de cable. Tienes los precios en la página de precios de ${siteConfig.name}.`,
  },
  {
    question: "¿Cómo se paga?",
    answer: paymentAnswer,
  },
  {
    question: "¿Cómo se cancela?",
    answer: cancelAnswer,
  },
  {
    question: "¿Qué pasa con mis datos?",
    answer:
      "Para usar las calculadoras no tienes que dar ningún dato: el cálculo se hace en tu propio navegador. No hay publicidad ni se venden datos a nadie. Para saber cuántas visitas tiene cada página usamos Cloudflare Web Analytics, que no usa cookies ni sigue a nadie de una web a otra.",
  },
];
