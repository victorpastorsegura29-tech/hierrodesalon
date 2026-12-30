// Tests de T1 · Niveles de señal en tomas de la red de RTV.
// Cada ejemplo está resuelto a mano en el comentario.
//
// Rango admisible en toma (pendiente de VERIFICAR en lib/normativa/ict.ts): 47 a 70 dBµV.
//
// Red de los ejemplos (los datos de cable y de derivadores son de ejemplo, no de norma):
//   Cabecera: 100 dBµV · cable: 12 dB/100 m a 470 MHz y 15 dB/100 m a 694 MHz
//   Planta A: 10 m de red de distribución · derivador 20 dB (paso 2 dB)
//   Planta B:  3 m · derivador 16 dB (paso 1,5 dB)
//   Planta C:  3 m · derivador 12 dB (último)
//   En todas: 5 m del derivador al PAU · PAU 6 dB · tomas a 5 m y a 15 m del PAU · toma 1 dB

import { describe, expect, it } from "vitest";
import {
  calculateSignalLevels,
  pathLoss,
  signalLevelsInputSchema,
  type FloorInput,
  type SignalLevelsInput,
} from "@/lib/calc/niveles-senal";

const floor = (name: string, trunkLengthM: number, tapLossDb: number, throughLossDb: number): FloorInput => ({
  name,
  trunkLengthM,
  tapLossDb,
  throughLossDb,
  dropLengthM: 5,
  pauLossDb: 6,
  nearestOutletM: 5,
  farthestOutletM: 15,
  outletLossDb: 1,
});

const base: SignalLevelsInput = {
  headLevelLowDbuv: 100,
  headLevelHighDbuv: 100,
  lowFrequencyMhz: 470,
  highFrequencyMhz: 694,
  cableLossLowDbPer100m: 12,
  cableLossHighDbPer100m: 15,
  extraLossDb: 0,
  floors: [floor("Planta A", 10, 20, 2), floor("Planta B", 3, 16, 1.5), floor("Planta C", 3, 12, 0)],
};

