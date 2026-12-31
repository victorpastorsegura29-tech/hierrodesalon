// Datos de un expediente: todo lo que hace falta para redactar la memoria
// técnica de diseño (MTD) y el certificado de instalación (CIE) de una
// instalación de baja tensión con un solo suministro (una derivación
// individual y un cuadro).
//
// Aquí solo hay tipos: nada de interfaz ni de cálculo. Los números que el
// usuario aún no ha escrito valen `null`.

import type { Bt19Method } from "@/lib/normativa/itc-bt-19";
import type { ConductorMaterial, DwellingCircuitCode, ElectrificationGrade, Insulation, LineType } from "@/lib/normativa/rebt";
import type { PlanSketch } from "@/lib/planos/lamina/boceto";

/** Comunidad autónoma del modelo de impreso. "general" = sin impreso oficial propio todavía. */
export type RegionCode = "valencia" | "andalucia" | "madrid" | "cataluna" | "baleares" | "aragon" | "asturias" | "galicia" | "canarias" | "castilla-la-mancha" | "euskadi" | "navarra" | "cantabria" | "murcia" | "la-rioja" | "extremadura" | "ceuta" | "melilla" | "general";

/** Clase de instalación. De ella dependen los límites de caída de tensión y si hace falta proyecto. */
export type InstallationKind =
  | "dwelling" // vivienda en un edificio
  | "detachedDwelling" // vivienda unifamiliar
  | "premises" // local comercial u oficina que no es de pública concurrencia
  | "publicPremises" // local de pública concurrencia
  | "industry"
  | "commonServices" // servicios generales de un edificio
  | "garageNatural" // aparcamiento con ventilación natural
  | "garageForced" // aparcamiento con ventilación forzada
  | "outdoorLighting"
  | "temporaryWorks" // provisional de obra
  | "other";

/** Si es instalación nueva o se actúa sobre una existente. */
export type WorkKind = "new" | "extension" | "modification";

/** Lo que hay que saber de la instalación que se amplía o se modifica (ITC-BT-04, apdo. 3.2). `null` = no se sabe. */
export interface ExistingInstallation {
  /** Ampliación: ¿la instalación se hizo con proyecto? */
  hadProject: boolean | null;
  /** Ampliación: potencia prevista en ese proyecto, en kW. */
  projectKw: number | null;
  /** Modificación: ¿es de importancia? (REBT, art. 2.2). */
  majorModification: boolean | null;
}

/** Persona o empresa con sus datos de contacto. */
export interface Party {
  name: string;
  /** NIF o NIE. */
  idNumber: string;
  address: string;
  postalCode: string;
  town: string;
  province: string;
  email: string;
  phone: string;
}

export interface Site {
  address: string;
  postalCode: string;
  town: string;
  province: string;
  phone: string;
  cadastralRef: string;
  /** Uso al que se destina, con las palabras del usuario: "Vivienda", "Peluquería"... */
  use: string;
  surfaceM2: number | null;
  /** Aforo (personas o vehículos), si procede. */
  capacity: string;
  /** Plazas de aparcamiento, si es un garaje. */
  parkingSpaces: number | null;
}

export interface Supply {
  lineType: LineType;
  /** Empresa distribuidora. */
  distributor: string;
  /** Código del punto de suministro, si ya existe. */
  cups: string;
  /** Potencia prevista de la instalación según la ITC-BT-10, en W. */
  plannedPowerW: number | null;
  /** Grado de electrificación, solo en viviendas. */
  grade: ElectrificationGrade;
  /** Instalación generadora asociada (autoconsumo): potencia del inversor en kW y módulos. */
  inverterKw: number | null;
  solarModules: string;
}

export interface Installer {
  company: string;
  companyId: string;
  /** Número con el que la empresa figura habilitada en su comunidad. */
  registration: string;
  installerName: string;
  installerId: string;
  /** Categoría básica o especialista (ITC-BT-03). */
  category: "IBTB" | "IBTE";
  /** Modalidades de especialista marcadas, del 1 al 9. */
  specialities: number[];
  address: string;
  town: string;
  phone: string;
  email: string;
}

/** Técnico titulado competente, cuando es él quien firma la memoria. */
export interface Designer {
  signs: boolean;
  name: string;
  collegiateNumber: string;
  college: string;
}

/** Filas de la tabla 1 de la ITC-BT-19 y cables enterrados: bajo tubo (D1) o directamente (D2). */
export type LineMethod = Bt19Method | "D1" | "D2";

/** Datos eléctricos de una línea (LGA, derivación individual o circuito). */
export interface Line {
  lineType: LineType;
  /** Potencia de cálculo, en W. */
  powerW: number | null;
  powerFactor: number;
  /** Longitud en metros (solo ida). */
  lengthM: number | null;
  /** Sección de los conductores de fase, en mm². */
  sectionMm2: number | null;
  material: ConductorMaterial;
  insulation: Insulation;
  /** Forma de instalación: fila de la tabla 1 de la ITC-BT-19 o cable enterrado. */
  method: LineMethod;
  /** Intensidad admisible escrita a mano, en A. Si está, manda sobre la tabla. */
  manualAmpacityA: number | null;
  /** Factor de corrección por agrupamiento o temperatura (1 = sin corrección). */
  correctionFactor: number;
  /** Intensidad nominal del fusible o del automático que protege la línea, en A. */
  protectionA: number | null;
  /** Tipo o denominación del cable: "H07V-K", "ES07Z1-K (AS)", "RZ1-K (AS) 0,6/1 kV"... */
  cable: string;
}

