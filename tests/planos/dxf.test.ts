// Tests del lector de DXF y del «aplanado» de bloques, con archivos mínimos
// escritos a mano (cada pareja de líneas es «código» y «valor»).

import { describe, expect, it } from "vitest";
import { flattenDxf, scalePlan, tessellateArc } from "@/lib/planos/aplanar";
import { decodeDxfBytes, DxfError, parseDxf } from "@/lib/planos/dxf";

/** Monta un DXF a partir de parejas código/valor. */
function dxf(...sections: Array<Array<[number, string | number]>>): string {
  return sections
    .flat()
    .map(([code, value]) => `${code}\n${value}`)
    .join("\n")
    .concat("\n0\nEOF\n");
}

const entities = (...pairs: Array<[number, string | number]>): Array<[number, string | number]> => [[0, "SECTION"], [2, "ENTITIES"], ...pairs, [0, "ENDSEC"]];
const blocks = (...pairs: Array<[number, string | number]>): Array<[number, string | number]> => [[0, "SECTION"], [2, "BLOCKS"], ...pairs, [0, "ENDSEC"]];
const header = (...pairs: Array<[number, string | number]>): Array<[number, string | number]> => [[0, "SECTION"], [2, "HEADER"], ...pairs, [0, "ENDSEC"]];
const tables = (...pairs: Array<[number, string | number]>): Array<[number, string | number]> => [[0, "SECTION"], [2, "TABLES"], [0, "TABLE"], [2, "LAYER"], ...pairs, [0, "ENDTAB"], [0, "ENDSEC"]];

const LINE: Array<[number, string | number]> = [[0, "LINE"], [8, "MUROS"], [10, 0], [20, 0], [11, 4], [21, 3]];

describe("parseDxf · archivos que no valen", () => {
  it("avisa de un archivo vacío", () => {
    expect(() => parseDxf("")).toThrowError(DxfError);
    expect(() => parseDxf("  \n ")).toThrow(/vacío/);
  });

  it("reconoce un DWG y explica cómo exportarlo", () => {
    expect(() => parseDxf("AC1027\u0000\u0000\u0000binario")).toThrow(/DWG/);
    expect(() => decodeDxfBytes(new TextEncoder().encode("AC1032....."))).toThrow(/DWG/);
  });

  it("reconoce un DXF binario", () => {
    expect(() => parseDxf("AutoCAD Binary DXF\r\n\u001a\u0000")).toThrow(/binario/);
  });

  it("rechaza un texto cualquiera", () => {
    expect(() => parseDxf("hola\nqué tal\nesto no es un plano\n")).toThrow(/no parece un DXF/);
    expect(() => parseDxf("<html><body>error 404</body></html>")).toThrow(/no parece un DXF/);
  });

  it("rechaza un DXF sin dibujo", () => {
    try {
      parseDxf(dxf(entities()));
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(DxfError);
      expect((error as DxfError).code).toBe("no-entities");
    }
  });
});

