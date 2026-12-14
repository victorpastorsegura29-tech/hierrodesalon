// Planos al azar contra su medida exacta. El generador dibuja una vivienda,
// la escribe en DXF y guarda aparte «la verdad» (superficie de cada estancia,
// puntos, circuitos esperados). El lector tiene que sacar lo mismo del DXF.
//
// Aquí van unos pocos de cada tipo, para el `npm test` de cada día, y todas
// las semillas que fallaron alguna vez mientras se afinaba el lector. Para una
// pasada larga:
//   PLANOS_DESDE=1 PLANOS_HASTA=2000 npx vitest run tests/planos/planos-aleatorios.test.ts

import { describe, expect, it } from "vitest";
import { randomPlanSpec } from "./aleatorio";
import { sweep } from "./barrido";
import { checkPlan } from "./comprobar";
import { checkVariant, variantForSeed } from "./variantes";

const from = Number(process.env.PLANOS_DESDE ?? 1);
const until = (short: number): number => (process.env.PLANOS_HASTA ? Number(process.env.PLANOS_HASTA) : from + short - 1);
const LONG = 3_600_000;

/** Resumen legible de lo que falla, para verlo en el propio mensaje del test. */
function failures(summary: ReturnType<typeof sweep>): string[] {
  return [
    ...summary.failed.map((failure) => `semilla ${failure.seed}: ${failure.problems.slice(0, 4).join(" | ")}`),
    ...summary.crashed.map((crash) => `semilla ${crash.seed} revienta: ${crash.error.split("\n")[0]}`),
  ];
}

describe("planos al azar contra su medida exacta", () => {
  it("planos normales", () => {
    expect(failures(sweep(from, until(12)))).toEqual([]);
  }, LONG);

  it("planos difíciles: pilares, huecos pegados a las esquinas y viviendas grandes", () => {
    expect(failures(sweep(from, until(8), { hard: true }))).toEqual([]);
  }, LONG);

  it("planos girados, reflejados, lejos del origen o metidos en un bloque", () => {
    expect(failures(sweep(from, until(8), {}, undefined, true))).toEqual([]);
  }, LONG);

  it("planos difíciles y, además, girados o metidos en un bloque", () => {
    expect(failures(sweep(from, until(6), { hard: true }, undefined, true))).toEqual([]);
  }, LONG);
});

