import { describe, expect, it } from "vitest";
import { BT19_AMPACITY_COPPER_A, BT19_COLUMN, bt19Ampacity, type Bt19Insulation, type Bt19Method } from "@/lib/normativa/itc-bt-19";
import { CONDUIT_TABLES, minimumConduitDiameter } from "@/lib/normativa/itc-bt-21";
import { EV_PROJECT_LIMITS, INITIAL_INSPECTION, PROJECT_GROUPS } from "@/lib/normativa/itc-bt-04";

// Tablas de la norma que usa el generador de documentos. Los valores sueltos
// se han vuelto a mirar en el BOE (REBT consolidado): si alguien toca una fila
// por error, salta aquí.

describe("ITC-BT-19, tabla 1 (intensidades admisibles, cobre, 40 °C)", () => {
  it("valores conocidos de la tabla", () => {
    expect(bt19Ampacity("B", "PVC", 2, 1.5)).toBe(15); // columna 5
    expect(bt19Ampacity("B", "PVC", 2, 2.5)).toBe(21);
    expect(bt19Ampacity("B", "PVC", 2, 16)).toBe(66);
    expect(bt19Ampacity("B", "PVC", 3, 2.5)).toBe(18.5); // columna 4
    expect(bt19Ampacity("B", "XLPE", 3, 10)).toBe(60); // columna 8
    expect(bt19Ampacity("B", "XLPE", 2, 6)).toBe(49); // columna 9
    expect(bt19Ampacity("A", "PVC", 3, 1.5)).toBe(11.5); // columna 2
    expect(bt19Ampacity("A", "PVC", 2, 1.5)).toBe(13); // columna 3
    expect(bt19Ampacity("E", "XLPE", 2, 25)).toBe(123); // columna 10
    expect(bt19Ampacity("G", "XLPE", 3, 240)).toBe(711); // columna 11
  });

  it("casillas vacías y combinaciones que no recoge la tabla", () => {
    expect(bt19Ampacity("B", "PVC", 2, 3)).toBeNull(); // sección no normalizada
    expect(bt19Ampacity("A2", "PVC", 3, 35)).toBeNull(); // casilla vacía
    expect(bt19Ampacity("F", "PVC", 2, 50)).toBeNull(); // unipolares al aire: solo tres conductores
    expect(bt19Ampacity("F", "PVC", 3, 16)).toBeNull(); // por debajo de 25 mm²
    expect(bt19Ampacity("F", "PVC", 3, 25)).toBe(96);
  });

  it("la intensidad crece con la sección en cada columna, y con la columna en cada sección", () => {
    for (let column = 0; column < 11; column++) {
      const values = BT19_AMPACITY_COPPER_A.map((row) => row.columns[column]).filter((value): value is number => value !== null);
      for (let index = 1; index < values.length; index++) expect(values[index]).toBeGreaterThan(values[index - 1]);
    }
    for (const row of BT19_AMPACITY_COPPER_A) {
      const values = row.columns.filter((value): value is number => value !== null);
      for (let index = 1; index < values.length; index++) expect(values[index], `${row.sectionMm2} mm²`).toBeGreaterThan(values[index - 1]);
    }
  });

  it("dos conductores cargados admiten más que tres, y el XLPE más que el PVC", () => {
    const methods = Object.keys(BT19_COLUMN) as Bt19Method[];
    for (const method of methods) {
      for (const insulation of ["PVC", "XLPE"] as Bt19Insulation[]) {
        const two = BT19_COLUMN[method][insulation][2];
        const three = BT19_COLUMN[method][insulation][3];
        if (two !== null && three !== null) expect(two, `${method} ${insulation}`).toBeGreaterThan(three);
      }
      const pvc = BT19_COLUMN[method].PVC[3];
      const xlpe = BT19_COLUMN[method].XLPE[3];
      if (pvc !== null && xlpe !== null) expect(xlpe, method).toBeGreaterThan(pvc);
    }
  });
});

describe("ITC-BT-21 (diámetro exterior mínimo de los tubos)", () => {
  it("tubos empotrados (tabla 5) para circuitos de vivienda", () => {
    expect(minimumConduitDiameter("embedded", 1.5, 3)).toBe(16);
    expect(minimumConduitDiameter("embedded", 2.5, 3)).toBe(20);
    expect(minimumConduitDiameter("embedded", 6, 3)).toBe(25);
  });

  it("tubos en superficie (tabla 2)", () => {
    expect(minimumConduitDiameter("surface", 2.5, 5)).toBe(20);
    expect(minimumConduitDiameter("surface", 16, 3)).toBe(32);
  });

  it("fuera de tabla no se inventa un diámetro", () => {
    expect(minimumConduitDiameter("embedded", 2.5, 6)).toBeNull();
    expect(minimumConduitDiameter("embedded", 3, 3)).toBeNull();
    expect(minimumConduitDiameter("embedded", 2.5, 0)).toBeNull();
  });

  it("el diámetro nunca baja al subir la sección o el número de conductores", () => {
    for (const table of Object.values(CONDUIT_TABLES)) {
      for (let index = 1; index < table.rows.length; index++) {
        table.rows[index].diametersMm.forEach((value, column) => {
          const previous = table.rows[index - 1].diametersMm[column];
          if (value !== null && previous !== null) expect(value).toBeGreaterThanOrEqual(previous);
        });
      }
      for (const row of table.rows) {
        const values = row.diametersMm.filter((value): value is number => value !== null);
        for (let index = 1; index < values.length; index++) expect(values[index]).toBeGreaterThanOrEqual(values[index - 1]);
      }
    }
  });
});

describe("ITC-BT-04 y ITC-BT-05 (proyecto e inspección inicial)", () => {
  it("están todos los grupos de la tabla del apdo. 3.1", () => {
    expect(PROJECT_GROUPS.map((rule) => rule.group)).toEqual(["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n", "o"]);
  });

  it("límites que se usan en las pruebas de requisitos", () => {
    expect(EV_PROJECT_LIMITS).toMatchObject({ generalAboveKw: 50, outdoorAboveKw: 10 });
    expect(INITIAL_INSPECTION).toMatchObject({ industrialWithProjectAboveKw: 100, fireRiskParkingFromSpaces: 25, wetAboveKw: 25, poolAboveKw: 10, outdoorLightingAboveKw: 5 });
  });
});