/** Línea de enlace (LGA o derivación individual) con su descripción para la memoria. */
export interface LinkLine extends Line {
  /** Sistema de instalación: "Tubo empotrado", "Canal protectora"... */
  system: string;
  /** Diámetro exterior del tubo, en mm. */
  conduitMm: number | null;
}

export interface Cgp {
  present: boolean;
  location: string;
  feed: "overhead" | "underground" | null;
  mounting: "surface" | "niche" | null;
  /** Esquema normalizado: "CGP-7", "CGP-9"... */
  scheme: string;
  ratedA: number | null;
  fuseA: number | null;
}

/** Dónde van los contadores. */
export type MeterPlacement = "individual" | "cpm" | "concentratedRoom" | "concentratedCabinet" | "other";

export interface Meters {
  /** `true` si los contadores (o su caja) se instalan con esta memoria; si ya existen, no se describen. */
  inScope: boolean;
  placement: MeterPlacement;
  otherPlace: string;
  centralisations: number | null;
  totalMeters: number | null;
  /** Interruptor general de maniobra de la centralización, en A. */
  mainSwitchA: number | null;
  /** Eficacia del extintor móvil del local de contadores, si lo hay. */
  extinguisher: string;
}

export interface Earthing {
  /** Tipo de electrodo: "Picas de acero cobreado de 2 m", "Anillo de cobre desnudo de 35 mm²"... */
  electrode: string;
  /** Línea de enlace con tierra: conductor y sección. */
  bondConductor: string;
  /** Resistencia de la toma de tierra, en Ω (prevista en la memoria, medida en el certificado). */
  resistanceOhm: number | null;
  /** Local o emplazamiento conductor: la tensión de contacto límite baja de 50 a 24 V. */
  conductiveLocation: boolean;
}

export interface LinkInstallation {
  cgp: Cgp;
  /** Línea general de alimentación. Solo se describe si la ejecuta esta memoria. */
  lga: LinkLine & { present: boolean };
  meters: Meters;
  /** Derivación individual. */
  di: LinkLine;
  earth: Earthing;
}

export type RcdType = "AC" | "A" | "F" | "B";

/** Interruptor diferencial. */
export interface Rcd {
  id: string;
  ratedA: number | null;
  sensitivityMa: number | null;
  type: RcdType;
}

export interface Board {
  location: string;
  /** Interruptor general automático. */
  mainBreakerA: number | null;
  /** Poder de corte del interruptor general, en kA. */
  mainBreakingKa: number | null;
  /** Diferencial general aguas arriba de los demás (por ejemplo, selectivo de 300 mA). */
  mainRcd: { present: boolean; ratedA: number | null; sensitivityMa: number | null };
  rcds: Rcd[];
  /** Protección contra sobretensiones en el origen: "Tipo 2, In 20 kA, Up 1,5 kV"... Vacío = no hay. */
  surge: string;
  surgeOtherLevels: string;
}

export type CircuitUse = "lighting" | "power";

/** Lo que alimenta un circuito cuando cambia lo que pide la norma: un solo motor (ITC-BT-47) o la recarga de un coche (ITC-BT-52). */
export type CircuitLoad = "motor" | "ev" | "other";

/** Circuito interior. */
export interface Circuit extends Line {
  id: string;
  /** Nombre corto en el esquema: "C1", "C4.2", "L3"... */
  code: string;
  name: string;
  use: CircuitUse;
  /** Circuito de la tabla 1 de la ITC-BT-25 al que equivale, si es de una vivienda. */
  dwellingCode: DwellingCircuitCode | null;
  /** Puntos de utilización o tomas. */
  points: number | null;
  /** Diferencial del que cuelga. */
  rcdId: string;
  conduitMm: number | null;
  /** Qué alimenta. Sin poner (también en los expedientes de antes), se deduce del nombre: ver `circuitLoad`. */
  load?: CircuitLoad;
}

/** Volúmenes de un local con bañera o ducha (ITC-BT-27). */
export interface Bathroom {
  present: boolean;
  /** Volúmenes 0, 1, 2 y 3, en ese orden. */
  volumes: Array<{ mechanisms: string; devices: string }>;
  equipotential: boolean;
  accessibleParts: string;
}

/** Locales de características especiales del apartado C.11 de la memoria (ITC-BT-30). */
export type SpecialPremisesType =
  | "humid"
  | "wet"
  | "highTemperature"
  | "lowTemperature"
  | "corrosion"
  | "dusty"
  | "batteries"
  | "electricService";

