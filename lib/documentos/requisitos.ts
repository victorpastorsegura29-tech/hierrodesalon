// Qué documentación pide la instalación: memoria técnica de diseño o
// proyecto (ITC-BT-04, apdo. 3), y si necesita inspección inicial de un
// organismo de control antes de ponerse en servicio (ITC-BT-05, apdo. 4.1).
//
// Función pura. Los límites salen de /lib/normativa/itc-bt-04.ts.

import { formatCompact } from "@/lib/formato";
import { OCCUPANCY_M2_PER_PERSON, PUBLIC_CONCURRENCE_OCCUPANCY } from "@/lib/normativa/edificios";
import {
  EV_PROJECT_LIMITS,
  EXTENSION_ALWAYS_PROJECT_GROUPS,
  INITIAL_INSPECTION,
  PROJECT_GROUPS,
  type ProjectGroup,
  type ProjectGroupRule,
} from "@/lib/normativa/itc-bt-04";
import type { Dossier, OtherInstallationType } from "./tipos";

/** Un grupo de la tabla del apdo. 3.1 que afecta a la instalación, con su resultado. */
export interface GroupFinding {
  group: ProjectGroup;
  /** Tipo de instalación, con las palabras de la tabla. */
  description: string;
  /** Límite de la tabla: "P > 20 kW". */
  limitText: string;
  /** Potencia con la que se ha comparado, en kW (si el límite es de potencia). */
  powerKw: number | null;
  requiresProject: boolean;
  /** Falta un dato para comparar con el límite: todavía no se sabe si pide proyecto. */
  undecided?: boolean;
  /** Explicación en una frase. */
  reason: string;
}

export interface DocumentationResult {
  /** Documento técnico que corresponde. */
  document: "mtd" | "project";
  /** Ningún grupo pide proyecto con lo que hay, pero a alguno le falta un dato para saberlo. */
  undecided: boolean;
  /** Grupos de la tabla en los que entra la instalación. */
  findings: GroupFinding[];
  /** Frase resumen. */
  summary: string;
  inspection: {
    required: boolean;
    /** Motivos, cada uno con su letra del apdo. 4.1 de la ITC-BT-05. */
    reasons: string[];
    /** No se puede descartar: falta un dato o hay que confirmarlo (se explica en `pending`). */
    unsure: boolean;
  };
  /** Datos que faltan para decidir con seguridad. */
  pending: string[];
}

function rule(group: ProjectGroup): ProjectGroupRule {
  const found = PROJECT_GROUPS.find((candidate) => candidate.group === group);
  if (!found) throw new Error(`Grupo ${group} sin definir en la ITC-BT-04`);
  return found;
}

function kw(value: number): string {
  return `${formatCompact(value, 2)} kW`;
}

/** Grupo de la tabla que corresponde a cada «otra instalación» del apartado C.13. */
const OTHER_INSTALLATION_GROUP: Partial<Record<OtherInstallationType, ProjectGroup>> = {
  outdoorLighting: "k",
  luminousSigns: "j",
  generating: "c",
  heatingCables: "c",
  waterPumps: "b",
};

/** Cómo se llama cada una al pedir su potencia. */
const OTHER_POWER_NAME: Partial<Record<OtherInstallationType, string>> = {
  outdoorLighting: "potencia del alumbrado exterior",
  generating: "potencia de los generadores o convertidores",
  heatingCables: "potencia de los cables calefactores",
  waterPumps: "potencia de las bombas de agua",
};

/**
 * Potencia de los generadores, en kW: la de «Generadores» de las otras
 * instalaciones o la del inversor de autoconsumo del suministro, la mayor de
 * las dos si están escritas ambas. `null` si no hay ninguna escrita.
 */
export function generatorKw(dossier: Dossier): number | null {
  const written = [dossier.supply.inverterKw, ...dossier.otherInstallations.filter((other) => other.type === "generating").map((other) => other.powerKw)];
  const powers = written.filter((power): power is number => power !== null && power > 0);
  return powers.length > 0 ? Math.max(...powers) : null;
}

