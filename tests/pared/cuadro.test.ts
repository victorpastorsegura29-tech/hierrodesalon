import { encode } from "uqr";
import { describe, expect, it } from "vitest";
import { defaultDesign, setupOf, type CuadroDesign } from "@/lib/cuadro/diseno";
import { buildScene } from "@/lib/cuadro/escena3d";
import { buildPanel } from "@/lib/cuadro/modelo";
import { TEMPLATES } from "@/lib/cuadro/plantillas";
import { readChoice, wallLink } from "@/lib/pared/catalogo";
import { packPanel, unpackPanel, type PanelModel } from "@/lib/pared/cuadro";

const modelOf = (design: CuadroDesign, name: string): PanelModel => ({ panel: buildPanel(setupOf(design), design.extras), breakerModules: design.breakerModules, name });

/** Lo que se ve de un cuadro en la pared: cada aparato, lo que lleva escrito y su sitio en el carril. */
function look({ panel, breakerModules, name }: PanelModel) {
  const { rows, devices } = buildScene(panel, breakerModules);
  return {
    name,
    main: panel.setup.mainBreakerA,
    rows: rows.map(({ x0, x1 }) => [x0, x1]),
    devices: devices.map(({ device, row, x0, x1 }) => ({ kind: device.kind, name: device.name, ratingA: device.ratingA, seconds: device.seconds, rcdClass: device.rcdClass, use: device.circuit?.use, row, x0, x1 })),
  };
}

const premises = (uses: string[]): CuadroDesign => ({
  ...defaultDesign(),
  source: "premises",
  premises: { mainBreakerA: 63, rcdRatingA: 63, circuits: uses.map((use, at) => ({ id: `L${at + 1}`, use, breakerA: 16, sectionMm2: 2.5 })) },
});

const samples: Array<[string, PanelModel]> = [
  ...TEMPLATES.map((template): [string, PanelModel] => [template.name, modelOf(template.build(), template.name)]),
  ["C4 desdoblado, PIA de dos módulos y un circuito en un tercer diferencial", modelOf({ ...defaultDesign(), breakerModules: 2, dwelling: { ...defaultDesign().dwelling, splitC4: true, ev: true }, overrides: { dwelling: { C2: { rcd: 3, breakerA: 20 } }, plan: {}, premises: {} } }, "Ático")],
  [
    "con aparatos añadidos",
    modelOf(
      {
        ...defaultDesign(),
        extras: [
          { id: "X1", kind: "tele", kit: "esc-1" },
          { id: "X2", kind: "pia", ratingA: 25, kit: "esc-1" },
          { id: "X3", kind: "push", kit: "esc-1" },
          { id: "X4", kind: "mint", seconds: 180 },
          { id: "X5", kind: "id" },
          { id: "X6", kind: "cont", kit: "bomba-2" },
          { id: "X7", kind: "rele", kit: "bomba-2" },
          { id: "X8", kind: "lamp" },
        ],
      },
      "Escalera",
    ),
  ],
  ["un local con usos raros", modelOf(premises(["Rótulo «Bar Ñandú» & Cía.", "Cámara nº 2 (−18 °C) + 5%", "3", "100 % LED"]), "Bar Ñandú #1 = 50%")],
];

describe("un cuadro escrito en una línea", () => {
  it.each(samples)("%s: se vuelve a leer y se ve igual", (_, model) => {
    const { panelId } = readChoice(new URL(wallLink({ kind: "panel", panelId: packPanel(model) }), "https://instalacalc.es").hash);
    const back = unpackPanel(panelId);
    expect(back && look(back)).toEqual(look(model));
  });

  it("los signos que separan no se cuelan en los nombres", () => {
    const back = unpackPanel(packPanel(modelOf(premises(["Horno*2_fase", "..1", "  "]), "Obra_1*2")));
    expect(back?.name).toBe("Obra 1 2");
    expect(back?.panel.setup.circuits.map(({ use }) => use)).toEqual(["Horno 2 fase", "1", "Circuito"]);
  });

  it("cabe en un código que un móvil lee sin apuntar mucho", () => {
    for (const template of TEMPLATES) {
      const { size } = encode(`https://instalacalc.es${wallLink({ kind: "panel", panelId: packPanel(modelOf(template.build(), template.name)) })}`, { border: 0 });
      expect(size, template.name).toBeLessThanOrEqual(template.kind === "dwelling" ? 57 : 73);
    }
  });

  it.each(["", "piso", "c", "c_40_40_1_1", "c_40_40_1_3*A", "c_0_40_1_1*A", "c_40_40_99_1*A", "c_40_40_1_1*A*1_C1_10", "c_40_40_1_1*A*1_C1_mucho_.0", "c_40_40_1_1*A*x_horno_10_20_", `c_40_40_1_1*A${"*1_C1_10_.0".repeat(500)}`])(
    "lo que no se entiende no es un cuadro (%#)",
    (text) => {
      expect(unpackPanel(text)).toBeNull();
    },
  );
});
