import { describe, expect, it } from "vitest";
import { dot, fitMeasure, lensOf, lineOnWall, MAX_TURN, metresBetween, moveOnWall, onWall, rectOnWall, spotOf, wallAxes, type WallPose } from "@/lib/pared/plano";
import { RAD, upOf } from "./habitacion";

const lens = lensOf(3000, 4000, null);
const middle = { x: 1500, y: 2000 };
const poses: WallPose[] = [
  { up: [0, 1, 0], turn: 0, depthM: 2 },
  { up: upOf(12, 2), turn: 25 * RAD, depthM: 1.4 },
  { up: upOf(-15, -3), turn: -40 * RAD, depthM: 3.1 },
];

describe("la pared de la foto", () => {
  it("sin saber la cámara, la de un móvil; si la foto lo dice, la suya", () => {
    expect(lens.focalPx).toBe(3000);
    expect(lensOf(3000, 4000, 1).focalPx).toBe(4000);
  });

  it("de frente a 2 m, un metro ocupa la focal entre dos", () => {
    expect(rectOnWall(lens, poses[0], middle, { left: -0.5, right: 0.5, bottom: -0.25, top: 0.25 })).toEqual([
      { x: 750, y: 1625 },
      { x: 2250, y: 1625 },
      { x: 2250, y: 2375 },
      { x: 750, y: 2375 },
    ]);
  });

  it.each(poses)("sus ejes van a escuadra y miran hacia la cámara (%o)", (pose) => {
    const { right, up, out } = wallAxes(pose);
    for (const [a, b] of [
      [right, up],
      [up, out],
      [out, right],
    ])
      expect(dot(a, b)).toBeCloseTo(0, 10);
    for (const axis of [right, up, out]) expect(Math.hypot(...axis)).toBeCloseTo(1, 10);
    expect(out[2]).toBeGreaterThan(0);
  });

  it("girada en positivo, su lado derecho se aleja", () => {
    const pose = { ...poses[0], turn: 30 * RAD };
    const [left, right] = [onWall(lens, pose, { x: 700, y: 2000 })!, onWall(lens, pose, { x: 2300, y: 2000 })!];
    expect(right[2]).toBeLessThan(left[2]);
  });

  it.each(poses)("una pieza mide lo mismo la lleves donde la lleves (%o)", (pose) => {
    const box = { left: -0.4, right: 0.4, bottom: -0.15, top: 0.13 };
    let seen = 0;
    for (const x of [200, 900, 1500, 2100, 2800])
      for (const y of [300, 1200, 2000, 2900, 3700]) {
        const corners = rectOnWall(lens, pose, { x, y }, box);
        if (!corners) continue;
        seen++;
        const [a, b, c, d] = corners;
        expect(metresBetween(lens, pose, a, b)).toBeCloseTo(0.8, 6);
        expect(metresBetween(lens, pose, d, c)).toBeCloseTo(0.8, 6);
        expect(metresBetween(lens, pose, a, d)).toBeCloseTo(0.28, 6);
        expect(metresBetween(lens, pose, a, c)).toBeCloseTo(Math.hypot(0.8, 0.28), 6);
      }
    expect(seen).toBeGreaterThan(20);
  });

  it.each(poses)("con una medida conocida, lo demás sale a su tamaño (%o)", (pose) => {
    // Una puerta de 2,03 m vista con la distancia mal puesta.
    const door = rectOnWall(lens, pose, middle, { left: -0.4, right: 0.4, bottom: -1.0, top: 1.03 })!;
    const guess = { ...pose, depthM: 5 };
    const fixed = fitMeasure(lens, guess, door[0], door[3], 2.03)!;
    expect(fixed.depthM).toBeCloseTo(pose.depthM, 6);
    expect(metresBetween(lens, fixed, door[0], door[1])).toBeCloseTo(0.8, 6);
  });

  it("una medida sin largo no vale", () => {
    expect(fitMeasure(lens, poses[0], middle, middle, 1)).toBeNull();
    expect(fitMeasure(lens, poses[0], middle, { x: 1600, y: 2000 }, 0)).toBeNull();
  });

  it("moverse por la pared son centímetros de verdad", () => {
    for (const pose of poses) {
      const next = moveOnWall(lens, pose, middle, 0.03, -0.04)!;
      expect(metresBetween(lens, pose, middle, next)).toBeCloseTo(0.05, 6);
    }
  });

  it("donde la pared ya no está, no se pone nada", () => {
    const pose: WallPose = { up: [0, 1, 0], turn: MAX_TURN, depthM: 2 };
    expect(onWall(lens, pose, { x: 0, y: 2000 })).not.toBeNull();
    expect(onWall(lens, pose, { x: 3000, y: 2000 })).toBeNull();
    expect(rectOnWall(lens, pose, { x: 3000, y: 2000 }, { left: -0.1, right: 0.1, bottom: -0.1, top: 0.1 })).toBeNull();
  });

  it("las líneas de la cuadrícula se cortan antes de pasar por detrás de la cámara", () => {
    const pose: WallPose = { up: [0, 1, 0], turn: -60 * RAD, depthM: 2 };
    const line = lineOnWall(lens, pose, [-40, 0], [40, 0])!;
    for (const { x, y } of line) {
      expect(Number.isFinite(x)).toBe(true);
      expect(y).toBeCloseTo(2000, 6);
    }
    expect(lineOnWall(lens, { ...pose, turn: 0 }, [-1, 0], [1, 0])).toEqual([
      { x: 0, y: 2000 },
      { x: 3000, y: 2000 },
    ]);
    // Un punto delante de la cámara cae donde dice la cuenta de siempre.
    expect(spotOf(lens, [0.5, 0.25, -2])).toEqual({ x: 2250, y: 1625 });
  });
});