/** La inspección inicial en una frase, para la pantalla y los documentos. */
export function inspectionSummary({ required, reasons, unsure }: DocumentationResult["inspection"]): string {
  if (required) return `Pasa inspección inicial de un organismo de control antes de la puesta en servicio (ITC-BT-05, apdo. 4.1): ${reasons.join(" ")}`;
  if (unsure) return "Queda por confirmar si pasa inspección inicial de un organismo de control (ITC-BT-05, apdo. 4.1).";
  return "No pasa inspección inicial de un organismo de control (ITC-BT-05, apdo. 4.1).";
}

/** Decide si la instalación precisa proyecto o basta la memoria, y si pasa inspección inicial. */
export function documentationFor(dossier: Dossier, installedPowerW: number): DocumentationResult {
  // «Potencia prevista o instalada» es un mismo concepto en el REBT (ITC-BT-01):
  // la del expediente y, si no se ha escrito, la suma de los receptores.
  const installedKw = installedPowerW / 1000;
  const plannedKw = installedKw > 0 ? installedKw : null;
  const findings: GroupFinding[] = [];
  const pending: string[] = [];
  const isExtension = dossier.work === "extension";

  /** Añade un grupo comparando la potencia que corresponda con su límite. */
  const addGroup = (group: ProjectGroup, powerKw: number | null, powerName: string, forced?: Pick<GroupFinding, "requiresProject" | "reason" | "undecided">) => {
    const { description, limit, limitText } = rule(group);
    if (forced) {
      findings.push({ group, description, limitText, powerKw, ...forced });
      return;
    }
    let requiresProject = false;
    let undecided = false;
    let reason = "";
    if (limit.kind === "always") {
      requiresProject = true;
      reason = `Precisa proyecto siempre (${limitText.toLowerCase()}).`;
    } else if (limit.kind === "power") {
      if (powerKw === null) {
        undecided = true;
        pending.push(`Falta la ${powerName} para comparar con el límite del grupo ${group} (${limitText}).`);
        reason = `Falta la ${powerName} para comparar con ${limitText}.`;
      } else if (powerKw > limit.aboveKw) {
        requiresProject = true;
        reason = `La ${powerName} (${kw(powerKw)}) supera los ${formatCompact(limit.aboveKw)} kW.`;
      } else {
        reason = `La ${powerName} (${kw(powerKw)}) no supera los ${formatCompact(limit.aboveKw)} kW.`;
      }
    }
    // Las ampliaciones de ciertos tipos piden proyecto siempre (apdo. 3.2 a)
    if (!requiresProject && isExtension && EXTENSION_ALWAYS_PROJECT_GROUPS.includes(group)) {
      requiresProject = true;
      undecided = false;
      reason = "Es una ampliación de un tipo de instalación que precisa proyecto siempre (ITC-BT-04, apdo. 3.2 a).";
    }
    findings.push({ group, description, limitText, powerKw, requiresProject, reason, ...(undecided ? { undecided } : {}) });
  };

  /**
   * Una parte de la instalación (piscina, alumbrado, bombas…). Sin su potencia
   * escrita, si la prevista entera no llega al límite, la parte tampoco; si
   * llega, no se sabe, y se pide el dato en lugar de darlo por hecho.
   */
  const addPart = (group: ProjectGroup, powerKw: number | null, powerName: string) => {
    const { limit } = rule(group);
    if (powerKw === null && plannedKw !== null && limit.kind === "power" && plannedKw <= limit.aboveKw) addGroup(group, plannedKw, planned);
    else addGroup(group, powerKw, powerName);
  };

  const planned = "potencia prevista";
  const isGarage = dossier.kind === "garageForced" || dossier.kind === "garageNatural";

  // La recarga que se monta en un aparcamiento existente de un edificio de viviendas no
  // necesita proyecto por ser un garaje, solo si entra en el grupo z (apdo. 3.1, al final)
  const evExemption =
    isGarage && dossier.ev.present && dossier.ev.existingResidentialGarage === true
      ? {
          requiresProject: false,
          reason: "Solo se instala la recarga, en un garaje que ya existe de un edificio de viviendas: el garaje no obliga a hacer proyecto (ITC-BT-04, apdo. 3.1).",
        }
      : undefined;

  // ----- Por la clase de instalación -----
  switch (dossier.kind) {
    case "dwelling":
    case "premises":
    case "commonServices":
      addGroup("e", plannedKw, planned);
      break;
    case "detachedDwelling":
      addGroup("f", plannedKw, planned);
      break;
    case "publicPremises":
      addGroup("i", plannedKw, planned);
      break;
    case "industry":
      addGroup("a", plannedKw, planned);
      break;
    case "garageForced":
      addGroup("g", plannedKw, planned, evExemption);
      break;
    case "garageNatural": {
      const { description, limitText } = rule("h");
      const spaces = dossier.site.parkingSpaces;
      if (evExemption) {
        addGroup("h", null, planned, evExemption);
      } else if (spaces === null) {
        pending.push("Falta el número de plazas del aparcamiento (más de 5 plazas precisa proyecto).");
        findings.push({ group: "h", description, limitText, powerKw: null, requiresProject: false, undecided: true, reason: "Falta el número de plazas." });
      } else {
        const requiresProject = spaces > 5;
        findings.push({
          group: "h",
          description,
          limitText,
          powerKw: null,
          requiresProject,
          reason: requiresProject ? `Tiene ${spaces} plazas: más de 5.` : `Tiene ${spaces} plazas: no pasa de 5.`,
        });
      }
      break;
    }
    case "outdoorLighting":
      addGroup("k", plannedKw, planned);
      break;
    case "temporaryWorks":
      addGroup("d", plannedKw, planned);
      break;
    case "other":
      break;
  }

  // ----- Por los locales especiales y las otras instalaciones -----
  const special = new Set(dossier.specialPremises.map((item) => item.type));
  if (special.has("humid") || special.has("dusty") || special.has("corrosion")) addGroup("b", plannedKw, planned);
  if (special.has("wet")) addGroup("c", plannedKw, planned);
  if (dossier.fireRisk && !isGarage) addGroup("l", plannedKw, planned);

  const isDwelling = dossier.kind === "dwelling" || dossier.kind === "detachedDwelling";
  for (const other of dossier.otherInstallations) {
    const group = OTHER_INSTALLATION_GROUP[other.type];
    if (!group) continue;
    // El grupo c excluye los conductores de caldeo de las viviendas
    if (other.type === "heatingCables" && isDwelling) continue;
    if (findings.some((finding) => finding.group === group && finding.requiresProject)) continue;
    const powerName = OTHER_POWER_NAME[other.type] ?? "potencia de esa instalación";
    const existing = findings.findIndex((finding) => finding.group === group);
    const [before] = existing >= 0 ? findings.splice(existing, 1) : [];
    if (other.type === "generating") {
      // Un generador no es una carga: su potencia no tiene que ver con la prevista
      addGroup(group, generatorKw(dossier), powerName);
    } else {
      addPart(group, other.powerKw, powerName);
    }
    // Queda un resultado por grupo: el que más pide
    if (before?.undecided && !findings[findings.length - 1].requiresProject) findings[findings.length - 1] = before;
  }

  // Inversor de autoconsumo escrito en el suministro sin marcar «Generadores» en las otras instalaciones
  const { inverterKw } = dossier.supply;
  const generatorLimit = rule("c").limit;
  if (
    inverterKw !== null &&
    generatorLimit.kind === "power" &&
    inverterKw > generatorLimit.aboveKw &&
    !dossier.otherInstallations.some((other) => other.type === "generating") &&
    !findings.some((finding) => finding.group === "c" && finding.requiresProject)
  ) {
    const existing = findings.findIndex((finding) => finding.group === "c");
    if (existing >= 0) findings.splice(existing, 1);
    addGroup("c", inverterKw, "potencia del inversor");
  }

  if (dossier.pool.present) addPart("n", dossier.pool.powerKw, "potencia de la piscina o fuente");

  // ----- Recarga del vehículo eléctrico (grupo z) -----
  let evRequiresProject = false;
  if (dossier.ev.present) {
    const evKw = dossier.ev.powerKw;
    const description = "Infraestructura para la recarga del vehículo eléctrico";
    let reason: string;
    let limitText = `P > ${EV_PROJECT_LIMITS.generalAboveKw} kW`;
    if (dossier.ev.mode4) {
      evRequiresProject = true;
      limitText = "Modo de carga 4: sin límite";
      reason = "Incluye estaciones de recarga previstas para el modo de carga 4.";
    } else if (evKw === null) {
      pending.push("Falta la potencia de la recarga del vehículo eléctrico.");
      reason = "Falta la potencia de la recarga.";
    } else if (dossier.ev.outdoor && evKw > EV_PROJECT_LIMITS.outdoorAboveKw) {
      evRequiresProject = true;
      limitText = `En el exterior: P > ${EV_PROJECT_LIMITS.outdoorAboveKw} kW`;
      reason = `Recarga en el exterior de ${kw(evKw)}: supera los ${EV_PROJECT_LIMITS.outdoorAboveKw} kW.`;
    } else if (evKw > EV_PROJECT_LIMITS.generalAboveKw) {
      evRequiresProject = true;
      reason = `Recarga de ${kw(evKw)}: supera los ${EV_PROJECT_LIMITS.generalAboveKw} kW.`;
    } else {
      if (dossier.ev.outdoor) limitText = `En el exterior: P > ${EV_PROJECT_LIMITS.outdoorAboveKw} kW`;
      reason = `Recarga de ${kw(evKw)}: no supera el límite.`;
    }
    const undecided = !evRequiresProject && evKw === null;
    findings.push({ group: "z", description, limitText, powerKw: evKw, requiresProject: evRequiresProject, reason, ...(undecided ? { undecided } : {}) });
  }

  // ----- Local que podría ser de pública concurrencia por su ocupación (ITC-BT-28, apdo. 1) -----
  if (dossier.kind === "premises" && dossier.site.surfaceM2 !== null) {
    const people = Math.floor(dossier.site.surfaceM2 / OCCUPANCY_M2_PER_PERSON);
    if (people > PUBLIC_CONCURRENCE_OCCUPANCY.commercialAndOffices) {
      pending.push(
        `Con ${formatCompact(dossier.site.surfaceM2)} m² la ocupación prevista sería de ${people} personas (una por cada ${formatCompact(OCCUPANCY_M2_PER_PERSON)} m² de superficie útil, sin pasillos, vestíbulos ni servicios). Un comercio o una oficina con público de más de ${PUBLIC_CONCURRENCE_OCCUPANCY.commercialAndOffices} personas es local de pública concurrencia (ITC-BT-28, apdo. 1): precisa proyecto e inspección inicial. Si es el caso, cambia la clase de instalación.`,
      );
    }
  }

  const document: DocumentationResult["document"] = findings.some((finding) => finding.requiresProject) ? "project" : "mtd";
  const undecided = document === "mtd" && findings.some((finding) => finding.undecided);

  // ----- Inspección inicial por organismo de control (ITC-BT-05, apdo. 4.1) -----
  const reasons: string[] = [];
  // Sin la potencia, no se pueden descartar los casos que dependen de ella
  let unsure = plannedKw === null && (dossier.kind === "industry" || dossier.kind === "outdoorLighting" || special.has("wet"));
  if (dossier.kind === "industry" && document === "project" && installedKw > INITIAL_INSPECTION.industrialWithProjectAboveKw) {
    reasons.push(`a) Instalación industrial que precisa proyecto, con más de ${INITIAL_INSPECTION.industrialWithProjectAboveKw} kW instalados.`);
  }
  if (dossier.kind === "publicPremises") reasons.push("b) Local de pública concurrencia.");
  if (dossier.fireRisk && !isGarage) reasons.push("c) Local con riesgo de incendio o explosión (si es de clase I).");
  if (isGarage) {
    const spaces = dossier.site.parkingSpaces;
    if (evExemption) {
      if (spaces === null || spaces >= INITIAL_INSPECTION.fireRiskParkingFromSpaces) {
        unsure = true;
        pending.push(
          `Los aparcamientos de ${INITIAL_INSPECTION.fireRiskParkingFromSpaces} plazas o más pasan inspección inicial (ITC-BT-05, apdo. 4.1 c), y la norma no aclara si también cuando solo se monta la recarga en uno que ya existe: confírmalo con tu comunidad autónoma.`,
        );
      }
    } else if (spaces === null) {
      unsure = true;
      pending.push("Falta el número de plazas: los aparcamientos de 25 plazas o más pasan inspección inicial.");
    } else if (spaces >= INITIAL_INSPECTION.fireRiskParkingFromSpaces) {
      reasons.push(`c) Aparcamiento de ${spaces} plazas (local con riesgo de incendio o explosión de clase I, de ${INITIAL_INSPECTION.fireRiskParkingFromSpaces} plazas o más).`);
    }
  }
  if (special.has("wet") && installedKw > INITIAL_INSPECTION.wetAboveKw) {
    reasons.push(`d) Local mojado con más de ${INITIAL_INSPECTION.wetAboveKw} kW instalados.`);
  }
  if (dossier.pool.present && dossier.pool.kind === "pool") {
    const poolKw = dossier.pool.powerKw;
    if (poolKw === null) unsure ||= plannedKw === null || plannedKw > INITIAL_INSPECTION.poolAboveKw;
    else if (poolKw > INITIAL_INSPECTION.poolAboveKw) reasons.push(`e) Piscina con más de ${INITIAL_INSPECTION.poolAboveKw} kW instalados.`);
  }
  const outdoorLighting = dossier.otherInstallations.find((other) => other.type === "outdoorLighting");
  if (outdoorLighting && outdoorLighting.powerKw === null && (plannedKw === null || plannedKw > INITIAL_INSPECTION.outdoorLightingAboveKw)) unsure = true;
  const outdoorKw = dossier.kind === "outdoorLighting" ? installedKw : (outdoorLighting?.powerKw ?? null);
  if (outdoorKw !== null && outdoorKw > INITIAL_INSPECTION.outdoorLightingAboveKw) {
    reasons.push(`g) Alumbrado exterior con más de ${INITIAL_INSPECTION.outdoorLightingAboveKw} kW instalados.`);
  }
  if (dossier.ev.present && evRequiresProject) reasons.push("h) Recarga del vehículo eléctrico que requiere proyecto.");

  if (dossier.ev.present && dossier.ev.powerKw === null && !evRequiresProject) unsure = true;

  let summary: string;
  if (document === "project") {
    const groups = findings.filter((finding) => finding.requiresProject).map((finding) => finding.group);
    summary = `Precisa proyecto firmado por técnico titulado competente (ITC-BT-04, apdo. 3.1, ${groups.length === 1 ? "grupo" : "grupos"} ${groups.join(", ")}). La memoria técnica de diseño no basta.`;
  } else if (undecided) {
    summary = "Con los datos escritos basta la memoria técnica de diseño (ITC-BT-04, apdo. 4), pero falta alguno para confirmarlo.";
  } else if (dossier.work === "modification") {
    summary =
      "Basta la memoria técnica de diseño, salvo que sea una modificación de importancia de una instalación que precisó proyecto (ITC-BT-04, apdos. 3.2 y 4).";
  } else {
    summary = "Basta la memoria técnica de diseño (ITC-BT-04, apdo. 4): la instalación no entra en ningún grupo que precise proyecto.";
  }

  return { document, undecided, findings, summary, inspection: { required: reasons.length > 0, reasons, unsure }, pending };
}
