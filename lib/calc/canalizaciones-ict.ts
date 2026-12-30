// T3 · Canalizaciones de la ICT (RD 346/2011, Anexo III).
//
// A partir de los usuarios del edificio (viviendas, locales, oficinas y
// estancias comunes) devuelve los tubos de cada canalización y las medidas
// mínimas de arquetas, recintos y registros. Todo sale de las tablas de
// /lib/normativa/ict-canalizaciones.ts; aquí solo se elige la fila.

import { z } from "zod";
import { formatCompact } from "@/lib/formato";
import { USER_CANALIZATION, SECONDARY_CANALIZATION } from "@/lib/normativa/ict";
import {
  BRANCH_REGISTER_WAIVER,
  ENTRY_CHAMBER,
  EXTENDED_SINGLE_ROOM,
  EXTERNAL_CONDUIT,
  LINK_CONDUIT,
  MAIN_CONDUIT,
  MODULAR_ROOM_MAX_PAU,
  PASS_REGISTERS,
  SECONDARY_CONDUIT_CAPACITY,
  SECONDARY_REGISTER,
  SINGLE_ROOM,
  TELECOM_ROOM_SUPPLY,
  TELECOM_ROOMS,
  TERMINATION_REGISTER,
  type Size,
} from "@/lib/normativa/ict-canalizaciones";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import { LIMIT_TOLERANCE, nonNegativeNumber } from "./comun";
import type { CalcResult, CalcStep, CalcWarning } from "./tipos";

// ---------------------------------------------------------------------------
// Datos de entrada
// ---------------------------------------------------------------------------

const count = z.number().int().min(1);

const common = {
  /** Viviendas, locales, oficinas y estancias comunes del edificio o del conjunto. */
  pau: count.max(2000),
  /** Metros de canalización externa, de la arqueta de entrada al edificio. */
  externalM: nonNegativeNumber.max(5000),
  /** Metros de canalización de enlace, de la entrada al recinto inferior o único. */
  linkM: nonNegativeNumber.max(5000),
  linkMounting: z.enum(["embedded", "surface", "buried"]),
  /** Metros de la canalización secundaria más larga: del registro secundario a la vivienda. */
  secondaryM: nonNegativeNumber.max(1000),
};

export const ictConduitInputSchema = z.discriminatedUnion("building", [
  z.object({
    building: z.literal("flats"),
    ...common,
    /** Plantas del edificio, contando la baja. */
    floors: count.max(100),
    /** Usuarios en la planta que más tiene, en cada vertical. */
    pauPerFloor: count.max(100),
    /** Escaleras o verticales, cada una con su canalización principal. */
    verticals: count.max(50),
    /** Usuarios de la vertical que más tiene. Sin él, se reparten por igual. */
    pauLargestVertical: count.max(2000).optional(),
  }),
  z.object({
    building: z.literal("houses"),
    ...common,
    /** Viviendas que salen de cada registro secundario. */
    pauPerRegister: count.max(100),
    commonAreas: z.boolean(),
  }),
]);

export type IctConduitInput = z.infer<typeof ictConduitInputSchema>;

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

export interface IctConduitItem {
  id: string;
  name: string;
  /** Lo mínimo que hay que poner: «6 tubos de 50 mm». */
  minimum: string;
  /** Para qué es cada tubo, dónde va o cuándo se puede quitar. */
  note: string;
  reference: string;
}

export interface MainConduits {
  rtv: number;
  pairs: number;
  coax: number;
  fiber: number;
  spare: number;
  total: number;
}

export interface SecondaryConduits {
  /** Tubos de cada clase y su diámetro exterior, en milímetros. */
  pairs: ConduitGroup;
  fiber: ConduitGroup;
  tba: ConduitGroup;
  rtv: ConduitGroup;
}

export interface ConduitGroup {
  conduits: number;
  diameterMm: number;
}

export interface IctConduitResult extends CalcResult {
  /** Tubos de la canalización principal en cada vertical (igual que `value`). */
  main: MainConduits;
  /** Usuarios que atiende la vertical que más tiene. */
  pauPerVertical: number;
  externalConduits: number;
  secondary: SecondaryConduits;
  secondaryRegister: Size;
  /** Hace falta registro de paso en la derivación a cada vivienda (seis o más por planta, o más de 15 m). */
  branchRegister: boolean;
  rooms: RoomOptions;
  items: IctConduitItem[];
}

