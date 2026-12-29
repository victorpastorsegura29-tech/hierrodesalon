// Texto explicativo de «¿Memoria técnica o proyecto?» (E12).
// BORRADOR pendiente de revisión por el titular (contenido técnico y redacción).
// Los límites salen de /lib/normativa/itc-bt-04.ts (comprobados en el BOE).

import type { Faq } from "@/content/preguntas";
import { formatCompact } from "@/lib/formato";
import { EV_PROJECT_LIMITS, INITIAL_INSPECTION, PROJECT_GROUPS } from "@/lib/normativa/itc-bt-04";

const limitOf = (group: string) => PROJECT_GROUPS.find((rule) => rule.group === group)?.limitText ?? "";

export const docRequirementFaqs: Faq[] = [
  {
    question: "¿Una vivienda necesita proyecto?",
    answer: `Una vivienda unifamiliar, solo si pasa de ${limitOf("f").replace("P > ", "")}. Un edificio de viviendas, locales y oficinas que no son de pública concurrencia, si pasa de ${limitOf("e").replace("P > ", "")}. Por debajo basta la memoria técnica de diseño que firma el instalador.`,
  },
  {
    question: "¿Qué pasa si la instalación entra en varios grupos?",
    answer: "Se aplica el criterio más exigente (ITC-BT-04, apdo. 3.3): si uno de los grupos pide proyecto, hace falta proyecto.",
  },
  {
    question: "¿Poner un cargador de coche en un garaje comunitario pide proyecto?",
    answer: `En un garaje que ya existe de un edificio de viviendas, no, si solo se instala la recarga y no pasa de ${EV_PROJECT_LIMITS.generalAboveKw} kW (${EV_PROJECT_LIMITS.outdoorAboveKw} kW en el exterior) ni lleva estaciones de modo 4: basta la memoria técnica de diseño (ITC-BT-04, apdo. 3.1).`,
  },
  {
    question: "¿Un generador o unas placas solares piden proyecto?",
    answer: `Si pasan de ${limitOf("c").replace("P > ", "")}. Cuenta la potencia del generador o del inversor, no la de la vivienda o el local. Añadir unas placas a una vivienda se mira con ese límite; ampliar una instalación generadora que ya existe pide proyecto siempre (ITC-BT-04, apdo. 3.2).`,
  },
  {
    question: "¿Cuándo hace falta inspección inicial de un organismo de control?",
    answer: `En los casos del apdo. 4.1 de la ITC-BT-05: por ejemplo, locales de pública concurrencia siempre, industrias con proyecto de más de ${formatCompact(INITIAL_INSPECTION.industrialWithProjectAboveKw)} kW, locales mojados de más de ${formatCompact(INITIAL_INSPECTION.wetAboveKw)} kW, piscinas de más de ${formatCompact(INITIAL_INSPECTION.poolAboveKw)} kW o alumbrado exterior de más de ${formatCompact(INITIAL_INSPECTION.outdoorLightingAboveKw)} kW.`,
  },
];

export function DocRequirementContent() {
  return (
    <>
      <h2>Memoria técnica de diseño o proyecto</h2>
      <p>
        Toda instalación de baja tensión se documenta antes de ponerla en servicio. La <strong>ITC-BT-04</strong> dice
        cuándo basta la <strong>memoria técnica de diseño (MTD)</strong>, que firma el instalador, y cuándo hace falta un
        <strong> proyecto</strong> firmado por un técnico titulado competente. Depende del tipo de instalación y de su
        potencia prevista.
      </p>
      <p>
        Las ampliaciones de ciertos tipos de instalación (locales húmedos, mojados, aparcamientos con ventilación
        forzada, pública concurrencia, bombas de agua, riesgo de incendio…) piden proyecto siempre. En las demás, si la instalación ya
        tenía proyecto, hace falta otro cuando lo ampliado supera el 50 % de la potencia de aquel. Una modificación
        solo lo pide si es de importancia y la instalación es de las que precisan proyecto (apdo. 3.2). Esta herramienta usa los mismos
        criterios que el generador de documentos de la web.
      </p>
    </>
  );
}
