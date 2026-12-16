// Tests de los tipos de carga (cos φ orientativo) y de las reglas de la norma
// que van con ellos: el 1,8 de la ITC-BT-44 y el 125 % de la ITC-BT-47.
// Las cuentas están hechas a mano en cada comentario.

import { describe, expect, it } from "vitest";
import {
  LOAD_TYPE_ORDER,
  LOAD_TYPES,
  dischargeMaxLampPower,
  dischargeMinimumCurrent,
  dischargeMinimumVA,
  ledMinimumDisplacementFactor,
  loadTypeHint,
  motorCableCurrent,
} from "@/lib/cargas/tipos-de-carga";
import {
  DISCHARGE_LAMP_MIN_POWER_FACTOR,
  DISCHARGE_LAMP_VA_PER_W,
  MOTOR_CABLE_CURRENT_FACTOR,
} from "@/lib/normativa/receptores";

describe("valores leídos en el BOE el 16/12/2026", () => {
  it("ITC-BT-44: 1,8 VA por vatio de lámpara de descarga y compensación hasta 0,9", () => {
    expect(DISCHARGE_LAMP_VA_PER_W).toBe(1.8);
    expect(DISCHARGE_LAMP_MIN_POWER_FACTOR).toBe(0.9);
  });

  it("ITC-BT-47: 125 % de la intensidad a plena carga del motor", () => {
    expect(MOTOR_CABLE_CURRENT_FACTOR).toBe(1.25);
  });

  it("Reglamento (UE) 2019/2020: factor de desplazamiento mínimo de los LED de red por tramos", () => {
    expect(ledMinimumDisplacementFactor(4)).toBeNull();
    expect(ledMinimumDisplacementFactor(5)).toBeNull(); // hasta 5 W incluido, sin límite
    expect(ledMinimumDisplacementFactor(5.5)).toBe(0.5);
    expect(ledMinimumDisplacementFactor(10)).toBe(0.5);
    expect(ledMinimumDisplacementFactor(12)).toBe(0.7);
    expect(ledMinimumDisplacementFactor(25)).toBe(0.7); // 25 W justos aún es el tramo de 0,7
    expect(ledMinimumDisplacementFactor(26)).toBe(0.9);
    expect(ledMinimumDisplacementFactor(200)).toBe(0.9);
  });
});

describe("tipos de carga", () => {
  it("el desplegable tiene todos los tipos, sin repetir, con un cos φ entre 0 y 1", () => {
    expect(new Set(LOAD_TYPE_ORDER).size).toBe(LOAD_TYPE_ORDER.length);
    expect([...LOAD_TYPE_ORDER].sort()).toEqual(Object.keys(LOAD_TYPES).sort());
    for (const id of LOAD_TYPE_ORDER) {
      const type = LOAD_TYPES[id];
      expect(type.id).toBe(id);
      expect(type.powerFactor).toBeGreaterThan(0);
      expect(type.powerFactor).toBeLessThanOrEqual(1);
      // Que quepa en el desplegable de un móvil estrecho sin cortarse
      expect(type.label.length).toBeLessThanOrEqual(30);
      expect(type.note.length).toBeGreaterThan(0);
    }
  });

  it("los valores que coinciden con un mínimo legal siguen coincidiendo", () => {
    // Fluorescentes y descarga: la ITC-BT-44 obliga a compensar hasta 0,9
    expect(LOAD_TYPES.discharge.powerFactor).toBe(DISCHARGE_LAMP_MIN_POWER_FACTOR);
    // LED de más de 25 W: mínimo legal de ese tramo
    expect(LOAD_TYPES.ledLarge.powerFactor).toBe(ledMinimumDisplacementFactor(26));
    // Bombillas LED pequeñas: el mínimo legal más bajo que existe (de 5 a 10 W)
    expect(LOAD_TYPES.ledSmall.powerFactor).toBe(ledMinimumDisplacementFactor(10));
  });

  it("resistencias y halógenas a 1; solo descarga y motores llevan regla", () => {
    expect(LOAD_TYPES.resistive.powerFactor).toBe(1);
    expect(LOAD_TYPES.incandescent.powerFactor).toBe(1);
    const withRule = LOAD_TYPE_ORDER.filter((id) => LOAD_TYPES[id].rule !== undefined);
    expect(withRule).toEqual(["discharge", "motorSinglePhase", "motorThreePhase"]);
    expect(LOAD_TYPES.discharge.rule).toBe("discharge");
    expect(LOAD_TYPES.motorThreePhase.rule).toBe("motor");
  });
});

describe("texto bajo el desplegable", () => {
  it("sin tipo elegido, explica cómo usarlo", () => {
    expect(loadTypeHint(null, 0.9)).toBe("Si no sabes el cos φ, elige qué aparato es y se rellena solo.");
  });

  it("con el valor típico, dice de dónde sale y que es orientativo", () => {
    const hint = loadTypeHint("motorThreePhase", 0.85);
    expect(hint).toContain(LOAD_TYPES.motorThreePhase.note);
    expect(hint).toContain("Valor orientativo");
    expect(hint).toContain("placa");
  });

  it("si se cambia el número a mano, lo dice y recuerda el típico", () => {
    expect(loadTypeHint("motorThreePhase", 0.82)).toBe(
      "Usas tu propio cos φ; el típico de este tipo es 0,85. Si sale de la placa del aparato, mejor.",
    );
  });

  it("con el campo vacío no dice que haya un valor propio", () => {
    expect(loadTypeHint("ledSmall", null)).toContain("Valor orientativo");
  });
});

describe("reglas de la norma según el tipo de carga", () => {
  it("ITC-BT-44: 1.000 W de lámparas de descarga son 1.800 VA", () => {
    expect(dischargeMinimumVA(1000)).toBeCloseTo(1800, 9);
  });

  it("ITC-BT-44 en monofásica: I = 1,8 · P / U", () => {
    // 1,8 · 3.000 / 230 = 5.400 / 230 = 23,478 A
    expect(dischargeMinimumCurrent(3000, "singlePhase", 230)).toBeCloseTo(23.478, 3);
  });

  it("ITC-BT-44 en trifásica: I = 1,8 · P / (√3 · U)", () => {
    // 1,8 · 1.000 / (1,7320508 · 400) = 1.800 / 692,82 = 2,598 A
    expect(dischargeMinimumCurrent(1000, "threePhase", 400)).toBeCloseTo(2.598, 3);
  });

  it("ITC-BT-44 al revés: una línea de 5.000 W da para 2.777,8 W de lámparas", () => {
    // 5.000 / 1,8 = 2.777,78 W
    expect(dischargeMaxLampPower(5000)).toBeCloseTo(2777.78, 2);
  });

  it("ITC-BT-47: un motor de 10 A a plena carga pide cable para 12,5 A", () => {
    expect(motorCableCurrent(10)).toBeCloseTo(12.5, 9);
  });
});
