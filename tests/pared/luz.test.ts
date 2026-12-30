import { describe, expect, it } from "vitest";
import type { Gray, Picture } from "@/lib/planos/calco/imagen";
import { freeSpot } from "@/lib/pared/hueco";
import { lightAt } from "@/lib/pared/luz";
import { lensOf, rectOnWall, type WallPose } from "@/lib/pared/plano";

const [width, height] = [300, 400];

function picture(color: (x: number, y: number) => readonly [number, number, number]): Picture {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...color(x, y), 255], (y * width + x) * 4);
  return { width, height, data };
}
const square = [
  { x: 100, y: 150 },
  { x: 200, y: 150 },
  { x: 200, y: 250 },
  { x: 100, y: 250 },
];

describe("la luz del sitio", () => {
  it("lo blanco sale algo más claro que la pared, y a oscuras también se oscurece", () => {
    const day = lightAt(picture(() => [200, 200, 200]), square);
    const night = lightAt(picture(() => [70, 70, 70]), square);
    const wall = ((200 / 255 + 0.055) / 1.055) ** 2.4;
    for (const channel of day.white) {
      expect(channel).toBeGreaterThan(wall);
      expect(channel).toBeLessThan(wall * 1.8);
    }
    expect(night.white[0]).toBeLessThan(day.white[0] / 5);
    expect(day.slope[0]).toBeCloseTo(0, 6);
    expect(day.slope[1]).toBeCloseTo(0, 6);
  });

  it("con luz cálida, la pieza sale cálida; de una pared pintada de rojo no se contagia", () => {
    const warm = lightAt(picture(() => [210, 195, 170]), square).white;
    expect(warm[0]).toBeGreaterThan(warm[2] * 1.05);
    const red = lightAt(picture(() => [200, 60, 50]), square).white;
    expect(red[0]).toBeCloseTo(red[2], 6);
  });

  it("nota de qué lado viene, y un cable que cruce no la engaña", () => {
    const side = (x: number) => 120 + x / 3;
    const clean = lightAt(picture((x) => [side(x), side(x), side(x)]), square);
    expect(clean.slope[0]).toBeGreaterThan(0.05);
    expect(clean.slope[1]).toBeCloseTo(0, 6);
    const cable = lightAt(picture((x, y) => (Math.abs(y - 200) < 4 ? [10, 10, 10] : [side(x), side(x), side(x)])), square);
    expect(cable.white[0]).toBeCloseTo(clean.white[0], 1);
    expect(cable.slope[0]).toBeCloseTo(clean.slope[0], 1);
  });

  it("si detrás hay una cortina o una ventana a oscuras, manda el trozo de pared que asoma", () => {
    const wall = lightAt(picture(() => [190, 190, 190]), square);
    // La pared solo se ve en una franja a la derecha; lo demás, mucho más oscuro.
    const mixed = lightAt(picture((x) => (x > 165 && x < 215 ? [190, 190, 190] : [90, 80, 60])), square);
    expect(mixed.white[0] / wall.white[0]).toBeCloseTo(1, 1);
    expect(Math.abs(mixed.slope[0])).toBeLessThan(0.02);
  });

  it("fuera de la foto no hay luz que medir: la de siempre", () => {
    const away = square.map(({ x, y }) => ({ x: x + 5000, y }));
    expect(lightAt(picture(() => [200, 200, 200]), away)).toEqual({ white: [0.6, 0.6, 0.6], slope: [0, 0] });
  });
});

describe("dónde se pone la pieza al empezar", () => {
  const lens = lensOf(width * 10, height * 10, null);
  const pose: WallPose = { up: [0, 1, 0], turn: 0, depthM: 2 };
  const box = { left: -0.1, right: 0.1, bottom: -0.05, top: 0.05 };
  const gray = (value: (x: number, y: number) => number): Gray => {
    const data = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[y * width + x] = value(x, y);
    return { width, height, data };
  };

  it("en una pared lisa, en su sitio de costumbre", () => {
    const spot = freeSpot(gray(() => 190), lens, pose, box, { x: 0.5, y: 0.5 });
    expect(spot.x / lens.width).toBeCloseTo(0.5, 1);
    expect(spot.y / lens.height).toBeCloseTo(0.5, 1);
  });

  it("si ahí hay un mueble o una tele, al lado", () => {
    // Un mueble lleno de cosas en la mitad izquierda, que llega más allá del centro.
    const spot = freeSpot(gray((x, y) => (x < 180 ? ((x >> 2) + (y >> 2)) % 2 ? 40 : 160 : 190)), lens, pose, box, { x: 0.5, y: 0.5 });
    expect(spot.x / lens.width).toBeGreaterThan(0.62);
    // Una pantalla apagada: lisa, pero oscura.
    const screen = freeSpot(gray((x, y) => (x > 90 && x < 210 && y > 140 && y < 260 ? 20 : 190)), lens, pose, box, { x: 0.5, y: 0.5 });
    const inside = screen.x / 10 > 90 && screen.x / 10 < 210 && screen.y / 10 > 140 && screen.y / 10 < 260;
    expect(inside).toBe(false);
  });

  it("no tapa las que ya están", () => {
    const wall = gray(() => 190);
    const first = freeSpot(wall, lens, pose, box, { x: 0.5, y: 0.5 });
    const taken = rectOnWall(lens, pose, first, box)!;
    const second = freeSpot(wall, lens, pose, box, { x: 0.5, y: 0.5 }, [taken]);
    const next = rectOnWall(lens, pose, second, box)!;
    const apart = next[0].x > taken[1].x || next[1].x < taken[0].x || next[0].y > taken[3].y || next[3].y < taken[0].y;
    expect(apart).toBe(true);
  });
});
