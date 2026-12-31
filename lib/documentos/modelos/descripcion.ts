// Memoria descriptiva en frases, a partir de los datos del expediente. La usan
// los impresos que tienen un recuadro de texto libre para describir la
// instalación (Madrid, página 6; Baleares, «Observaciones»). Si el recuadro
// se queda corto, `descriptionSheet` la pone entera en una hoja adicional.

import { protectiveConductorSection } from "@/lib/calc/seccion-cable";
import { formatCompact } from "@/lib/formato";
import type { LineType } from "@/lib/normativa/rebt";
import { isDwelling, type DossierResult } from "../calculo";
import { A4, Flow, type DocPage } from "../pagina";
import type { Dossier, Line } from "../tipos";
import { surgeProtector } from "./comunes";
import { decorate, KIND_NAMES, MARGIN, METER_NAMES, OTHER_INSTALLATION_NAMES, SPECIAL_PREMISES_NAMES } from "./hojas";

function num(value: number | null | undefined, maxDecimals = 2): string {
  return value === null || value === undefined ? "" : formatCompact(value, maxDecimals);
}

function kw(powerW: number): string {
  return formatCompact(powerW / 1000, 3);
}

function material(line: Pick<Line, "material">): string {
  return line.material === "copper" ? "Cu" : "Al";
}

/** «2×10+T10»: conductores activos y de protección. */
function conductorsText(line: Pick<Line, "sectionMm2">, lineType: LineType): string {
  if (line.sectionMm2 === null) return "";
  return `${lineType === "singlePhase" ? 2 : 4}×${formatCompact(line.sectionMm2)}+T${formatCompact(protectiveConductorSection(line.sectionMm2))}`;
}


/** Primera letra en minúscula, para seguir una frase («en Recibidor» → «en recibidor»). */
export function lowerFirst(value: string): string {
  // Las siglas («CPM», «RZ1-K») se dejan como están
  const second = value.charAt(1);
  if (second && second === second.toLocaleUpperCase("es") && second !== second.toLocaleLowerCase("es")) return value;
  return value.charAt(0).toLocaleLowerCase("es") + value.slice(1);
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
}

/** Nota del trazado con su rótulo, sin repetirlo si ya empieza por él. */
export function layoutText(dossier: Dossier): string {
  const note = dossier.layoutNote.trim();
  return note === "" || /^trazado/i.test(note) ? note : `Trazado: ${note}`;
}

