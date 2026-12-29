// Plantas que se repiten: cuántas son según su título, qué pasa si no lo dice,
// los contadores dibujados en ellas y el DXF que se exporta.

import { describe, expect, it } from "vitest";
import { decodeDxfBytes } from "@/lib/planos/dxf";
import { analyzeBuilding, type BuildingAnalysis } from "@/lib/planos/edificio";
import { measuredDxfFile } from "@/lib/planos/lamina/a-dxf";
import { floorTitleText, parseFloorTitle } from "@/lib/planos/plantas";
import { buildingFiles, homesFloor, shopsFloor } from "./edificio-sencillo";

const homesOf = (building: BuildingAnalysis) => building.units.filter((unit) => unit.type === "dwelling").reduce((sum, unit) => sum + unit.copies, 0);
const codesOf = (building: BuildingAnalysis) => building.warnings.map((warning) => warning.code);

describe("cuántas plantas dice el título", () => {
  it.each([
    // Listas
    ["PLANTAS 1ª, 2ª Y 3ª", 1, 3],
    ["PLANTAS 1, 2, 3 Y 4", 1, 4],
    ["PLANTAS 1ª, 2ª, 3ª", 1, 3],
    ["PLANTAS 1ª 2ª 3ª", 1, 3],
    ["PLANTAS 1ª/2ª", 1, 2],
    ["PLANTAS 1ª Y 2ª", 1, 2],
    ["PLANTAS 1ª Y 3ª", 1, 2],
    ["PLANTAS 2ª, 4ª Y 6ª", 2, 3],
    ["PLANTAS PRIMERA, SEGUNDA Y TERCERA", 1, 3],
    ["PLANTAS SÉPTIMA Y OCTAVA", 7, 2],
    ["PLANTA TIPO (1ª, 2ª y 3ª)", 1, 3],
    ["PLANTAS 1ª, 2ª, 3ª, 4ª, 5ª, 6ª, 7ª, 8ª, 9ª Y 10ª", 1, 10],
    ["PLANTAS -2 Y -1", -2, 2],
    // Rangos, solos o con más plantas sueltas
    ["PLANTAS 1ª A 3ª", 1, 3],
    ["PLANTA TIPO (1ª A 4ª)", 1, 4],
    ["PLANTA TIPO 1ª-4ª", 1, 4],
    ["PLANTAS 1 - 3", 1, 3],
    ["PLANTAS DE LA 1ª A LA 4ª", 1, 4],
    ["PLANTAS PRIMERA A CUARTA", 1, 4],
    ["PLANTAS 1ª A 3ª Y 5ª", 1, 4],
    // Veces
    ["PLANTA TIPO x4", null, 4],
    ["PLANTA TIPO (4 PLANTAS)", null, 4],
    // La escala y la superficie no son plantas
    ["PLANTA TIPO E:1/50", null, 1],
    ["PLANTA TIPO 45,60 m²", null, 1],
    ["PLANTA TIPO 1ª A 4ª 45,60 M2", 1, 4],
  ])("%s", (title, rank, repeat) => {
    expect(parseFloorTitle(title)).toEqual({ name: "Planta tipo", rank, typical: true, repeat });
  });

  it("una planta suelta con más números en el título sigue siendo una", () => {
    expect(parseFloorTitle("PLANTA 1ª E 1/50")).toMatchObject({ rank: 1, typical: false, repeat: 1 });
    expect(parseFloorTitle("PLANTA 3ª (2ª FASE)")).toMatchObject({ rank: 3, typical: false, repeat: 1 });
    expect(parseFloorTitle("PLANTA 2ª 85,30 m²")).toMatchObject({ rank: 2, typical: false, repeat: 1 });
  });

  it("el título que se pone al exportar se vuelve a leer igual", () => {
    expect(floorTitleText("Planta tipo", 1, 4)).toBe("Planta tipo (1ª a 4ª)");
    expect(parseFloorTitle(floorTitleText("Planta tipo", 2, 12))).toEqual({ name: "Planta tipo", rank: 2, typical: true, repeat: 12 });
    expect(floorTitleText("Planta baja", 0, 1)).toBe("Planta baja");
  });
});

