// Expedientes al azar, pero siempre iguales para la misma semilla: sirven para
// pasar todos los impresos por datos raros (tablas llenas, textos largos,
// casillas vacías) y comprobar que nada se rompe ni se sale de su sitio.

import { emptyDossier, newRcd } from "@/lib/documentos/expediente";
import { LINE_METHOD_IDS } from "@/lib/documentos/metodos";
import type { Circuit, Dossier, InstallationKind, Line, OtherInstallationType, RegionCode, SpecialPremisesType, WorkKind } from "@/lib/documentos/tipos";
import { DWELLING_CIRCUITS, STANDARD_SECTIONS_MM2, type DwellingCircuitCode, type LineType } from "@/lib/normativa/rebt";

/** Generador de números al azar con semilla (mulberry32). */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const KINDS: InstallationKind[] = ["dwelling", "detachedDwelling", "premises", "publicPremises", "industry", "commonServices", "garageNatural", "garageForced", "outdoorLighting", "temporaryWorks", "other"];
const SPECIALS: SpecialPremisesType[] = ["humid", "wet", "highTemperature", "lowTemperature", "corrosion", "dusty", "batteries", "electricService"];
const OTHERS: OtherInstallationType[] = ["outdoorLighting", "extraLowVoltage", "luminousSigns", "fairs", "agricultural", "generating", "caravans", "marinas", "heatingCables", "waterPumps", "saunas", "homeAutomation", "evCharging"];
const SYSTEMS = ["", "Tubo empotrado en obra", "Tubo en montaje superficial", "Tubo enterrado", "Canal protectora", "Conducto de obra de fábrica", "Bandeja", "Canalización enterrada bajo tubo de 160 mm de doble pared con testigo cerámico y cinta de señalización"];
const CABLES = ["", "H07V-K", "H07Z1-K (AS)", "ES07Z1-K (AS)", "RV-K 0,6/1 kV", "RZ1-K (AS) 0,6/1 kV"];
const NAMES = ["Alumbrado", "Tomas de la barra", "Climatización con bomba de calor y recuperador de la planta alta", "Extractor de cocina industrial", "Rótulo", "Cámara frigorífica de conservación de congelados n.º 2", "Escalera", "Ascensor", "Portal", "Grupo de presión", ""];