/** Texto de la memoria descriptiva, en frases, a partir de los datos del expediente. */
export function descriptiveText(dossier: Dossier, result: DossierResult): string[] {
  const { site, supply, link, board } = dossier;
  const sentences: string[] = [];
  const work = dossier.work === "new" ? "nueva" : dossier.work === "extension" ? "ampliación de una instalación existente" : "modificación de una instalación existente";
  const where = [site.address.trim(), site.town.trim()].filter(Boolean).join(", ");
  const siteUse = site.use.trim();
  const use = siteUse && siteUse.toLowerCase() !== KIND_NAMES[dossier.kind].toLowerCase() ? `, destinada a ${lowerFirst(siteUse)}` : "";
  sentences.push(`Instalación eléctrica de baja tensión (${work}) de ${KIND_NAMES[dossier.kind].toLowerCase()}${use}${where ? `, situada en ${where}` : ""}.`);
  const supplyText = supply.lineType === "singlePhase" ? "monofásico a 230 V" : "trifásico a 3×230/400 V";
  const power = result.installedPowerW > 0 ? ` Potencia prevista: ${kw(result.installedPowerW)} kW.` : "";
  const grade = isDwelling(dossier.kind) ? ` Electrificación ${supply.grade === "basic" ? "básica" : "elevada"}.` : "";
  sentences.push(`Suministro ${supplyText}${supply.distributor.trim() ? ` de ${supply.distributor.trim()}` : ""}.${power}${grade}`);
  if (link.cgp.present) {
    const cgp = [link.cgp.scheme.trim(), link.cgp.ratedA !== null ? `de ${num(link.cgp.ratedA)} A` : "", link.cgp.fuseA !== null ? `con fusibles de ${num(link.cgp.fuseA)} A` : "", link.cgp.location.trim() ? `en ${link.cgp.location.trim()}` : ""].filter(Boolean).join(" ");
    sentences.push(`Caja general de protección ${cgp}.`.replace(/ \./, "."));
  }
  if (link.lga.present && link.lga.sectionMm2 !== null) {
    sentences.push(`Línea general de alimentación ${[link.lga.cable.trim(), `${conductorsText(link.lga, link.lga.lineType)} mm² ${material(link.lga)}`, link.lga.system.trim().toLowerCase(), link.lga.lengthM !== null ? `de ${num(link.lga.lengthM)} m` : ""].filter(Boolean).join(", ")}.`);
  }
  if (link.meters.inScope) {
    sentences.push(`Contadores: ${[lowerFirst(METER_NAMES[link.meters.placement]), link.meters.otherPlace.trim()].filter(Boolean).join(", ")}.`);
  }
  if (link.di.sectionMm2 !== null) {
    sentences.push(
      `Derivación individual ${[link.di.cable.trim(), `${conductorsText(link.di, supply.lineType)} mm² ${material(link.di)}`, link.di.system.trim().toLowerCase(), link.di.conduitMm !== null ? `tubo de ${num(link.di.conduitMm)} mm` : "", link.di.lengthM !== null ? `${num(link.di.lengthM)} m` : "", link.di.protectionA !== null ? `fusibles de seguridad de ${num(link.di.protectionA)} A` : ""].filter(Boolean).join(", ")}.`,
    );
  }
  const surge = surgeProtector(dossier);
  const boardParts = [
    board.mainBreakerA !== null ? `interruptor general automático de ${num(board.mainBreakerA)} A${board.mainBreakingKa !== null ? ` y ${num(board.mainBreakingKa)} kA` : ""}` : "",
    board.mainRcd.present ? `diferencial general de ${num(board.mainRcd.ratedA)} A y ${num(board.mainRcd.sensitivityMa)} mA` : "",
    board.rcds.length > 0 ? `${board.rcds.length} ${board.rcds.length === 1 ? "interruptor diferencial" : "interruptores diferenciales"} de ${[...new Set(board.rcds.map((rcd) => num(rcd.sensitivityMa)))].join(" / ")} mA` : "",
    surge ? `protección contra sobretensiones (${surge})` : "",
  ].filter(Boolean);
  if (boardParts.length > 0 || board.location.trim()) {
    sentences.push(`Cuadro general de mando y protección${board.location.trim() ? ` en ${lowerFirst(board.location.trim())}` : ""}${boardParts.length > 0 ? `${board.location.trim() ? "," : ""} con ${joinList(boardParts)}` : ""}.`);
  }
  if (dossier.circuits.length > 0) {
    const list = dossier.circuits.map((circuit) => [circuit.code.trim(), circuit.name.trim().toLowerCase()].filter(Boolean).join(" "));
    sentences.push(`${dossier.circuits.length === 1 ? "Un circuito interior" : `${dossier.circuits.length} circuitos interiores`}: ${joinList(list)}.`);
  }
  const bond = link.earth.bondConductor.trim();
  const earth = [link.earth.electrode.trim(), bond ? (/^l[ií]nea/i.test(bond) ? lowerFirst(bond) : `línea de enlace con tierra: ${lowerFirst(bond)}`) : "", link.earth.resistanceOhm !== null ? `resistencia prevista de ${num(link.earth.resistanceOhm, 1)} Ω` : ""].filter(Boolean);
  if (earth.length > 0) sentences.push(`Puesta a tierra: ${earth.join(", ")}.`);
  if (dossier.bathroom.present) {
    sentences.push(`Locales con bañera o ducha según la ITC-BT-27${dossier.bathroom.equipotential ? ", con conexión equipotencial suplementaria" : ""}.`);
  }
  if (dossier.specialPremises.length > 0) {
    sentences.push(`Locales de características especiales: ${joinList(dossier.specialPremises.map((item) => [SPECIAL_PREMISES_NAMES[item.type].toLowerCase(), item.description.trim()].filter(Boolean).join(" ")))}.`);
  }
  if (dossier.pool.present) sentences.push(`${dossier.pool.kind === "pool" ? "Piscina" : "Fuente"} según la ITC-BT-31.`);
  const others = dossier.otherInstallations.map((other) => [OTHER_INSTALLATION_NAMES[other.type], other.description.trim(), other.powerKw !== null ? `${num(other.powerKw, 3)} kW` : ""].filter(Boolean).join(", "));
  if (dossier.ev.present && !dossier.otherInstallations.some((other) => other.type === "evCharging")) {
    others.push(`Recarga de vehículos eléctricos (ITC-BT-52)${dossier.ev.powerKw !== null ? `, ${num(dossier.ev.powerKw, 3)} kW` : ""}${dossier.ev.schemes.length > 0 ? `, esquema ${dossier.ev.schemes.join(", ")}` : ""}`);
  }
  if (others.length > 0) sentences.push(`Otras instalaciones: ${others.join("; ")}.`);
  if (dossier.layoutNote.trim()) sentences.push(layoutText(dossier).replace(/([^.])$/, "$1."));
  sentences.push("Esquema unifilar y cálculos justificativos en las hojas adjuntas.");
  return sentences;
}

/**
 * Hoja adicional con la memoria descriptiva entera, para los impresos que
 * traen un recuadro pequeño y la casilla «se adjuntan hojas adicionales de
 * memoria descriptiva» (Aragón). Va sin logo, como el impreso al que acompaña.
 */
export function descriptionSheet(dossier: Dossier, result: DossierResult, subtitle: string): DocPage[] {
  const flow = new Flow({
    width: A4.width,
    height: A4.height,
    margin: MARGIN,
    footer: MARGIN + 14,
    label: "Memoria descriptiva, hoja adicional",
    decorate: decorate("Memoria descriptiva", subtitle, dossier),
  });
  flow.heading("Memoria descriptiva de la instalación");
  for (const sentence of descriptiveText(dossier, result)) flow.paragraph(sentence, 9, { gap: 4 });
  return flow.pages;
}