// Cada una destapó un caso que el lector resolvía mal. Entre paréntesis, lo que tenía el plano.
const REGRESSIONS: ReadonlyArray<{ seed: number; what: string }> = [
  { seed: 248, what: "pilar adosado a la altura de la jamba de una puerta" },
  { seed: 281, what: "pilar adosado junto a una puerta en esquina" },
  { seed: 335, what: "pilar adosado junto a una puerta en esquina" },
  { seed: 514, what: "ventana de pared a pared entre dos tabiques" },
  { seed: 546, what: "estancia en L con un brazo estrecho y una puerta en la esquina" },
  { seed: 695, what: "pilar adosado frente a una ventana pegada a la esquina" },
  { seed: 914, what: "estancia en L con un brazo estrecho" },
  { seed: 924, what: "machón de esquina entre dos ventanas" },
  { seed: 949, what: "ventana de pared a pared hasta la esquina del edificio" },
  { seed: 1007, what: "ventana de pared a pared contra un muro que sigue de largo" },
  { seed: 1065, what: "patio abierto con una ventana pegada a su esquina" },
  { seed: 1159, what: "dos puertas con hoja en la misma esquina" },
  { seed: 1187, what: "patio abierto con la puerta de entrada dentro" },
  { seed: 1288, what: "patio abierto con una ventana dentro" },
  { seed: 1316, what: "plano sin cuadro general" },
  { seed: 1356, what: "patio abierto con ventanas a los dos lados" },
  { seed: 1360, what: "patio abierto entre dos ventanas pegadas a la esquina" },
  { seed: 1519, what: "patio abierto estrecho" },
  { seed: 1567, what: "machón entre dos ventanas con una puerta detrás" },
  { seed: 1854, what: "machón con la puerta de entrada, una ventana y la boca de un patio" },
  { seed: 1892, what: "ventana de pared a pared" },
  { seed: 1980, what: "puertas con hoja entre dos machones cortos" },
  { seed: 2035, what: "estancia en L con un brazo estrecho" },
  { seed: 2238, what: "ventana de pared a pared" },
  { seed: 2251, what: "ventana de pared a pared entre dos machones de esquina" },
  { seed: 2342, what: "machón de esquina entre dos ventanas" },
  { seed: 2369, what: "estancia en L con una puerta entre machones cortos" },
  { seed: 2550, what: "pilar adosado junto a un ventanal de pared a pared" },
  { seed: 2880, what: "estancia con dos ventanales de pared a pared" },
  { seed: 2949, what: "machón de esquina entre un ventanal de pared a pared y una ventana" },
  { seed: 3402, what: "pilar adosado junto a un ventanal de pared a pared" },
  { seed: 3645, what: "machón de esquina más ancho que el muro" },
  { seed: 3964, what: "ventanal de pared a pared con un pilar adosado pegado a su esquina" },
  { seed: 4185, what: "patio abierto con un ventanal que arranca de un resto de muro" },
  { seed: 4681, what: "dos puertas en esquina: la hoja abierta de una cae donde cierra la otra" },
  { seed: 4768, what: "patio abierto y ventanal separados por un machón suelto" },
  { seed: 6774, what: "machón de esquina más largo que el grosor del muro que sigue" },
  { seed: 7027, what: "dos pilares adosados enfrentados y, al lado, una ventana ancha en esquina sin dibujar" },
  { seed: 7595, what: "puerta sin dibujar pegada a un cruce de muros y otra entre un resto corto de muro y la fachada" },
  { seed: 8345, what: "planta de más de 25 m dibujada en centímetros, sin unidad declarada ni puertas dibujadas" },
  { seed: 9532, what: "patio abierto con ventanas sin dibujar pegadas a las dos esquinas de su boca" },
  { seed: 10229, what: "machón de esquina frente a un muro que sigue detrás de una pared que pasa de largo" },
  { seed: 11501, what: "dos ventanas anchas sin dibujar en la misma estancia y un pilar adosado entre ellas y el rótulo" },
  { seed: 11571, what: "patinillo abierto tan pequeño que no llega a estancia: el cable no puede atajar por él" },
  { seed: 11977, what: "ventanal de pared a pared sin dibujar en una estancia con un pilar adosado" },
  { seed: 12117, what: "trozo de fachada entre dos ventanas, más largo que el grosor del tabique con el que queda alineado" },
  { seed: 12918, what: "patio abierto con una ventana ancha sin dibujar pegada a la esquina de su boca" },
  { seed: 13146, what: "pilar adosado a la altura de la jamba de una ventana que arranca de una esquina con puerta" },
  { seed: 14223, what: "ventanal de pared a pared que acaba en un machón de esquina más largo que el muro, con una puerta al pie" },
  { seed: 14853, what: "dos pilares enfrentados y desplazados dentro de un aseo con un ventanal sin dibujar" },
  { seed: 15057, what: "patio abierto con ventanas pegadas a las dos esquinas de la boca, todo en una sola capa" },
  { seed: 15264, what: "patio abierto con ventanas pegadas a las dos esquinas de la boca (boca de 2 m)" },
  { seed: 15323, what: "patinillo estrecho con el cuadro dibujado en la cara de fuera de la pared de entrada" },
  { seed: 19691, what: "puerta a 3 cm de una esquina: la hoja abierta queda pegada a la cara de la otra pared, que mide lo mismo" },
  { seed: 22420, what: "ventanal de pared a pared entre dos machones de esquina, con una jamba enfrente casi a la misma altura" },
];

describe("planos difíciles que fallaron alguna vez", () => {
  it.each(REGRESSIONS)("semilla $seed: $what", ({ seed }) => {
    expect(checkPlan(randomPlanSpec(seed, { hard: true })).problems).toEqual([]);
  }, 60_000);
});

// Lo mismo, con el plano girado o metido en un bloque: solo fallaban así.
const VARIANT_REGRESSIONS: ReadonlyArray<{ seed: number; what: string }> = [
  { seed: 9, what: "muros de una línea y puntos dibujados justo sobre la fachada, girado 270°" },
  { seed: 384, what: "puerta en esquina en un plano girado 45° (decimales de más en las coordenadas)" },
  { seed: 538, what: "puerta en esquina en un plano girado 0,4° y reflejado" },
];

describe("planos difíciles girados que fallaron alguna vez", () => {
  it.each(VARIANT_REGRESSIONS)("semilla $seed: $what", ({ seed }) => {
    const spec = randomPlanSpec(seed, { hard: true });
    expect(checkVariant(spec, variantForSeed(seed, spec)).problems).toEqual([]);
  }, 60_000);
});