describe("calculateSignalLevels · ejemplos resueltos a mano", () => {
  it("Ejemplo 1 · camino hasta una toma: planta B, toma más lejana, frecuencia alta", () => {
    // Cable: 10 + 3 (red de distribución) + 5 (al PAU) + 15 (a la toma) = 33 m  →  33 · 15 / 100 = 4,95 dB
    // Paso del derivador de la planta A: 2 dB · Derivación de B: 16 dB · PAU: 6 dB · Toma: 1 dB
    // Total = 4,95 + 2 + 16 + 6 + 1 = 29,95 dB  →  Nivel = 100 − 29,95 = 70,05 dBµV
    const loss = pathLoss(base, 1, "farthest", "high");
    expect(loss.cableLengthM).toBe(33);
    expect(loss.cableLossDb).toBeCloseTo(4.95, 9);
    expect(loss.throughLossDb).toBe(2);
    expect(loss.totalDb).toBeCloseTo(29.95, 9);
    const result = calculateSignalLevels(base);
    expect(result.outlets[3]).toMatchObject({ floorName: "Planta B", position: "farthest" });
    expect(result.outlets[3].highDbuv).toBeCloseTo(70.05, 9);
  });

  it("Ejemplo 2 · tabla completa de niveles", () => {
    // Planta A, cercana:  20 m → 2,40 / 3,00 dB de cable · + 27 dB  →  70,60 / 70,00 dBµV
    // Planta A, lejana:   30 m → 3,60 / 4,50 dB · + 27              →  69,40 / 68,50
    // Planta B, cercana:  23 m → 2,76 / 3,45 dB · + 2 + 23          →  72,24 / 71,55
    // Planta B, lejana:   33 m → 3,96 / 4,95 dB · + 2 + 23          →  71,04 / 70,05
    // Planta C, cercana:  26 m → 3,12 / 3,90 dB · + 3,5 + 19        →  74,38 / 73,60
    // Planta C, lejana:   36 m → 4,32 / 5,40 dB · + 3,5 + 19        →  73,18 / 72,10
    const result = calculateSignalLevels(base);
    const table = result.outlets.map((outlet) => [Number(outlet.lowDbuv.toFixed(2)), Number(outlet.highDbuv.toFixed(2))]);
    expect(table).toEqual([
      [70.6, 70.0],
      [69.4, 68.5],
      [72.24, 71.55],
      [71.04, 70.05],
      [74.38, 73.6],
      [73.18, 72.1],
    ]);
  });

  it("Ejemplo 3 · toma más favorable, más desfavorable y propuesta de ajuste", () => {
    // Más desfavorable: planta A, toma lejana, frecuencia alta → 68,50 dBµV
    // Más favorable:    planta C, toma cercana, frecuencia baja → 74,38 dBµV (> 70: NO CUMPLE)
    // Diferencia = 74,38 − 68,50 = 5,88 dB (cabe en la ventana de 70 − 47 = 23 dB: se arregla con la cabecera)
    // Ajuste admisible: de 47 − 68,50 = −21,5 dB a 70 − 74,38 = −4,38 dB
    // Centrado: (−21,5 − 4,38) / 2 = −12,94  →  redondeado a 0,5 dB: −13 dB
    const result = calculateSignalLevels(base);
    expect(result.worst).toMatchObject({ floorName: "Planta A", position: "farthest", band: "high" });
    expect(result.worst.levelDbuv).toBeCloseTo(68.5, 9);
    expect(result.best).toMatchObject({ floorName: "Planta C", position: "nearest", band: "low" });
    expect(result.best.levelDbuv).toBeCloseTo(74.38, 9);
    expect(result.spreadDb).toBeCloseTo(5.88, 9);
    expect(result.value).toBeCloseTo(68.5, 9);
    expect(result.status).toBe("no-cumple");
    expect(result.range).toEqual({ min: 47, max: 70 });
    expect(result.adjustment.kind).toBe("shift");
    if (result.adjustment.kind === "shift") {
      expect(result.adjustment.minShiftDb).toBeCloseTo(-21.5, 9);
      expect(result.adjustment.maxShiftDb).toBeCloseTo(-4.38, 9);
      expect(result.adjustment.suggestedShiftDb).toBe(-13);
    }
    // Planta A, toma lejana: 69,40 y 68,50 están dentro, pero la toma cercana (70,60) se pasa
    expect(result.outlets.map((outlet) => outlet.status)).toEqual([
      "no-cumple", "limite", "no-cumple", "no-cumple", "no-cumple", "no-cumple",
    ]);
  });

  it("Ejemplo 4 · con el ajuste propuesto (cabecera a 87 dBµV) cumple con margen", () => {
    // Todos los niveles bajan 13 dB: de 55,50 a 61,38 dBµV
    // Margen hasta el mínimo: 55,50 − 47 = 8,50 dB · hasta el máximo: 70 − 61,38 = 8,62 dB
    const result = calculateSignalLevels({ ...base, headLevelLowDbuv: 87, headLevelHighDbuv: 87 });
    expect(result.worst.levelDbuv).toBeCloseTo(55.5, 9);
    expect(result.best.levelDbuv).toBeCloseTo(61.38, 9);
    expect(result.status).toBe("cumple");
    expect(result.adjustment.kind).toBe("none");
    if (result.adjustment.kind === "none") {
      expect(result.adjustment.marginToMinDb).toBeCloseTo(8.5, 9);
      expect(result.adjustment.marginToMaxDb).toBeCloseTo(8.62, 9);
    }
    expect(result.outlets.every((outlet) => outlet.status === "cumple")).toBe(true);
    expect(result.warnings).toEqual([]);
  });

  it("Ejemplo 5 · red descompensada: no se arregla con la cabecera, hay que cambiar derivadores", () => {
    // Planta A con derivador de 30 dB y planta C con derivador de 4 dB:
    //   Peor:  planta A, lejana, alta   = 100 − (4,50 + 30 + 6 + 1) = 58,50 dBµV
    //   Mejor: planta C, cercana, baja  = 100 − (3,12 + 3,5 + 4 + 6 + 1) = 82,38 dBµV
    //   Diferencia = 23,88 dB > 23 dB  →  sobran 0,88 dB
    const result = calculateSignalLevels({
      ...base,
      floors: [floor("Planta A", 10, 30, 2), floor("Planta B", 3, 16, 1.5), floor("Planta C", 3, 4, 0)],
    });
    expect(result.worst.levelDbuv).toBeCloseTo(58.5, 9);
    expect(result.best.levelDbuv).toBeCloseTo(82.38, 9);
    expect(result.spreadDb).toBeCloseTo(23.88, 9);
    expect(result.adjustment.kind).toBe("rebalance");
    if (result.adjustment.kind === "rebalance") expect(result.adjustment.excessDb).toBeCloseTo(0.88, 9);
  });

  it("Ejemplo 6 · niveles de cabecera distintos por frecuencia y pérdidas a la salida", () => {
    // Una sola planta, cabecera 90 dBµV (baja) y 93 dBµV (alta), 4 dB de distribuidor a la salida:
    //   Cercana: baja = 90 − (4 + 2,40 + 20 + 6 + 1) = 56,60 · alta = 93 − (4 + 3,00 + 27) = 59,00
    //   Lejana:  baja = 90 − (4 + 3,60 + 27) = 55,40 · alta = 93 − (4 + 4,50 + 27) = 57,50
    const result = calculateSignalLevels({
      ...base,
      headLevelLowDbuv: 90,
      headLevelHighDbuv: 93,
      extraLossDb: 4,
      floors: [floor("Planta única", 10, 20, 0)],
    });
    expect(result.outlets).toHaveLength(2);
    expect(result.outlets[0].lowDbuv).toBeCloseTo(56.6, 9);
    expect(result.outlets[0].highDbuv).toBeCloseTo(59, 9);
    expect(result.outlets[1].lowDbuv).toBeCloseTo(55.4, 9);
    expect(result.outlets[1].highDbuv).toBeCloseTo(57.5, 9);
    expect(result.worst).toMatchObject({ position: "farthest", band: "low" });
    expect(result.best).toMatchObject({ position: "nearest", band: "high" });
    expect(result.status).toBe("cumple");
  });
});

