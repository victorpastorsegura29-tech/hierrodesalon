// Instrucciones de uso y mantenimiento para el titular: el «anexo de
// información al usuario» que acompaña al certificado de instalación.
//
// REBT, art. 19: la empresa instaladora las hace para cualquier instalación, y
// llevan como mínimo el esquema unifilar con las características de los equipos
// y el croquis del trazado; una ampliación o modificación pide un complemento.
// La ITC-BT-04, apdo. 5.5, las presenta junto con el certificado. Leídos el
// 25/12/2026 en el BOE (https://boe.es/buscar/act.php?id=BOE-A-2002-18099).
//
// El reglamento no dice qué más contar. Los consejos de uso (la prueba mensual
// del diferencial, qué hacer si salta algo) siguen el «Anexo de información al
// usuario» de FENIE que publica el Ministerio de Industria (industria.gob.es,
// leído el 25/12/2026) y en la hoja figuran como recomendación, no como norma.
//
// Las lee el titular, no un instalador: de usted, sin siglas sueltas y con los
// datos de su cuadro.

import { formatCompact } from "@/lib/formato";
import { COMMON_AREAS_INSPECTION_YEARS, COMMON_AREAS_MIN_POWER_KW, PERIODIC_INSPECTION_YEARS } from "@/lib/normativa/itc-bt-05";
import { EARTH_REVIEW } from "@/lib/normativa/itc-bt-18";
import { powerFromCurrent, type DossierResult } from "../calculo";
import { A4, Flow, GREY, LIGHT, PALE, text, type DocFile } from "../pagina";
import type { DocumentationResult } from "../requisitos";
import { sanitizeText, wrapText } from "../texto";
import type { Dossier } from "../tipos";
import { unifilarGroups } from "../unifilar";
import { buildBlankSketch, buildSketchSheets } from "./croquis";
import { buildUnifilarSheets, decorate, formatDate, KIND_NAMES, MARGIN, siteLine, WORK_NAMES, type SheetOptions } from "./hojas";

export const INSTRUCTIONS_TITLE = "Instrucciones de uso y mantenimiento";

/** Letra de las instrucciones: algo mayor que la de las demás hojas, que son para técnicos. */
const SIZE = 9.5;
const ANNEX = "Anexo a las instrucciones de uso";

const amps = (value: number | null): string => (value === null ? "—" : `${formatCompact(value)} A`);
const kilowatts = (watts: number): string => `${formatCompact(watts / 1000, 2)} kW`;

/** Protector contra sobretensiones del cuadro, o vacío si no hay (también si se ha escrito «No», «No se instala» o «-»). */
export function surgeProtector(dossier: Dossier): string {
  const surge = dossier.board.surge.trim();
  return /^(no\b|sin\b|ningun|n\/a$|[^\p{L}\d]*$)/iu.test(surge) ? "" : surge;
}

/** Renglones con un número o un punto delante y el texto sangrado. `lead` va en negrita al empezar. */
function list(flow: Flow, items: ReadonlyArray<{ lead?: string; body: string }>, numbered = false): void {
  items.forEach(({ lead, body }, index) => {
    // Cada punto, entero en la misma hoja
    flow.ensure(SIZE * 1.3 * (wrapText(sanitizeText(body), flow.contentWidth - 15, SIZE).length + (lead ? 1 : 0)));
    flow.add(text(flow.left + 2, flow.y + SIZE, numbered ? `${index + 1}.` : "•", SIZE, { font: "bold" }));
    if (lead) flow.paragraph(lead, SIZE, { font: "bold", indent: 15, gap: 0 });
    flow.paragraph(body, SIZE, { indent: 15, gap: lead ? 5 : 3 });
  });
}

/** Título de apartado con sitio para algo debajo: que no se quede solo al pie de la hoja. */
function section(flow: Flow, title: string, room = 90): void {
  flow.ensure(room);
  flow.heading(title, 11.5);
}

/** Recuadro del principio: lo que hay que hacer si hay peligro, antes que nada. */
function dangerBox(flow: Flow): void {
  const top = flow.y;
  flow.space(6);
  flow.paragraph("Si huele a quemado, hay chispas, algo está caliente o un aparato o un grifo da calambre", SIZE, { font: "bold", indent: 8, gap: 1 });
  flow.paragraph("Baje el interruptor general, no toque nada más y llame a la empresa instaladora. Si hay humo o fuego, no eche agua, salga y llame al 112.", SIZE, { indent: 8, gap: 5 });
  flow.page.items.unshift({ kind: "rect", x: flow.left, y: top, w: flow.contentWidth, h: flow.y - top, fill: PALE, stroke: LIGHT, width: 0.6 });
}