export interface RoomOptions {
  /** Recinto inferior y superior. `null` en unifamiliares, donde basta el único. */
  double: Size | null;
  /** Recinto único. `null` si el edificio no lo admite. */
  single: Size | null;
  /** Recinto único ampliado. `null` si no hace falta o no se admite. */
  extended: Size | null;
  modularAllowed: boolean;
}

// ---------------------------------------------------------------------------
// Piezas del cálculo
// ---------------------------------------------------------------------------

/** Primera fila de la tabla que llega a ese número de usuarios. */
const rowFor = <T extends { upToPau: number }>(rows: ReadonlyArray<T>, pau: number): T => rows.find((row) => pau <= row.upToPau)!;

/** «450 × 450 × 150», sin unidad. */
export const plainSize = (size: Size) => size.join(" × ");
export const sizeText = (size: Size) => `${plainSize(size)} mm`;
const conduitsText = (conduits: number, diameterMm: number | string) => `${conduits} ${conduits === 1 ? "tubo" : "tubos"} de ${diameterMm} mm`;

/** Registros intermedios que hacen falta para no pasar de `everyM` metros seguidos. */
export function intermediateRegisters(lengthM: number, everyM: number): number {
  return Math.max(0, Math.ceil((lengthM / everyM) * (1 - LIMIT_TOLERANCE)) - 1);
}

/** Tubos de la canalización principal para los usuarios de una vertical. */
export function mainConduits(pau: number): MainConduits {
  const row = MAIN_CONDUIT.rows.find((candidate) => pau <= candidate.upToPau);
  const { specific } = MAIN_CONDUIT;
  const parts = row
    ? { rtv: row.rtv, pairs: row.pairs, coax: row.coax, fiber: row.fiber, spare: row.spare }
    : {
        rtv: specific.rtv,
        pairs: Math.ceil(pau / specific.pauPerPairsConduit),
        coax: specific.coax,
        fiber: specific.fiber,
        spare: Math.max(specific.minSpare, Math.ceil(pau / specific.pauPerSpareConduit)),
      };
  return { ...parts, total: parts.rtv + parts.pairs + parts.coax + parts.fiber + parts.spare };
}

/** Tubos del tramo común de la canalización secundaria: el diámetro más pequeño que atiende a todos, o varios de 40 mm. */
export function secondaryConduits(pau: number, outdoor: boolean): SecondaryConduits {
  const pick = (capacityOf: (row: (typeof SECONDARY_CONDUIT_CAPACITY)[number]) => number): ConduitGroup => {
    const row = SECONDARY_CONDUIT_CAPACITY.find((candidate) => pau <= capacityOf(candidate));
    if (row) return { conduits: 1, diameterMm: row.diameterMm };
    const largest = SECONDARY_CONDUIT_CAPACITY[SECONDARY_CONDUIT_CAPACITY.length - 1];
    return { conduits: Math.ceil(pau / capacityOf(largest)), diameterMm: largest.diameterMm };
  };
  const pairsFiber = pick((row) => (outdoor ? row.pairsFiberOutdoor : row.pairsFiberIndoor));
  return { pairs: pairsFiber, fiber: pairsFiber, tba: pick((row) => row.tba), rtv: pick((row) => row.rtv) };
}

/** Medidas del registro secundario de planta. */
export function secondaryRegister(input: IctConduitInput): Size {
  const { small, medium, large, smallLimits, mediumMaxPau } = SECONDARY_REGISTER;
  if (input.building === "houses") return small;
  if (input.pau > mediumMaxPau) return large;
  if (input.pau > smallLimits.total) return medium;
  // La tabla habla de los usuarios por planta de toda la edificación
  const perFloor = input.pauPerFloor * input.verticals;
  const fits = perFloor <= smallLimits.perFloor || (perFloor <= smallLimits.orPerFloor && input.floors <= smallLimits.orFloors);
  return fits ? small : medium;
}

/** Recintos que admite el edificio, con sus medidas mínimas. */
export function roomOptions(input: IctConduitInput): RoomOptions {
  const { pau } = input;
  if (input.building === "houses") {
    const small = SINGLE_ROOM.smallWithoutCommonAreas;
    return {
      double: null,
      single: !input.commonAreas && pau <= small.upToPau ? small.size : rowFor(SINGLE_ROOM.rows, pau).size,
      extended: null,
      modularAllowed: pau <= MODULAR_ROOM_MAX_PAU.houses,
    };
  }
  const singleAllowed = pau <= SINGLE_ROOM.flats.maxPau && input.floors <= SINGLE_ROOM.flats.maxFloors;
  const extended = singleAllowed ? undefined : EXTENDED_SINGLE_ROOM.find((row) => pau <= row.upToPau);
  return {
    double: rowFor(TELECOM_ROOMS, pau).size,
    single: singleAllowed ? rowFor(SINGLE_ROOM.rows, pau).size : null,
    extended: extended?.size ?? null,
    modularAllowed: pau <= MODULAR_ROOM_MAX_PAU.flats,
  };
}

