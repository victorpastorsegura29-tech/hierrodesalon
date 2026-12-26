// Texto de cada guía, por su dirección. Los datos de cada una (titular,
// descripción, norma, herramienta) están en content/guias/guias.ts.

import type { ComponentType } from "react";
import type { Faq } from "@/content/preguntas";
import * as acta from "./textos/acta-pruebas";
import * as caida25 from "./textos/caida-2-5";
import * as circuitos from "./textos/circuitos-vivienda";
import * as cuadro from "./textos/cuadro-vivienda";
import * as cuadroTeleco from "./textos/cuadro-telecomunicaciones";
import * as dbuv from "./textos/dbuv-dbm";
import * as tubo from "./textos/diametro-tubo";
import * as ict from "./textos/ict-paso-a-paso";
import * as inspeccion from "./textos/inspeccion";
import * as limites from "./textos/limites-caida";
import * as longitud from "./textos/longitud-maxima";
import * as mtd from "./textos/mtd-valencia";
import * as tdt from "./textos/nivel-tdt";
import * as parabolica from "./textos/parabolica";
import * as parte from "./textos/parte-trabajo";
import * as prevision from "./textos/prevision-cargas";
import * as recarga from "./textos/recarga-garaje";
import * as seccion from "./textos/seccion-potencia";
import * as tierra from "./textos/toma-tierra";
import * as tomas from "./textos/tomas-vivienda";

export const guideTexts: Record<string, { Content: ComponentType; faqs: Faq[] }> = {
  "caida-de-tension-cable-2-5-mm2": caida25,
  "longitud-maxima-cable-segun-seccion": longitud,
  "caida-de-tension-maxima-permitida-rebt": limites,
  "seccion-de-cable-segun-potencia": seccion,
  "diametro-de-tubo-segun-cables": tubo,
  "toma-de-tierra-vivienda-ohmios-picas": tierra,
  "circuitos-vivienda-electrificacion-basica-elevada": circuitos,
  "cuadro-electrico-vivienda-que-lleva": cuadro,
  "prevision-de-cargas-edificio-viviendas": prevision,
  "punto-de-recarga-coche-electrico-garaje": recarga,
  "memoria-tecnica-de-diseno-comunitat-valenciana": mtd,
  "inspeccion-periodica-instalacion-electrica": inspeccion,
  "acta-de-pruebas-instalacion-electrica": acta,
  "parte-de-trabajo-electricista": parte,
  "como-se-hace-una-ict-paso-a-paso": ict,
  "nivel-de-senal-tdt-en-la-toma": tdt,
  "tomas-tv-y-datos-por-vivienda-ict": tomas,
  "cuadro-de-telecomunicaciones-vivienda": cuadroTeleco,
  "orientar-parabolica-astra-hispasat": parabolica,
  "pasar-dbuv-a-dbm": dbuv,
};
