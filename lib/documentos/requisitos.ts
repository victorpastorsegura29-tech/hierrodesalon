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
  /** Explicación en una frase. */
  reason: string;
}

export interface DocumentationResult {
  /** Documento técnico que corresponde. */
  document: "mtd" | "project";
  /** Grupos de la tabla en los que entra la instalación. */
  findings: GroupFinding[];
  /** Frase resumen. */
  summary: string;
  inspection: {
    required: boolean;
    /** Motivos, cada uno con su letra del apdo. 4.1 de la ITC-BT-05. */
    reasons: string[];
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
  const addGroup = (group: ProjectGroup, powerKw: number | null, powerName: string, forced?: { requiresProject: boolean; reason: string }) => {
    const { description, limit, limitText } = rule(group);
    if (forced) {
      findings.push({ group, description, limitText, powerKw, ...forced });
      return;
    }
    let requiresProject = false;
    let reason = "";
    if (limit.kind === "always") {
      requiresProject = true;
      reason = `Precisa proyecto siempre (${limitText.toLowerCase()}).`;
    } else if (limit.kind === "power") {
      if (powerKw === null) {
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
      reason = "Es una ampliación de un tipo de instalación que precisa proyecto siempre (ITC-BT-04, apdo. 3.2 a).";
    }
    findings.push({ group, description, limitText, powerKw, requiresProject, reason });
  };

  const planned = "potencia prevista";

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
      addGroup("g", plannedKw, planned);
      break;
    case "garageNatural": {
      const { description, limitText } = rule("h");
      const spaces = dossier.site.parkingSpaces;
      if (spaces === null) {
        pending.push("Falta el número de plazas del aparcamiento (más de 5 plazas precisa proyecto).");
        findings.push({ group: "h", description, limitText, powerKw: null, requiresProject: false, reason: "Falta el número de plazas." });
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
  if (dossier.fireRisk && dossier.kind !== "garageForced" && dossier.kind !== "garageNatural") addGroup("l", plannedKw, planned);

  for (const other of dossier.otherInstallations) {
    const group = OTHER_INSTALLATION_GROUP[other.type];
    if (!group) continue;
    if (findings.some((finding) => finding.group === group && finding.requiresProject)) continue;
    // Se compara la potencia de esa parte de la instalación; si no se ha escrito, la prevista
    const powerKw = other.powerKw ?? plannedKw;
    const powerName = other.powerKw !== null ? "potencia de esa instalación" : planned;
    const existing = findings.findIndex((finding) => finding.group === group);
    if (existing >= 0) findings.splice(existing, 1);
    addGroup(group, powerKw, powerName);
  }

  if (dossier.pool.present) addGroup("n", dossier.pool.powerKw ?? plannedKw, dossier.pool.powerKw !== null ? "potencia de la piscina o fuente" : planned);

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
    findings.push({ group: "z", description, limitText, powerKw: evKw, requiresProject: evRequiresProject, reason });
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

  // ----- Inspección inicial por organismo de control (ITC-BT-05, apdo. 4.1) -----
  const reasons: string[] = [];
  if (dossier.kind === "industry" && document === "project" && installedKw > INITIAL_INSPECTION.industrialWithProjectAboveKw) {
    reasons.push(`a) Instalación industrial que precisa proyecto, con más de ${INITIAL_INSPECTION.industrialWithProjectAboveKw} kW instalados.`);
  }
  if (dossier.kind === "publicPremises") reasons.push("b) Local de pública concurrencia.");
  const isGarage = dossier.kind === "garageForced" || dossier.kind === "garageNatural";
  if (dossier.fireRisk && !isGarage) reasons.push("c) Local con riesgo de incendio o explosión (si es de clase I).");
  if (isGarage) {
    const spaces = dossier.site.parkingSpaces;
    if (spaces === null) pending.push("Falta el número de plazas: los aparcamientos de 25 plazas o más pasan inspección inicial.");
    else if (spaces >= INITIAL_INSPECTION.fireRiskParkingFromSpaces) {
      reasons.push(`c) Aparcamiento de ${spaces} plazas (local con riesgo de incendio o explosión de clase I, de ${INITIAL_INSPECTION.fireRiskParkingFromSpaces} plazas o más).`);
    }
  }
  if (special.has("wet") && installedKw > INITIAL_INSPECTION.wetAboveKw) {
    reasons.push(`d) Local mojado con más de ${INITIAL_INSPECTION.wetAboveKw} kW instalados.`);
  }
  if (dossier.pool.present && dossier.pool.kind === "pool") {
    const poolKw = dossier.pool.powerKw ?? installedKw;
    if (poolKw > INITIAL_INSPECTION.poolAboveKw) reasons.push(`e) Piscina con más de ${INITIAL_INSPECTION.poolAboveKw} kW instalados.`);
  }
  const outdoorLighting = dossier.otherInstallations.find((other) => other.type === "outdoorLighting");
  const outdoorKw = dossier.kind === "outdoorLighting" ? installedKw : (outdoorLighting?.powerKw ?? null);
  if (outdoorKw !== null && outdoorKw > INITIAL_INSPECTION.outdoorLightingAboveKw) {
    reasons.push(`g) Alumbrado exterior con más de ${INITIAL_INSPECTION.outdoorLightingAboveKw} kW instalados.`);
  }
  if (dossier.ev.present && evRequiresProject) reasons.push("h) Recarga del vehículo eléctrico que requiere proyecto.");

  let summary: string;
  if (document === "project") {
    const groups = findings.filter((finding) => finding.requiresProject).map((finding) => finding.group);
    summary = `Precisa proyecto firmado por técnico titulado competente (ITC-BT-04, apdo. 3.1, ${groups.length === 1 ? "grupo" : "grupos"} ${groups.join(", ")}). La memoria técnica de diseño no basta.`;
  } else if (dossier.work === "modification") {
    summary =
      "Basta la memoria técnica de diseño, salvo que sea una modificación de importancia de una instalación que precisó proyecto (ITC-BT-04, apdos. 3.2 y 4).";
  } else {
    summary = "Basta la memoria técnica de diseño (ITC-BT-04, apdo. 4): la instalación no entra en ningún grupo que precise proyecto.";
  }

  return { document, findings, summary, inspection: { required: reasons.length > 0, reasons }, pending };
}
