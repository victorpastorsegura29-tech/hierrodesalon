// Casillas del impreso canario con nombre: el formulario del Gobierno de
// Canarias llama a sus casillas «Text975», «Button1051»... (ver mtd-campos.ts,
// generado del propio PDF). Aquí se dice qué es cada una, mirando dónde cae
// sobre el dibujo del impreso. Las tablas van de arriba abajo.

import { MTD_CANARIAS_FIELDS as F } from "./mtd-campos";

type Name = keyof typeof F;

/** Pie de las hojas 1 a 10: quien firma, su documento, la fecha y los números de empresa y de colegiado. */
const footer = (name: Name, id: Name, date: Name, company: Name, college: Name) =>
  ({ name: F[name], id: F[id], date: F[date], company: F[company], college: F[college] }) as const;

export const FOOTERS = [
  footer("Text1038", "Text1037", "Text1036", "Text1035", "Text1034"),
  footer("Text200", "Text201", "Text202", "Text203", "Text204"),
  footer("Text55", "Text56", "Text57", "Text58", "Text59"),
  footer("Text153", "Text154", "Text155", "Text156", "Text157"),
  footer("Text159", "Text160", "Text161", "Text162", "Text163"),
  footer("Text679", "Text680", "Text681", "Text682", "Text683"),
  footer("Text674", "Text675", "Text676", "Text677", "Text678"),
  footer("Text667", "Text668", "Text669", "Text670", "Text671"),
  footer("Text660", "Text661", "Text662", "Text663", "Text664"),
  footer("Text610", "Text611", "Text612", "Text613", "Text614"),
] as const;

/** Hoja 1: titular, ubicación y características eléctricas. */
export const P1 = {
  holderName: F["Text975"],
  holderId: F["Text982"],
  street: F["Text976"],
  number: F["Text977"],
  floor: F["Text978"],
  town: F["Text983"],
  island: F["Text979"],
  phone: F["Text986"],
  postalCode: F["Text984"],
  surface: F["Text980"],
  use: F["Text985"],
  storeys: F["Text981"],
  installedW: F["Text987"],
  plannedW: F["Text988"],
  v230: F["Button1051"],
  v400: F["Button1050"],
  vOther: F["Button1049"],
  vOtherValue: F["Text989"],
  // Naturaleza de los conductores
  serviceOverhead: F["Button1039"],
  serviceUnderground: F["Button1040"],
  serviceCu: F["Button1042"],
  serviceAl: F["Button1041"],
  lgaCu: F["Button1043"],
  lgaAl: F["Button1044"],
  diCu: F["Button1045"],
  diAl: F["Button1046"],
  interiorCu: F["Button1048"],
  interiorAl: F["Button1047"],
  // Aislamiento (la acometida y la LGA ya vienen marcadas 0,6/1 kV en el impreso)
  di450: F["Button1078"],
  di06: F["Button1079"],
  interior450: F["Button1081"],
  interior06: F["Button1080"],
  /** Por columnas: acometida, LGA, derivación individual e instalación interior. */
  insulationClass: [F["Text990"], F["Text991"], F["Text992"], F["Text993"]],
  section: [F["Text997"], F["Text996"], F["Text995"], F["Text994"]],
  conduit: [F["Text998"], F["Text999"], F["Text1000"], F["Text1001"]],
  conduitSize: [F["Text1002"], F["Text1003"], F["Text1004"], F["Text1005"]],
  methodRef: [F["Text1006"], F["Text1008"], F["Text1010"], F["Text1012"]],
  methodType: [F["Text1007"], F["Text1009"], F["Text1011"], F["Text1013"]],
  // Protecciones (las casillas de la izquierda marcan cuáles hay)
  hasMainBreaker: F["Button1074"],
  hasBreakers: F["Button1075"],
  hasSurge: F["Button1076"],
  hasRcd: F["Button1077"],
  mainBreakerA: F["Text1014"],
  breakers: F["Text1017"],
  surgeKv: F["Text1018"],
  rcdAC: F["Button1055"],
  rcdA: F["Button1056"],
  rcdS: F["Button1057"],
  rcdB: F["Button1058"],
  rcdCount: F["Text1019"],
  rcdMa: F["Text1020"],
  rcdRatedA: F["Text1021"],
  // Medida
  meters: F["Text1023"],
  meterSwitchA: F["Text1022"],
  // Puesta a tierra
  electrode: F["Text1024"],
  earthConductor: F["Text1025"],
  protectiveConductor: F["Text1026"],
  equipotentialYes: F["Button1059"],
  equipotentialNo: F["Button1060"],
  equipotentialSection: F["Text1027"],
  earthOhm: F["Text1028"],
  // Cuadros y tensión de seguridad
  boards: F["Text1032"],
  mainBoards: F["Text1029"],
  secondaryBoards: F["Text1030"],
  otherBoards: F["Text1031"],
  safety50: F["Button1061"],
  safety24: F["Button1062"],
  safety12: F["Button1063"],
  // Tipo de instalación
  typeNormal: F["Button1073"],
  typePublic: F["Button1072"],
  typeFire: F["Button1071"],
  typeSpecialPremises: F["Button1070"],
  typeSpecialInstallation: F["Button1069"],
  typeHomeAutomation: F["Button1068"],
  typeOther: F["Button1067"],
  budget: F["Text1033"],
} as const;

