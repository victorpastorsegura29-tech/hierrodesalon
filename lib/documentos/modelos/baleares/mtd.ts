// Memoria técnica de diseño de las Illes Balears (impreso 02.035): una sola
// página con el titular, la empresa, quién firma, el emplazamiento, las
// características generales, la derivación individual y un recuadro de
// observaciones, donde va la memoria descriptiva. Los planos y el esquema
// unifilar van adjuntos, como pide el propio impreso.

import { formatCompact } from "@/lib/formato";
import type { DossierResult } from "../../calculo";
import { A4, INK, fieldText, type DocFile, type FieldTextOptions, type OverflowNote, type PageItem } from "../../pagina";
import type { Dossier } from "../../tipos";
import { descriptiveText } from "../descripcion";
import { KIND_NAMES } from "../hojas";
import { MTD_BALEARES_FIELDS } from "./mtd-campos";
import { MTD_BALEARES_FILES } from "./origen";

type FieldName = keyof typeof MTD_BALEARES_FIELDS;

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

export interface MtdBalearesResult {
  file: DocFile;
  overflow: OverflowNote[];
}

function num(value: number | null, maxDecimals = 2): string {
  return value === null ? "" : formatCompact(value, maxDecimals);
}

/** Rellena el impreso balear de la memoria técnica de diseño. */
export function buildMtdBaleares(dossier: Dossier, result: DossierResult): MtdBalearesResult {
  const items: PageItem[] = [];
  const overflow: OverflowNote[] = [];
  const put = (name: FieldName, value: string | number | null, options?: FieldTextOptions) => {
    const textValue = typeof value === "number" ? num(value) : (value ?? "");
    if (!textValue.trim()) return;
    const drawn = fieldText(MTD_BALEARES_FIELDS[name], textValue, { size: 9, ...options });
    items.push(...drawn.items);
    if (drawn.truncated) overflow.push({ field: name, text: textValue });
  };
  /** Marca uno de los círculos (botón de opción) con un punto. */
  const dot = (name: FieldName) => {
    const field = MTD_BALEARES_FIELDS[name];
    items.push({ kind: "circle", cx: field.x + field.w / 2, cy: field.y + field.h / 2, r: Math.min(field.w, field.h) * 0.26, fill: INK });
  };

  const { holder, site, supply, link, board, installer, designer } = dossier;
  const centre: FieldTextOptions = { align: "center" };

  put("NOM / RAÓ SOCIAL", holder.name);
  put("NIF / CIF", holder.idNumber);
  put("NOM DE L'EMPRESA", installer.company);
  put(" EMPRESA", installer.registration, centre);

  // Autor de la memoria: el primer círculo es «Instalador» y el segundo «Técnico titulado competente»
  if (designer.signs) {
    dot("INSTAL·LACIÓ A TRAMITAR#No");
    put("nom instal·lador", designer.name);
  } else {
    dot("INSTAL·LACIÓ A TRAMITAR#Sí");
    put("nom instal·lador", installer.installerName);
    put(" col·legiat", installer.installerId, centre);
  }

  // El impreso pide localidad y población: el expediente tiene una sola, que vale para las dos
  put("EMPLAÇAMENT DE LA INSTAL·LACIÓ", site.address);
  put("LOCALITAT", site.town);
  put("CP", site.postalCode, centre);
  put("POBLACIÓ", site.town);

  const use = site.use.trim();
  put("activitat principal", use && use.toLowerCase() !== KIND_NAMES[dossier.kind].toLowerCase() ? `${KIND_NAMES[dossier.kind]} · ${use}` : KIND_NAMES[dossier.kind]);
  put("potencia", result.installedPowerW > 0 ? formatCompact(result.installedPowerW / 1000, 3) : "", { align: "right" });
  put("posada terra", link.earth.resistanceOhm, { align: "right" });
  put("tension", supply.lineType === "singlePhase" ? "230" : "3×230/400", { align: "right" });

  put(" base", board.mainBreakerA, { align: "right" });
  if (board.mainBreakerA !== null) put("num pols", supply.lineType === "singlePhase" ? "2" : "4", centre);
  put("poder de tall", board.mainBreakingKa, { align: "right" });

  const di = link.di;
  put("tipus", [di.cable.trim(), di.system.trim(), di.conduitMm !== null ? `tubo de ${num(di.conduitMm)} mm` : ""].filter(Boolean).join(", "));
  put("longitud", di.lengthM, { align: "right" });
  put("secció", di.sectionMm2, { align: "right" });

  // Observaciones: la memoria descriptiva, frase a frase, en un solo párrafo por frase
  put("memòria descriptiva", descriptiveText(dossier, result).join("\n"), { size: 8.5 });

  const [year, month, day] = dossier.signature.date.split("-");
  put("LLOC", dossier.signature.place, centre);
  put("DIA", day ? String(Number(day)) : "", centre);
  put("MES", MONTHS[Number(month) - 1] ?? "", centre);
  // «de 20__»: solo las dos últimas cifras del año
  put("ANY", year ? year.slice(2) : "", centre);

  return {
    file: {
      title: "Memoria técnica de diseño (Illes Balears)",
      fileName: "memoria-tecnica-de-diseno",
      pages: [
        {
          label: "Memoria técnica de diseño, página 1 de 1",
          width: A4.width,
          height: A4.height,
          template: { pdf: MTD_BALEARES_FILES.pdf, pageIndex: 0, image: MTD_BALEARES_FILES.image(1) },
          items,
        },
      ],
    },
    overflow,
  };
}
