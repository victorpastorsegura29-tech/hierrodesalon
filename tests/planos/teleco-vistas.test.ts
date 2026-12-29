// Lo que enseña la red de telecomunicaciones de un edificio: el paso a paso
// del montaje, el esquema de principio, las piezas de la planta 2D, la
// instalación del 3D y el índice que lleva a cada tarjeta. Todo sale del
// edificio de ejemplo, que está contado a mano en teleco-red.test.ts: aquí se
// comprueba que las vistas cuentan lo mismo.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildingSymbolCounts } from "@/app/planos/edificio-planta-2d";
import { SYMBOL_INDEX, type SymbolKey } from "@/app/planos/simbolos-mecanismos";
import {
  TELECOM_SECTION_IDS,
  TelecomCommonCard,
  TelecomIndex,
  TelecomLevelsCard,
  TelecomNetworkCard,
  TelecomProcedureCard,
  telecomSections,
  telecomUnitsOnFloors,
} from "@/app/planos/teleco-red-vista";
import { buildFloorData, SceneCache, SEGMENT_STRIDE, telecomChannel, type FloorInstall } from "@/app/planos/visor/datos";
import { formatNumber } from "@/lib/formato";
import { RTV_IMPEDANCE_OHM } from "@/lib/normativa/ict";
import { WORKS_DIRECTION_ABOVE_DWELLINGS } from "@/lib/normativa/ict-ejecucion";
import { parseDxf } from "@/lib/planos/dxf";
import { analyzeBuilding, type BuildingAnalysis } from "@/lib/planos/edificio";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { CHAMBER_SYMBOL_ABOVE_M, MAST_SYMBOL_ABOVE_M, networkDrawing, networkLabels } from "@/lib/planos/teleco-dibujo";
import { buildSchematic, schematicSvg, type Schematic, type SchematicShape } from "@/lib/planos/teleco-esquema";
import { networkMaterial } from "@/lib/planos/teleco-material";
import { DEFAULT_RTV_SETTINGS, calculateRtvLevels } from "@/lib/planos/teleco-niveles";
import { procedureText, telecomProcedure } from "@/lib/planos/teleco-procedimiento";
import { checkBuilding } from "./comprobar-edificio";
import { randomBuilding } from "./edificio-aleatorio";

const example = (): BuildingAnalysis => {
  const block = EXAMPLE_BUILDINGS[0];
  return analyzeBuilding([{ name: block.fileName, source: parseDxf(exampleBuildingDxf(block)) }]);
};
const flat = (): BuildingAnalysis => {
  const plan = EXAMPLE_PLANS.find((item) => item.id === "piso")!;
  return analyzeBuilding([{ name: plan.fileName, source: parseDxf(exampleDxf(plan)) }]);
};

const building = example();
const model = building.telecom;
const network = model.network!;
const levels = calculateRtvLevels(model)!;
const material = networkMaterial(model, levels, building.options.plan.marginPercent)!;
const floorName = (floorKey: string) => building.floors.find((floor) => floor.key === floorKey)?.name ?? floorKey;
const unitName = (unitKey: string) => model.units.find((unit) => unit.unitKey === unitKey)?.name ?? unitKey;
const floorKeyOf = (name: string) => building.floors.find((floor) => floor.name === name)!.key;

