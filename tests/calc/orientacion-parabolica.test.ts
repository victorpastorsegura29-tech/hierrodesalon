// Tests de T6 · Orientación de antena parabólica.
//
// Además de casos fáciles de comprobar de cabeza, cada resultado se contrasta
// con un cálculo independiente en 3D: se ponen el lugar y el satélite como
// vectores, se mira la recta que los une en los ejes locales (este, norte,
// arriba) y se proyectan la vertical del lugar y el eje de la Tierra para
// sacar el giro de la polarización. Si las fórmulas de la calculadora
// estuvieran mal, las dos maneras no coincidirían.

import { describe, expect, it } from "vitest";
import {
  calculateDishPointing,
  compassPoint,
  EARTH_RADIUS_KM,
  GEO_RADIUS_KM,
  normalizeDegrees180,
  parseCoordinatePair,
  SATELLITES,
} from "@/lib/calc/orientacion-parabolica";

type Vec = [number, number, number];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scale = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (a: Vec) => Math.sqrt(dot(a, a));
const RAD = Math.PI / 180;

/** Cálculo independiente con vectores (Tierra esférica, como la calculadora). */
function vectorReference(lat: number, lon: number, satLon: number) {
  const p = lat * RAD;
  const l = lon * RAD;
  const s = satLon * RAD;
  const site: Vec = scale([Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)], EARTH_RADIUS_KM);
  const sat: Vec = [GEO_RADIUS_KM * Math.cos(s), GEO_RADIUS_KM * Math.sin(s), 0];
  const d = sub(sat, site);
  const dUnit = scale(d, 1 / norm(d));
  const east: Vec = [-Math.sin(l), Math.cos(l), 0];
  const north: Vec = [-Math.sin(p) * Math.cos(l), -Math.sin(p) * Math.sin(l), Math.cos(p)];
  const up: Vec = [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)];
  let azimuth = Math.atan2(dot(dUnit, east), dot(dUnit, north)) / RAD;
  if (azimuth < 0) azimuth += 360;
  const elevation = Math.asin(dot(dUnit, up)) / RAD;
  // Vertical del lugar y eje de la Tierra (la polarización "vertical" del satélite),
  // proyectados sobre el plano perpendicular a la visual
  const a = sub(up, scale(dUnit, dot(up, dUnit)));
  const axis: Vec = [0, 0, 1];
  const b = sub(axis, scale(dUnit, dot(axis, dUnit)));
  // Mirando a lo largo de la visual (por detrás de la antena), el giro de a hacia b
  // es horario si (a × b) · d > 0
  let skew = Math.atan2(dot(cross(a, b), dUnit), dot(a, b)) / RAD;
  if (skew > 90) skew -= 180;
  if (skew <= -90) skew += 180;
  return { azimuth, elevation, skew, distance: norm(d) };
}

