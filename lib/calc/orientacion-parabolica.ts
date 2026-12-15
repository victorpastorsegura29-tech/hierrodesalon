// T6 · Orientación de antena parabólica (fórmulas generales de geometría).
//
// Calcula hacia dónde hay que apuntar una parabólica para recibir un satélite
// geoestacionario: azimut (rumbo), elevación (inclinación sobre el horizonte) y
// giro del LNB (polarización). No hay ningún valor normativo: solo geometría.
//
// Convenio de signos: latitud positiva al norte y longitud positiva al este
// (al oeste de Greenwich la longitud es negativa).
//
// Fórmulas (Tierra esférica, que es lo que usan los manuales de instalador;
// la diferencia con el elipsoide es de décimas de grado, menos que el haz de
// cualquier antena doméstica):
//
//   Δλ = λsat − λ                                  (diferencia de longitud)
//   cos γ = cos φ · cos Δλ                          (ángulo central entre el lugar y el punto bajo el satélite)
//   El = atan( (cos γ − k) / sen γ )                con k = R / Rgeo
//   Az = atan2( sen Δλ , −sen φ · cos Δλ )          (desde el norte geográfico, en el sentido de las agujas del reloj)
//   d  = √( R² + Rgeo² − 2 · R · Rgeo · cos γ )     (distancia al satélite)
//   ψ  = atan( sen Δλ · cos φ · d / ( sen φ · (Rgeo − R · cos γ) ) )   (giro del LNB)
//
// El giro del LNB es el ángulo entre la vertical del lugar y el eje de la
// Tierra (que marca la polarización "vertical" del satélite), vistos los dos
// desde la antena. La fórmula corta de muchos manuales, atan( sen Δλ / tan φ ),
// es la misma con el satélite infinitamente lejos y se queda corta en unas
// décimas de grado; aquí se usa la completa.

import { z } from "zod";
import { formatNumber } from "@/lib/formato";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import type { CalcResult, CalcStep, CalcWarning } from "./tipos";

// ---------------------------------------------------------------------------
// Constantes físicas (no son valores normativos)
// ---------------------------------------------------------------------------

/** Radio ecuatorial de la Tierra, en km (elipsoide WGS84). */
export const EARTH_RADIUS_KM = 6378.137;

/**
 * Radio de la órbita geoestacionaria medido desde el centro de la Tierra, en km.
 * Sale de igualar la gravedad con la fuerza centrífuga para un día sidéreo:
 * Rgeo = ∛(GM · T² / 4π²) con GM = 398.600,4418 km³/s² y T = 86.164,1 s.
 */
export const GEO_RADIUS_KM = 42164.17;

/** Cociente R / Rgeo que aparece en la fórmula de la elevación (≈ 0,1513). */
export const RADIUS_RATIO = EARTH_RADIUS_KM / GEO_RADIUS_KM;

/** Velocidad de la luz en el vacío, km/s (definición del SI). */
const LIGHT_SPEED_KM_S = 299792.458;

// ---------------------------------------------------------------------------
// Criterios de la herramienta (no son valores normativos)
// ---------------------------------------------------------------------------

/**
 * Por debajo de esta elevación el satélite queda muy bajo: edificios, árboles
 * y montes lo tapan con facilidad y la señal atraviesa más atmósfera.
 */
export const LOW_ELEVATION_DEG = 10;

// ---------------------------------------------------------------------------
// Satélites habituales en España (posición orbital nominal, grados este)
// ---------------------------------------------------------------------------

export interface SatellitePosition {
  id: string;
  /** Nombre con el que lo conoce el instalador. */
  name: string;
  /** Longitud de la posición orbital: positiva al este, negativa al oeste. */
  longitude: number;
  /** Para qué se suele usar en España. */
  note: string;
}