/** Hoja 2: edificios destinados principalmente a viviendas. */
export const P2 = {
  /** Filas de grado básico y elevado: marca del grado, número, superficie y potencia por vivienda. */
  dwellings: [
    { mark: F["Text164"], count: F["Text166"], surface: F["Text168"], powerW: F["Text170"] },
    { mark: F["Text165"], count: F["Text167"], surface: F["Text169"], powerW: F["Text171"] },
  ],
  averageW: F["Text172"],
  simultaneity: F["Text174"],
  simultaneousW: F["Text173"],
  commonLightingW: F["Text175"],
  hydroW: F["Text176"],
  otherServicesW: F["Text177"],
  commonServicesW: F["Text178"],
  premisesCount: F["Text179"],
  premisesSurface: F["Text180"],
  premisesSpecific: F["Text181"],
  premisesW: F["Text182"],
  garageYes: F["Button687"],
  garageNo: F["Button688"],
  garageNatural: F["Button685"],
  garageForced: F["Button686"],
  parkingSpaces: F["Text183"],
  garageSurface: F["Text184"],
  garageW: F["Text185"],
  buildingW: F["Text186"],
  /** Circuitos C6 a C12 de la vivienda de grado elevado, y «Otros». */
  elevatedCircuits: [F["Button205"], F["Button206"], F["Button207"], F["Button208"], F["Button209"], F["Button210"], F["Button211"]],
  elevatedOther: F["Button212"],
  elevatedOtherText: F["Text213"],
  otherServices: [
    { name: F["Text187"], powerW: F["Text193"] },
    { name: F["Text188"], powerW: F["Text194"] },
    { name: F["Text189"], powerW: F["Text195"] },
    { name: F["Text190"], powerW: F["Text196"] },
    { name: F["Text191"], powerW: F["Text197"] },
    { name: F["Text192"], powerW: F["Text198"] },
  ],
  otherServicesTotalW: F["Text199"],
} as const;

const receivers = (names: Name[], powers: Name[]) => names.map((name, index) => ({ name: F[name], powerW: F[powers[index]] }));

/** Hoja 3: locales, oficinas o industrias, con receptores conocidos (9 filas de alumbrado y 9 de fuerza). */
export const P3 = {
  lighting: receivers(
    ["Text21", "Text22", "Text23", "Text24", "Text25", "Text26", "Text27", "Text28", "Text29"],
    ["Text1", "Text2", "Text3", "Text4", "Text5", "Text6", "Text7", "Text8", "Text9"],
  ),
  power: receivers(
    ["Text30", "Text31", "Text32", "Text33", "Text34", "Text35", "Text36", "Text37", "Text38"],
    ["Text11", "Text12", "Text13", "Text14", "Text15", "Text16", "Text17", "Text18", "Text19"],
  ),
  totalLightingW: F["Text10"],
  totalPowerW: F["Text20"],
  premisesCount: F["Text39"],
  industriesCount: F["Text40"],
  premisesSurface: F["Text41"],
  industriesSurface: F["Text42"],
  plannedW: F["Text45"],
  totalW: F["Text46"],
} as const;

