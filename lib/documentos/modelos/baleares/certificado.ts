// Certificado de instalación de las Illes Balears (02.030): escribe los datos
// del expediente sobre el modelo normalizado de la UDIT (ver origen.ts), cada
// uno dentro de su casilla.
//
// El modelo pide un código de actividad (A), los códigos de las instalaciones
// específicas (G) y el grupo de tramitación. Salen del documento DO-11-10/20
// («Grupos de tramitación»); si algún código no se puede saber con el
// expediente, se deja en blanco y se avisa.

import { circuitLoad, hasEvCharging, isDwelling, type DossierResult } from "../../calculo";
import type { FieldTextOptions, FormField } from "../../pagina";
import type { Dossier } from "../../tipos";
import { kw } from "../comunes";
import { certificateFile, formWriter, publicUse, signatureParts, siteUse, verificationRemarks, type CertificateResult } from "../impreso";
import { CERT_BALEARES_FIELDS as F } from "./cert-campos";
import { CERT_BALEARES_FILES, CERT_BALEARES_SOURCE } from "./origen";

/** Grupo de tramitación: el 1 es el más exigente. */
type Group = 1 | 2 | 3;

export interface BalearesCodes {
  /** Código de la actividad, o vacío si no se sabe. */
  activity: string;
  /** Códigos de las instalaciones específicas, sin la «G.» que ya trae impresa el modelo. */
  specific: string[];
  /** El más exigente de todos, o `null` si falta algún dato para saberlo. */
  group: Group | null;
  /** Lo que no se ha podido clasificar, en palabras. */
  pending: string[];
}

/** Actividad y su grupo según la potencia prevista o instalada, en kW. */
function activityCode(dossier: Dossier, powerKw: number | null): { code: string; group: Group | null; pending?: string } {
  const upTo = (limit: number): Group | null => (powerKw === null ? null : powerKw > limit ? 2 : 3);
  const { parkingSpaces, use } = dossier.site;
  const noSpaces = "el código del aparcamiento (falta el n.º de plazas)";
  switch (dossier.kind) {
    case "dwelling":
    case "detachedDwelling":
      return { code: "A.02", group: upTo(50) };
    case "premises":
      return { code: "A.03", group: upTo(50) };
    case "commonServices":
      return { code: "A.01", group: upTo(100) };
    case "garageForced":
      if (parkingSpaces === null) return { code: "A.04.01", group: null, pending: noSpaces };
      return parkingSpaces < 25 ? { code: "A.04.01.01", group: 2 } : { code: "A.04.01.02", group: 1 };
    case "garageNatural":
      if (parkingSpaces === null) return { code: "A.04.02", group: null, pending: noSpaces };
      if (parkingSpaces <= 5) return { code: "A.04.02.01", group: 3 };
      return parkingSpaces < 25 ? { code: "A.04.02.02", group: 2 } : { code: "A.04.02.03", group: 1 };
    case "publicPremises": {
      const known = publicUse(use);
      const code = known === "bar" ? "A.05.02" : known === "hotel" || known === "hostel" ? "A.05.01" : known === "nursery" ? "A.05.08" : "A.05";
      return { code, group: 1, pending: known ? undefined : "el tipo de local de pública concurrencia (A.05.01 a A.05.10)" };
    }
    case "temporaryWorks":
      return { code: "A.07.01", group: upTo(50) };
    case "industry":
      // Cada industria tiene su fila y sus límites
      return { code: "A.10", group: null, pending: "el tipo de industria (A.10.01 a A.10.17), del que depende el grupo" };
    case "outdoorLighting":
    case "other":
      return { code: "A.11.04", group: upTo(50) };
  }
}