export const SATELLITES: ReadonlyArray<SatellitePosition> = [
  { id: "astra-19-2e", name: "Astra 19,2° E", longitude: 19.2, note: "Movistar Plus+ y canales europeos" },
  { id: "hispasat-30w", name: "Hispasat 30° O", longitude: -30, note: "Canales españoles y de Latinoamérica" },
  { id: "hotbird-13e", name: "Hot Bird 13° E", longitude: 13, note: "Canales internacionales" },
  { id: "astra-28-2e", name: "Astra 28,2° E", longitude: 28.2, note: "Canales británicos" },
  { id: "astra-23-5e", name: "Astra 23,5° E", longitude: 23.5, note: "Centroeuropa" },
  { id: "eutelsat-7e", name: "Eutelsat 7° E", longitude: 7, note: "Turquía y Oriente Medio" },
  { id: "eutelsat-5w", name: "Eutelsat 5° O", longitude: -5, note: "Francia y Magreb" },
  { id: "thor-0-8w", name: "Thor / Intelsat 0,8° O", longitude: -0.8, note: "Países nórdicos y Europa del Este" },
];

// ---------------------------------------------------------------------------
// Datos de entrada
// ---------------------------------------------------------------------------

export const dishPointingInputSchema = z.object({
  /** Latitud del lugar en grados: positiva al norte. */
  latitude: z.number().gte(-90).lte(90),
  /** Longitud del lugar en grados: positiva al este, negativa al oeste. */
  longitude: z.number().gte(-180).lte(180),
  /** Posición orbital del satélite en grados: positiva al este, negativa al oeste. */
  satelliteLongitude: z.number().gte(-180).lte(180),
  /**
   * Declinación magnética del lugar en grados: positiva si el norte de la
   * brújula queda al este del norte geográfico. 0 si no se conoce.
   */
  magneticDeclination: z.number().gte(-30).lte(30).default(0),
});

export type DishPointingInput = z.input<typeof dishPointingInputSchema>;

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

/** Hacia dónde se gira el LNB, mirando la antena por detrás (hacia el satélite). */
export type LnbRotation = "horario" | "antihorario" | "ninguno";

export interface DishPointingResult extends CalcResult {
  /** Azimut desde el norte geográfico, 0-360°. */
  azimuth: number;
  /** Azimut que hay que leer en la brújula (corregido con la declinación), 0-360°. */
  magneticAzimuth: number;
  /** Elevación sobre el horizonte, en grados (negativa si el satélite no se ve). */
  elevation: number;
  /** Giro del LNB en grados, con signo: positivo = sentido horario mirando por detrás. */
  skew: number;
  lnbRotation: LnbRotation;
  /** Distancia al satélite, km. */
  distanceKm: number;
  /** Retardo de ida de la señal, ms. */
  delayMs: number;
  /** Diferencia de longitud satélite − lugar, en grados (−180 a 180). */
  deltaLongitude: number;
  /** `true` si el satélite queda por encima del horizonte. */
  visible: boolean;
}

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

const RAD = Math.PI / 180;

/** Lleva un ángulo a 0-360°. */
export function normalizeDegrees360(degrees: number): number {
  const value = degrees % 360;
  return value < 0 ? value + 360 : value;
}

/** Lleva una diferencia de longitudes a −180..180°. */
export function normalizeDegrees180(degrees: number): number {
  const value = normalizeDegrees360(degrees + 180) - 180;
  return value === -180 ? 180 : value;
}

/** Punto cardinal más cercano a un azimut (16 rumbos). */
export function compassPoint(azimuth: number): string {
  const points = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"];
  return points[Math.round(normalizeDegrees360(azimuth) / 22.5) % 16];
}

/** "40,42° N", "3,70° O". */
function formatCoordinate(value: number, positive: string, negative: string): string {
  return `${formatNumber(Math.abs(value), 2)}° ${value < 0 ? negative : positive}`;
}

const deg = (value: number, decimals = 2) => `${formatNumber(value, decimals)}°`;
const signedDeg = (value: number, decimals = 2) => (value < 0 ? `(${deg(value, decimals)})` : deg(value, decimals));

/**
 * Calcula la orientación de la parabólica.
 * Los datos deben haber pasado antes por `dishPointingInputSchema`.
 */