/** Hoja 4: suministros singulares (luz de obra, alumbrados festivos, bomba de riego...), 10 filas de cada. */
export const P4 = {
  lighting: receivers(
    ["Text110", "Text111", "Text112", "Text113", "Text114", "Text115", "Text116", "Text117", "Text118", "Text119"],
    ["Text120", "Text121", "Text122", "Text123", "Text124", "Text125", "Text126", "Text127", "Text128", "Text129"],
  ),
  power: receivers(
    ["Text142", "Text143", "Text144", "Text145", "Text146", "Text147", "Text148", "Text149", "Text150", "Text151"],
    ["Text131", "Text132", "Text133", "Text134", "Text135", "Text136", "Text137", "Text138", "Text139", "Text140"],
  ),
  totalLightingW: F["Text130"],
  totalPowerW: F["Text141"],
  totalW: F["Text152"],
} as const;

/** Hojas 5 a 10: recuadros grandes y la casilla «Se adjuntan hojas complementarias». */
export const P5 = {
  memory: F["Text1040"],
  /** El recuadro lleva 22 renglones de puntos cada 23 pt: caben dos líneas de texto por renglón sin pisarlos. */
  memoryLines: { top: 152.9, pitch: 11.5, count: 44 },
  moreSheets: F["Button158"],
} as const;
export const P7 = { layout: F["Text1041"], moreSheets: F["Button672"], attachedSheets: F["Button673"] } as const;
export const P8 = { unifilar: F["Text1043"], moreSheets: F["Button666"] } as const;
export const P9 = { location: F["Text1042"], moreSheets: F["Button665"] } as const;

/** Hoja 11: quién hace la memoria, número de documentos y fecha. */
export const P11 = {
  byInstaller: F["Button616"],
  installerName: F["Text633"],
  installerCard: F["Text634"],
  basic: F["Button625"],
  specialist: F["Button626"],
  /** Modalidades de especialista que trae el impreso: 1, 6, 7, 8 y 9 (E1, E6...). */
  specialities: { 1: F["Button627"], 6: F["Button628"], 7: F["Button629"], 8: F["Button630"], 9: F["Button631"] },
  company: F["Text635"],
  companyCard: F["Text639"],
  companyAddress: F["Text637"],
  companyNumber: F["Text640"],
  companyTown: F["Text638"],
  companyPostalCode: F["Text645"],
  companyPhone: F["Text641"],
  byTechnician: F["Button632"],
  techName: F["Text646"],
  collegiateNumber: F["Text642"],
  techAddress: F["Text647"],
  techNumber: F["Text643"],
  techTown: F["Text648"],
  techPostalCode: F["Text650"],
  techPhone: F["Text644"],
  college: F["Text649"],
  documents: F["Text651"],
  day: F["Text652"],
  month: F["Text653"],
  year: F["Text654"],
} as const;