/** Códigos y grupo de tramitación de la instalación (DO-11-10/20). */
export function balearesCodes(dossier: Dossier, installedPowerW: number): BalearesCodes {
  const powerKw = installedPowerW > 0 ? installedPowerW / 1000 : null;
  const activity = activityCode(dossier, powerKw);
  const specific: string[] = [];
  const groups: Array<Group | null> = [activity.group];
  const pending = activity.pending ? [activity.pending] : [];
  if (powerKw === null) pending.push("la potencia de la instalación");

  /** Código con tramos de potencia: [más de estos kW, grupo], del más exigente al menos. */
  const bracket = (code: string, name: string, kwValue: number | null, limits: ReadonlyArray<readonly [number, Group]>) => {
    if (kwValue === null) {
      pending.push(`la potencia de ${name} (G.${code})`);
      groups.push(null);
      return;
    }
    const group = limits.find(([above]) => kwValue > above)?.[1] ?? 3;
    specific.push(`${code}.${group}`);
    groups.push(group);
  };

  // Las potencias propias de cada instalación específica; en los locales especiales vale la de toda la instalación
  const other = (type: Dossier["otherInstallations"][number]["type"]) => dossier.otherInstallations.filter((item) => item.type === type);
  const otherKw = (items: Dossier["otherInstallations"]) => (items.some((item) => item.powerKw === null) ? null : items.reduce((sum, item) => sum + (item.powerKw ?? 0), 0));
  const pumps = other("waterPumps");
  if (pumps.length > 0) bracket("01", "las bombas de agua", otherKw(pumps), [[10, 2]]);
  const { inverterKw } = dossier.supply;
  const solar = (inverterKw ?? 0) > 0;
  if (solar) bracket("02.02", "la instalación fotovoltaica", inverterKw, [[10, 2]]);
  const generating = other("generating");
  if (generating.length > 0) {
    // Todos los tipos tienen el mismo límite. Con inversor puede ser la misma instalación u otra: no se sabe la suma
    pending.push(solar ? "si la otra instalación generadora es distinta de la fotovoltaica (entonces lleva también su código y el genérico G.02)" : "el tipo de instalación generadora (G.02.01 a G.02.04)");
    const generatingKw = otherKw(generating);
    groups.push(solar || generatingKw === null ? null : generatingKw > 10 ? 2 : 3);
  }
  // Ferias y uso agrícola son una actividad (A), no una instalación específica (G): se avisa y cuenta su grupo
  for (const [type, name] of [["fairs", "una instalación temporal para ferias (A.07.02)"], ["agricultural", "un uso agrícola (A.09)"]] as const) {
    const items = other(type);
    if (items.length === 0) continue;
    pending.push(`si la actividad es ${name}`);
    const itemsKw = otherKw(items);
    groups.push(itemsKw === null ? null : itemsKw > 50 ? 2 : 3);
  }
  const heating = other("heatingCables");
  if (heating.length > 0) {
    if (isDwelling(dossier.kind)) bracket("03.01", "los cables de caldeo", 0, []);
    else bracket("03.02", "los cables de caldeo", otherKw(heating), [[10, 2]]);
  }
  if (dossier.pool.present) {
    if (dossier.pool.kind === "pool") bracket("06", "la piscina", dossier.pool.powerKw, [[10, 1], [5, 2]]);
    else bracket("07", "la fuente", dossier.pool.powerKw, [[5, 2]]);
  }
  const special = new Set(dossier.specialPremises.map((item) => item.type));
  if (special.has("humid") || special.has("dusty") || special.has("corrosion")) bracket("08", "la instalación", powerKw, [[10, 2]]);
  if (special.has("wet")) bracket("09", "la instalación", powerKw, [[25, 1], [10, 2]]);
  if (dossier.fireRisk) {
    pending.push("la clase del local con riesgo de incendio o explosión (G.10.1 o G.10.2)");
    groups.push(null);
  }
  const outdoor = other("outdoorLighting");
  if (dossier.kind === "outdoorLighting") bracket("11", "el alumbrado exterior", powerKw, [[5, 1]]);
  else if (outdoor.length > 0) bracket("11", "el alumbrado exterior", otherKw(outdoor), [[5, 1]]);
  if (hasEvCharging(dossier)) {
    const evCircuits = dossier.circuits.filter((circuit) => circuitLoad(circuit, isDwelling(dossier.kind)) === "ev");
    const circuitKw = evCircuits.length > 0 && evCircuits.every((circuit) => circuit.powerW !== null) ? evCircuits.reduce((sum, circuit) => sum + (circuit.powerW ?? 0), 0) / 1000 : null;
    const entries = other("evCharging");
    // Los datos del apartado de recarga solo valen si está marcado: al desmarcarlo se quedan guardados
    const evKw = (dossier.ev.present ? dossier.ev.powerKw : null) ?? (entries.length > 0 ? otherKw(entries) : null) ?? circuitKw;
    if (!dossier.ev.present) {
      // Hasta 10 kW el grupo es el mismo dentro que fuera
      pending.push("si la recarga de vehículo eléctrico es interior (G.14.01) o exterior (G.14.02)");
      groups.push(evKw === null ? null : evKw > 50 ? 1 : evKw <= 10 ? 3 : null);
    } else if (dossier.ev.mode4) {
      specific.push("14.03.1");
      groups.push(1);
    } else if (dossier.ev.outdoor) bracket("14.02", "la recarga de vehículo eléctrico", evKw, [[10, 1]]);
    else bracket("14.01", "la recarga de vehículo eléctrico", evKw, [[50, 1]]);
  }

  // Con un dato por saber, el grupo solo es seguro si ya es el más exigente
  const known = groups.filter((group): group is Group => group !== null);
  const strictest = known.length > 0 ? (Math.min(...known) as Group) : null;
  const group = strictest === 1 || known.length === groups.length ? strictest : null;
  return { activity: activity.code, specific, group, pending };
}

