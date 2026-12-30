// Casos concretos del edificio: plantas tipo, alturas por planta, casas que no
// son edificios y nombres de archivo. Los barridos al azar están en
// edificios-aleatorios.test.ts.

import { describe, expect, it } from "vitest";
import { analyzePlan } from "@/lib/planos/analizar";
import { normalizeName } from "@/lib/planos/clasificar";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { ANY_OCCUPANCY_USE, analyzeBuilding, type BuildingAnalysis, type BuildingOptionsInput } from "@/lib/planos/edificio";
import { EXAMPLE_PLANS } from "@/lib/planos/ejemplos";
import { writeDxf, type DrawItem } from "@/lib/planos/escribir-dxf";
import { generatePlan } from "@/lib/planos/generador";
import { floorTitleFromFileName, parseFloorTitle } from "@/lib/planos/plantas";

const example = EXAMPLE_BUILDINGS[0];
const exampleSource = exampleBuildingDxf(example);
const analyzeExample = (input: BuildingOptionsInput = {}) => analyzeBuilding([{ name: example.fileName, source: exampleSource }], input);
const floorKey = (building: BuildingAnalysis, name: string) => building.floors.find((floor) => floor.name === name)!.key;
// Las pruebas que analizan el edificio de ejemplo entero tardan unos 3 s, y
// bastante más en un ordenador lento u ocupado: llevan su propio tiempo máximo.

describe("plantas tipo", () => {
  const base = analyzeExample();
  const typicalKey = floorKey(base, "Planta 1ª");
  const building = analyzeExample({ floors: { [typicalKey]: { repeat: 3 } } });
  const floorOf = new Map(building.floors.map((floor) => [floor.key, floor]));

  it("lo que suma cada planta por sus copias es lo mismo que los circuitos enteros", () => {
    // Cada circuito entero cuenta una vez por cada copia de su unidad; las zonas comunes, una vez.
    const copiesOf = new Map(building.units.map((unit) => [unit.key, unit.copies]));
    const wholeM = building.circuits.reduce((sum, circuit) => sum + circuit.conduitM * (copiesOf.get(circuit.unitKey) ?? 1), 0);
    const byFloorsM = building.floors.reduce((sum, floor) => sum + floor.analysis.circuits.reduce((inner, circuit) => inner + circuit.conduitM, 0) * floor.repeat, 0);
    expect(byFloorsM).toBeCloseTo(wholeM, 6);
    // El total del edificio es lo mismo con el margen de compra.
    const wholeOrderM = building.circuits.reduce((sum, circuit) => sum + circuit.conduitOrderM * (copiesOf.get(circuit.unitKey) ?? 1), 0);
    expect(building.totals.conduitM).toBeCloseTo(wholeOrderM, 6);
  });

  it("el montante de las zonas comunes sube una vez hasta la última planta", () => {
    const common = building.units.find((unit) => unit.type === "common")!;
    const circuits = building.circuits.filter((circuit) => circuit.unitKey === common.key && circuit.floorKeys.length > 1);
    expect(circuits.length).toBeGreaterThan(0);
    for (const circuit of circuits) {
      const panelFloor = floorOf.get(circuit.panelFloorKey)!;
      const floors = circuit.floorKeys.map((key) => floorOf.get(key)!);
      // Lo más alto: la última copia de la planta más alta del circuito.
      const top = Math.max(...floors.map((floor) => floor.elevationM + (floor.repeat - 1) * floor.heightM + floor.clearHeightM));
      const bottom = panelFloor.elevationM + panelFloor.clearHeightM;
      const parts = floors.map((floor) => floor.analysis.circuits.find((item) => item.id === circuit.id)!);
      // Bajadas a los puntos, por copia.
      const dropsM = floors.reduce((sum, floor, index) => {
        const points = parts[index].pointIds.map((id) => floor.analysis.points[id - 1]);
        const level = floor.clearHeightM;
        const drops = points.reduce((inner, point) => inner + Math.abs(level - point.heightM), 0);
        return sum + drops * (floor.key === panelFloor.key ? 1 : floor.repeat);
      }, 0);
      const panel = panelFloor.analysis.points[circuit.panelId - 1];
      const panelRise = Math.abs(panelFloor.clearHeightM - panel.heightM);
      expect(circuit.verticalM - dropsM - panelRise).toBeCloseTo(top - bottom, 6);
      // Los puntos de la planta tipo cuentan en cada copia.
      const counted = floors.reduce(
        (sum, floor, index) =>
          sum + parts[index].pointIds.filter((id) => floor.analysis.points[id - 1].kind !== "switch").length * (floor.key === panelFloor.key ? 1 : floor.repeat),
        0,
      );
      expect(circuit.countedPoints).toBe(counted);
      if (circuit.maxPoints !== null) expect(circuit.countedPoints).toBeLessThanOrEqual(circuit.maxPoints);
    }
  });
});

