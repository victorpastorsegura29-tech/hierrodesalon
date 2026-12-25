// Con qué marca sale un PDF y si lleva membrete. Va aparte de `pdf.ts` para que
// las páginas puedan preguntarlo sin descargar pdf-lib (unos 160 KB), que solo
// hace falta al pedir el PDF.

import { hasCompanyData, type Brand } from "./marca";

/** Con qué marca sale un PDF. */
export interface PdfBranding {
  /** Datos de la empresa guardados en la cuenta (null si no hay). */
  brand: Brand | null;
  /** true = con el logo propio y sin la marca de InstalaCalc (Pro, o proyecto con el expediente pagado). */
  own: boolean;
}

/** true si hay algo que poner en el membrete. */
export function hasLetterhead(branding: PdfBranding | undefined): boolean {
  if (!branding?.brand) return false;
  return hasCompanyData(branding.brand) || (branding.own && branding.brand.logo !== null);
}
