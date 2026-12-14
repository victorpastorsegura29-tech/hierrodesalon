// Casos dibujados a mano para los huecos de paso: puertas pegadas a una
// esquina, pilares sueltos, pilares adosados y machones entre ventanas.
// Cada plano es un contorno de muros (como lo dibujaría un delineante) con
// sus rótulos, y se comprueba cuántas estancias salen y con qué superficie.

import { describe, expect, it } from "vitest";
import { analyzePlan } from "@/lib/planos/analizar";
import { writeDxf, type DrawItem } from "@/lib/planos/escribir-dxf";

type XY = [number, number];

function loop(points: XY[]): DrawItem {
  return { type: "polyline", layer: "MUROS", closed: true, points: points.map(([x, y]) => ({ x, y })) };
}

function label(text: string, x: number, y: number): DrawItem {
  return { type: "text", layer: "TEXTOS", text, height: 0.15, centered: true, position: { x, y } };
}

function rect(x0: number, y0: number, x1: number, y1: number): XY[] {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

function analyze(items: DrawItem[]) {
  const dxf = writeDxf({ insUnits: 6, layers: [{ name: "MUROS" }, { name: "TEXTOS" }], blocks: [], items });
  const analysis = analyzePlan(dxf);
  return analysis.rooms.map((room) => ({ name: room.name, area: Math.round(room.areaM2 * 1000) / 1000 })).sort((a, b) => a.name.localeCompare(b.name));
}

describe("huecos de paso dibujados a mano", () => {
  it("un pilar adosado en un pasillo estrecho no parte el pasillo", () => {
    // Pasillo de 6 × 1,2 m con un pilar de 40 × 10 cm que sobresale de la pared de arriba.
    const rooms = analyze([
      loop(rect(-0.1, -0.1, 6.1, 1.3)),
      loop([
        [0, 0],
        [6, 0],
        [6, 1.2],
        [3.2, 1.2],
        [3.2, 1.1],
        [2.8, 1.1],
        [2.8, 1.2],
        [0, 1.2],
      ]),
      label("PASILLO", 1.5, 0.6),
    ]);
    expect(rooms).toEqual([{ name: "Pasillo", area: 7.16 }]);
  });

  it("dos pilares adosados, uno frente a otro, no parten la estancia", () => {
    // Salón de 6 × 2,8 m con un pilar de 30 × 15 cm a cada lado, enfrentados.
    const rooms = analyze([
      loop(rect(-0.2, -0.2, 6.2, 3)),
      loop([
        [0, 0],
        [2.85, 0],
        [2.85, 0.15],
        [3.15, 0.15],
        [3.15, 0],
        [6, 0],
        [6, 2.8],
        [3.15, 2.8],
        [3.15, 2.65],
        [2.85, 2.65],
        [2.85, 2.8],
        [0, 2.8],
      ]),
      label("SALÓN", 1.5, 1.4),
    ]);
    expect(rooms).toEqual([{ name: "Salón", area: 16.71 }]);
  });

  it("una puerta entre dos machones cortos separa dos estancias con rótulo", () => {
    // Pasillo de 1,2 m de ancho partido por un tabique de 10 cm con una puerta
    // de 80 cm centrada: a cada lado queda un machón de 20 cm.
    const outline: DrawItem[] = [
      loop(rect(-0.1, -0.1, 1.3, 6.1)),
      loop([
        [0, 0],
        [1.2, 0],
        [1.2, 2.95],
        [1.0, 2.95],
        [1.0, 3.05],
        [1.2, 3.05],
        [1.2, 6],
        [0, 6],
        [0, 3.05],
        [0.2, 3.05],
        [0.2, 2.95],
        [0, 2.95],
      ]),
    ];
    const both = analyze([...outline, label("PASILLO", 0.6, 1.5), label("VESTÍBULO", 0.6, 4.5)]);
    expect(both).toEqual([
      { name: "Pasillo", area: 3.54 },
      { name: "Vestíbulo", area: 3.54 },
    ]);
    // Con un solo rótulo no se distingue de dos pilares enfrentados: queda una sola estancia.
    const one = analyze([...outline, label("PASILLO", 0.6, 1.5)]);
    expect(one).toHaveLength(1);
    expect(one[0].name).toBe("Pasillo");
  });

  it("una fila de pilares sueltos no quita superficie a la estancia", () => {
    const rooms = analyze([
      loop(rect(-0.2, -0.2, 8.2, 5.2)),
      loop(rect(0, 0, 8, 5)),
      loop(rect(2.5, 2.35, 2.8, 2.65)),
      loop(rect(5, 2.35, 5.3, 2.65)),
      label("GARAJE", 1.2, 1.2),
    ]);
    expect(rooms).toEqual([{ name: "Garaje", area: 39.82 }]);
  });

  it("una puerta pegada a la pared (sin machón) separa las dos estancias", () => {
    // Tabique de 10 cm que sale de la pared derecha y deja 90 cm de paso contra la izquierda.
    const rooms = analyze([
      loop(rect(-0.2, -0.2, 4.2, 6.2)),
      loop([
        [0, 0],
        [4, 0],
        [4, 2.95],
        [0.9, 2.95],
        [0.9, 3.05],
        [4, 3.05],
        [4, 6],
        [0, 6],
      ]),
      label("COCINA", 2, 1.5),
      label("SALÓN", 2, 4.5),
    ]);
    expect(rooms).toEqual([
      { name: "Cocina", area: 11.8 },
      { name: "Salón", area: 11.8 },
    ]);
  });

  it("un machón estrecho entre dos ventanas sin dibujar cierra las dos", () => {
    // Muro de 30 cm con dos ventanas de 1 m separadas por un machón de 20 cm.
    const rooms = analyze([
      loop([
        [-0.3, -0.3],
        [0.8, -0.3],
        [0.8, 0],
        [0, 0],
        [0, 3],
        [4, 3],
        [4, 0],
        [3, 0],
        [3, -0.3],
        [4.3, -0.3],
        [4.3, 3.3],
        [-0.3, 3.3],
      ]),
      loop(rect(1.8, -0.3, 2, 0)),
      label("DORMITORIO", 2, 1.5),
    ]);
    expect(rooms).toEqual([{ name: "Dormitorio", area: 12 }]);
  });

  it("una ventana pegada a la esquina exterior no cierra el entrante de una planta en U", () => {
    // Planta en U: dos alas de 3 m unidas por detrás, con un patio de 2 m entre ellas.
    // Cada ala tiene una ventana sin dibujar justo en la esquina que da al patio.
    const rooms = analyze([
      loop([
        [0, 0],
        [3, 0],
        [3, 0.15],
        [3.15, 0.15],
        [3.15, 3],
        [4.85, 3],
        [4.85, 0.15],
        [5, 0.15],
        [5, 0],
        [8, 0],
        [8, 6],
        [0, 6],
      ]),
      // Interior: un solo recinto en U.
      loop([
        [0.15, 0.15],
        [2.0, 0.15],
        [2.0, 0],
        [2.0, 0.15],
        [3, 0.15],
        [3, 3.15],
        [5, 3.15],
        [5, 0.15],
        [7.85, 0.15],
        [7.85, 5.85],
        [0.15, 5.85],
      ]),
      label("SALÓN", 4, 4.5),
    ]);
    expect(rooms).toHaveLength(1);
    expect(rooms[0].name).toBe("Salón");
  });
});

describe("hojas de puerta dibujadas en la capa de muros", () => {
  /** Dos estancias de 4 × 2,95 m separadas por un tabique de 10 cm con una puerta de 80 cm. */
  const twoRooms: DrawItem[] = [
    loop(rect(-0.2, -0.2, 4.2, 6.2)),
    loop([
      [0, 0],
      [4, 0],
      [4, 2.95],
      [1.8, 2.95],
      [1.8, 3.05],
      [4, 3.05],
      [4, 6],
      [0, 6],
      [0, 3.05],
      [1, 3.05],
      [1, 2.95],
      [0, 2.95],
    ]),
    { type: "arc", layer: "MUROS", center: { x: 1, y: 3.05 }, radius: 0.8, startDeg: 0, endDeg: 90 },
    label("COCINA", 2, 1.5),
    label("SALÓN", 2.5, 4.5),
  ];
  const expected = [
    { name: "Cocina", area: 11.8 },
    { name: "Salón", area: 11.8 },
  ];

  it("una hoja dibujada con una sola línea no cuenta como muro", () => {
    const rooms = analyze([...twoRooms, { type: "line", layer: "MUROS", a: { x: 1, y: 3.05 }, b: { x: 1, y: 3.85 } }]);
    expect(rooms).toEqual(expected);
  });

  it("una hoja dibujada con grosor (un rectángulo de 4 cm) tampoco", () => {
    const rooms = analyze([...twoRooms, loop(rect(1, 3.05, 1.04, 3.85))]);
    expect(rooms).toEqual(expected);
  });

  it("una hoja dibujada con dos líneas paralelas, sin cerrar por las puntas, tampoco", () => {
    const rooms = analyze([
      ...twoRooms,
      { type: "line", layer: "MUROS", a: { x: 1, y: 3.05 }, b: { x: 1, y: 3.85 } },
      { type: "line", layer: "MUROS", a: { x: 1.04, y: 3.05 }, b: { x: 1.04, y: 3.85 } },
    ]);
    expect(rooms).toEqual(expected);
  });
});
