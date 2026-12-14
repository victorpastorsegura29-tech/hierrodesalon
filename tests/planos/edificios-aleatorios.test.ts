// Edificios al azar contra su medida exacta: bloques de pisos con locales,
// garaje, planta tipo y ático; edificios de oficinas y viviendas
// unifamiliares de dos plantas, dibujados en uno o en varios archivos.
//
// Aquí van unos pocos de cada tipo, para el `npm test` de cada día, y los
// edificios que fallaron alguna vez. Para una pasada larga:
//   EDIFICIOS_DESDE=1 EDIFICIOS_HASTA=300 npx vitest run tests/planos/edificios-aleatorios.test.ts

import { describe, expect, it } from "vitest";
import { checkBuilding } from "./comprobar-edificio";
import { randomBuilding, type RandomBuildingOptions } from "./edificio-aleatorio";

const from = Number(process.env.EDIFICIOS_DESDE ?? 1);
const until = (short: number): number => (process.env.EDIFICIOS_HASTA ? Number(process.env.EDIFICIOS_HASTA) : from + short - 1);
const LONG = 3_600_000;

/** Recorre las semillas y devuelve lo que falla, en una línea por edificio. */
function sweepBuildings(first: number, last: number, forced: RandomBuildingOptions = {}): string[] {
  const failures: string[] = [];
  for (let seed = first; seed <= last; seed++) {
    try {
      const result = checkBuilding(randomBuilding(seed, forced));
      if (result.problems.length > 0) failures.push(`semilla ${seed}: ${result.problems.slice(0, 5).join(" | ")}`);
    } catch (error) {
      failures.push(`semilla ${seed} revienta: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return failures;
}

/**
 * Edificios (de tipo al azar) que fallaron alguna vez, uno por cada causa:
 * plantas que se montaban unas sobre otras en el papel, el rótulo «ÁTICO» leído
 * como título, dos tabiques a 2 cm que salían como un muro deforme y oficinas
 * con el mismo nombre en dos plantas.
 */
const REGRESSIONS = [2, 13, 30, 35, 44, 47, 120, 209];

/**
 * Los que fallaron en un barrido con una opción forzada (su edificio sale de
 * la semilla y de la opción): un ático retranqueado en su propio archivo que
 * no se superponía porque su fachada delantera casaba también con la de abajo,
 * y una planta tipo con la misma huella que la baja pero tan pocos muros en
 * común que no ganaba con claridad.
 */
const FORCED_REGRESSIONS: Array<{ seed: number; forced: RandomBuildingOptions }> = [
  { seed: 193, forced: { arrangement: "files" } },
  { seed: 449, forced: { kind: "residential" } },
];

describe("edificios al azar contra su medida exacta", () => {
  it("edificios que fallaron alguna vez", () => {
    expect([...REGRESSIONS.flatMap((seed) => sweepBuildings(seed, seed)), ...FORCED_REGRESSIONS.flatMap(({ seed, forced }) => sweepBuildings(seed, seed, forced))]).toEqual([]);
  }, LONG);

  it("bloques de pisos con locales, garaje y ático", () => {
    expect(sweepBuildings(from, until(4), { kind: "residential" })).toEqual([]);
  }, LONG);

  it("edificios de oficinas", () => {
    expect(sweepBuildings(from, until(2), { kind: "offices" })).toEqual([]);
  }, LONG);

  it("viviendas unifamiliares de dos plantas", () => {
    expect(sweepBuildings(from, until(3), { kind: "house" })).toEqual([]);
  }, LONG);

  it("un archivo por planta", () => {
    expect(sweepBuildings(from, until(2), { arrangement: "files" })).toEqual([]);
  }, LONG);
});