describe("parseDxf · lectura", () => {
  it("lee una línea con su capa", () => {
    const document = parseDxf(dxf(entities(...LINE)));
    expect(document.entities).toEqual([{ type: "LINE", layer: "MUROS", mirrored: false, start: { x: 0, y: 0 }, end: { x: 4, y: 3 } }]);
  });

  it("acepta finales de línea de Windows, espacios de relleno y la marca BOM", () => {
    const text = "﻿  0\r\nSECTION\r\n  2\r\nENTITIES\r\n  0\r\nLINE\r\n  8\r\nMUROS\r\n 10\r\n1.5\r\n 20\r\n2.5\r\n 11\r\n3.0\r\n 21\r\n4.0\r\n  0\r\nENDSEC\r\n  0\r\nEOF\r\n";
    const document = parseDxf(text);
    expect(document.entities).toHaveLength(1);
    expect(document.entities[0]).toMatchObject({ type: "LINE", start: { x: 1.5, y: 2.5 }, end: { x: 3, y: 4 } });
  });

  it("lee la unidad y la versión de la cabecera", () => {
    const document = parseDxf(dxf(header([9, "$ACADVER"], [1, "AC1027"], [9, "$INSUNITS"], [70, 4]), entities(...LINE)));
    expect(document.insUnits).toBe(4);
    expect(document.version).toBe("AC1027");
  });

  it("sin cabecera, la unidad queda sin declarar", () => {
    expect(parseDxf(dxf(entities(...LINE))).insUnits).toBeNull();
  });

  it("lee las capas y sabe cuáles están apagadas o inutilizadas", () => {
    const document = parseDxf(
      dxf(
        tables([0, "LAYER"], [2, "MUROS"], [70, 0], [62, 7], [0, "LAYER"], [2, "APAGADA"], [70, 0], [62, -3], [0, "LAYER"], [2, "INUTILIZADA"], [70, 1], [62, 2]),
        entities(...LINE),
      ),
    );
    expect(document.layers.get("MUROS")?.visible).toBe(true);
    expect(document.layers.get("APAGADA")?.visible).toBe(false);
    expect(document.layers.get("INUTILIZADA")?.visible).toBe(false);
  });

  it("lee una LWPOLYLINE cerrada con un tramo curvo", () => {
    const document = parseDxf(dxf(entities([0, "LWPOLYLINE"], [8, "MUROS"], [90, 3], [70, 1], [10, 0], [20, 0], [10, 2], [20, 0], [42, 0.5], [10, 2], [20, 2])));
    expect(document.entities[0]).toEqual({
      type: "POLYLINE",
      layer: "MUROS",
      mirrored: false,
      closed: true,
      vertices: [
        { x: 0, y: 0, bulge: 0 },
        { x: 2, y: 0, bulge: 0.5 },
        { x: 2, y: 2, bulge: 0 },
      ],
    });
  });

  it("lee una POLYLINE antigua con sus VERTEX", () => {
    const document = parseDxf(
      dxf(entities([0, "POLYLINE"], [8, "MUROS"], [66, 1], [70, 1], [0, "VERTEX"], [8, "MUROS"], [10, 0], [20, 0], [0, "VERTEX"], [8, "MUROS"], [10, 5], [20, 0], [0, "VERTEX"], [8, "MUROS"], [10, 5], [20, 4], [0, "SEQEND"], ...LINE)),
    );
    expect(document.entities).toHaveLength(2);
    expect(document.entities[0]).toMatchObject({ type: "POLYLINE", closed: true });
    expect((document.entities[0] as { vertices: unknown[] }).vertices).toHaveLength(3);
    expect(document.entities[1].type).toBe("LINE");
  });

  it("lee un INSERT con escala, giro y atributos", () => {
    const document = parseDxf(
      dxf(
        entities(
          [0, "INSERT"], [8, "ELECTRICIDAD"], [66, 1], [2, "MEC"], [10, 3], [20, 4], [41, 2], [42, -2], [50, 90],
          [0, "ATTRIB"], [8, "ELECTRICIDAD"], [10, 3], [20, 4], [40, 0.1], [1, "BASE 16A"], [2, "TIPO"],
          [0, "ATTRIB"], [8, "ELECTRICIDAD"], [10, 3], [20, 4], [40, 0.1], [1, "C2"], [2, "CIRCUITO"],
          [0, "SEQEND"],
          ...LINE,
        ),
      ),
    );
    expect(document.entities).toHaveLength(2);
    expect(document.entities[0]).toMatchObject({
      type: "INSERT",
      name: "MEC",
      position: { x: 3, y: 4 },
      scaleX: 2,
      scaleY: -2,
      rotation: 90,
      attributes: { TIPO: "BASE 16A", CIRCUITO: "C2" },
    });
  });

  it("limpia el formato de los MTEXT y junta sus trozos", () => {
    const document = parseDxf(
      dxf(entities([0, "MTEXT"], [8, "TEXTOS"], [10, 1], [20, 2], [40, 0.2], [71, 5], [3, "{\\fArial|b1|i0|c0|p34;SAL"], [1, "ÓN}\\P{\\H0.7x;22,50 m²}"])),
    );
    expect(document.entities[0]).toMatchObject({ type: "TEXT", text: "SALÓN 22,50 m²", anchor: { h: 0, v: 0 } });
  });

  it("quita el formato de párrafo de los MTEXT (centrado, sangrías) sin perder los saltos de línea", () => {
    const read = (text: string) => parseDxf(dxf(entities([0, "MTEXT"], [8, "TEXTOS"], [10, 1], [20, 2], [40, 0.2], [1, text]))).entities[0];
    expect(read("\\pxqc;BAÑO")).toMatchObject({ text: "BAÑO" });
    expect(read("\\pi0,l0,xqc;CUARTO DE BAÑO\\P4,20 m²")).toMatchObject({ text: "CUARTO DE BAÑO 4,20 m²" });
    expect(read("SALÓN\\PCOMEDOR; 20 m²")).toMatchObject({ text: "SALÓN COMEDOR; 20 m²" });
  });

  it("apunta las piezas que no lee y podrían ser muros, con su capa", () => {
    const document = parseDxf(
      dxf(
        blocks([0, "BLOCK"], [8, "0"], [2, "NÚCLEO"], [70, 0], [10, 0], [20, 0], [0, "3DSOLID"], [8, "MUROS"], [0, "ENDBLK"]),
        entities([0, "MLINE"], [8, "TABIQUES"], [10, 0], [20, 0], [0, "HATCH"], [8, "TRAMA"], [0, "ACAD_PROXY_ENTITY"], [8, "MUROS"], [0, "MLINE"], [8, "TABIQUES"], [60, 1], ...LINE),
      ),
    );
    expect(document.unread).toEqual([{ type: "MLINE", layer: "TABIQUES" }, { type: "ACAD_PROXY_ENTITY", layer: "MUROS" }]);
    expect(document.blocks.get("NÚCLEO")?.unread).toEqual([{ type: "3DSOLID", layer: "MUROS" }]);
  });

  it("traduce los códigos especiales de los textos", () => {
    const document = parseDxf(dxf(entities([0, "TEXT"], [8, "TEXTOS"], [10, 0], [20, 0], [40, 0.2], [1, "BA\\U+00D1O 45%%d"])));
    expect(document.entities[0]).toMatchObject({ text: "BAÑO 45°" });
  });

  it("ignora lo que está en el espacio papel, lo invisible y lo que no sabe leer", () => {
    const document = parseDxf(
      dxf(
        entities(
          [0, "LINE"], [8, "MUROS"], [67, 1], [10, 0], [20, 0], [11, 1], [21, 1],
          [0, "LINE"], [8, "MUROS"], [60, 1], [10, 0], [20, 0], [11, 1], [21, 1],
          [0, "DIMENSION"], [8, "COTAS"], [10, 0], [20, 0],
          [0, "HATCH"], [8, "TRAMA"], [10, 0], [20, 0],
          [0, "HATCH"], [8, "TRAMA"], [10, 0], [20, 0],
          ...LINE,
        ),
      ),
    );
    expect(document.entities).toHaveLength(1);
    expect(document.skipped).toEqual({ DIMENSION: 1, HATCH: 2 });
  });

  it("lee los bloques con su punto base", () => {
    const document = parseDxf(
      dxf(
        blocks([0, "BLOCK"], [8, "0"], [2, "ENCHUFE"], [70, 0], [10, 0.5], [20, 0.25], [0, "CIRCLE"], [8, "0"], [10, 0], [20, 0], [40, 0.1], [0, "ENDBLK"]),
        entities([0, "INSERT"], [8, "ELECTRICIDAD"], [2, "ENCHUFE"], [10, 3], [20, 4]),
      ),
    );
    expect(document.blocks.get("ENCHUFE")).toMatchObject({ base: { x: 0.5, y: 0.25 } });
    expect(document.blocks.get("ENCHUFE")?.entities).toHaveLength(1);
  });
});