/** Hoja 6: filas del cuadro resumen de cálculo, de arriba abajo (las que tienen `name` dejan escribir qué línea es). */
export const CALC_ROWS = [
  { powerW: F["Text214"], voltageV: F["Text550"], currentA: F["Text601"], factor: F["Text689"], correctedA: F["Text690"], conductors: F["Text590"], insulationV: F["Text691"], dropPercent: F["Text692"], ampacityA: F["Text693"], fuseA: F["Text694"], breakerA: F["Text695"], lengthM: F["Text696"], totalDropPercent: F["Text697"], shortCircuitA: F["Text698"] },
  { powerW: F["Text215"], voltageV: F["Text551"], currentA: F["Text602"], factor: F["Text158"], correctedA: F["Text205"], conductors: F["Text591"], insulationV: F["Text206"], dropPercent: F["Text207"], ampacityA: F["Text208"], fuseA: F["Text209"], breakerA: F["Text210"], lengthM: F["Text211"], totalDropPercent: F["Text212"], shortCircuitA: F["Text609"] },
  { powerW: F["Text216"], voltageV: F["Text552"], currentA: F["Text603"], factor: F["Text699"], correctedA: F["Text700"], conductors: F["Text592"], insulationV: F["Text622"], dropPercent: F["Text625"], ampacityA: F["Text627"], fuseA: F["Text665"], breakerA: F["Text666"], lengthM: F["Text672"], totalDropPercent: F["Text687"], shortCircuitA: F["Text688"] },
  { powerW: F["Text217"], voltageV: F["Text553"], currentA: F["Text604"], factor: F["Text701"], correctedA: F["Text702"], conductors: F["Text593"], insulationV: F["Text623"], dropPercent: F["Text626"], ampacityA: F["Text659"], fuseA: F["Text673"], breakerA: F["Text710"], lengthM: F["Text715"], totalDropPercent: F["Text720"], shortCircuitA: F["Text725"] },
  { powerW: F["Text218"], voltageV: F["Text554"], currentA: F["Text605"], factor: F["Text703"], correctedA: F["Text704"], conductors: F["Text594"], insulationV: F["Text624"], dropPercent: F["Text630"], ampacityA: F["Text631"], fuseA: F["Text684"], breakerA: F["Text711"], lengthM: F["Text716"], totalDropPercent: F["Text721"], shortCircuitA: F["Text726"] },
  { name: F["Text961"], powerW: F["Text219"], voltageV: F["Text555"], currentA: F["Text606"], factor: F["Text705"], correctedA: F["Text706"], conductors: F["Text595"], insulationV: F["Text628"], dropPercent: F["Text632"], ampacityA: F["Text658"], fuseA: F["Text685"], breakerA: F["Text712"], lengthM: F["Text717"], totalDropPercent: F["Text722"], shortCircuitA: F["Text727"] },
  { name: F["Text960"], powerW: F["Text220"], voltageV: F["Text556"], currentA: F["Text607"], factor: F["Text707"], correctedA: F["Text708"], conductors: F["Text596"], insulationV: F["Text629"], dropPercent: F["Text656"], ampacityA: F["Text657"], fuseA: F["Text686"], breakerA: F["Text713"], lengthM: F["Text718"], totalDropPercent: F["Text723"], shortCircuitA: F["Text728"] },
  { name: F["Text959"], powerW: F["Text221"], voltageV: F["Text557"], currentA: F["Text608"], factor: F["Text709"], correctedA: F["Text616"], conductors: F["Text571"], insulationV: F["Text617"], dropPercent: F["Text618"], ampacityA: F["Text619"], fuseA: F["Text620"], breakerA: F["Text714"], lengthM: F["Text719"], totalDropPercent: F["Text724"], shortCircuitA: F["Text729"] },
  { powerW: F["Text222"], voltageV: F["Text558"], currentA: F["Text559"], factor: F["Text560"], correctedA: F["Text561"], conductors: F["Text562"], insulationV: F["Text563"], dropPercent: F["Text564"], ampacityA: F["Text565"], fuseA: F["Text566"], breakerA: F["Text567"], lengthM: F["Text568"], totalDropPercent: F["Text569"], shortCircuitA: F["Text570"] },
  { powerW: F["Text223"], voltageV: F["Text599"], currentA: F["Text730"], factor: F["Text731"], correctedA: F["Text732"], conductors: F["Text572"], insulationV: F["Text809"], dropPercent: F["Text810"], ampacityA: F["Text811"], fuseA: F["Text812"], breakerA: F["Text813"], lengthM: F["Text814"], totalDropPercent: F["Text815"], shortCircuitA: F["Text816"] },
  { name: F["Text955"], powerW: F["Text224"], voltageV: F["Text600"], currentA: F["Text733"], factor: F["Text734"], correctedA: F["Text735"], conductors: F["Text573"], insulationV: F["Text817"], dropPercent: F["Text818"], ampacityA: F["Text819"], fuseA: F["Text820"], breakerA: F["Text821"], lengthM: F["Text822"], totalDropPercent: F["Text823"], shortCircuitA: F["Text824"] },
  { name: F["Text956"], powerW: F["Text225"], voltageV: F["Text747"], currentA: F["Text748"], factor: F["Text749"], correctedA: F["Text737"], conductors: F["Text574"], insulationV: F["Text825"], dropPercent: F["Text826"], ampacityA: F["Text827"], fuseA: F["Text828"], breakerA: F["Text829"], lengthM: F["Text830"], totalDropPercent: F["Text831"], shortCircuitA: F["Text832"] },
  { name: F["Text957"], powerW: F["Text226"], voltageV: F["Text746"], currentA: F["Text745"], factor: F["Text744"], correctedA: F["Text743"], conductors: F["Text575"], insulationV: F["Text833"], dropPercent: F["Text834"], ampacityA: F["Text839"], fuseA: F["Text840"], breakerA: F["Text842"], lengthM: F["Text844"], totalDropPercent: F["Text846"], shortCircuitA: F["Text848"] },
  { name: F["Text958"], powerW: F["Text227"], voltageV: F["Text739"], currentA: F["Text740"], factor: F["Text741"], correctedA: F["Text742"], conductors: F["Text576"], insulationV: F["Text836"], dropPercent: F["Text837"], ampacityA: F["Text838"], fuseA: F["Text841"], breakerA: F["Text843"], lengthM: F["Text845"], totalDropPercent: F["Text847"], shortCircuitA: F["Text849"] },
  { name: F["Text962"], powerW: F["Text228"], voltageV: F["Text750"], currentA: F["Text751"], factor: F["Text752"], correctedA: F["Text753"], conductors: F["Text577"], insulationV: F["Text850"], dropPercent: F["Text851"], ampacityA: F["Text853"], fuseA: F["Text854"], breakerA: F["Text855"], lengthM: F["Text856"], totalDropPercent: F["Text857"], shortCircuitA: F["Text858"] },
  { name: F["Text963"], powerW: F["Text229"], voltageV: F["Text756"], currentA: F["Text757"], factor: F["Text758"], correctedA: F["Text759"], conductors: F["Text578"], insulationV: F["Text859"], dropPercent: F["Text860"], ampacityA: F["Text861"], fuseA: F["Text862"], breakerA: F["Text863"], lengthM: F["Text864"], totalDropPercent: F["Text865"], shortCircuitA: F["Text866"] },
  { name: F["Text964"], powerW: F["Text230"], voltageV: F["Text760"], currentA: F["Text761"], factor: F["Text763"], correctedA: F["Text764"], conductors: F["Text579"], insulationV: F["Text867"], dropPercent: F["Text878"], ampacityA: F["Text889"], fuseA: F["Text890"], breakerA: F["Text891"], lengthM: F["Text892"], totalDropPercent: F["Text893"], shortCircuitA: F["Text894"] },
  { name: F["Text965"], powerW: F["Text231"], voltageV: F["Text765"], currentA: F["Text766"], factor: F["Text767"], correctedA: F["Text768"], conductors: F["Text580"], insulationV: F["Text868"], dropPercent: F["Text879"], ampacityA: F["Text895"], fuseA: F["Text905"], breakerA: F["Text907"], lengthM: F["Text909"], totalDropPercent: F["Text911"], shortCircuitA: F["Text913"] },
  { name: F["Text966"], powerW: F["Text232"], voltageV: F["Text769"], currentA: F["Text772"], factor: F["Text773"], correctedA: F["Text785"], conductors: F["Text581"], insulationV: F["Text869"], dropPercent: F["Text880"], ampacityA: F["Text896"], fuseA: F["Text906"], breakerA: F["Text908"], lengthM: F["Text910"], totalDropPercent: F["Text912"], shortCircuitA: F["Text914"] },
  { name: F["Text967"], powerW: F["Text233"], voltageV: F["Text770"], currentA: F["Text771"], factor: F["Text774"], correctedA: F["Text786"], conductors: F["Text582"], insulationV: F["Text870"], dropPercent: F["Text881"], ampacityA: F["Text897"], fuseA: F["Text915"], breakerA: F["Text923"], lengthM: F["Text932"], totalDropPercent: F["Text931"], shortCircuitA: F["Text930"] },
  { name: F["Text968"], powerW: F["Text234"], voltageV: F["Text777"], currentA: F["Text776"], factor: F["Text775"], correctedA: F["Text787"], conductors: F["Text583"], insulationV: F["Text871"], dropPercent: F["Text882"], ampacityA: F["Text898"], fuseA: F["Text916"], breakerA: F["Text924"], lengthM: F["Text933"], totalDropPercent: F["Text934"], shortCircuitA: F["Text929"] },
  { name: F["Text969"], powerW: F["Text235"], voltageV: F["Text778"], currentA: F["Text781"], factor: F["Text788"], correctedA: F["Text789"], conductors: F["Text584"], insulationV: F["Text872"], dropPercent: F["Text883"], ampacityA: F["Text899"], fuseA: F["Text917"], breakerA: F["Text925"], lengthM: F["Text926"], totalDropPercent: F["Text927"], shortCircuitA: F["Text928"] },
  { name: F["Text970"], powerW: F["Text236"], voltageV: F["Text779"], currentA: F["Text780"], factor: F["Text791"], correctedA: F["Text790"], conductors: F["Text585"], insulationV: F["Text873"], dropPercent: F["Text884"], ampacityA: F["Text900"], fuseA: F["Text918"], breakerA: F["Text935"], lengthM: F["Text944"], totalDropPercent: F["Text945"], shortCircuitA: F["Text950"] },
  { name: F["Text971"], powerW: F["Text237"], voltageV: F["Text782"], currentA: F["Text795"], factor: F["Text792"], correctedA: F["Text793"], conductors: F["Text586"], insulationV: F["Text874"], dropPercent: F["Text885"], ampacityA: F["Text901"], fuseA: F["Text919"], breakerA: F["Text936"], lengthM: F["Text943"], totalDropPercent: F["Text946"], shortCircuitA: F["Text951"] },
  { name: F["Text972"], powerW: F["Text238"], voltageV: F["Text796"], currentA: F["Text797"], factor: F["Text798"], correctedA: F["Text799"], conductors: F["Text587"], insulationV: F["Text875"], dropPercent: F["Text886"], ampacityA: F["Text902"], fuseA: F["Text920"], breakerA: F["Text937"], lengthM: F["Text942"], totalDropPercent: F["Text947"], shortCircuitA: F["Text952"] },
  { name: F["Text973"], powerW: F["Text239"], voltageV: F["Text802"], currentA: F["Text801"], factor: F["Text800"], correctedA: F["Text807"], conductors: F["Text588"], insulationV: F["Text876"], dropPercent: F["Text887"], ampacityA: F["Text903"], fuseA: F["Text921"], breakerA: F["Text938"], lengthM: F["Text941"], totalDropPercent: F["Text948"], shortCircuitA: F["Text953"] },
  { name: F["Text974"], powerW: F["Text240"], voltageV: F["Text804"], currentA: F["Text805"], factor: F["Text806"], correctedA: F["Text808"], conductors: F["Text589"], insulationV: F["Text877"], dropPercent: F["Text888"], ampacityA: F["Text904"], fuseA: F["Text922"], breakerA: F["Text939"], lengthM: F["Text940"], totalDropPercent: F["Text949"], shortCircuitA: F["Text954"] },
] as const;

/** Qué fila del cuadro es cada cosa. */
export const CALC = {
  service: 0,
  lga: 1,
  di: 2,
  /** «Instalaciones agrarias o de servicios»: Circuito 1, Circuito 2 y tres filas con nombre. */
  services: [3, 4, 5, 6, 7],
  /** Edificio de viviendas: derivaciones a servicios generales, a planta y cuatro con nombre. */
  buildingDerivations: [8, 9, 10, 11, 12, 13],
  /** Edificio de viviendas: los circuitos más importantes, cinco filas con nombre. */
  dwellingCircuits: [14, 15, 16, 17, 18],
  /** Locales, industrias o almacenes: cuatro filas de alumbrado y cuatro de fuerza, con nombre. */
  lighting: [19, 20, 21, 22],
  power: [23, 24, 25, 26],
  moreSheets: F["Button684"],
} as const;