export function calculateDishPointing(rawInput: DishPointingInput): DishPointingResult {
  const input = dishPointingInputSchema.parse(rawInput);
  const { latitude, longitude, satelliteLongitude, magneticDeclination } = input;

  const deltaLongitude = normalizeDegrees180(satelliteLongitude - longitude);
  const phi = latitude * RAD;
  const delta = deltaLongitude * RAD;

  // Ángulo central entre el lugar y el punto de la Tierra que queda bajo el satélite
  const cosGamma = Math.cos(phi) * Math.cos(delta);
  const sinGamma = Math.sqrt(Math.max(0, 1 - cosGamma * cosGamma));

  // Elevación. En el punto justo bajo el satélite (sen γ = 0) está en la vertical.
  const elevation = sinGamma < 1e-12 ? 90 : Math.atan2(cosGamma - RADIUS_RATIO, sinGamma) / RAD;

  // Azimut geográfico. En el ecuador, justo bajo el satélite, no hay rumbo: se da 180°.
  const azimuthY = Math.sin(delta);
  const azimuthX = -Math.sin(phi) * Math.cos(delta);
  const azimuth =
    Math.abs(azimuthY) < 1e-12 && Math.abs(azimuthX) < 1e-12 ? 180 : normalizeDegrees360(Math.atan2(azimuthY, azimuthX) / RAD);
  const magneticAzimuth = normalizeDegrees360(azimuth - magneticDeclination);

  const distanceKm = Math.sqrt(
    EARTH_RADIUS_KM ** 2 + GEO_RADIUS_KM ** 2 - 2 * EARTH_RADIUS_KM * GEO_RADIUS_KM * cosGamma,
  );
  const delayMs = (distanceKm / LIGHT_SPEED_KM_S) * 1000;

  // Giro del LNB. Positivo = sentido horario mirando la antena por detrás.
  // Con el satélite al este del lugar (Δλ > 0) el giro es antihorario, de ahí el signo menos.
  // Se escribe con atan2 y se dobla a ±90° para que no se rompa en el ecuador (sen φ = 0):
  // la polarización lineal es una dirección, así que 90° y −90° son lo mismo.
  const skewY = Math.sin(delta) * Math.cos(phi) * distanceKm;
  const skewX = Math.sin(phi) * (GEO_RADIUS_KM - EARTH_RADIUS_KM * cosGamma);
  let skew = -Math.atan2(skewY, skewX) / RAD;
  if (skew > 90) skew -= 180;
  if (skew <= -90) skew += 180;
  if (Math.abs(skew) < 1e-9) skew = 0;
  const lnbRotation: LnbRotation = Math.abs(skew) < 0.05 ? "ninguno" : skew > 0 ? "horario" : "antihorario";
  const visible = elevation > 0;

  // ----- Paso a paso -----
  const steps: CalcStep[] = [
    {
      title: "Diferencia de longitud entre el satélite y el lugar",
      formula: "Δλ = λsat − λ",
      substitution: `Δλ = ${signedDeg(satelliteLongitude)} − ${signedDeg(longitude)}`,
      result: `${deg(deltaLongitude)} (${deltaLongitude >= 0 ? "satélite al este" : "satélite al oeste"})`,
    },
    {
      title: "Ángulo central entre el lugar y el punto bajo el satélite",
      formula: "cos γ = cos φ · cos Δλ",
      substitution: `cos γ = cos ${signedDeg(latitude)} · cos ${signedDeg(deltaLongitude)}`,
      result: `cos γ = ${formatNumber(cosGamma, 4)}  →  γ = ${deg(Math.acos(cosGamma) / RAD)}`,
    },
    {
      title: "Elevación sobre el horizonte",
      formula: "El = atan( (cos γ − R / Rgeo) / sen γ )",
      substitution: `El = atan( (${formatNumber(cosGamma, 4)} − ${formatNumber(RADIUS_RATIO, 4)}) / ${formatNumber(sinGamma, 4)} )`,
      result: deg(elevation, 1),
    },
    {
      title: "Azimut desde el norte geográfico",
      formula: "Az = atan2( sen Δλ , −sen φ · cos Δλ )",
      substitution: `Az = atan2( ${formatNumber(azimuthY, 4)} , ${formatNumber(azimuthX, 4)} )`,
      result: `${deg(azimuth, 1)} (${compassPoint(azimuth)})`,
    },
  ];
  if (magneticDeclination !== 0) {
    steps.push({
      title: "Azimut en la brújula (corregido con la declinación magnética)",
      formula: "Az brújula = Az − D",
      substitution: `Az brújula = ${deg(azimuth, 1)} − ${signedDeg(magneticDeclination, 1)}`,
      result: deg(magneticAzimuth, 1),
    });
  }
  steps.push(
    {
      title: "Distancia al satélite",
      formula: "d = √( R² + Rgeo² − 2 · R · Rgeo · cos γ )",
      substitution: `d = √( ${formatNumber(EARTH_RADIUS_KM, 0)}² + ${formatNumber(GEO_RADIUS_KM, 0)}² − 2 · ${formatNumber(EARTH_RADIUS_KM, 0)} · ${formatNumber(GEO_RADIUS_KM, 0)} · ${formatNumber(cosGamma, 4)} )`,
      result: `${formatNumber(distanceKm, 0)} km`,
    },
    {
      title: "Giro del LNB (polarización)",
      formula: "ψ = atan( sen Δλ · cos φ · d / ( sen φ · (Rgeo − R · cos γ) ) )",
      substitution: `ψ = atan( ${formatNumber(skewY, 0)} / ${formatNumber(skewX, 0)} )`,
      result:
        lnbRotation === "ninguno"
          ? "0° (LNB recto)"
          : `${deg(Math.abs(skew), 1)} en sentido ${lnbRotation}, mirando la antena por detrás`,
    },
  );

  // ----- Avisos -----
  const warnings: CalcWarning[] = [];
  if (!visible) {
    warnings.push({
      code: "below-horizon",
      message: `Desde ${formatCoordinate(latitude, "N", "S")}, ${formatCoordinate(longitude, "E", "O")} este satélite queda por debajo del horizonte: no se puede recibir.`,
    });
  } else if (elevation < LOW_ELEVATION_DEG) {
    warnings.push({
      code: "low-elevation",
      message: `El satélite queda muy bajo (${deg(elevation, 1)}). Comprueba que no haya edificios, árboles ni montes delante en esa dirección.`,
    });
  }
  if (Math.abs(latitude) < 1) {
    warnings.push({
      code: "near-equator",
      message: "Cerca del ecuador el giro del LNB cambia mucho con pocos metros. Afínalo con el medidor de campo.",
    });
  }

  return {
    label: "Azimut (desde el norte geográfico)",
    value: azimuth,
    unit: "°",
    decimals: 1,
    status: !visible ? "no-cumple" : elevation < LOW_ELEVATION_DEG ? "limite" : "informativo",
    limit: !visible
      ? { value: 0, unit: "°", label: "Elevación mínima: sobre el horizonte", reference: "Geometría" }
      : undefined,
    steps,
    warnings,
    normativeVersion: NORMATIVE_VERSION,
    azimuth,
    magneticAzimuth,
    elevation,
    skew,
    lnbRotation,
    distanceKm,
    delayMs,
    deltaLongitude,
    visible,
  };
}

/**
 * Lee unas coordenadas pegadas tal como las copia Google Maps: "40.41680, -3.70379".
 * Los dos números tienen que llevar punto decimal: "40,4" se lee como un número con coma, no como un par.
 * Devuelve `null` si el texto no es un par de coordenadas válido.
 */
export function parseCoordinatePair(text: string): { latitude: number; longitude: number } | null {
  const match = text.trim().match(/^(-?\d{1,3}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)$/);
  if (!match) return null;
  const latitude = Number(match[1]);
  const longitude = Number(match[2]);
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}
