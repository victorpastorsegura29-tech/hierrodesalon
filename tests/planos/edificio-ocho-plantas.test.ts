// Edificio de ocho plantas generado al azar (semilla 855), para medir la
// planta 2D en el navegador (`tests/navegador/medir-planta-2d.cjs`).
//
// No hace nada en `npx vitest run`: solo escribe los DXF si se le dice dónde.
//
//   EDIFICIO8_DIR=/tmp/edificio8 npx vitest run tests/planos/edificio-ocho-plantas.test.ts

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { randomBuilding } from "./edificio-aleatorio";

const DIR = process.env.EDIFICIO8_DIR;

test.skipIf(!DIR)("escribe el edificio de ocho plantas en DXF", () => {
  const built = randomBuilding(855, { kind: "residential", upperFloors: 7, titles: true, arrangement: "files" });
  expect(built.layout.floors).toHaveLength(8);
  mkdirSync(DIR!, { recursive: true });
  for (const file of built.generated.files) writeFileSync(join(DIR!, file.name), writeDxf(file.drawing));
});