describe("parseDxf · archivos cortados", () => {
  const whole = dxf(entities(...LINE, ...LINE, ...LINE));

  it("un archivo entero no está cortado, tenga o no la marca del final", () => {
    expect(parseDxf(whole).truncated).toBe(false);
    expect(parseDxf(whole.replace("\n0\nEOF\n", "\n")).truncated).toBe(false);
  });

  it("si se corta en mitad del dibujo, lo dice y no usa la pieza que quedó a medias", () => {
    const document = parseDxf(whole.slice(0, whole.lastIndexOf("21\n3")));
    expect(document.truncated).toBe(true);
    expect(document.entities).toHaveLength(2);
  });

  it("si se corta antes de llegar al dibujo, el error lo explica", () => {
    const cut = dxf(header([9, "$ACADVER"], [1, "AC1027"]), blocks([0, "BLOCK"], [8, "0"], [2, "B"], [0, "LINE"], [8, "0"])).replace("\n0\nENDSEC\n0\nEOF\n", "\n");
    expect(() => parseDxf(cut)).toThrow(/está cortado/);
  });
});

describe("decodeDxfBytes", () => {
  it("lee UTF-8", () => {
    expect(decodeDxfBytes(new TextEncoder().encode("0\nSECTION\n8\nILUMINACIÓN\n"))).toContain("ILUMINACIÓN");
  });

  it("lee la codificación de Windows de los DXF antiguos", () => {
    // "BAÑO" en Windows-1252: la Ñ es el byte 0xD1, que no es UTF-8 válido.
    const bytes = Uint8Array.from([0x42, 0x41, 0xd1, 0x4f]);
    expect(decodeDxfBytes(bytes)).toBe("BAÑO");
  });

  it("lee la codificación de MS-DOS cuando la cabecera la dice", () => {
    const file = (page: string, enye: number) => {
      const [before, after] = dxf(header([9, "$DWGCODEPAGE"], [3, page]), entities([0, "TEXT"], [8, "T"], [1, "BA~O"])).split("~");
      return Uint8Array.from([...new TextEncoder().encode(before), enye, ...new TextEncoder().encode(after)]);
    };
    // La Ñ es el byte 0xA5 en las páginas 850 y 437, y el 0xD1 en la de Windows.
    expect(decodeDxfBytes(file("dos850", 0xa5))).toContain("BAÑO");
    expect(decodeDxfBytes(file("dos437", 0xa5))).toContain("BAÑO");
    expect(decodeDxfBytes(file("ansi_1252", 0xd1))).toContain("BAÑO");
  });
});

