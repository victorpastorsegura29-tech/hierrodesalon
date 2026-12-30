// Huella de un expediente para los límites de los planes: identifica la obra
// (titular y emplazamiento), no cada versión del borrador. Volver a descargar
// el mismo expediente, aunque se cambien circuitos o datos técnicos, no gasta
// otro documento; cambiar de titular o de dirección sí es otro expediente.
//
// Solo cuentan el NIF del titular y la dirección con su código postal, como
// dicen las condiciones de compra («cada obra, titular y dirección, gasta un
// documento una sola vez»). La referencia catastral y el CUPS NO entran: se
// suelen rellenar al final (el CUPS ni existe hasta que la distribuidora lo
// da) y, si contaran, completar el expediente después de la primera descarga
// lo cobraría otra vez.

import { EXAMPLE_PLAN_DATE, exampleDossier, type ExampleName } from "./expediente";
import type { Dossier } from "./tipos";

/** Mayúsculas, sin acentos, espacios ni signos: «C/ Mayor, 3» y «c/mayor 3» son lo mismo. */
function clean(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/** Texto del que sale la huella (se pasa por SHA-256 antes de enviarlo). */
export function dossierIdentity(dossier: Dossier): string {
  const parts = [dossier.holder.idNumber, dossier.site.address, dossier.site.postalCode].map(clean);
  // Sin ningún dato que identifique la obra, cada borrador distinto cuenta como uno. Ni el croquis, ni los
  // límites del acta, ni lo que se pregunta de la instalación que ya existía cuentan: los borradores de antes
  // no los tenían y no pueden pasar a ser otros por tenerlos
  if (parts.every((part) => part === "")) {
    const verification = { ...dossier.verification, reportLimits: undefined };
    const ev = { ...dossier.ev, existingResidentialGarage: undefined };
    return `borrador:${JSON.stringify({ ...dossier, verification, ev, existing: undefined, signature: null, sketches: undefined })}`;
  }
  return `expediente:${parts.join("|")}`;
}

const EXAMPLES: ExampleName[] = ["dwelling", "premises"];

/** true si es uno de los expedientes de ejemplo (con su titular y su obra inventados): no gasta documentos. */
export function isExampleDossier(dossier: Dossier): boolean {
  return EXAMPLES.some((name) => {
    const example = exampleDossier(name, "2000-01-01");
    return dossier.holder.name === example.holder.name && dossierIdentity(dossier) === dossierIdentity(example);
  });
}

/** true si el expediente es ya de otra obra, pero conserva el dibujo del piso de ejemplo. */
export function keepsExampleSketch(dossier: Dossier): boolean {
  return dossier.sketches.length > 0 && dossier.plan?.createdAt === EXAMPLE_PLAN_DATE && !isExampleDossier(dossier);
}