describe("edificio con plantas tipo", () => {
  it("con las plantas en lista cuenta todas las viviendas", () => {
    const building = analyzeBuilding(buildingFiles([shopsFloor("PLANTA BAJA"), homesFloor("PLANTAS 1ª, 2ª Y 3ª")]));
    expect(homesOf(building)).toBe(6);
    expect(codesOf(building)).not.toContain("typical-floor-repeat");
  }, 60_000);

  it("si el título no dice cuántas veces se repite, lo pregunta hasta que se elige", () => {
    const files = buildingFiles([shopsFloor("PLANTA BAJA"), homesFloor("PLANTA TIPO")]);
    const building = analyzeBuilding(files);
    expect(homesOf(building)).toBe(2);
    expect(building.warnings.find((warning) => warning.code === "typical-floor-repeat")?.message).toContain("«PLANTA TIPO» no dice cuántas veces se repite");
    const key = building.floors.find((floor) => floor.name === "Planta tipo")!.key;
    for (const repeat of [1, 4]) {
      const chosen = analyzeBuilding(files, { floors: { [key]: { repeat } } });
      expect(homesOf(chosen)).toBe(2 * repeat);
      expect(codesOf(chosen)).not.toContain("typical-floor-repeat");
    }
  }, 60_000);

  it("el DXF con los circuitos, al volver a subirlo, conserva las plantas y los metros", () => {
    const building = analyzeBuilding(buildingFiles([shopsFloor("PLANTA BAJA"), homesFloor("PLANTA TIPO (1ª A 4ª)")]));
    const dxf = decodeDxfBytes(measuredDxfFile(building.floors.map((floor) => ({ analysis: floor.analysis, name: floorTitleText(floor.name, floor.rank, floor.repeat) }))));
    const again = analyzeBuilding([{ name: "edificio-circuitos.dxf", source: dxf }]);
    expect(again.floors.map((floor) => [floor.rank, floor.repeat])).toEqual([[0, 1], [1, 4]]);
    expect(homesOf(again)).toBe(8);
    expect(again.totals.conduitM / building.totals.conduitM).toBeCloseTo(1, 1);
  }, 60_000);
});

describe("contadores dibujados en una planta tipo", () => {
  const files = (repeat: number) => buildingFiles([shopsFloor("PLANTA BAJA"), homesFloor(`PLANTA TIPO (1ª A ${repeat}ª)`, true)]);
  const building = analyzeBuilding(files(12));
  const homeLines = building.links.lines.filter((line) => line.type === "dwelling");

  it("cada copia tiene los suyos: todas las derivaciones miden como la de la primera", () => {
    expect(building.links.arrangement).toBe("byFloors");
    expect(building.links.meters).toHaveLength(13);
    expect(building.links.meters.map((meters) => meters.lines)).toEqual(Array(13).fill(2));
    expect(building.links.meters.map((meters) => meters.floorName).slice(0, 3)).toEqual(["Planta baja", "Planta 1ª", "Planta 2ª"]);
    for (const line of homeLines) {
      const first = homeLines.find((other) => other.unitKey === line.unitKey && other.copy === 0)!;
      expect(line.lengthM).toBeCloseTo(first.lengthM!, 6);
      expect(line.sectionMm2).toBe(first.sectionMm2);
      // Sale de los contadores de su propia copia
      expect(building.links.meters[line.metersIndex!].copy).toBe(line.copy);
    }
  });

  it("la línea general llega hasta los contadores de la última planta", () => {
    const general = building.links.general!;
    const typical = building.floors.find((floor) => floor.repeat === 12)!;
    expect(general.verticalM).toBeGreaterThan(typical.elevationM + 11 * typical.heightM);
    expect(general.stretch).toBe("lgaPartial");
    expect(general.dropPercent).toBeLessThanOrEqual(1);
  });

  it("sale lo mismo que dibujando las plantas una a una", () => {
    const typical = analyzeBuilding(files(3));
    const oneByOne = analyzeBuilding(buildingFiles([shopsFloor("PLANTA BAJA"), ...[1, 2, 3].map((floor) => homesFloor(`PLANTA ${floor}ª`, true))]));
    expect(typical.links.arrangement).toBe(oneByOne.links.arrangement);
    expect(typical.links.meters.map((meters) => meters.lines)).toEqual(oneByOne.links.meters.map((meters) => meters.lines));
    expect(typical.links.general!.verticalM).toBeCloseTo(oneByOne.links.general!.verticalM, 6);
    expect(typical.links.general!.sectionMm2).toBe(oneByOne.links.general!.sectionMm2);
  }, 60_000);

  it("si se elige a mano que van todos juntos, hay una sola centralización por cuarto dibujado", () => {
    const forced = analyzeBuilding(files(3), { link: { meters: "concentrated" } });
    expect(forced.links.meters).toHaveLength(2);
    expect(forced.links.arrangement).toBe("concentrated");
  }, 60_000);
});
