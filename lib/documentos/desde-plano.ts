// Rellena un expediente de /documentos con lo medido en /planos: tipo de
// instalación, superficie, grado de electrificación, potencia prevista,
// derivación individual, diferenciales y circuitos con su longitud, sección,
// tubo, automático y puntos.
//
// Lo que no sale del plano (titular, dirección, empresa distribuidora, puesta
// a tierra, verificaciones...) se deja como estaba en el borrador. La empresa
// instaladora, si está vacía, se toma de la guardada en la cuenta («Tu logo y
// tu empresa»). Devuelve también la lista de lo que ha cambiado, para
// enseñarla.

import { usualRcdRating } from "@/lib/calc/reparto-diferenciales";
import { fillInstaller, type Brand } from "@/lib/marca/marca";
import { DWELLING_RCD, NOMINAL_VOLTAGE } from "@/lib/normativa/rebt";
import { nextBreaker } from "@/lib/presupuesto/presupuesto";
import type { PlanExtract } from "@/lib/planos/extracto";
import { fitUnitSketches, type PlanSketch } from "@/lib/planos/lamina/boceto";
import { assignDwellingRcds, dwellingCircuit, emptyDossier, newRcd } from "./expediente";
import type { Circuit, Dossier, InstallationKind, Rcd } from "./tipos";

export interface PlanImport {
  dossier: Dossier;
  /** Frases cortas con lo que se ha rellenado. */
  filled: string[];
  /** Cosas que conviene revisar a mano. */
  review: string[];
}

/** Cable de partida de los circuitos de un local de pública concurrencia (ITC-BT-28, apdo. 4: no propagador del incendio y con baja emisión de humos). */
const PUBLIC_PREMISES_CABLE = "ES07Z1-K (AS)";

/** Cable con el que /planos dimensiona la derivación individual (ITC-BT-15, apdo. 3: no propagador del incendio y con baja emisión de humos). */
const DEFAULT_DI_CABLE = "ES07Z1-K (AS)";

const KIND_OF_UNIT: Record<PlanExtract["unitType"], InstallationKind> = {
  dwelling: "dwelling",
  premises: "premises",
  office: "premises",
  garage: "garageNatural",
  common: "commonServices",
};

const USE_OF_UNIT: Record<PlanExtract["unitType"], string> = {
  dwelling: "Vivienda",
  premises: "Local comercial",
  office: "Oficina",
  garage: "Aparcamiento",
  common: "Servicios generales",
};

/** Usos que pone el expediente por su cuenta: si el borrador tiene uno de estos, se puede cambiar sin perder nada escrito a mano. */
const AUTOMATIC_USES = new Set(["", ...Object.values(USE_OF_UNIT)]);