describe("altura libre de cada planta", () => {
  const base = analyzeExample();
  const ground = floorKey(base, "Planta baja");

  it("los puntos de luz van al techo de su planta", () => {
    const building = analyzeExample({ floors: { [ground]: { clearHeightM: 4, heightM: 4.5 } } });
    const floor = building.floors.find((item) => item.key === ground)!;
    const lights = floor.analysis.points.filter((point) => point.kind === "light");
    expect(lights.length).toBeGreaterThan(0);
    expect(lights.every((point) => point.heightM === 4)).toBe(true);
    const other = building.floors.find((item) => item.key !== ground)!;
    expect(other.analysis.points.filter((point) => point.kind === "light").every((point) => point.heightM === 2.5)).toBe(true);
  }, 120_000);

  it("si no cabe en la altura de suelo a suelo, se recorta y se avisa", () => {
    const building = analyzeExample({ floors: { [ground]: { clearHeightM: 4 } } });
    const floor = building.floors.find((item) => item.key === ground)!;
    expect(floor.clearHeightM).toBeCloseTo(2.9, 9);
    expect(building.warnings.some((warning) => warning.code === "clear-height-above-floor")).toBe(true);
  }, 120_000);
});

describe("una casa con ascensor o con una habitación de oficina sigue siendo una casa", () => {
  const spec = EXAMPLE_PLANS[0].spec;
  for (const [label, room] of [
    ["ASCENSOR", "DORMITORIO 1"],
    ["CUARTO DE INSTALACIONES", "DORMITORIO 1"],
    ["OFICINA", "DORMITORIO 2"],
  ] as const) {
    it(label, () => {
      const changed = { ...spec, rooms: spec.rooms.map((item) => (item.label === room ? { ...item, label } : item)) };
      const source = writeDxf(generatePlan(changed).drawing);
      const building = analyzeBuilding([{ name: "casa.dxf", source }]);
      expect(building.single).toBe(true);
      const plan = analyzePlan(source);
      expect(building.totals.conduitM).toBeCloseTo(plan.totals.conduitM, 9);
      expect(building.floors[0].analysis.points.filter((point) => point.circuitId === null && point.kind !== "panel" && point.kind !== "telecom")).toHaveLength(0);
    });
  }

  it("con un alzado dibujado al lado en la capa de muros", () => {
    for (const { spec: plan } of EXAMPLE_PLANS) {
      const drawing = generatePlan(plan).drawing;
      const walls = drawing.items.filter((item) => item.type === "line" || item.type === "polyline");
      const layer = walls[0].layer;
      const scale = drawing.insUnits === 4 ? 1000 : drawing.insUnits === 5 ? 100 : 1;
      const xs = walls.flatMap((item) => (item.type === "line" ? [item.a.x, item.b.x] : item.type === "polyline" ? item.points.map((point) => point.x) : []));
      const ys = walls.flatMap((item) => (item.type === "line" ? [item.a.y, item.b.y] : item.type === "polyline" ? item.points.map((point) => point.y) : []));
      const x0 = Math.max(...xs) + 12 * scale;
      const y0 = Math.min(...ys);
      // La fachada con dos ventanas y una puerta, y su título debajo.
      const box = (x: number, y: number, width: number, height: number): DrawItem => ({
        type: "polyline",
        layer,
        closed: true,
        points: [
          { x: x0 + x * scale, y: y0 + y * scale },
          { x: x0 + (x + width) * scale, y: y0 + y * scale },
          { x: x0 + (x + width) * scale, y: y0 + (y + height) * scale },
          { x: x0 + x * scale, y: y0 + (y + height) * scale },
        ],
      });
      const elevation: DrawItem[] = [
        box(0, 0, 12, 6),
        box(1.5, 1, 1.2, 1.4),
        box(5, 0, 1, 2.1),
        box(8, 1, 1.2, 1.4),
        { type: "text", layer: "TEXTOS", position: { x: x0 + 4 * scale, y: y0 - scale }, text: "ALZADO PRINCIPAL", height: 0.3 * scale },
      ];
      const building = analyzeBuilding([{ name: "casa.dxf", source: writeDxf({ ...drawing, items: [...drawing.items, ...elevation] }) }]);
      expect(building.floors).toHaveLength(1);
      expect(building.single).toBe(true);
      expect(building.warnings.map((warning) => warning.code)).toContain("drawings-ignored");
      expect(building.totals.conduitM).toBeCloseTo(analyzePlan(writeDxf(drawing)).totals.conduitM, 9);
    }
  });

  it("un rellano sí hace que se lea como edificio", () => {
    const changed = { ...spec, rooms: spec.rooms.map((item) => (item.label === "PASILLO" ? { ...item, label: "RELLANO" } : item)) };
    const building = analyzeBuilding([{ name: "planta.dxf", source: writeDxf(generatePlan(changed).drawing) }]);
    expect(building.single).toBe(false);
  });
});