/** Casillas de los códigos G, en el orden del impreso (dos filas de seis). */
const SPECIFIC_FIELDS = [F["1"], F.G2, F.G3, F.G4, F.G5, F.G6, F.G7, F.G8, F.G9, F["10"], F.G11, F.G12];

/** Rellena el certificado de instalación 02.030 de las Illes Balears. */
export function buildCertificateBaleares(dossier: Dossier, result: DossierResult): CertificateResult & { codes: BalearesCodes } {
  const { pages, overflow, put, dot } = formWriter(CERT_BALEARES_SOURCE.pages, 9);
  const centre: FieldTextOptions = { align: "center" };
  const { site, supply, installer } = dossier;
  /** Marca un botón de opción: el impreso no lleva dibujado el círculo, así que se dibuja lleno. */
  const choose = (field: FormField) => dot(field, 3.6);

  put(F.TITULAR, "Empresa instaladora", installer.company);
  put(F.CIF, "N.º de la empresa", installer.registration);
  put(F.NOM, "Instalador", installer.installerName);
  put(F.NUMERO, "NIF del instalador", installer.installerId);

  choose(dossier.work === "new" ? F["INSTALACION#NOVA"] : F["INSTALACION#MODIFICACION"]);
  // Localidad y población: el expediente tiene una sola, que vale para las dos (como en la memoria)
  put(F.EMPLA, "Emplazamiento", site.address);
  put(F.CP1, "Código postal", site.postalCode);
  put(F.LOCALITAT, "Localidad", site.town);
  put(F.POBLACIO1, "Población", site.town);

  const codes = balearesCodes(dossier, result.installedPowerW);
  put(F.A, "Código de la actividad", codes.activity);
  if (codes.group !== null) choose(F[`GRUPO TRAMITACIÓN#${codes.group}`]);
  put(F.US, "Uso", siteUse(dossier));
  codes.specific.slice(0, SPECIFIC_FIELDS.length).forEach((code, index) => put(SPECIFIC_FIELDS[index], "Código de instalación específica", code, { size: 8 }));

  put(F.POTINST, "Potencia instalada o prevista", result.installedPowerW > 0 ? kw(result.installedPowerW) : "", { align: "right" });
  choose(supply.lineType === "singlePhase" ? F["TENSION#230"] : F["TENSION#230/400"]);
  put(F.OBS, "Observaciones", verificationRemarks(dossier, { insulation: true, earth: true, inspection: true }).join("\n"), { valign: "top" });

  const signature = signatureParts(dossier);
  put(F.DATAPOB, "Lugar", signature.place, centre);
  put(F.DIA, "Día", signature.day, centre);
  put(F.MES, "Mes", signature.month, centre);
  put(F.ANY, "Año", signature.year, centre);

  const pending = codes.pending.length > 0 ? ` No se ha podido saber: ${codes.pending.join("; ")}. Complétalo con la lista de «Grupos de tramitación» de la UDIT.` : "";
  return {
    file: certificateFile("Illes Balears", pages, CERT_BALEARES_SOURCE.pageSize, CERT_BALEARES_FILES),
    overflow,
    codes,
    blanks: `Los códigos de actividad (A) y de instalaciones específicas (G) y el grupo de tramitación salen de la lista de la UDIT con los datos del expediente: revísalos, porque la climatización y otras instalaciones que el expediente no conoce tienen su propio código.${pending}${dossier.work === "extension" ? " El impreso no tiene «Ampliación»: va marcada como modificación." : ""}${dossier.work !== "new" ? " Falta el n.º de la instalación que se modifica." : ""} La potencia pico queda en blanco (solo es para instalaciones aisladas). Localidad y población van con la misma: cámbialo si tu núcleo no es el municipio. Las medidas de aislamiento y de tierra van en «Observaciones». El sello de la empresa y la firma van a mano.`,
  };
}