describe("flattenDxf · bloques", () => {
  const blockWithLine = blocks(
    [0, "BLOCK"], [8, "0"], [2, "B"], [70, 0], [10, 0], [20, 0],
    [0, "LINE"], [8, "0"], [10, 0], [20, 0], [11, 1], [21, 0],
    [0, "ENDBLK"],
  );

  it("coloca el dibujo del bloque en el punto de inserción", () => {
    const plan = flattenDxf(parseDxf(dxf(blockWithLine, entities([0, "INSERT"], [8, "ELEC"], [2, "B"], [10, 10], [20, 5]))));
    expect(plan.segments).toHaveLength(1);
    expect(plan.segments[0].a).toEqual({ x: 10, y: 5 });
    expect(plan.segments[0].b).toEqual({ x: 11, y: 5 });
    expect(plan.inserts[0]).toMatchObject({ name: "B", position: { x: 10, y: 5 }, parent: -1 });
  });

  it("lo dibujado en la capa 0 del bloque toma la capa de la inserción", () => {
    const plan = flattenDxf(parseDxf(dxf(blockWithLine, entities([0, "INSERT"], [8, "ELEC"], [2, "B"], [10, 0], [20, 0]))));
    expect(plan.segments[0].layer).toBe("ELEC");
  });

  it("aplica el giro y la escala", () => {
    const plan = flattenDxf(parseDxf(dxf(blockWithLine, entities([0, "INSERT"], [8, "ELEC"], [2, "B"], [10, 10], [20, 5], [41, 2], [42, 2], [50, 90]))));
    expect(plan.segments[0].a.x).toBeCloseTo(10, 9);
    expect(plan.segments[0].a.y).toBeCloseTo(5, 9);
    // 1 unidad hacia +X, a escala 2 y girada 90° → 2 unidades hacia +Y.
    expect(plan.segments[0].b.x).toBeCloseTo(10, 9);
    expect(plan.segments[0].b.y).toBeCloseTo(7, 9);
  });

  it("respeta el punto base del bloque", () => {
    const withBase = blocks(
      [0, "BLOCK"], [8, "0"], [2, "B"], [70, 0], [10, 1], [20, 1],
      [0, "LINE"], [8, "0"], [10, 1], [20, 1], [11, 2], [21, 1],
      [0, "ENDBLK"],
    );
    const plan = flattenDxf(parseDxf(dxf(withBase, entities([0, "INSERT"], [8, "ELEC"], [2, "B"], [10, 10], [20, 5]))));
    expect(plan.segments[0].a).toEqual({ x: 10, y: 5 });
    expect(plan.segments[0].b).toEqual({ x: 11, y: 5 });
  });

  it("deshace bloques dentro de bloques y recuerda quién contiene a quién", () => {
    const nested = blocks(
      [0, "BLOCK"], [8, "0"], [2, "B"], [70, 0], [10, 0], [20, 0],
      [0, "LINE"], [8, "0"], [10, 0], [20, 0], [11, 1], [21, 0],
      [0, "ENDBLK"],
      [0, "BLOCK"], [8, "0"], [2, "PLANTA"], [70, 0], [10, 0], [20, 0],
      [0, "INSERT"], [8, "ELEC"], [2, "B"], [10, 2], [20, 0],
      [0, "INSERT"], [8, "ELEC"], [2, "B"], [10, 4], [20, 0],
      [0, "ENDBLK"],
    );
    const plan = flattenDxf(parseDxf(dxf(nested, entities([0, "INSERT"], [8, "0"], [2, "PLANTA"], [10, 100], [20, 0]))));
    expect(plan.inserts.map((insert) => [insert.name, insert.parent])).toEqual([["PLANTA", -1], ["B", 0], ["B", 0]]);
    expect(plan.segments.map((segment) => segment.a.x)).toEqual([102, 104]);
    expect(plan.inserts[0].ranges.segments).toEqual([0, 2]);
    expect(plan.inserts[2].ranges.segments).toEqual([1, 2]);
  });

  it("no se cuelga con un bloque que se contiene a sí mismo", () => {
    const loop = blocks(
      [0, "BLOCK"], [8, "0"], [2, "B"], [70, 0], [10, 0], [20, 0],
      [0, "LINE"], [8, "0"], [10, 0], [20, 0], [11, 1], [21, 0],
      [0, "INSERT"], [8, "0"], [2, "B"], [10, 1], [20, 0],
      [0, "ENDBLK"],
    );
    const plan = flattenDxf(parseDxf(dxf(loop, entities([0, "INSERT"], [8, "0"], [2, "B"], [10, 0], [20, 0]))));
    expect(plan.segments).toHaveLength(1);
  });

  it("apunta los bloques que faltan", () => {
    const plan = flattenDxf(parseDxf(dxf(entities([0, "INSERT"], [8, "0"], [2, "XREF_PLANTA"], [10, 0], [20, 0], ...LINE))));
    expect(plan.missingBlocks).toEqual(["XREF_PLANTA"]);
  });

  it("repite el bloque en las inserciones en matriz", () => {
    const plan = flattenDxf(parseDxf(dxf(blockWithLine, entities([0, "INSERT"], [8, "ELEC"], [2, "B"], [10, 0], [20, 0], [70, 3], [71, 2], [44, 5], [45, 10]))));
    expect(plan.inserts).toHaveLength(6);
    expect(plan.segments.map((segment) => `${segment.a.x},${segment.a.y}`).sort()).toEqual(["0,0", "0,10", "10,0", "10,10", "5,0", "5,10"]);
  });
});