export function randomDossier(seed: number, region: RegionCode): Dossier {
  const random = seeded(seed);
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)];
  const chance = (p: number) => random() < p;
  const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  const maybe = <T>(value: T, p = 0.8): T | null => (chance(p) ? value : null);
  const words = (short: string, long: string) => (chance(0.15) ? "" : chance(0.35) ? long : short);

  const dossier = emptyDossier("2026-12-23");
  dossier.region = region;
  dossier.kind = pick(KINDS);
  dossier.work = pick<WorkKind>(["new", "extension", "modification"]);
  dossier.fireRisk = chance(0.1);
  const dwelling = dossier.kind === "dwelling" || dossier.kind === "detachedDwelling";
  const supplyType: LineType = chance(dwelling ? 0.2 : 0.6) ? "threePhase" : "singlePhase";

  Object.assign(dossier.holder, {
    name: words("Ana Ruiz Gil", "Comunidad de Propietarios Residencial Jardines de la Alameda del Rey, fase segunda"),
    idNumber: words("12345678Z", "H12345674"),
    address: words("Calle Mayor, 12, 2.º A", "Avenida de la Constitución Española de 1978, 124 bis, escalera izquierda, 14.º derecha, puerta 53"),
    postalCode: words("46001", "28080"),
    town: words("Valencia", "San Sebastián de los Reyes y Alcobendas"),
    province: words("Valencia", "Santa Cruz de Tenerife"),
    email: words("ana@example.com", "administracion.fincas.residencial.jardines@example-correo-largo.com"),
    phone: words("600000000", "+34 600 000 000 / 900 000 000"),
  });
  dossier.representative = { name: words("Luis Gil", "María de las Mercedes Fernández de Córdoba y Álvarez de Toledo"), idNumber: words("87654321X", "X1234567L") };
  Object.assign(dossier.site, {
    address: words("Calle Mayor, 12, 2.º A", "Polígono industrial Camí de la Mar, parcela 14-B, nave 27, junto a la rotonda de la carretera de Alicante"),
    postalCode: words("46001", "28080"),
    town: words("Valencia", "San Sebastián de los Reyes y Alcobendas"),
    province: words("Valencia", "Santa Cruz de Tenerife"),
    phone: words("600000000", "+34 600 000 000"),
    cadastralRef: words("9872023VH5797S0001WX", "9872023VH5797S0001WX"),
    use: words("Vivienda", "Bar restaurante con cocina industrial, terraza cubierta y almacén refrigerado en el sótano"),
    surfaceM2: maybe(int(20, 2500)),
    capacity: words("40", "120 personas en sala y 35 en terraza"),
    parkingSpaces: maybe(int(1, 200), 0.4),
  });
  Object.assign(dossier.supply, {
    lineType: supplyType,
    distributor: words("i-DE", "Distribuidora Eléctrica Hermanos Caballero Rebollo de la Sierra, S.L.U."),
    cups: words("ES0021000000000001XX", "ES0021000000000001XX0F"),
    plannedPowerW: maybe(int(3, 120) * 500),
    grade: chance(0.5) ? "basic" : "high",
    inverterKw: maybe(int(1, 40) / 2, 0.4),
    solarModules: words("8 × 450 W", "24 módulos monocristalinos de 455 W en dos cadenas de 12, cubierta sureste"),
  });
  Object.assign(dossier.installer, {
    company: words("Instalaciones Ruiz", "Montajes Eléctricos y Telecomunicaciones del Mediterráneo Occidental, S.L."),
    companyId: words("B12345674", "B12345674"),
    registration: words("46/1234", "EIBT-2026-00012345-CV"),
    installerName: words("Pep Mas", "Francisco de Asís Hernández-Carrillo de Albornoz"),
    installerId: words("11111111H", "11111111H"),
    category: chance(0.5) ? "IBTB" : "IBTE",
    specialities: [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(() => chance(0.4)),
    address: words("Calle Taller, 3", "Avenida de los Naranjos, parcela 17, nave 4 bis, polígono industrial Norte"),
    town: words("Gandia", "Las Rozas de Madrid (Comunidad de Madrid)"),
    phone: words("600111222", "+34 600 111 222"),
    email: words("taller@example.com", "oficina.tecnica.montajes.mediterraneo@example-correo-largo.com"),
  });
  dossier.designer = { signs: chance(0.3), name: words("Eva Sanz", "Eva María Sanz de la Torre y Ortiz de Zárate"), collegiateNumber: words("12345", "COITI-12345-B"), college: words("COITI Valencia", "Colegio Oficial de Graduados e Ingenieros Técnicos Industriales de Valencia") };

  const fillLine = (line: Line) => {
    const threePhase = supplyType === "threePhase" && chance(0.5);
    line.lineType = threePhase ? "threePhase" : "singlePhase";
    line.powerW = maybe(int(1, 160) * 125);
    line.powerFactor = pick([1, 0.9, 0.85, 0.8]);
    line.lengthM = maybe(int(1, 900) / 10);
    line.sectionMm2 = maybe(pick(STANDARD_SECTIONS_MM2));
    line.material = chance(0.1) ? "aluminium" : "copper";
    line.insulation = chance(0.5) ? "PVC" : "XLPE";
    line.method = pick(LINE_METHOD_IDS);
    line.manualAmpacityA = maybe(int(10, 400), 0.15);
    line.correctionFactor = pick([1, 1, 0.8, 0.65]);
    line.protectionA = maybe(pick([10, 16, 20, 25, 32, 40, 63, 100]));
    line.cable = pick(CABLES);
  };

  const { link } = dossier;
  Object.assign(link.cgp, { present: chance(0.7), location: words("Fachada", "Hornacina en la fachada de la calle posterior, junto al acceso al aparcamiento"), feed: pick([null, "overhead", "underground"] as const), mounting: pick([null, "surface", "niche"] as const), scheme: words("CGP-7", "CGP-9 con bases portafusibles cerradas BUC"), ratedA: maybe(pick([100, 160, 250])), fuseA: maybe(pick([63, 80, 100, 160, 250])) });
  fillLine(link.lga);
  Object.assign(link.lga, { present: chance(0.5), system: pick(SYSTEMS), conduitMm: maybe(pick([75, 110, 140, 160])) });
  Object.assign(link.meters, { inScope: chance(0.6), placement: pick(["individual", "cpm", "concentratedRoom", "concentratedCabinet", "other"] as const), otherPlace: words("Zaguán", "Armario del rellano de la planta baja junto al cuarto de basuras"), centralisations: maybe(int(1, 4)), totalMeters: maybe(int(1, 60)), mainSwitchA: maybe(pick([160, 250])), extinguisher: words("21B", "Extintor móvil de eficacia 21A 113B C en el exterior del local") });
  fillLine(link.di);
  Object.assign(link.di, { lineType: supplyType, system: pick(SYSTEMS), conduitMm: maybe(pick([32, 40, 50, 63])) });
  Object.assign(link.earth, { electrode: words("2 picas de acero cobreado de 2 m", "Anillo de cobre desnudo de 35 mm² en el perímetro de la cimentación con cuatro picas de 2 m"), bondConductor: words("Cobre de 16 mm²", "Conductor de cobre aislado H07Z1-K (AS) de 35 mm² bajo tubo hasta el borne principal"), resistanceOhm: maybe(int(1, 9000) / 10), conductiveLocation: chance(0.2) });

  const { board } = dossier;
  board.location = words("Recibidor", "Trastienda, junto a la puerta del almacén, a 1,80 m del suelo y con cerradura");
  board.mainBreakerA = maybe(pick([25, 32, 40, 50, 63, 100, 160, 250]), 0.9);
  board.mainBreakingKa = maybe(pick([4.5, 6, 10, 25]));
  board.mainRcd = { present: chance(0.3), ratedA: maybe(pick([40, 63, 100])), sensitivityMa: maybe(pick([30, 300])) };
  board.rcds = Array.from({ length: int(0, 7) }, (_, index) => {
    const rcd = newRcd(`rcd${index}`, maybe(pick([25, 40, 63, 80])));
    rcd.sensitivityMa = maybe(pick([30, 30, 300]), 0.9);
    rcd.type = pick(["AC", "A", "F", "B"] as const);
    return rcd;
  });
  board.surge = words("Tipo 2, In 20 kA, Up 1,5 kV", "Protección combinada permanente y transitoria tipo 1 + 2, Iimp 12,5 kA, In 20 kA, Up 1,5 kV, con desconexión por bobina");
  board.surgeOtherLevels = words("", "Tipo 3 en el armario de comunicaciones");

  const codes = Object.keys(DWELLING_CIRCUITS) as DwellingCircuitCode[];
  dossier.circuits = Array.from({ length: pick([0, 1, 5, 7, 12, 13, 20, int(1, 34)]) }, (_, index): Circuit => {
    const dwellingCode = dwelling && chance(0.85) ? pick(codes) : null;
    const circuit: Circuit = {
      ...structuredClone(link.di),
      id: `c${index}`,
      code: dwellingCode ? (chance(0.7) ? dwellingCode : `${dwellingCode}.${index + 1}`) : chance(0.9) ? `${pick(["L", "F", "C", "A"])}${index + 1}` : "",
      name: dwellingCode ? DWELLING_CIRCUITS[dwellingCode].name : pick(NAMES),
      use: dwellingCode === "C1" || (!dwellingCode && chance(0.4)) ? "lighting" : "power",
      dwellingCode,
      points: maybe(int(1, 40)),
      rcdId: board.rcds.length > 0 && chance(0.9) ? pick(board.rcds).id : "",
      conduitMm: maybe(pick([16, 20, 25, 32])),
    };
    fillLine(circuit);
    circuit.sectionMm2 = maybe(pick([1.5, 2.5, 4, 6, 10, 16, 25]), 0.95);
    circuit.protectionA = maybe(pick([10, 16, 20, 25, 32, 40]), 0.95);
    delete (circuit as Partial<{ system: string }>).system;
    return circuit;
  });

  dossier.bathroom.present = chance(0.5);
  dossier.bathroom.accessibleParts = words("Tuberías de cobre", "Tuberías metálicas de agua fría, agua caliente, calefacción, desagües y marcos metálicos de las mamparas");
  dossier.specialPremises = SPECIALS.filter(() => chance(0.25)).map((type) => ({ type, description: words("Cocina", "Sala de calderas y cuarto de lavado de utensilios con baldeo diario a presión") }));
  dossier.otherInstallations = OTHERS.filter(() => chance(0.2)).map((type) => ({ type, description: words("Según planos", "Conjunto de luminarias de la fachada, las marquesinas y el jardín, con reloj astronómico"), powerKw: maybe(int(1, 200) / 10) }));
  dossier.pool.present = chance(0.2);
  dossier.pool.kind = chance(0.5) ? "pool" : "fountain";
  dossier.pool.powerKw = maybe(int(1, 80) / 10);
  Object.assign(dossier.ev, { present: chance(0.3), powerKw: maybe(pick([3.7, 7.4, 11, 22])), schemes: (["1a", "1b", "1c", "2", "3a", "3b", "4a", "4b"] as const).filter(() => chance(0.2)), outdoor: chance(0.4), mode4: chance(0.2) });
  Object.assign(dossier.verification, { insulationMohm: maybe(pick([0.2, 5, 200])), earthResistanceOhm: maybe(int(1, 300)), rcdTripOk: chance(0.6), continuityOk: chance(0.6), inspectionReference: words("", "OCA-2026-123456/BT"), notes: words("", "Se revisa el apriete de bornes, el equilibrado de fases y el disparo de los diferenciales con el botón de prueba.") });
  dossier.signature.place = words("Valencia", "San Sebastián de los Reyes");
  const paragraph = "La instalación parte del cuadro general, con canalización empotrada en tabiques y por falso techo registrable. Los mecanismos son de superficie en el almacén y empotrados en la zona de público. ";
  dossier.locationNote = chance(0.15) ? "" : paragraph.repeat(pick([1, 2, 6]));
  dossier.layoutNote = chance(0.2) ? "" : paragraph.repeat(pick([1, 3]));
  return dossier;
}
