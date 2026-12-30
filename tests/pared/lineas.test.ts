import { describe, expect, it } from "vitest";
import { findLines, lengthOf, readRoom } from "@/lib/pared/lineas";
import { dot, lensOf } from "@/lib/pared/plano";
import { RAD, roomPhoto, upOf } from "./habitacion";

const lens = lensOf(600, 800, null);

describe("la foto dice cómo estaba el móvil y cómo está girada la pared", () => {
  const cases = [
    { pitch: 0, roll: 0, turn: 0 },
    { pitch: 9, roll: 1.5, turn: 6 },
    { pitch: -11, roll: -2, turn: -8 },
    { pitch: -6, roll: 2.5, turn: 22 },
    { pitch: 5, roll: -1, turn: -30 },
    { pitch: 14, roll: 0.5, turn: 12 },
    { pitch: -18, roll: 1, turn: -15 },
  ];
  it.each(cases)("inclinado $pitch°, ladeado $roll° y con la pared girada $turn°", ({ pitch, roll, turn }) => {
    const up = upOf(pitch, roll);
    const gray = roomPhoto(lens, { up, turn: turn * RAD, depthM: 2.6 });
    const room = readRoom(findLines(gray), lens);
    const tilt = Math.acos(Math.min(1, dot(room.up, up))) / RAD;
    expect(tilt).toBeLessThan(0.8);
    expect(Math.min(...room.turns.map((found) => Math.abs(found / RAD - turn)))).toBeLessThan(1.5);
  });

  it("de una pared lisa no se inventa nada: de frente y a nivel", () => {
    const data = new Uint8Array(600 * 800).fill(180);
    const room = readRoom(findLines({ width: 600, height: 800, data }), lens);
    expect(room.up[1]).toBeCloseTo(1, 5);
    expect(room.turns).toEqual([0]);
  });
});

describe("líneas rectas", () => {
  it("un rectángulo tiene cuatro, en su sitio", () => {
    const [width, height] = [200, 160];
    const data = new Uint8Array(width * height).fill(200);
    for (let y = 40; y < 120; y++) for (let x = 50; x < 150; x++) data[y * width + x] = 60;
    const lines = findLines({ width, height, data }).slice(0, 4);
    expect(lines.map((line) => Math.round(lengthOf(line) / 10) * 10).sort((a, b) => a - b)).toEqual([80, 80, 100, 100]);
    const flat = lines.filter((line) => Math.abs(line.y2 - line.y1) < 1).map((line) => (line.y1 + line.y2) / 2);
    expect(flat.map((y) => Math.round(y)).sort((a, b) => a - b)).toEqual([40, 120]);
  });
});