describe("calculateSignalLevels · casos límite y avisos", () => {
  it("justo en el mínimo cumple, pero se marca al límite; una décima por debajo no cumple", () => {
    // Una planta sin cable ni pérdidas salvo la derivación: nivel = cabecera − 20
    const single = (headLevel: number): SignalLevelsInput => ({
      ...base,
      headLevelLowDbuv: headLevel,
      headLevelHighDbuv: headLevel,
      floors: [{ ...floor("Única", 0, 20, 0), dropLengthM: 0, pauLossDb: 0, nearestOutletM: 0, farthestOutletM: 0, outletLossDb: 0 }],
    });
    expect(calculateSignalLevels(single(67)).value).toBeCloseTo(47, 9);
    expect(calculateSignalLevels(single(67)).status).toBe("limite");
    expect(calculateSignalLevels(single(66.9)).status).toBe("no-cumple");
    expect(calculateSignalLevels(single(90)).status).toBe("limite"); // 70 dBµV justos
    expect(calculateSignalLevels(single(90.1)).status).toBe("no-cumple");
    expect(calculateSignalLevels(single(80)).status).toBe("cumple");
    // Nivel bajo: se propone subir la cabecera. 60 − 20 = 40 dBµV → entre +7 y +30 dB, centrado +18,5 dB
    const low = calculateSignalLevels(single(60));
    expect(low.adjustment).toMatchObject({ kind: "shift", suggestedShiftDb: 18.5 });
  });

  it("la cabecera no puede pasar de 113 dBµV en digital ni de 110 en satélite (Anexo I, apdo. 4.3)", () => {
    const codes = (input: SignalLevelsInput) => calculateSignalLevels(input).warnings.map((warning) => warning.code);
    expect(codes({ ...base, headLevelLowDbuv: 113, headLevelHighDbuv: 113 })).toEqual([]);
    expect(codes({ ...base, headLevelLowDbuv: 113, headLevelHighDbuv: 114 })).toEqual(["head-level-above-max"]);
    const satellite = { ...base, lowFrequencyMhz: 950, highFrequencyMhz: 2150 };
    expect(codes({ ...satellite, headLevelLowDbuv: 110, headLevelHighDbuv: 110 })).toEqual([]);
    expect(codes({ ...satellite, headLevelLowDbuv: 111, headLevelHighDbuv: 111 })).toEqual(["head-level-above-max"]);
  });

  it("el ajuste que propone tampoco hace pasar la cabecera de su máximo", () => {
    const single: SignalLevelsInput = { ...base, floors: [{ ...floor("Única", 0, 20, 0), dropLengthM: 0, pauLossDb: 0, nearestOutletM: 0, farthestOutletM: 0, outletLossDb: 0 }] };
    // Cabecera a 100 y toma a 35: haría falta de +12 a +35 dB , pero solo quedan 13 dB hasta 113: centrado entre +12 y +13
    const near = calculateSignalLevels({ ...single, extraLossDb: 45 });
    expect(near.worst.levelDbuv).toBeCloseTo(35, 9);
    expect(near.adjustment).toMatchObject({ kind: "shift", minShiftDb: 12, maxShiftDb: 13, suggestedShiftDb: 12.5 });
    // Con 3 dB más de pérdidas harían falta 115 dBµV
    const over = calculateSignalLevels({ ...single, extraLossDb: 48 });
    expect(over.adjustment).toEqual({ kind: "headMax", excessDb: 2 });
  });

  it("avisa de datos poco habituales sin bloquear", () => {
    const codes = (input: SignalLevelsInput) => calculateSignalLevels(input).warnings.map((warning) => warning.code);
    expect(codes({ ...base, headLevelLowDbuv: 40, headLevelHighDbuv: 40 })).toEqual(["head-level-unusual"]);
    expect(codes({ ...base, cableLossLowDbPer100m: 20, cableLossHighDbPer100m: 15 })).toEqual(["cable-loss-inverted"]);
    expect(codes({ ...base, floors: [floor("A", 10, 20, 0), floor("B", 3, 16, 0)] })).toEqual(["through-loss-zero"]);
  });

  it("la validación rechaza redes vacías, pérdidas negativas y tomas mal ordenadas", () => {
    expect(signalLevelsInputSchema.safeParse(base).success).toBe(true);
    expect(signalLevelsInputSchema.safeParse({ ...base, floors: [] }).success).toBe(false);
    expect(signalLevelsInputSchema.safeParse({ ...base, cableLossLowDbPer100m: -1 }).success).toBe(false);
    expect(signalLevelsInputSchema.safeParse({ ...base, highFrequencyMhz: 400 }).success).toBe(false);
    expect(signalLevelsInputSchema.safeParse({ ...base, floors: [{ ...base.floors[0], tapLossDb: -3 }] }).success).toBe(false);
    expect(
      signalLevelsInputSchema.safeParse({ ...base, floors: [{ ...base.floors[0], nearestOutletM: 20, farthestOutletM: 5 }] }).success,
    ).toBe(false);
    expect(signalLevelsInputSchema.safeParse({ ...base, floors: [{ ...base.floors[0], name: "" }] }).success).toBe(false);
  });
});
