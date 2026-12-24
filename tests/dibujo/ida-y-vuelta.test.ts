// Lo que se dibuja a mano tiene que ser exactamente lo que lee el motor de
// planos: las mismas estancias, con su nombre, su tipo y su superficie, y las
// mismas puertas y ventanas. Más dibujos con DIBUJOS_DESDE y DIBUJOS_HASTA.

import { describe, expect, it } from "vitest";
import { randomDrawing } from "./aleatorio";
import { differences } from "./comparar";

const from = Number(process.env.DIBUJOS_DESDE ?? 1);
const until = (short: number): number => (process.env.DIBUJOS_HASTA ? Number(process.env.DIBUJOS_HASTA) : from + short - 1);

describe("del dibujo al motor de planos", () => {
  it("viviendas al azar", () => {
    const failed: string[] = [];
    for (let seed = from; seed <= until(20); seed++) {
      const problems = differences(randomDrawing(seed));
      if (problems.length > 0) failed.push(`semilla ${seed}: ${problems.slice(0, 5).join(" | ")}`);
    }
    expect(failed).toEqual([]);
  }, 600_000);

  it("viviendas con esquinas quitadas y pilares", () => {
    const failed: string[] = [];
    for (let seed = from; seed <= until(20); seed++) {
      const problems = differences(randomDrawing(seed, { hard: true }));
      if (problems.length > 0) failed.push(`semilla ${seed}: ${problems.slice(0, 5).join(" | ")}`);
    }
    expect(failed).toEqual([]);
  }, 600_000);
});