const ANNEX = "RD 346/2011, Anexo III";

/** «2 tubos de 32 mm (pares y fibra) y 2 de 25 mm (TBA y RTV)». */
function secondaryText(secondary: SecondaryConduits): string {
  const names = { pairs: "pares", fiber: "fibra", tba: "TBA", rtv: "RTV" } as const;
  const groups = new Map<number, { conduits: number; names: string[] }>();
  for (const key of ["pairs", "fiber", "tba", "rtv"] as const) {
    const { conduits, diameterMm } = secondary[key];
    const group = groups.get(diameterMm) ?? { conduits: 0, names: [] };
    group.conduits += conduits;
    group.names.push(names[key]);
    groups.set(diameterMm, group);
  }
  if (groups.size === 1) {
    const [[diameterMm, group]] = groups;
    return conduitsText(group.conduits, diameterMm);
  }
  return [...groups]
    .sort(([a], [b]) => b - a)
    .map(([diameterMm, group]) => `${group.conduits} de ${diameterMm} mm (${group.names.join(" y ")})`)
    .join(" y ");
}

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

/**
 * Canalizaciones, registros y recintos mínimos de la ICT. Los datos deben haber
 * pasado antes por `ictConduitInputSchema`.
 */
export function calculateIctConduits(input: IctConduitInput): IctConduitResult {
  const { pau } = input;
  const isFlats = input.building === "flats";
  const verticals = isFlats ? input.verticals : 1;
  const evenShare = Math.ceil(pau / verticals);
  // La vertical mayor no puede tener menos que el reparto por igual ni más que el total
  const largest = isFlats && verticals > 1 ? input.pauLargestVertical : undefined;
  const pauPerVertical = largest === undefined ? evenShare : Math.min(pau, Math.max(evenShare, largest));
  const main = mainConduits(pauPerVertical);
  const external = rowFor(EXTERNAL_CONDUIT.rows, pau);
  const externalConduits = external.service + external.spare;
  const served = isFlats ? input.pauPerFloor : input.pauPerRegister;
  const secondary = secondaryConduits(served, !isFlats);
  const register = secondaryRegister(input);
  const rooms = roomOptions(input);

  const items: IctConduitItem[] = [];
  const add = (id: string, name: string, minimum: string, note: string, section: string) =>
    items.push({ id, name, minimum, note, reference: `Anexo III, apdo. ${section}` });

  add("entry", "Arqueta de entrada", sizeText(rowFor(ENTRY_CHAMBER, pau).size), "Largo, ancho y fondo interiores.", "5.1");

  const passChambers = intermediateRegisters(input.externalM, EXTERNAL_CONDUIT.passChamber.everyM);
  add(
    "external",
    "Canalización externa",
    conduitsText(externalConduits, EXTERNAL_CONDUIT.diameterMm),
    `${external.service} para telefonía y banda ancha y ${external.spare} de reserva. ` +
      (passChambers > 0
        ? `Con ${formatCompact(input.externalM)} m, ${passChambers} ${passChambers === 1 ? "arqueta" : "arquetas"} de paso de ${sizeText(EXTERNAL_CONDUIT.passChamber.size)}, y otra en cada cambio de dirección.`
        : `Arqueta de paso de ${sizeText(EXTERNAL_CONDUIT.passChamber.size)} cada ${EXTERNAL_CONDUIT.passChamber.everyM} m y en cada cambio de dirección.`),
    "5.2",
  );

  const { lower, upper } = LINK_CONDUIT;
  const buried = input.linkMounting === "buried";
  const everyM = lower.everyM[input.linkMounting];
  const linkRegisters = intermediateRegisters(input.linkM, everyM);
  const inRun = linkRegisters > 0 ? ` (${linkRegisters} en ${formatCompact(input.linkM)} m)` : "";
  add(
    "link",
    "Canalización de enlace inferior",
    conduitsText(externalConduits, `${lower.diameterMm.min} a ${lower.diameterMm.max}`),
    `Los mismos tubos que la externa, ocupados al ${lower.maxOccupancy * 100} % como mucho. ` +
      (buried
        ? `Arquetas de ${sizeText(lower.chamber)} cada ${everyM} m${inRun} y en cada cambio de dirección.`
        : `Un registro de enlace de ${sizeText(lower.register)} a la entrada del edificio, otro cada ${everyM} m${inRun} y otro en cada cambio de dirección.`),
    "5.4.1",
  );
  add(
    "upperLink",
    "Canalización de enlace superior",
    conduitsText(upper.conduits, upper.diameterMm),
    `De las antenas al recinto. También vale una canal de ${formatCompact(upper.trunkingMm2)} mm² con dos compartimentos. Registros de ${sizeText(upper.register)}.`,
    "5.4.2",
  );

  const modular = rooms.modularAllowed ? " Pueden ser armarios modulares." : "";
  if (rooms.double) {
    add("rooms", "Recintos inferior y superior", `${sizeText(rooms.double)} cada uno`, `Alto, ancho y fondo.${modular}`, "5.5.1");
  }
  if (rooms.single) {
    add(
      "singleRoom",
      isFlats ? "O un recinto único (RITU)" : "Recinto único (RITU)",
      sizeText(rooms.single),
      isFlats ? "En vez de los dos anteriores: el edificio tiene hasta tres alturas y planta baja, y 16 usuarios como mucho." : `Alto, ancho y fondo.${rooms.modularAllowed ? " Puede ser un armario modular." : ""}`,
      "4.5.3 y 5.5.1",
    );
  }
  if (rooms.extended) {
    add("extendedRoom", "O un recinto único ampliado (RITU-A)", sizeText(rooms.extended), "En vez de los dos anteriores, en el sitio de cualquiera de ellos.", "4.5.3 y 5.5.1");
  }

  const { meterConduits, sectionMm2, conduitMm } = TELECOM_ROOM_SUPPLY;
  add(
    "supply",
    "Alimentación de los recintos",
    `2 × ${sectionMm2} mm² + T en tubo de ${conduitMm} mm`,
    `Una línea directa del cuadro de servicios generales a cada recinto. Además, desde los contadores, ${meterConduits.lower} tubos de ${conduitMm} mm al recinto ${rooms.double ? "inferior y uno al superior" : "único"}.`,
    "5.5.5",
  );

  const mainUse = [
    `${main.rtv} para RTV`,
    `${main.pairs} para pares`,
    `${main.coax} para coaxial de banda ancha`,
    `${main.fiber} para fibra`,
    `${main.spare} de reserva`,
  ].join(", ");
  const specific = pauPerVertical > MAIN_CONDUIT.rows[MAIN_CONDUIT.rows.length - 1].upToPau;
  add(
    "main",
    verticals > 1 ? "Canalización principal, en cada vertical" : "Canalización principal",
    conduitsText(main.total, MAIN_CONDUIT.diameterMm),
    `${mainUse}.${specific ? " Es la capacidad mínima: con más de 30 usuarios el proyecto lleva un cálculo específico." : ""}`,
    "5.7.1",
  );
  add(
    "secondaryRegister",
    "Registros secundarios",
    sizeText(register),
    isFlats
      ? `Uno en cada planta${verticals > 1 ? " y vertical" : ""}. ${register === SECONDARY_REGISTER.small ? "También" : `Con ${sizeText(SECONDARY_REGISTER.small)} basta`} en cada cambio de dirección de la principal y cada ${SECONDARY_REGISTER.everyM} m.`
      : `Uno en cada punto del que salen viviendas, en cada cambio de dirección y cada ${SECONDARY_REGISTER.everyM} m. En canalización subterránea, arquetas de ${sizeText(SECONDARY_REGISTER.chamber)}.`,
    "5.8",
  );
  add(
    "secondary",
    "Canalización secundaria, tramo común",
    secondaryText(secondary),
    `Tubos separados para pares, fibra, coaxial de banda ancha y RTV, para ${served} ${served === 1 ? "usuario" : "usuarios"} ${isFlats ? "por planta" : "por registro"}.`,
    "5.9",
  );

  const { lessThanPerFloor, maxDistanceM } = BRANCH_REGISTER_WAIVER;
  // Las viviendas de la planta entera, entre todas las verticales
  const waived = (!isFlats || input.pauPerFloor * input.verticals < lessThanPerFloor) && input.secondaryM <= maxDistanceM * (1 + LIMIT_TOLERANCE);
  const { dwellingConduits, dwellingConduitMm, passRegisterEveryM } = SECONDARY_CANALIZATION;
  add(
    "dwelling",
    "Entrada a cada vivienda",
    conduitsText(dwellingConduits, dwellingConduitMm),
    waived
      ? "Directos desde el registro secundario: uno para pares y fibra, uno para coaxial de banda ancha y uno para RTV."
      : `Desde un registro de paso tipo A (${sizeText(PASS_REGISTERS.a)}) en la derivación. Un registro de paso como mínimo cada ${passRegisterEveryM} m.`,
    "5.9 y 5.10",
  );
  add(
    "termination",
    "Registro de terminación de red",
    sizeText(TERMINATION_REGISTER.vertical),
    `Uno en cada vivienda, con ${TERMINATION_REGISTER.sockets} bases de enchufe, entre ${formatCompact(USER_CANALIZATION.enclosureHeightM.min * 1000)} y ${formatCompact(USER_CANALIZATION.enclosureHeightM.max * 1000)} mm del suelo. También valen dos de ${sizeText(TERMINATION_REGISTER.pair)} juntos, o uno de ${sizeText(TERMINATION_REGISTER.horizontal)}.`,
    "5.11",
  );
  add(
    "user",
    "Interior de la vivienda",
    `Tubos de ${USER_CANALIZATION.minConduitMm} mm`,
    `Uno a cada toma, en estrella. Cada ${passRegisterEveryM} m, un registro de paso de ${sizeText(PASS_REGISTERS.b)} para pares o de ${sizeText(PASS_REGISTERS.c)} para coaxial.`,
    "5.10 y 5.12",
  );

  // ----- Avisos -----
  const warnings: CalcWarning[] = [];
  if (largest !== undefined && pauPerVertical !== largest) {
    warnings.push({
      code: "largest-vertical-mismatch",
      message: `Con ${pau} usuarios en ${verticals} verticales, la que más tiene está entre ${evenShare} y ${pau}, y has puesto ${largest}. Se calcula con ${pauPerVertical}.`,
    });
  }
  if (isFlats) {
    const maxInFloors = input.pauPerFloor * input.floors * input.verticals;
    if (pau > maxInFloors) {
      warnings.push({
        code: "pau-mismatch",
        message: `Con ${input.floors} plantas, ${input.verticals} ${input.verticals === 1 ? "vertical" : "verticales"} y ${input.pauPerFloor} usuarios por planta caben ${maxInFloors}, y has puesto ${pau}. Revisa los datos.`,
      });
    }
    if (input.pauPerFloor > MAIN_CONDUIT.maxPauPerFloor) {
      warnings.push({
        code: "too-many-per-floor",
        message: `Con más de ${MAIN_CONDUIT.maxPauPerFloor} usuarios por planta, el reglamento prefiere más de una vertical, cada una para ${MAIN_CONDUIT.maxPauPerFloor} como mucho.`,
      });
    }
  }

  // ----- Paso a paso -----
  const steps: CalcStep[] = [
    {
      title: `Canalización externa (${ANNEX}, apdo. 5.2)`,
      formula: "Según los usuarios de la edificación",
      substitution: `${pau} ${pau === 1 ? "usuario" : "usuarios"}`,
      result: conduitsText(externalConduits, EXTERNAL_CONDUIT.diameterMm),
    },
    {
      title: `Canalización principal (${ANNEX}, apdo. 5.7.1)`,
      formula: specific ? "1 RTV + 1 cada 20 usuarios de pares + 1 coaxial + 1 fibra + 1 de reserva cada 15 (mínimo 3)" : "RTV + pares + coaxial + fibra + reserva",
      substitution: `${verticals > 1 ? (largest === undefined ? `${pau} / ${verticals} = ${pauPerVertical} usuarios por vertical: ` : `${pauPerVertical} usuarios en la vertical mayor: `) : ""}${main.rtv} + ${main.pairs} + ${main.coax} + ${main.fiber} + ${main.spare}`,
      result: conduitsText(main.total, MAIN_CONDUIT.diameterMm),
    },
    {
      title: `Canalización secundaria (${ANNEX}, apdo. 5.9)`,
      formula: "El tubo más pequeño que atiende a todos los usuarios",
      substitution: `${served} ${served === 1 ? "usuario" : "usuarios"} ${isFlats ? "por planta" : "por registro"}, acometida ${isFlats ? "interior" : "exterior"}`,
      result: secondaryText(secondary),
    },
  ];

  return {
    label: verticals > 1 ? "Principal, en cada vertical" : "Canalización principal",
    value: main.total,
    unit: "tubos Ø50",
    decimals: 0,
    status: "informativo",
    steps,
    warnings,
    normativeVersion: NORMATIVE_VERSION,
    main,
    pauPerVertical,
    externalConduits,
    secondary,
    secondaryRegister: register,
    branchRegister: !waived,
    rooms,
    items,
  };
}