function boardSection(flow: Flow, dossier: Dossier, result: DossierResult): void {
  const { board } = dossier;
  const groups = unifilarGroups(dossier).filter((group) => group.circuits.length > 0);
  const rcdNames = board.rcds.map((_, index) => `ID${index + 1}`);
  const surge = surgeProtector(dossier);
  const rcdCount = board.rcds.length + (board.mainRcd.present ? 1 : 0);

  section(flow, "2. Qué hay en el cuadro eléctrico");
  list(flow, [
    {
      body: `Interruptor general (IGA)${board.mainBreakerA !== null ? `, de ${amps(board.mainBreakerA)}` : ""}: corta la luz de toda la instalación.${result.maxAdmissiblePowerW !== null ? ` Deja usar hasta ${kilowatts(result.maxAdmissiblePowerW)} a la vez, o menos si la potencia contratada es menor.` : ""}`,
    },
    ...(rcdCount > 0
      ? [
          {
            body: `${rcdCount === 1 ? "Interruptor diferencial" : "Interruptores diferenciales"}${rcdNames.length > 0 ? ` (${rcdNames.join(", ")}${board.mainRcd.present ? " y uno general" : ""})` : ""}: ${rcdCount === 1 ? "corta" : "cortan"} la luz al momento si la corriente se escapa a tierra, como pasa con un aparato averiado o que da calambre. ${rcdCount === 1 ? "Lleva" : "Llevan"} un botón de prueba, marcado con una T.`,
          },
        ]
      : []),
    ...(surge ? [{ body: `Protector contra sobretensiones (${surge}): desvía a tierra las subidas de tensión, como las de una tormenta.` }] : []),
    { body: "Interruptores automáticos, uno por circuito: saltan si se conectan demasiados aparatos a la vez o si hay un cortocircuito." },
  ]);
  if (groups.length === 0) return;
  flow.space(3);
  const rows = groups.flatMap((group) => group.circuits.map((circuit) => ({ circuit, rcd: group.rcdNumber !== null ? `ID${group.rcdNumber}` : board.mainRcd.present ? "General" : "—", shaded: groups.indexOf(group) % 2 === 1 })));
  flow.table(
    [
      { header: "Diferencial", weight: 0.9 },
      { header: "Automático", weight: 0.9 },
      { header: "Qué alimenta", weight: 3.6 },
      { header: "Amperios", weight: 0.8, align: "right" },
      { header: "Máximo a la vez", weight: 1.2, align: "right" },
    ],
    rows.map(({ circuit, rcd }, index) => [
      rcd,
      circuit.code.trim() || `Circuito ${index + 1}`,
      circuit.name.trim() || "—",
      amps(circuit.protectionA),
      circuit.protectionA !== null ? kilowatts(powerFromCurrent(circuit.protectionA, circuit.lineType)) : "—",
    ]),
    { size: 9, headerSize: 7.5, rowFill: (index) => (rows[index].shaded ? PALE : undefined) },
  );
}

function outageSection(flow: Flow, dossier: Dossier, result: DossierResult): void {
  const { board } = dossier;
  const distributor = dossier.supply.distributor.trim();
  const hasRcd = board.rcds.length > 0 || board.mainRcd.present;
  section(flow, "3. Si se va la luz", 110);
  flow.paragraph("Mire primero el cuadro: el interruptor que esté bajado dice qué ha pasado.", SIZE, { gap: 5 });
  list(
    flow,
    [
      {
        lead: "Está todo subido y no hay luz",
        body: `Puede ser un corte de la zona, o que el contador haya cortado al pasarse de la potencia contratada. Apague los aparatos que más gastan, baje el interruptor general, espere unos 10 segundos y vuelva a subirlo. Si sigue sin luz, llame a la distribuidora${distributor ? ` (${distributor})` : ""}: su teléfono de averías viene en la factura.`,
      },
      {
        lead: "Ha bajado un automático",
        body: "Ese circuito lleva demasiados aparatos a la vez o tiene un cortocircuito. Desenchufe o apague lo que tenga conectado y suba el automático una vez. Si se queda subido, vuelva a enchufar los aparatos uno a uno para saber cuál lo hace saltar. Si salta sin nada enchufado, déjelo bajado y llame a la empresa instaladora: el resto puede seguir funcionando.",
      },
      ...(hasRcd
        ? [
            {
              lead: "Ha bajado un diferencial",
              body: "La corriente se escapa por algún sitio. Baje los automáticos que dependen de él (mire la tabla), suba el diferencial y después los automáticos, uno a uno. El que lo haga saltar es el del fallo: déjelo bajado, desenchufe sus aparatos y pruebe otra vez. Si sigue saltando, no lo use y llame a la empresa instaladora.",
            },
          ]
        : []),
      {
        lead: "Ha bajado el interruptor general",
        body: `Hay demasiados aparatos a la vez${result.maxAdmissiblePowerW !== null ? ` (más de ${kilowatts(result.maxAdmissiblePowerW)})` : ""} o un cortocircuito. Apague los que más gastan y súbalo una vez.${/permanente/i.test(surgeProtector(dossier)) ? " También baja solo si la red da demasiada tensión: entonces espere unos minutos antes de subirlo." : ""} Si vuelve a bajar, llame a la empresa instaladora.`,
      },
    ],
    true,
  );
  flow.paragraph("No suba una y otra vez un interruptor que salta, no lo sujete ni lo puentee y no deje que le pongan uno de más amperios sin revisar los cables: son lo que evita un incendio o una descarga.", SIZE, { font: "bold" });
}