describe("paso a paso del montaje", () => {
  const steps = telecomProcedure(model, levels, material, floorName)!;
  const step = (id: string) => steps.find((item) => item.id === id)!;
  const figure = (id: string, label: string) => step(id).figures.find((item) => item.label === label)?.value;

  it("once pasos, en el orden de la obra, cada uno con su apartado de la norma", () => {
    expect(steps.map((item) => item.id)).toEqual(["project", "conduits", "rooms", "capture", "headend", "distribution", "users", "operators", "interior", "tests", "paperwork"]);
    for (const item of steps) {
      expect(item.title.trim(), item.id).not.toBe("");
      expect(item.summary.trim(), item.id).not.toBe("");
      expect(item.tasks.length, item.id).toBeGreaterThan(0);
      expect(item.reference, item.id).toMatch(/RD 346\/2011|Orden ITC\/1644\/2011/);
    }
  });

  it("las cantidades de cada paso son las del recuento", () => {
    expect(figure("project", "Usuarios (PAU)")).toBe("10");
    expect(figure("project", "Registros secundarios")).toBe("4");
    expect(figure("conduits", "Tubos de la canalización principal")).toBe("5");
    expect(figure("capture", "Antenas")).toBe("3 (TDT, FM y radio digital)");
    expect(figure("headend", "Tomas de RTV que alimenta")).toBe("31");
    expect(figure("distribution", "Derivadores en total")).toBe("8");
    expect(figure("distribution", `Cargas de ${RTV_IMPEDANCE_OHM} Ω en total`)).toBe("10");
    expect(figure("users", "PAU")).toBe("10");
    expect(figure("users", "Distribuidores")).toBe("6 (3 de 4 salidas, 3 de 5 salidas)");
    expect(figure("interior", "Tomas de RTV")).toBe("31");
    expect(figure("paperwork", "Viviendas del edificio")).toBe("6");
    // Una fila por planta, de la cabecera hacia abajo, con el derivador elegido para ella.
    const perFloor = step("distribution").figures.slice(0, network.levels.length);
    expect(perFloor.map((item) => item.label)).toEqual(["Ático", "Planta 2ª", "Planta 1ª", "Planta baja"]);
    perFloor.forEach((item, index) => {
      expect(item.value).toContain(`2 de ${levels.taps[index].outputs} salidas`);
      expect(item.value).toContain(`${network.levels[index].usedOutputs} usuario`);
    });
  });

  it("los metros de cada paso son los de la lista de material y los de la medición", () => {
    const meters = (id: string) => `${formatNumber(material.items.find((item) => item.id === id)!.quantity, 1)} m`;
    expect(figure("conduits", "Tubo de la principal, con margen")).toBe(meters("main"));
    expect(figure("capture", "Cable de intemperie, con margen")).toBe(meters("capture-cable"));
    expect(figure("users", "Cable de dispersión de RTV, con margen")).toBe(meters("drop-cable"));
    expect(figure("operators", "Cable de pares, con margen")).toBe(meters("pairs-cable"));
    expect(figure("operators", "Coaxial de banda ancha, con margen")).toBe(meters("tba-cable"));
    expect(figure("operators", "Fibra, con margen")).toBe(meters("fiber-cable"));
    // La secundaria y la red interior no están en la lista de la red: son las de la medición de siempre.
    expect(figure("conduits", "Tubo de la secundaria, con margen")).toBe("444,4 m");
    expect(figure("interior", "Tubo de la red interior, con margen")).toBe("1.429,0 m");
    // Ninguna cantidad en metros se queda a cero.
    for (const item of steps) for (const entry of item.figures) expect(entry.value, `${item.id}: ${entry.label}`).not.toBe("0,0 m");
  });

  it("dice lo que se ha supuesto y no deja huecos en el texto", () => {
    // Ni el mástil ni la arqueta están dibujados en el ejemplo.
    expect(step("capture").tasks.join(" ")).toContain("Aquí se ha supuesto");
    expect(step("conduits").tasks.join(" ")).toContain("Aquí se ha supuesto");
    const text = procedureText(steps);
    expect(text.startsWith("1. Antes de empezar: proyecto y acta de replanteo")).toBe(true);
    expect(text).toContain("\n11. Papeles del final de la obra");
    expect(text).not.toMatch(/undefined|NaN|\[object|null/);
    // Los tubos con hilo guía y los dos cables por usuario, tal como los pide el reglamento.
    expect(text).toContain("hilo guía");
    expect(text).toContain("Lleva 2 cables coaxiales del registro secundario");
  });

  it("la dirección de obra: obligatoria por tamaño, por uso, o no", () => {
    const paperwork = (changed: typeof model) => telecomProcedure(changed, levels, material, floorName)!.at(-1)!.tasks.join(" ");
    expect(paperwork(model)).toContain(`Con 6 viviendas la dirección de obra no es obligatoria por tamaño (lo es con más de ${WORKS_DIRECTION_ABOVE_DWELLINGS})`);
    // El mismo edificio con cuatro veces más viviendas.
    const large = { ...model, units: model.units.map((unit) => ({ ...unit, copies: unit.copies * 4 })) };
    expect(paperwork(large)).toContain(`Con 24 viviendas la dirección de obra es obligatoria (más de ${WORKS_DIRECTION_ABOVE_DWELLINGS})`);
    // Y sin ninguna vivienda.
    const offices = { ...model, units: model.units.filter((unit) => unit.type !== "dwelling") };
    expect(paperwork(offices)).toContain("En un edificio de uso no residencial la dirección de obra es obligatoria");
  });

  it("sin niveles calculados sigue saliendo, sin el nivel de la cabecera", () => {
    const plain = telecomProcedure(model, null, material, floorName)!;
    expect(plain).toHaveLength(11);
    expect(plain.find((item) => item.id === "headend")!.figures.map((item) => item.label)).not.toContain("Nivel de salida propuesto");
    expect(procedureText(plain)).not.toMatch(/undefined|NaN/);
  });

  it("un piso suelto no tiene paso a paso de edificio", () => {
    const single = flat();
    expect(telecomProcedure(single.telecom, null, null, () => "")).toBeNull();
  });
});

/** Todas las figuras de un esquema, también las de los recuadros de los usuarios. */
const shapesOf = (schematic: Schematic): SchematicShape[] => [...schematic.shapes, ...schematic.cells.flatMap((cell) => cell.shapes)];
const textsOf = (schematic: Schematic): string[] => shapesOf(schematic).flatMap((shape) => (shape.kind === "text" ? [shape.text] : []));

/** Números de una figura, para comprobar que ninguno se ha quedado sin calcular. */
function numbersOf(shape: SchematicShape): number[] {
  switch (shape.kind) {
    case "line":
      return [...shape.points, shape.width];
    case "rect":
      return [shape.x, shape.y, shape.w, shape.h];
    case "circle":
      return [shape.x, shape.y, shape.r];
    default:
      return [shape.x, shape.y, shape.size];
  }
}

function expectDrawable(schematic: Schematic) {
  expect(schematic.width).toBeGreaterThan(0);
  expect(schematic.height).toBeGreaterThan(0);
  for (const shape of shapesOf(schematic)) {
    for (const value of numbersOf(shape)) expect(Number.isFinite(value), JSON.stringify(shape)).toBe(true);
    if (shape.kind === "line") expect(shape.points.length % 2).toBe(0);
    if (shape.kind === "rect") {
      expect(shape.w).toBeGreaterThan(0);
      expect(shape.h).toBeGreaterThan(0);
    }
  }
  // Nada se sale de la hoja.
  for (const cell of schematic.cells) {
    expect(cell.x).toBeGreaterThanOrEqual(0);
    expect(cell.y).toBeGreaterThanOrEqual(0);
    expect(cell.x + cell.w).toBeLessThanOrEqual(schematic.width);
    expect(cell.y + cell.h).toBeLessThanOrEqual(schematic.height);
  }
}

describe("esquema de principio", () => {
  const names = { floor: floorName, unit: unitName };
  const schematic = buildSchematic(model, levels, names)!;

  it("un recuadro por usuario, cada uno con su nombre, y las plantas de arriba abajo", () => {
    expectDrawable(schematic);
    expect(schematic.cells.map((cell) => cell.unitKey).sort()).toEqual(network.users.map((user) => user.unitKey).sort());
    for (const cell of schematic.cells) expect(cell.label).toContain(unitName(cell.unitKey));
    // Los recuadros de una planta están más abajo que los de la planta de encima.
    const rowOf = (name: string) => Math.min(...schematic.cells.filter((cell) => network.levels.find((level) => level.name === name)!.unitKeys.includes(cell.unitKey)).map((cell) => cell.y));
    expect(rowOf("Ático")).toBeLessThan(rowOf("Planta 2ª"));
    expect(rowOf("Planta 2ª")).toBeLessThan(rowOf("Planta 1ª"));
    expect(rowOf("Planta 1ª")).toBeLessThan(rowOf("Planta baja"));
  });

  it("nombra los recintos, las plantas y la carga del final de cada bajante", () => {
    const texts = textsOf(schematic);
    const all = texts.join(" | ");
    expect(all).toContain("RITS");
    expect(all).toContain("RITI");
    for (const level of network.levels) expect(all).toContain(level.name);
    // Las dos bajantes acaban en el derivador de la planta baja: una carga en la salida de paso de cada una.
    expect(texts.filter((text) => text === `${RTV_IMPEDANCE_OHM} Ω`).length).toBeGreaterThanOrEqual(1);
    expect(all).toContain("dBµV");
  });

  it("la leyenda explica cada cable y cada pieza del dibujo, sin salirse de la hoja", () => {
    const legend = ["Coaxial de RTV:", "Pares trenzados:", "Coaxial de banda ancha,", "Fibra óptica:", "Derivador y su pérdida de derivación (dB)", "Registro secundario de la planta", `Carga de ${RTV_IMPEDANCE_OHM} Ω:`];
    const texts = shapesOf(schematic).flatMap((shape) => (shape.kind === "text" ? [shape] : []));
    let previous = { x: -1, y: -1 };
    for (const start of legend) {
      const found = texts.filter((shape) => shape.text.startsWith(start));
      expect(found, start).toHaveLength(1);
      const [label] = found;
      // Se leen de izquierda a derecha y de arriba abajo, en este orden: primero los cables y después las piezas.
      expect(label.y > previous.y || (label.y === previous.y && label.x > previous.x), start).toBe(true);
      previous = { x: label.x, y: label.y };
      // Con el ancho con que se dibuja una letra de ese cuerpo, el rótulo cabe en la hoja.
      expect(label.x + label.text.length * label.size * 0.6, start).toBeLessThanOrEqual(schematic.width);
      expect(label.y, start).toBeLessThan(schematic.height);
    }
    // Sin niveles, el recuadro del derivador no lleva número: la leyenda tampoco habla de dB.
    const plain = textsOf(buildSchematic(model, null, names)!);
    expect(plain).toContain("Derivador");
    expect(plain.some((text) => text.startsWith("Derivador y su pérdida"))).toBe(false);
  });

  it("se guarda como un SVG entero, con los textos escapados", () => {
    const svg = schematicSvg(schematic);
    expect(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(svg.trimEnd().endsWith("</svg>")).toBe(true);
    expect(svg).not.toMatch(/NaN|undefined/);
    expect(svg.match(/<text /g)?.length).toBe(textsOf(schematic).length);
    // Un nombre con signos que rompen el XML no rompe el archivo.
    const odd = buildSchematic(model, levels, { floor: floorName, unit: () => 'Local <A> & "B"' })!;
    const oddSvg = schematicSvg(odd);
    expect(oddSvg).not.toContain("<A>");
    expect(oddSvg).toContain("&lt;A&gt; &amp;");
  });

  it("sin niveles se dibuja igual, sin los dBµV", () => {
    const plain = buildSchematic(model, null, names)!;
    expectDrawable(plain);
    expect(plain.cells).toHaveLength(schematic.cells.length);
    expect(textsOf(plain).join(" ")).not.toContain("dBµV");
  });

  it("un piso suelto no tiene esquema; edificios al azar de cada tipo, sí", () => {
    expect(buildSchematic(flat().telecom, null, names)).toBeNull();
    for (const [kind, seed] of [
      ["residential", 961],
      ["offices", 964],
      ["house", 966],
    ] as const) {
      const { building: other } = checkBuilding(randomBuilding(seed, { kind }));
      const otherNetwork = other.telecom.network;
      if (!otherNetwork) continue;
      const drawn = buildSchematic(other.telecom, calculateRtvLevels(other.telecom), { floor: (key) => other.floors.find((floor) => floor.key === key)?.name ?? key, unit: (key) => other.telecom.units.find((unit) => unit.unitKey === key)?.name ?? key });
      expect(drawn, `${kind} ${seed}`).not.toBeNull();
      expectDrawable(drawn!);
      expect(drawn!.cells.map((cell) => cell.unitKey).sort(), `${kind} ${seed}`).toEqual(otherNetwork.users.map((user) => user.unitKey).sort());
      expect(schematicSvg(drawn!)).not.toMatch(/NaN|undefined/);
    }
  }, 600_000);
});

describe("piezas de la red que se dibujan", () => {
  const drawing = networkDrawing(model)!;

  it("dos derivadores en el registro de cada planta, y solo los de abajo cierran la bajante", () => {
    expect(drawing.taps).toHaveLength(8);
    for (const level of network.levels) {
      const here = drawing.taps.filter((tap) => tap.levelId === level.id);
      expect(here.map((tap) => tap.trunk).sort()).toEqual([0, 1]);
      for (const tap of here) {
        expect(tap.floorKey).toBe(level.floorKey);
        expect(tap.outputs).toBe(level.tapOutputs);
        expect(tap.last).toBe(level.last);
        expect(tap.direction).toBe(-1);
        expect(tap.position).toEqual(model.secondaryRegisters.find((register) => register.floorKey === level.floorKey)!.position);
      }
    }
    expect(drawing.taps.filter((tap) => tap.last).map((tap) => floorName(tap.floorKey))).toEqual(["Planta baja", "Planta baja"]);
  });

  it("un distribuidor junto al PAU de cada vivienda, y ninguno en locales y oficinas", () => {
    expect(drawing.distributors).toHaveLength(6);
    for (const distributor of drawing.distributors) {
      const unit = model.units.find((item) => item.unitKey === distributor.unitKey)!;
      expect(unit.type).toBe("dwelling");
      expect(distributor.position).toEqual(unit.pau!.position);
      expect(distributor.floorKey).toBe(unit.pau!.floorKey);
      expect(distributor.outputs).toBe(network.users.find((user) => user.unitKey === distributor.unitKey)!.distributorOutputs);
    }
  });

  it("el mástil, sobre la última planta; la arqueta, en la de la calle", () => {
    expect(floorName(drawing.mast.floorKey)).toBe("Ático");
    expect(drawing.mast.position).toEqual(network.capture.position);
    expect(drawing.chamber).not.toBeNull();
    expect(floorName(drawing.chamber!.floorKey)).toBe("Planta baja");
    expect(drawing.chamber!.position).toEqual(network.entry!.chamber);
  });

  it("rótulos: cada recinto con lo que lleva, y el mástil y la arqueta por encima de su pieza", () => {
    const labels = networkLabels(model, building.floors);
    const label = (id: string) => labels.find((item) => item.id === id)!;
    expect(labels.map((item) => item.id).sort()).toEqual([`enclosure:riti:${floorKeyOf("Planta baja")}`, `enclosure:rits:${floorKeyOf("Ático")}`, "chamber", "mast"].sort());
    expect(label(`enclosure:rits:${floorKeyOf("Ático")}`)).toMatchObject({ title: "RITS", subtitle: "Recinto superior · cabecera de RTV" });
    expect(label(`enclosure:riti:${floorKeyOf("Planta baja")}`)).toMatchObject({ title: "RITI", subtitle: "Recinto inferior · registros principales" });
    const top = building.floors.find((floor) => floor.name === "Ático")!;
    expect(label("mast")).toMatchObject({ title: "Antenas", subtitle: "Mástil de 3 m (supuesto)", above: true });
    expect(label("mast").heightM).toBeCloseTo(top.repeat * top.heightM + network.capture.mastM + MAST_SYMBOL_ABOVE_M, 9);
    expect(label("chamber")).toMatchObject({ title: "Arqueta de entrada", subtitle: "Entrada de los operadores (supuesta)", above: true, heightM: CHAMBER_SYMBOL_ABOVE_M });
    // Los recintos van centrados en su armario, como siempre.
    expect(labels.filter((item) => item.id.startsWith("enclosure:")).every((item) => !item.above)).toBe(true);
  });

  it("un piso suelto no dibuja red de edificio", () => {
    const single = flat();
    expect(networkDrawing(single.telecom)).toBeNull();
    expect(networkLabels(single.telecom, single.floors)).toEqual([]);
  });
});

describe("planta 2D: la leyenda cuenta las piezas de la red", () => {
  const countOf = (floorKeys: string[], kind: "electric" | "telecom") => new Map(buildingSymbolCounts(building, floorKeys, kind).map((item) => [item.symbol, item.count]));
  const allFloors = building.floors.map((floor) => floor.key);

  it("en el edificio entero: 1 mástil, 8 derivadores, 6 distribuidores y 1 arqueta", () => {
    const counts = countOf(allFloors, "telecom");
    expect(counts.get("antenna")).toBe(1);
    expect(counts.get("tap")).toBe(8);
    expect(counts.get("distributor")).toBe(6);
    expect(counts.get("chamber")).toBe(1);
  });

  it("planta a planta: cada una con lo suyo", () => {
    const first = countOf([floorKeyOf("Planta 1ª")], "telecom");
    expect(first.get("tap")).toBe(2);
    expect(first.get("distributor")).toBe(3);
    expect(first.has("antenna")).toBe(false);
    expect(first.has("chamber")).toBe(false);
    const ground = countOf([floorKeyOf("Planta baja")], "telecom");
    expect(ground.get("chamber")).toBe(1);
    expect(ground.has("distributor")).toBe(false);
    expect(countOf([floorKeyOf("Ático")], "telecom").get("antenna")).toBe(1);
  });

  it("el modelo eléctrico no enseña piezas de telecomunicaciones", () => {
    const counts = countOf(allFloors, "electric");
    for (const symbol of ["antenna", "tap", "distributor", "chamber"] as const) expect(counts.has(symbol), symbol).toBe(false);
  });
});

describe("3D: la instalación de telecomunicaciones de cada planta", () => {
  const scenes = new SceneCache(building);
  const installs = building.floors.map((_, floorIndex) => {
    const data = buildFloorData(building, { floorIndex, part: "telecom" }, scenes);
    if (data.part !== "telecom") throw new Error("se esperaba la instalación de telecomunicaciones");
    return data.install as FloorInstall;
  });
  const indexOf = (name: string) => building.floors.findIndex((floor) => floor.name === name);
  const dotsOf = (install: FloorInstall, symbol: SymbolKey) => Array.from(install.dots.attributes.aSymbol as Float32Array).filter((value) => value === SYMBOL_INDEX[symbol]).length;
  const segmentsOf = (install: FloorInstall, key: string) => {
    const channel = install.channels.findIndex((item) => item.key === key);
    const found: number[][] = [];
    for (let at = 0; at < install.segments.length; at += SEGMENT_STRIDE) {
      const segment = Array.from(install.segments.subarray(at, at + SEGMENT_STRIDE));
      if (channel >= 0 && segment[6] === channel) found.push(segment);
    }
    return found;
  };

  it("los símbolos del 3D son los mismos que cuenta la planta", () => {
    const total = (symbol: SymbolKey) => installs.reduce((sum, install) => sum + dotsOf(install, symbol), 0);
    expect(total("antenna")).toBe(1);
    expect(total("tap")).toBe(8);
    expect(total("distributor")).toBe(6);
    expect(total("chamber")).toBe(1);
    expect(dotsOf(installs[indexOf("Ático")], "antenna")).toBe(1);
    expect(dotsOf(installs[indexOf("Planta baja")], "chamber")).toBe(1);
    for (const install of installs) expect(dotsOf(install, "tap")).toBe(2);
  });

  it("la red de RTV está en todas las plantas, y la entrada de los operadores solo en la de la calle", () => {
    const rtv = telecomChannel("rtv");
    const entry = telecomChannel("entry");
    for (const install of installs) expect(segmentsOf(install, rtv).length, building.floors[install.floorIndex].name).toBeGreaterThan(0);
    expect(segmentsOf(installs[indexOf("Planta baja")], entry).length).toBeGreaterThan(0);
    for (const install of installs.filter((item) => item.floorIndex !== indexOf("Planta baja"))) expect(segmentsOf(install, entry)).toEqual([]);
  });

  it("ningún tramo se queda sin sitio ni con canal desconocido", () => {
    for (const install of installs) {
      expect(install.model).toBe("telecom");
      expect(install.segments.length % SEGMENT_STRIDE).toBe(0);
      for (let at = 0; at < install.segments.length; at += SEGMENT_STRIDE) {
        const segment = install.segments.subarray(at, at + SEGMENT_STRIDE);
        for (const value of segment) expect(Number.isFinite(value)).toBe(true);
        expect(segment[6]).toBeGreaterThanOrEqual(0);
        expect(segment[6]).toBeLessThan(install.channels.length);
      }
      for (const value of install.dots.attributes.position as Float32Array) expect(Number.isFinite(value)).toBe(true);
    }
  });

  it("las bajantes pasan de planta a planta y, con una planta sola, sus derivadores siguen unidos a un tramo", () => {
    const rtv = telecomChannel("rtv");
    for (const install of installs) {
      const segments = segmentsOf(install, rtv);
      // Tramos que acaban en otra planta: solo los hay hacia la de encima, uno por bajante.
      const crossing = segments.filter((segment) => segment[9] !== install.floorIndex);
      const isTop = install.floorIndex === indexOf("Ático");
      expect(crossing.length, building.floors[install.floorIndex].name).toBe(isTop ? 0 : network.trunks);
      for (const segment of crossing) expect(segment[9]).toBe(install.floorIndex + 1);
      // Tramos verticales de la propia planta (el trozo de bajante que une sus derivadores con el techo o el suelo).
      const own = segments.filter((segment) => segment[9] === install.floorIndex && Math.abs(segment[0] - segment[3]) < 1e-6 && Math.abs(segment[2] - segment[5]) < 1e-6 && Math.abs(segment[1] - segment[4]) > 0.05);
      expect(own.length, building.floors[install.floorIndex].name).toBeGreaterThanOrEqual(network.trunks);
    }
  });

  it("el cable de las antenas sube por encima de la cubierta del ático", () => {
    const top = installs[indexOf("Ático")];
    const floor = building.floors[indexOf("Ático")];
    const roofY = floor.elevationM + floor.repeat * floor.heightM;
    const highest = Math.max(...segmentsOf(top, telecomChannel("rtv")).flatMap((segment) => [segment[1], segment[4]]));
    expect(highest).toBeGreaterThan(roofY + 1);
    expect(highest).toBeLessThanOrEqual(roofY + network.capture.mastM + 1e-6);
  });
});

describe("índice de la vista: un salto a cada tarjeta", () => {
  const allKeys = building.floors.map((floor) => floor.key);
  const render = (element: ReturnType<typeof createElement>) => renderToStaticMarkup(element);
  const steps = telecomProcedure(model, levels, material, floorName)!;

  it("en el edificio de ejemplo, las seis tarjetas: de lo común a lo de cada vivienda, y al final material y montaje", () => {
    const sections = telecomSections(building, allKeys);
    expect(sections.map((section) => section.id)).toEqual(["teleco-red", "teleco-niveles", "teleco-comun", "teleco-interiores", "teleco-material", "teleco-montaje"]);
    expect(sections.map((section) => section.label)).toEqual(["Red y esquema", "Niveles de señal", "Parte común", "Redes interiores", "Lista de material", "Paso a paso"]);
    expect(new Set(Object.values(TELECOM_SECTION_IDS)).size).toBe(6);
  });

  it("el índice enlaza con cada tarjeta por su identificador", () => {
    const sections = telecomSections(building, allKeys);
    const index = render(createElement(TelecomIndex, { sections }));
    expect(index).toContain('aria-label="Apartados de telecomunicaciones"');
    expect([...index.matchAll(/href="#([^"]+)"/g)].map((match) => match[1])).toEqual(sections.map((section) => section.id));
    // Cada tarjeta de la red lleva el identificador al que salta el índice.
    const noop = () => undefined;
    const cards: Array<[string, string]> = [
      [TELECOM_SECTION_IDS.network, render(createElement(TelecomNetworkCard, { building, levels, material, selectedUnit: null, onShowUnit: noop }))],
      [TELECOM_SECTION_IDS.levels, render(createElement(TelecomLevelsCard, { building, levels, settings: DEFAULT_RTV_SETTINGS, onSettings: noop, onShowUnit: noop }))],
      [TELECOM_SECTION_IDS.common, render(createElement(TelecomCommonCard, { building }))],
      [TELECOM_SECTION_IDS.procedure, render(createElement(TelecomProcedureCard, { steps }))],
    ];
    for (const [id, html] of cards) {
      // El identificador va en la propia tarjeta (su primer elemento) y una sola vez.
      expect(html.match(/^<div [^>]*\bid="([^"]+)"/)?.[1], id).toBe(id);
      expect(html.split(` id="${id}"`), id).toHaveLength(2);
    }
  });

  it("las tarjetas dicen lo mismo que el recuento, con sus unidades", () => {
    const noop = () => undefined;
    const text = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
    const networkCard = text(render(createElement(TelecomNetworkCard, { building, levels, material, selectedUnit: null, onShowUnit: noop })));
    // Las casillas, en el orden en que baja la señal.
    const tiles = ["Antenas", "Derivadores", "PAU", "Distribuidores", "Tomas de RTV", `Cargas de ${RTV_IMPEDANCE_OHM} Ω`, "Registros secundarios", "Tubos de la principal"];
    const places = tiles.map((label) => networkCard.indexOf(`|${label}|`));
    expect(places.every((place) => place >= 0), places.join(" ")).toBe(true);
    expect([...places].sort((a, b) => a - b)).toEqual(places);
    // El edificio de ejemplo no dibuja el mástil ni la arqueta: se dice dónde se han supuesto.
    expect(networkCard).toContain("El plano no dibuja el mástil ni la arqueta de entrada. Van supuestos: el mástil, en la cubierta, sobre la cabecera, y la arqueta, frente a la fachada más cercana al recinto inferior.");

    const levelsCard = text(render(createElement(TelecomLevelsCard, { building, levels, settings: DEFAULT_RTV_SETTINGS, onSettings: noop, onShowUnit: noop })));
    for (const header of ["Pérdida de paso", "Nivel (dBµV)", "Pérdida del PAU", "Diferencia entre tomas"]) expect(levelsCard, header).toContain(`|${header}|`);
    expect(levelsCard).toContain(`Propuesta. Cumple entre ${formatNumber(levels.window.minDbuv, 1)} y ${formatNumber(levels.window.maxDbuv, 1)}`);
    expect(levelsCard).toContain(`De ${levels.range.min} a ${levels.range.max} dBµV caben ${levels.range.max - levels.range.min} dB`);

    // Las medidas mínimas van plegadas, con todas sus filas dentro.
    const commonCard = render(createElement(TelecomCommonCard, { building }));
    const folded = commonCard.slice(commonCard.indexOf("<details"));
    expect(folded).toContain("Medidas mínimas de canalizaciones, registros y recintos");
    expect(folded).not.toContain("<details open");
    for (const item of network.conduits.items) expect(folded, item.name).toContain(item.name);
  });

  it("con unas plantas elegidas, las redes interiores son las de sus viviendas y locales", () => {
    expect(telecomUnitsOnFloors(building, allKeys)).toHaveLength(model.units.length);
    const attic = telecomUnitsOnFloors(building, [floorKeyOf("Ático")]);
    expect(attic.map((unit) => unit.name)).toEqual(["Ático"]);
    expect(telecomUnitsOnFloors(building, [])).toEqual([]);
    // Las demás tarjetas son del edificio entero: no dependen de las plantas elegidas.
    expect(telecomSections(building, [floorKeyOf("Ático")]).map((section) => section.id)).toEqual(telecomSections(building, allKeys).map((section) => section.id));
    expect(telecomSections(building, []).map((section) => section.id)).not.toContain(TELECOM_SECTION_IDS.units);
  });

  it("un piso suelto no tiene red de edificio: con dos tarjetas no hace falta índice", () => {
    const single = flat();
    const sections = telecomSections(
      single,
      single.floors.map((floor) => floor.key),
    );
    expect(sections.map((section) => section.id)).toEqual(["teleco-interiores", "teleco-material"]);
    expect(render(createElement(TelecomIndex, { sections }))).toBe("");
  });
});