describe("flattenDxf · capas ocultas", () => {
  const hidden = tables([0, "LAYER"], [2, "VIEJO"], [70, 0], [62, -1]);
  const drawing = entities([0, "LINE"], [8, "VIEJO"], [10, 0], [20, 0], [11, 1], [21, 1], ...LINE);

  it("no lee las capas apagadas y avisa de cuáles eran", () => {
    const plan = flattenDxf(parseDxf(dxf(hidden, drawing)));
    expect(plan.segments).toHaveLength(1);
    expect(plan.hiddenLayers).toEqual(["VIEJO"]);
  });

  it("las lee si se pide", () => {
    const plan = flattenDxf(parseDxf(dxf(hidden, drawing)), { includeHiddenLayers: true });
    expect(plan.segments).toHaveLength(2);
  });
});

describe("flattenDxf · arcos", () => {
  it("un ARC conserva centro, radio y extremos en sentido antihorario", () => {
    const plan = flattenDxf(parseDxf(dxf(entities([0, "ARC"], [8, "PUERTAS"], [10, 1], [20, 1], [40, 0.8], [50, 0], [51, 90]))));
    const arc = plan.arcs[0];
    expect(arc.center).toEqual({ x: 1, y: 1 });
    expect(arc.radius).toBeCloseTo(0.8, 12);
    expect(arc.start.x).toBeCloseTo(1.8, 12);
    expect(arc.start.y).toBeCloseTo(1, 12);
    expect(arc.end.x).toBeCloseTo(1, 12);
    expect(arc.end.y).toBeCloseTo(1.8, 12);
    expect(arc.sweep).toBeCloseTo(Math.PI / 2, 12);
  });

  it("un arco que cruza los 0° mide lo que debe", () => {
    const plan = flattenDxf(parseDxf(dxf(entities([0, "ARC"], [8, "PUERTAS"], [10, 0], [20, 0], [40, 1], [50, 315], [51, 45]))));
    expect(plan.arcs[0].sweep).toBeCloseTo(Math.PI / 2, 12);
  });

  it("un arco «del revés» (extrusión hacia abajo) se refleja en X", () => {
    // Centro (−1, 1) en su sistema propio = (1, 1) en el dibujo. Va de 90° a 180° reflejado: de 0° a 90°.
    const plan = flattenDxf(parseDxf(dxf(entities([0, "ARC"], [8, "PUERTAS"], [10, -1], [20, 1], [40, 0.8], [50, 90], [51, 180], [210, 0], [220, 0], [230, -1]))));
    const arc = plan.arcs[0];
    expect(arc.center).toEqual({ x: 1, y: 1 });
    expect(arc.start.x).toBeCloseTo(1.8, 12);
    expect(arc.start.y).toBeCloseTo(1, 12);
    expect(arc.end.x).toBeCloseTo(1, 12);
    expect(arc.end.y).toBeCloseTo(1.8, 12);
  });

  describe("elipse dibujada del revés (extrusión hacia abajo)", () => {
    // El centro y el eje mayor de una ELLIPSE van en coordenadas del dibujo, no se reflejan
    const ellipse = (...pairs: Array<[number, string | number]>) =>
      flattenDxf(parseDxf(dxf(entities([0, "ELLIPSE"], [8, "MUROS"], [10, 100], [20, 5], [11, 0.3], [21, 0], [210, 0], [220, 0], [230, -1], [40, 0.5], ...pairs))));

    it("entera, se queda en su sitio", () => {
      const xs = ellipse([41, 0], [42, 2 * Math.PI]).segments.flatMap(({ a, b }) => [a.x, b.x]);
      expect(Math.min(...xs)).toBeCloseTo(99.7, 2);
      expect(Math.max(...xs)).toBeCloseTo(100.3, 2);
    });

    it("en arco, el eje menor queda al otro lado: de la punta derecha a la de abajo", () => {
      const { segments } = ellipse([41, 0], [42, Math.PI / 2]);
      const points = segments.flatMap(({ a, b }) => [a, b]);
      expect(points.some((point) => Math.hypot(point.x - 100.3, point.y - 5) < 1e-9)).toBe(true);
      expect(points.some((point) => Math.hypot(point.x - 100, point.y - 4.85) < 1e-9)).toBe(true);
      expect(Math.max(...points.map((point) => point.y))).toBeCloseTo(5, 9);
    });
  });

  it("el tramo curvo de una polilínea sale como arco con su centro", () => {
    // De (1,0) a (0,1) con curvatura tan(22,5°): un cuarto de círculo de radio 1 con centro en el origen.
    const plan = flattenDxf(parseDxf(dxf(entities([0, "LWPOLYLINE"], [8, "PUERTAS"], [90, 3], [70, 0], [10, 0], [20, 0], [10, 1], [20, 0], [42, Math.tan(Math.PI / 8)], [10, 0], [20, 1]))));
    expect(plan.segments).toHaveLength(1);
    const arc = plan.arcs[0];
    expect(arc.center.x).toBeCloseTo(0, 12);
    expect(arc.center.y).toBeCloseTo(0, 12);
    expect(arc.radius).toBeCloseTo(1, 12);
    expect(arc.start.x).toBeCloseTo(1, 12);
    expect(arc.end.y).toBeCloseTo(1, 12);
    expect(arc.sweep).toBeCloseTo(Math.PI / 2, 12);
  });

  it("con curvatura negativa el arco gira al otro lado", () => {
    const plan = flattenDxf(parseDxf(dxf(entities([0, "LWPOLYLINE"], [8, "PUERTAS"], [90, 2], [70, 0], [10, 1], [20, 0], [42, -Math.tan(Math.PI / 8)], [10, 0], [20, 1]))));
    const arc = plan.arcs[0];
    // Centro al otro lado de la cuerda: (1, 1).
    expect(arc.center.x).toBeCloseTo(1, 12);
    expect(arc.center.y).toBeCloseTo(1, 12);
    // Recorrido antihorario: de (0,1) a (1,0).
    expect(arc.start.x).toBeCloseTo(0, 12);
    expect(arc.end.x).toBeCloseTo(1, 12);
  });

  it("una inserción reflejada invierte el arco pero sigue saliendo antihorario", () => {
    const door = blocks(
      [0, "BLOCK"], [8, "0"], [2, "PUERTA"], [70, 0], [10, 0], [20, 0],
      [0, "ARC"], [8, "0"], [10, 0], [20, 0], [40, 1], [50, 0], [51, 90],
      [0, "ENDBLK"],
    );
    const plan = flattenDxf(parseDxf(dxf(door, entities([0, "INSERT"], [8, "PUERTAS"], [2, "PUERTA"], [10, 5], [20, 5], [41, 0.8], [42, -0.8]))));
    const arc = plan.arcs[0];
    expect(arc.radius).toBeCloseTo(0.8, 12);
    // Reflejado en Y: el arco pasa a ir de (5, 4.2) a (5.8, 5).
    expect(arc.start.x).toBeCloseTo(5, 12);
    expect(arc.start.y).toBeCloseTo(4.2, 12);
    expect(arc.end.x).toBeCloseTo(5.8, 12);
    expect(arc.end.y).toBeCloseTo(5, 12);
    const points = tessellateArc(arc);
    expect(points[0].y).toBeCloseTo(4.2, 9);
    expect(points[points.length - 1].x).toBeCloseTo(5.8, 9);
    // Todos los puntos, a 0,8 del centro.
    for (const point of points) expect(Math.hypot(point.x - 5, point.y - 5)).toBeCloseTo(0.8, 9);
  });

  it("con escala distinta en X y en Y, el arco se trocea en rectas", () => {
    const door = blocks(
      [0, "BLOCK"], [8, "0"], [2, "PUERTA"], [70, 0], [10, 0], [20, 0],
      [0, "ARC"], [8, "0"], [10, 0], [20, 0], [40, 1], [50, 0], [51, 90],
      [0, "ENDBLK"],
    );
    const plan = flattenDxf(parseDxf(dxf(door, entities([0, "INSERT"], [8, "PUERTAS"], [2, "PUERTA"], [10, 0], [20, 0], [41, 2], [42, 1]))));
    expect(plan.arcs).toHaveLength(0);
    expect(plan.segments.length).toBeGreaterThan(4);
    expect(plan.segments[0].a.x).toBeCloseTo(2, 9);
  });
});

