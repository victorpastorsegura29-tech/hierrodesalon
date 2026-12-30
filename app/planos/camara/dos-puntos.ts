// Colocar el modelo tocando dos sitios del suelo: el pie de la pared debajo del
// mecanismo de referencia y otro punto del pie de esa misma pared. Con el
// primero se sabe dónde va y con el segundo hacia dónde mira la pared, con más
// exactitud que girándolo a ojo.

export interface FloorPoint {
  x: number;
  y: number;
  z: number;
}

/** Los dos toques tienen que estar separados al menos esto: más cerca, un dedo de error lo tuerce mucho. */
export const MIN_GAP_M = 0.5;

export const gapM = (a: FloorPoint, b: FloorPoint): number => Math.hypot(b.x - a.x, b.z - a.z);

/**
 * Giro del modelo alrededor de la vertical, en radianes. Su eje X va por la
 * pared y su eje Z sale de ella hacia quien mira: de los dos sentidos posibles
 * vale el que deja a la persona delante de la pared.
 */
export function wallYaw(first: FloorPoint, second: FloorPoint, viewer: FloorPoint): number {
  const dx = second.x - first.x;
  const dz = second.z - first.z;
  // Girado `yaw`, el eje X queda en (cos, 0, −sen) y el Z en (sen, 0, cos).
  const yaw = Math.atan2(-dz, dx);
  const ahead = (viewer.x - first.x) * Math.sin(yaw) + (viewer.z - first.z) * Math.cos(yaw);
  return ahead >= 0 ? yaw : yaw > 0 ? yaw - Math.PI : yaw + Math.PI;
}