const number = (value: number, decimals = 0) => value.toLocaleString("es-ES", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

/** Nombre de estancia como frase: «DORMITORIO PRINCIPAL» → «Dormitorio principal» (lo escrito con minúsculas se deja). */
function roomText(name: string): string {
  const text = name.trim().replace(/\s+/g, " ");
  if (text !== text.toUpperCase()) return text;
  const lower = text.toLocaleLowerCase("es-ES");
  return lower.charAt(0).toLocaleUpperCase("es-ES") + lower.slice(1);
}

export interface PlanImportOptions {
  /** Empresa guardada en la cuenta: rellena la empresa instaladora y el lugar de la firma si están vacíos. */
  brand?: Brand | null;
  /** Dibujo de cada planta de la unidad, para el croquis del trazado. */
  sketches?: ReadonlyArray<PlanSketch>;
}

/**
 * Pasa el resumen de un plano a un expediente. `base` es el borrador que ya
 * había (con el titular y el instalador escritos); si no se da, se parte de
 * uno en blanco.
 */
export function dossierFromPlan(extract: PlanExtract, base: Dossier = emptyDossier(), options: PlanImportOptions = {}): PlanImport {
  const dossier = structuredClone(base);
  const filled: string[] = [];
  const review: string[] = [];
  const isDwelling = extract.unitType === "dwelling";
  // Para encontrar después el presupuesto que sale del mismo plano
  dossier.plan = { createdAt: extract.createdAt, unitName: extract.unitName, files: extract.files.join(", ").slice(0, 400) };

  // ----- Tipo de instalación y emplazamiento -----
  const kind: InstallationKind = extract.publicConcurrence ? "publicPremises" : KIND_OF_UNIT[extract.unitType];
  // Una vivienda unifamiliar no se distingue en el plano: si el borrador ya lo decía, se respeta
  if (!(kind === "dwelling" && dossier.kind === "detachedDwelling")) dossier.kind = kind;
  // En una vivienda no se enseña esta casilla: marcada en el borrador, seguiría contando
  if (isDwelling) dossier.fireRisk = false;
  filled.push(`Tipo de instalación: ${USE_OF_UNIT[extract.unitType].toLowerCase()}${extract.publicConcurrence ? " de pública concurrencia" : ""}.`);
  if (AUTOMATIC_USES.has(dossier.site.use.trim())) dossier.site.use = USE_OF_UNIT[extract.unitType];
  dossier.site.surfaceM2 = Math.round(extract.areaM2 * 100) / 100;
  filled.push(`Superficie útil: ${number(extract.areaM2, 2)} m².`);
  if (extract.occupancy !== null && !isDwelling) {
    dossier.site.capacity = `${extract.occupancy} personas`;
    filled.push(`Aforo: ${extract.occupancy} personas (ocupación según la ITC-BT-28).`);
  }

  // ----- Suministro -----
  const threePhase = extract.individualLine?.phases === 3;
  dossier.supply.lineType = threePhase ? "threePhase" : "singlePhase";
  if (extract.dwelling) {
    dossier.supply.grade = extract.dwelling.grade;
    filled.push(`Grado de electrificación: ${extract.dwelling.gradeName.toLowerCase()} (ITC-BT-25).`);
  }
  if (extract.plannedPowerW !== null) {
    dossier.supply.plannedPowerW = extract.plannedPowerW;
    filled.push(`Potencia prevista: ${number(extract.plannedPowerW)} W (ITC-BT-10).`);
  } else {
    review.push("El plano no da la potencia prevista: escríbela en «Suministro».");
  }

  // ----- Derivación individual -----
  const line = extract.individualLine;
  if (line) {
    const di = dossier.link.di;
    di.lineType = threePhase ? "threePhase" : "singlePhase";
    di.lengthM = line.lengthM;
    di.sectionMm2 = line.sectionMm2;
    di.conduitMm = line.conduitMm;
    di.powerW = line.powerW !== null ? Math.round(line.powerW) : di.powerW;
    if (!di.system.trim()) di.system = "Tubo empotrado";
    if (!di.cable.trim()) di.cable = DEFAULT_DI_CABLE;
    filled.push(`Derivación individual: ${number(line.lengthM, 1)} m, ${number(line.sectionMm2)} mm² y tubo de ${line.conduitMm} mm.`);
    if (di.protectionA === null) review.push("Pon el fusible de la derivación individual (en «Instalación de enlace»).");
  } else {
    review.push("En un plano de una sola vivienda o local no se mide la derivación individual: escribe su longitud y sección.");
  }

  // ----- Interruptor general -----
  // El del grado en viviendas; en locales, el normalizado que deja pasar la potencia prevista
  const voltage = threePhase ? Math.sqrt(3) * NOMINAL_VOLTAGE.threePhase : NOMINAL_VOLTAGE.singlePhase;
  const mainBreakerA = extract.dwelling?.mainBreakerA ?? (extract.plannedPowerW !== null ? nextBreaker(extract.plannedPowerW / voltage) : null);
  if (mainBreakerA !== null) dossier.board.mainBreakerA = mainBreakerA;

  // ----- Diferenciales -----
  // Viviendas: los que pide la ITC-BT-25. Locales: el mismo criterio de un diferencial por cada cinco circuitos, como punto de partida
  const rcdCount = Math.max(1, extract.dwelling?.rcdCount ?? Math.ceil(extract.circuits.length / DWELLING_RCD.circuitsPerRcd));
  const rcdRatingA = usualRcdRating(dossier.board.mainBreakerA);
  const keepType = dossier.board.rcds[0]?.type;
  const rcds: Rcd[] = Array.from({ length: rcdCount }, (_, index) => {
    const rcd = newRcd(`id${index + 1}`, rcdRatingA);
    if (keepType) rcd.type = keepType;
    return rcd;
  });
  dossier.board.rcds = rcds;
  if (extract.panelRoom && !dossier.board.location.trim()) {
    // Como en la memoria: «Pasillo, a 1,6 m del suelo» (la altura es la que se usó para medir el cable)
    const height = extract.panelHeightM ? `, a ${number(extract.panelHeightM, extract.panelHeightM % 1 === 0 ? 0 : 1)} m del suelo` : "";
    dossier.board.location = `${roomText(extract.panelRoom)}${height}`;
    filled.push(`Situación del cuadro: ${dossier.board.location.charAt(0).toLowerCase()}${dossier.board.location.slice(1)}, donde está dibujado en el plano.`);
  }
  filled.push(`Cuadro: ${rcdCount} ${rcdCount === 1 ? "diferencial" : "diferenciales"} de ${rcdRatingA} A y 30 mA${mainBreakerA !== null ? ` e interruptor general de ${mainBreakerA} A` : ""}.`);
  if (!extract.dwelling) review.push("Revisa el interruptor general: en locales y oficinas se ha elegido el que deja pasar la potencia prevista, y depende de la potencia que se contrate.");

  // ----- Circuitos -----
  // Viviendas: lavadora, calefacción, aire y secadora juntos en el último diferencial. Locales: por turnos
  const rcdOf = isDwelling
    ? assignDwellingRcds(extract.circuits.map((source) => source.baseCode), rcds.map((rcd) => rcd.id))
    : extract.circuits.map((_, index) => rcds[index % rcds.length].id);
  const circuits: Circuit[] = extract.circuits.map((source, index) => {
    const circuit = dwellingCircuit(source.baseCode, {
      id: `p${index + 1}`,
      label: source.code,
      points: Math.max(1, source.points),
      lengthM: source.farthestM,
      rcdId: rcdOf[index],
    });
    if (!isDwelling) {
      circuit.name = source.name;
      circuit.dwellingCode = null;
    }
    circuit.use = source.use;
    circuit.sectionMm2 = source.sectionMm2;
    circuit.protectionA = source.breakerA;
    circuit.conduitMm = source.conduitMm;
    if (kind === "publicPremises") circuit.cable = PUBLIC_PREMISES_CABLE;
    return circuit;
  });
  dossier.circuits = circuits;
  const raised = extract.circuits.filter((circuit) => circuit.sectionRaised).map((circuit) => circuit.code);
  filled.push(
    `${circuits.length} circuitos con su longitud hasta el punto más alejado, sección, tubo, automático y puntos${raised.length > 0 ? ` (${raised.join(", ")} con la sección subida por la caída de tensión)` : ""}.`,
  );
  if (!isDwelling) {
    review.push("La potencia de cada circuito de un local sale de los factores de la tabla 1 de la ITC-BT-25 como punto de partida: pon la de los receptores reales.");
  }

  // ----- Baño (ITC-BT-27) -----
  const bathrooms = extract.rooms.filter((room) => room.type === "bathroom" && (isDwelling || /ba[ñn]o|ducha/i.test(room.name)));
  if (bathrooms.length > 0) {
    dossier.bathroom.present = true;
    filled.push(`Local con bañera o ducha: ${bathrooms.map((room) => room.name).join(", ")} (ITC-BT-27).`);
  }

  // ----- Recarga del vehículo eléctrico -----
  if ((extract.counts.ev ?? 0) > 0) {
    dossier.ev.present = true;
    filled.push("Hay un punto de recarga de vehículo eléctrico dibujado (ITC-BT-52).");
    review.push("Completa la potencia y el esquema de la recarga del vehículo eléctrico.");
  }

  // ----- Croquis -----
  const totalConduit = extract.circuits.reduce((sum, circuit) => sum + circuit.conduitOrderM, 0);
  const plan = extract.files.map((file) => `«${file}»`).join(", ");
  const note = `Trazado medido sobre el plano ${plan}${extract.copies > 1 ? ` (${extract.unitName}, una de ${extract.copies} iguales)` : ` (${extract.unitName})`}: ${number(totalConduit, 0)} m de tubo empotrado por el ${extract.routeLevel === "floor" ? "suelo" : "techo"} con un margen del ${number(extract.marginPercent)} %.`;
  if (!dossier.layoutNote.trim() || dossier.layoutNote.startsWith("Trazado medido sobre el plano")) {
    dossier.layoutNote = note;
    filled.push("Nota del croquis con el plano de origen y los metros de tubo.");
  }
  // El dibujo de otro plano no vale para este; el del mismo se conserva aunque esta vez no venga
  if (options.sketches && options.sketches.length > 0) {
    dossier.sketches = fitUnitSketches(options.sketches);
    filled.push("Croquis del trazado: la planta a escala con los mecanismos y el recorrido de cada circuito.");
  } else if (base.plan?.createdAt !== extract.createdAt) {
    dossier.sketches = [];
  }
  if (extract.copies > 1) review.push(`«${extract.unitName}» se repite ${extract.copies} veces: la memoria es de una; haz una por cada suministro.`);

  // ----- Empresa instaladora y lugar de la firma, de la cuenta -----
  const brand = options.brand ?? null;
  const installer = fillInstaller(dossier.installer, brand);
  if (installer.filled.length > 0) {
    dossier.installer = installer.installer;
    filled.push(`Empresa instaladora: la guardada en tu cuenta (${dossier.installer.company || dossier.installer.installerName}).`);
  }
  if (brand && brand.town.trim() !== "" && !dossier.signature.place.trim()) {
    dossier.signature.place = brand.town.trim();
    filled.push(`Lugar de la firma: ${dossier.signature.place}, el de tu empresa.`);
  }

  return { dossier, filled, review };
}
