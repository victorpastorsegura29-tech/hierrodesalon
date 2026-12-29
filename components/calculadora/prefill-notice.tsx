import type { LinePrefill } from "@/lib/enlaces/encadenar";
import { Notice } from "./notice";

/** Aviso de que los datos de la línea vienen de otra calculadora y qué falta por poner. */
export function PrefillNotice({ prefill, missingLength }: { prefill: LinePrefill; missingLength: boolean }) {
  if (prefill.origin === "Cálculo guardado") {
    return <Notice title="Cálculo guardado">Revisa los datos recuperados. Los cálculos antiguos pueden tener opciones sin guardar.</Notice>;
  }
  const brought = [
    prefill.powerW !== undefined && "la potencia",
    prefill.sectionMm2 !== undefined && "la sección",
    prefill.breakerA !== undefined && "el automático",
    prefill.circuit !== undefined && "el circuito",
    prefill.lineType !== undefined && "el tipo de línea",
    prefill.stretch !== undefined && "el tramo",
  ].filter((item): item is string => Boolean(item));
  const list =
    brought.length > 1 ? `${brought.slice(0, -1).join(", ")} y ${brought[brought.length - 1]}` : (brought[0] ?? "");
  return (
    <Notice title={prefill.origin ? `Datos traídos: ${prefill.origin}` : "Datos traídos de otra calculadora"}>
      {list ? `Ya vienen puestos ${list}. ` : ""}
      {missingLength
        ? "Falta la longitud de la línea: escríbela para ver el resultado."
        : "Revisa que coinciden con tu instalación antes de fiarte del resultado."}
    </Notice>
  );
}