/** Qué hay que revisar, cada cuánto y quién. La última columna separa lo que pide la norma de lo que es un consejo. */
export function maintenanceRows(dossier: Dossier, documentation: DocumentationResult): string[][] {
  const { board, kind } = dossier;
  const rows: string[][] = [];
  if (board.rcds.length > 0 || board.mainRcd.present) {
    rows.push(["Pulsar el botón de prueba (T) de cada diferencial. Tiene que saltar; después se vuelve a subir. Si no salta, no protege: llame a la empresa instaladora.", "Al menos una vez al mes", "El titular", "Recomendación"]);
  }
  if (surgeProtector(dossier)) {
    rows.push(["Mirar el indicador del protector contra sobretensiones. Si señala que está agotado, normalmente en rojo, hay que cambiarlo.", "Una vez al mes y después de una tormenta", "El titular", "Recomendación"]);
  }
  rows.push([
    `Medir la resistencia de la toma de tierra, con el terreno seco, y arreglar lo que falle.${kind === "dwelling" ? " En un piso suele ser la del edificio: la encarga la comunidad." : ""} Si el terreno conserva mal los electrodos, se destapan para verlos cada ${EARTH_REVIEW.uncoverElectrodesYears} años.`,
    "Al menos una vez al año",
    "Personal técnicamente competente",
    EARTH_REVIEW.reference,
  ]);
  const inspection = "Inspección periódica de la instalación.";
  const body = "Un organismo de control";
  const rule = "ITC-BT-05, apdo. 4.2";
  if (documentation.inspection.required) {
    rows.push([inspection, `Cada ${PERIODIC_INSPECTION_YEARS} años`, body, rule]);
  } else if (kind === "commonServices") {
    rows.push([`${inspection} Es obligatoria si la potencia total instalada del edificio pasa de ${COMMON_AREAS_MIN_POWER_KW} kW.`, `Cada ${COMMON_AREAS_INSPECTION_YEARS} años`, body, rule]);
  } else {
    rows.push([`${inspection} El reglamento no la exige en esta instalación mientras no cambie; su comunidad autónoma puede pedir otras revisiones.`, "No obligatoria", body, rule]);
  }
  const manual = ["Lo que diga su manual", "Lo que diga su manual", "Manual"];
  if (dossier.supply.inverterKw !== null) rows.push(["Revisar el inversor y los paneles solares como pide su fabricante.", ...manual]);
  if (dossier.ev.present) rows.push(["Revisar el punto de recarga del coche como pide su fabricante.", ...manual]);
  return rows;
}

function safeUse(dossier: Dossier): string[] {
  const outdoor = dossier.kind === "outdoorLighting";
  return [
    "No cambie ni amplíe la instalación por su cuenta. Lo hace una empresa instaladora, que después pone al día estos papeles (REBT, art. 20).",
    "Antes de cambiar una bombilla o de limpiar una lámpara o un enchufe, baje el automático de ese circuito y compruebe que se ha quedado sin luz.",
    ...(outdoor
      ? ["No abra las arquetas, las cajas ni las puertas de las columnas: dentro hay tensión aunque las luces estén apagadas."]
      : [
          "No conecte una regleta a otra, ni estufas, hornos, lavadoras o calentadores a una regleta.",
          `Use los aparatos con las manos secas y lejos del agua.${dossier.bathroom.present ? " En el baño, no tenga ninguno enchufado al alcance de la bañera o de la ducha." : ""}`,
          "No use aparatos con el cable pelado o el enchufe roto, y desenchufe tirando de la clavija, no del cable.",
          "Antes de taladrar, mire en el croquis por dónde van los tubos. El recorrido es aproximado: use además un detector de cables.",
        ]),
    "Deje el cuadro siempre a mano: sin muebles delante, sin taparlo y con los rótulos de los circuitos puestos.",
    ...(dossier.supply.inverterKw !== null ? ["Bajar el interruptor general no deja sin tensión los cables que vienen de los paneles solares: mientras haya sol, no los toque."] : []),
  ];
}