describe("la planta que dice el nombre del archivo", () => {
  const cases: Array<[string, string | null]> = [
    ["planta-baja.dxf", "Planta baja"],
    ["planta-1.dxf", "Planta 1ª"],
    ["planta_2.dxf", "Planta 2ª"],
    ["PLANTA-PRIMERA.dxf", "Planta 1ª"],
    ["proyecto-planta-3.dxf", "Planta 3ª"],
    ["P1.dxf", "Planta 1ª"],
    ["P01.dxf", "Planta 1ª"],
    ["PL2.dxf", "Planta 2ª"],
    ["PB.dxf", "Planta baja"],
    ["P-1.dxf", "Sótano"],
    ["S2.dxf", "Sótano 2"],
    ["sotano-2.dxf", "Sótano 2"],
    ["atico.dxf", "Ático"],
    ["bajo-cubierta.dxf", "Bajo cubierta"],
    ["2ª-planta.dxf", "Planta 2ª"],
    ["dibujo-1.dxf", null],
    ["vivienda.dxf", null],
    ["plano-1.dxf", null],
  ];
  for (const [name, expected] of cases) {
    it(name, () => {
      expect(floorTitleFromFileName(name)?.name ?? null).toBe(expected);
    });
  }

  it("una planta tipo en el nombre", () => {
    expect(floorTitleFromFileName("planta-tipo-1-a-4.dxf")).toMatchObject({ typical: true, rank: 1, repeat: 4 });
  });

  it("«2ª PLANTA» también es título", () => {
    expect(parseFloorTitle("2ª PLANTA")).toMatchObject({ rank: 2 });
  });
});

describe("pública concurrencia (ITC-BT-28)", () => {
  const base = analyzeExample();
  const shops = base.units.filter((unit) => unit.type === "premises");

  it("un bar o un restaurante lo es sea cual sea su ocupación", () => {
    const small = shops.find((unit) => !unit.publicConcurrence)!;
    const building = analyzeExample({ units: { [small.key]: { name: "Bar La Plaza" } } });
    const bar = building.units.find((unit) => unit.key === small.key)!;
    expect(bar.publicConcurrence).toBe(true);
    expect(bar.publicConcurrenceSource).toBe("use");
    for (const name of ["Hipódromo", "Plaza de toros", "Sala de fiestas", "Salas de fiesta", "Plazas de toros", "Recintos feriales", "Bares", "Palacio de Congresos"]) {
      expect(ANY_OCCUPANCY_USE.test(normalizeName(name)), name).toBe(true);
    }
    expect(ANY_OCCUPANCY_USE.test(normalizeName("Local calle Feria 3"))).toBe(false);
  }, 120_000);

  it("un local por ocupación sigue siéndolo, y uno pequeño sin rótulo de uso no", () => {
    expect(shops.map((unit) => [unit.publicConcurrence, unit.publicConcurrenceSource])).toEqual([
      [true, "occupancy"],
      [false, "none"],
    ]);
  });

  it("se avisa si un local de pública concurrencia no tiene alumbrado de emergencia", () => {
    const codes = (building: BuildingAnalysis) => building.floors.flatMap((floor) => floor.analysis.warnings.map((warning) => warning.code));
    const withEmergency = base.units.filter((unit) => unit.publicConcurrence);
    expect(withEmergency.length).toBeGreaterThan(0);
    // En el ejemplo, el local grande tiene sus puntos de emergencia dibujados: no hay aviso.
    expect(codes(base)).not.toContain("public-without-emergency");
    // Una oficina marcada a mano, sin puntos de emergencia, sí lo da.
    const office = base.units.find((unit) => unit.type === "office")!;
    const marked = analyzeExample({ units: { [office.key]: { publicConcurrence: true } } });
    const hasEmergency = marked.floors.some((floor) =>
      floor.analysis.circuits.some((circuit) => circuit.unitKey === office.key && circuit.category === "emergency"),
    );
    if (!hasEmergency) expect(codes(marked)).toContain("public-without-emergency");
  }, 120_000);
});
