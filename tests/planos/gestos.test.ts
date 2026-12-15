import { describe, expect, it } from "vitest";
import { TOUCH_ORBIT_RAD_PER_PX, TWIST_START_RAD, twistTurn, wrapAngle, type TwistState } from "@/app/planos/visor/gestos";

const degrees = (value: number) => (value * 180) / Math.PI;
const radians = (value: number) => (value * Math.PI) / 180;
const fresh = (): TwistState => ({ twist: 0, turned: 0, twisting: false });

/** Tuerce los dedos `total` grados en `steps` movimientos iguales y devuelve lo que gira la vista en cada uno. */
function twistBy(total: number, steps: number, state = fresh()): number[] {
  return Array.from({ length: steps }, () => twistTurn(state, radians(total / steps)));
}

describe("giro con dos dedos", () => {
  it("torcer un poco los dedos al pellizcar no gira la vista", () => {
    const turns = twistBy(6, 10);
    expect(turns.every((turn) => turn === 0)).toBe(true);
  });

  it("ida y vuelta sin pasar del umbral tampoco gira", () => {
    const state = fresh();
    const turns = [...twistBy(8, 8, state), ...twistBy(-8, 8, state)];
    expect(turns.every((turn) => turn === 0)).toBe(true);
  });

  it("pasado el umbral gira lo mismo que los dedos, sin saltos", () => {
    const turns = twistBy(30, 10);
    const total = turns.reduce((sum, turn) => sum + turn, 0);
    expect(degrees(total)).toBeCloseTo(30, 6);
    // Nunca más del doble de lo que se mueven los dedos en un paso.
    expect(Math.max(...turns.map(Math.abs))).toBeLessThanOrEqual(radians(6) + 1e-9);
    // Y no empieza a girar hasta el umbral.
    const firstTurn = turns.findIndex((turn) => turn !== 0);
    expect(degrees(radians(3) * (firstTurn + 1))).toBeGreaterThanOrEqual(degrees(TWIST_START_RAD));
  });

  it("también hacia el otro lado y al volver atrás", () => {
    const state = fresh();
    const there = twistBy(-40, 20, state).reduce((sum, turn) => sum + turn, 0);
    expect(degrees(there)).toBeCloseTo(-40, 6);
    const back = twistBy(25, 10, state).reduce((sum, turn) => sum + turn, 0);
    expect(degrees(there + back)).toBeCloseTo(-15, 6);
  });
});

describe("ángulos de los dedos", () => {
  it("el salto de π a -π es un giro pequeño", () => {
    expect(degrees(wrapAngle(radians(-179) - radians(179)))).toBeCloseTo(2, 9);
    expect(degrees(wrapAngle(radians(179) - radians(-179)))).toBeCloseTo(-2, 9);
    expect(wrapAngle(Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle(-Math.PI)).toBeCloseTo(Math.PI, 12);
  });
});

describe("giro con un dedo", () => {
  it("el ancho de un móvil es algo menos de media vuelta", () => {
    const halfTurns = (360 * TOUCH_ORBIT_RAD_PER_PX) / Math.PI;
    expect(halfTurns).toBeGreaterThan(0.85);
    expect(halfTurns).toBeLessThan(1);
  });
});