/** Recuadros para dejar constancia de la entrega: la empresa y el titular. */
function deliveryBoxes(flow: Flow): void {
  const height = 60;
  section(flow, "6. Entrega", height + 58);
  flow.paragraph("El titular recibe estas instrucciones, con el esquema unifilar y el croquis del trazado que van detrás, junto con el certificado de la instalación.", SIZE, { gap: 6 });
  const gap = 12;
  const width = (flow.contentWidth - gap) / 2;
  const boxes = ["Por la empresa instaladora: firma y sello", "El titular: nombre, fecha y firma"];
  boxes.forEach((label, index) => {
    const x = flow.left + index * (width + gap);
    flow.add({ kind: "rect", x, y: flow.y, w: width, h: height, stroke: LIGHT, width: 0.8 }, text(x + 6, flow.y + 12, label, 8, { color: GREY }));
  });
  flow.space(height + 4);
}

/**
 * Las instrucciones para el titular, con su esquema unifilar y su croquis. Sin
 * dibujo en el expediente, el croquis va en una hoja cuadriculada para hacerlo
 * a mano: la norma lo pide siempre.
 */
export function buildUserInstructions(dossier: Dossier, result: DossierResult, documentation: DocumentationResult, options: SheetOptions = {}): DocFile {
  const { supply, installer, board } = dossier;
  const flow = new Flow({
    width: A4.width,
    height: A4.height,
    margin: MARGIN,
    footer: MARGIN + 14,
    label: INSTRUCTIONS_TITLE,
    decorate: decorate(INSTRUCTIONS_TITLE, "Anexo de información al usuario del certificado de instalación (REBT, art. 19)", dossier, options, ""),
  });

  flow.space(4);
  flow.paragraph(
    dossier.work === "new"
      ? "Aquí se explica cómo usar y cuidar esta instalación eléctrica. Guarde estas hojas con el certificado: le servirán si un día se amplía, se repara o se inspecciona."
      : `Aquí se explica cómo usar y cuidar esta instalación eléctrica después de su ${WORK_NAMES[dossier.work].toLowerCase()}. Estas hojas completan las instrucciones que ya tenía, que siguen valiendo para lo que no ha cambiado: guárdelas juntas, con el certificado.`,
    SIZE,
  );
  flow.space(3);
  dangerBox(flow);

  section(flow, "1. Datos de la instalación");
  flow.fields(
    [
      { label: "Emplazamiento", value: siteLine(dossier), span: 4 },
      { label: "Instalación", value: [KIND_NAMES[dossier.kind], dossier.site.use.trim()].filter((part, index, all) => part && all.indexOf(part) === index).join(" · "), span: 2 },
      { label: "Dónde está el cuadro", value: board.location, span: 2 },
      { label: "Suministro", value: supply.lineType === "singlePhase" ? "Monofásico, 230 V" : "Trifásico, 230/400 V" },
      { label: "Potencia máxima que admite", value: result.maxAdmissiblePowerW !== null ? kilowatts(result.maxAdmissiblePowerW) : "" },
      { label: "Distribuidora", value: supply.distributor, span: 2 },
      { label: "Empresa instaladora", value: installer.company.trim() || installer.installerName, span: 2 },
      { label: "Teléfono", value: installer.phone },
      { label: "Correo", value: installer.email },
      { label: "N.º de empresa instaladora", value: installer.registration, span: 2 },
      { label: "Fecha", value: formatDate(dossier.signature.date), span: 2 },
    ],
    4,
  );

  boardSection(flow, dossier, result);
  outageSection(flow, dossier, result);

  section(flow, "4. Mantenimiento", 110);
  flow.paragraph("El titular es quien debe mantener la instalación en buen estado (REBT, art. 20).", SIZE, { gap: 5 });
  const maintenance = maintenanceRows(dossier, documentation);
  flow.table(
    [
      { header: "Qué", weight: 4.2 },
      { header: "Cada cuánto", weight: 1.5 },
      { header: "Quién", weight: 1.5 },
      { header: "Norma", weight: 1.3 },
    ],
    maintenance,
    { size: 9, headerSize: 7.5 },
  );

  section(flow, "5. Para usarla con seguridad");
  list(flow, safeUse(dossier).map((body) => ({ body })));

  deliveryBoxes(flow);

  const annex: SheetOptions = { ...options, annexTo: ANNEX };
  const sketch = buildSketchSheets(dossier, annex) ?? buildBlankSketch(dossier, annex);
  return {
    title: INSTRUCTIONS_TITLE,
    fileName: "instrucciones-de-uso",
    pages: [...flow.pages, ...buildUnifilarSheets(dossier, result, annex).pages, ...sketch.pages],
  };
}