describe("flattenDxf · textos y escala", () => {
  it("calcula el centro de un texto alineado a la izquierda", () => {
    const plan = flattenDxf(parseDxf(dxf(entities([0, "TEXT"], [8, "TEXTOS"], [10, 2], [20, 3], [40, 0.2], [1, "COCINA"]))));
    // 6 letras × 0,2 de alto × 0,6 de ancho medio = 0,72 de ancho.
    expect(plan.texts[0].position.x).toBeCloseTo(2.36, 9);
    expect(plan.texts[0].position.y).toBeCloseTo(3.1, 9);
  });

  it("un texto centrado se queda donde está", () => {
    const plan = flattenDxf(parseDxf(dxf(entities([0, "TEXT"], [8, "TEXTOS"], [10, 0], [20, 0], [40, 0.2], [1, "COCINA"], [72, 1], [73, 2], [11, 5], [21, 6]))));
    expect(plan.texts[0].position).toEqual({ x: 5, y: 6 });
  });

  it("scalePlan pasa todo a metros", () => {
    const plan = scalePlan(flattenDxf(parseDxf(dxf(entities([0, "LINE"], [8, "MUROS"], [10, 1000], [20, 2000], [11, 3000], [21, 2000], [0, "CIRCLE"], [8, "MUROS"], [10, 500], [20, 500], [40, 250])))), 0.001);
    expect(plan.segments[0].a).toEqual({ x: 1, y: 2 });
    expect(plan.segments[0].b).toEqual({ x: 3, y: 2 });
    expect(plan.circles[0]).toMatchObject({ center: { x: 0.5, y: 0.5 }, radius: 0.25 });
  });
});