describe("calculateDishPointing · casos que se comprueban de cabeza", () => {
  it("satélite en el mismo meridiano: mira al sur, sin girar el LNB", () => {
    const result = calculateDishPointing({ latitude: 40, longitude: 10, satelliteLongitude: 10 });
    expect(result.azimuth).toBeCloseTo(180, 9);
    expect(result.skew).toBe(0);
    expect(result.lnbRotation).toBe("ninguno");
    // El = atan((cos 40° − 0,15127) / sen 40°) = atan(0,61477 / 0,64279) = 43,72°
    expect(result.elevation).toBeCloseTo(43.72, 2);
    expect(result.status).toBe("informativo");
  });

  it("en el ecuador, bajo el satélite: en la vertical y a 35.786 km", () => {
    const result = calculateDishPointing({ latitude: 0, longitude: 19.2, satelliteLongitude: 19.2 });
    expect(result.elevation).toBe(90);
    expect(result.distanceKm).toBeCloseTo(GEO_RADIUS_KM - EARTH_RADIUS_KM, 6);
    // 35.786 km a la velocidad de la luz: 119,4 ms
    expect(result.delayMs).toBeCloseTo(119.37, 1);
  });

  it("satélite al otro lado de la Tierra: no visible y en rojo", () => {
    const result = calculateDishPointing({ latitude: 40, longitude: -3.7, satelliteLongitude: 176.3 });
    expect(result.visible).toBe(false);
    expect(result.elevation).toBeLessThan(0);
    expect(result.status).toBe("no-cumple");
    expect(result.warnings.map((w) => w.code)).toContain("below-horizon");
  });

  it("satélite muy bajo (Δλ grande): ámbar y aviso de obstáculos", () => {
    // Madrid apuntando a 70° O: Δλ = 66,3°, queda a pocos grados sobre el horizonte
    const result = calculateDishPointing({ latitude: 40.4168, longitude: -3.7038, satelliteLongitude: -70 });
    expect(result.visible).toBe(true);
    expect(result.elevation).toBeLessThan(10);
    expect(result.status).toBe("limite");
    expect(result.warnings.map((w) => w.code)).toContain("low-elevation");
  });

  it("la declinación magnética este se resta al azimut de la brújula", () => {
    const base = calculateDishPointing({ latitude: 40, longitude: 0, satelliteLongitude: 19.2 });
    const corrected = calculateDishPointing({ latitude: 40, longitude: 0, satelliteLongitude: 19.2, magneticDeclination: 2 });
    expect(corrected.azimuth).toBeCloseTo(base.azimuth, 9);
    expect(corrected.magneticAzimuth).toBeCloseTo(base.azimuth - 2, 9);
  });

  it("satélite al este: LNB en sentido antihorario; al oeste: horario (mirando por detrás)", () => {
    const east = calculateDishPointing({ latitude: 40.4168, longitude: -3.7038, satelliteLongitude: 19.2 });
    const west = calculateDishPointing({ latitude: 40.4168, longitude: -3.7038, satelliteLongitude: -30 });
    expect(east.lnbRotation).toBe("antihorario");
    expect(east.azimuth).toBeLessThan(180);
    expect(west.lnbRotation).toBe("horario");
    expect(west.azimuth).toBeGreaterThan(180);
  });
});

describe("calculateDishPointing · contraste con el cálculo en 3D", () => {
  const sites = [
    { name: "Madrid", lat: 40.4168, lon: -3.7038 },
    { name: "Valencia", lat: 39.4699, lon: -0.3763 },
    { name: "A Coruña", lat: 43.3623, lon: -8.4115 },
    { name: "Las Palmas", lat: 28.1235, lon: -15.4363 },
    { name: "Hemisferio sur", lat: -33.9, lon: 18.4 },
  ];
  for (const site of sites) {
    for (const satellite of SATELLITES) {
      it(`${site.name} → ${satellite.name}`, () => {
        const result = calculateDishPointing({ latitude: site.lat, longitude: site.lon, satelliteLongitude: satellite.longitude });
        const reference = vectorReference(site.lat, site.lon, satellite.longitude);
        expect(result.azimuth).toBeCloseTo(reference.azimuth, 6);
        expect(result.elevation).toBeCloseTo(reference.elevation, 6);
        expect(result.skew).toBeCloseTo(reference.skew, 6);
        expect(result.distanceKm).toBeCloseTo(reference.distance, 3);
      });
    }
  }
});

describe("piezas auxiliares", () => {
  it("normaliza diferencias de longitud a ±180°", () => {
    expect(normalizeDegrees180(190)).toBeCloseTo(-170, 9);
    expect(normalizeDegrees180(-200)).toBeCloseTo(160, 9);
    expect(normalizeDegrees180(180)).toBe(180);
  });

  it("da el rumbo en 16 puntos", () => {
    expect(compassPoint(0)).toBe("N");
    expect(compassPoint(148)).toBe("SSE");
    expect(compassPoint(225)).toBe("SO");
    expect(compassPoint(359)).toBe("N");
  });

  it("lee las coordenadas copiadas de Google Maps", () => {
    expect(parseCoordinatePair("40.41680, -3.70379")).toEqual({ latitude: 40.4168, longitude: -3.70379 });
    expect(parseCoordinatePair("28.1235 -15.4363")).toEqual({ latitude: 28.1235, longitude: -15.4363 });
    expect(parseCoordinatePair("40,4")).toBeNull();
    expect(parseCoordinatePair("95.0, 3.0")).toBeNull();
  });

  it("rechaza datos fuera de rango", () => {
    expect(() => calculateDishPointing({ latitude: 91, longitude: 0, satelliteLongitude: 0 })).toThrow();
  });
});