export interface SpecialPremises {
  type: SpecialPremisesType;
  /** Local, dependencia o emplazamiento afectado. */
  description: string;
}

/** Otras instalaciones del apartado C.13, en el orden del impreso valenciano. */
export type OtherInstallationType =
  | "outdoorLighting" // ITC-BT-09
  | "extraLowVoltage" // ITC-BT-36
  | "luminousSigns" // ITC-BT-44
  | "fairs" // ITC-BT-34
  | "agricultural" // ITC-BT-35
  | "generating" // ITC-BT-40
  | "caravans" // ITC-BT-41
  | "marinas" // ITC-BT-42
  | "heatingCables" // ITC-BT-46
  | "waterPumps" // ITC-BT-30
  | "saunas" // ITC-BT-50
  | "homeAutomation" // ITC-BT-51
  | "evCharging"; // ITC-BT-52

export interface OtherInstallation {
  type: OtherInstallationType;
  description: string;
  powerKw: number | null;
}

export interface Pool {
  present: boolean;
  kind: "pool" | "fountain";
  /** Volúmenes 0, 1 y 2. */
  volumes: Array<{ mechanisms: string; devices: string }>;
  equipotential: string;
  accessibleParts: string;
  powerKw: number | null;
}

/** Esquemas de conexión de la recarga del vehículo eléctrico (ITC-BT-52). */
export type EvScheme = "1a" | "1b" | "1c" | "2" | "3a" | "3b" | "4a" | "4b";

export interface EvCharging {
  present: boolean;
  powerKw: number | null;
  schemes: EvScheme[];
  outdoor: boolean;
  mode4: boolean;
  /** Solo se instala la recarga en un aparcamiento que ya existe, de un edificio de viviendas (ITC-BT-04, apdo. 3.1). */
  existingResidentialGarage: boolean;
}

/** Con qué se compararon las medidas en el acta de pruebas de la que vienen. */
export interface ReportLimits {
  /** Aislamiento mínimo según la tensión de la instalación (ITC-BT-19, tabla 3), en MΩ. */
  insulationMohm: number;
  /** Resistencia de tierra máxima con los diferenciales y el emplazamiento del acta, en Ω. */
  earthOhm: number | null;
  /** Circuitos del acta que quedaron sin medir. */
  unmeasuredCircuits: number;
}

/** Verificaciones previas a la puesta en servicio, para el certificado. */
export interface Verification {
  /** Resistencia de aislamiento medida, en MΩ. */
  insulationMohm: number | null;
  /** Resistencia de tierra medida, en Ω. */
  earthResistanceOhm: number | null;
  rcdTripOk: boolean;
  continuityOk: boolean;
  /** Referencia del certificado del organismo de control, si hubo inspección inicial. */
  inspectionReference: string;
  notes: string;
  /** Límites del acta de pruebas de la que vienen las medidas; `null` si se han escrito a mano. */
  reportLimits: ReportLimits | null;
}

export interface Signature {
  place: string;
  /** Fecha en formato AAAA-MM-DD. */
  date: string;
}

/** Plano de /planos del que sale el expediente: con él se encuentra el presupuesto de la misma obra. */
export interface PlanLink {
  /** Fecha y hora del resumen del plano, en ISO: la misma que lleva el presupuesto que sale de él. */
  createdAt: string;
  /** Unidad del plano: «Vivienda», «Local 1», «Vivienda 1.º A»... */
  unitName: string;
  /** Archivos del plano, separados por comas: «piso.dxf». */
  files: string;
}

export interface Dossier {
  /** Versión del formato de estos datos, para poder leer borradores antiguos. */
  version: 1;
  region: RegionCode;
  kind: InstallationKind;
  work: WorkKind;
  /** Solo ampliaciones y modificaciones: cómo era la instalación */
  existing: ExistingInstallation;
  /** Local con riesgo de incendio o explosión (ITC-BT-29). */
  fireRisk: boolean;
  holder: Party;
  representative: { name: string; idNumber: string };
  site: Site;
  supply: Supply;
  installer: Installer;
  designer: Designer;
  link: LinkInstallation;
  board: Board;
  circuits: Circuit[];
  bathroom: Bathroom;
  specialPremises: SpecialPremises[];
  otherInstallations: OtherInstallation[];
  pool: Pool;
  ev: EvCharging;
  /** Texto libre para el croquis del trazado y el plano de emplazamiento. */
  layoutNote: string;
  locationNote: string;
  verification: Verification;
  signature: Signature;
  /** Plano del que sale, o `null` si se rellenó a mano. */
  plan: PlanLink | null;
  /** Croquis del trazado: el dibujo de cada planta con su instalación, si el expediente sale de un plano. */
  sketches: PlanSketch[];
  /** Cliente e instalación de la agenda de los que es esta memoria, o `null`. */
  agenda: AgendaLink | null;
}

/** Obra de la agenda (cliente y, si se sabe, instalación) a la que pertenece la memoria. */
export interface AgendaLink {
  clientId: string;
  installationId: string | null;
}
