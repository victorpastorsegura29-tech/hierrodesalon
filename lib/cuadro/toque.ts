// En el móvil las bornas están más juntas (20 px en la barra de tierra) que la
// yema de un dedo: aquí se decide cuándo un toque no deja claro cuál se quería.

export interface TerminalPoint {
  id: string;
  /** Posición en la pantalla, en píxeles. */
  x: number;
  y: number;
}

/** Más lejos que esto de la segunda borna, el toque no iba a por ella. */
const REACH_PX = 22;
/** Si las dos quedan casi a la misma distancia del dedo, hay duda. */
const MARGIN_PX = 10;
/** Un toque en pleno centro no es dudoso, por juntas que estén. */
const DEAD_ON_PX = 3;

/**
 * Las bornas entre las que hay que preguntar, de izquierda a derecha y de
 * arriba abajo, o `null` si el toque deja claro cuál es.
 */
export function doubtfulTerminals(tap: { x: number; y: number }, terminals: readonly TerminalPoint[], scale = 1): [string, string] | null {
  const near = terminals
    .map((terminal) => ({ ...terminal, distance: Math.hypot(terminal.x - tap.x, terminal.y - tap.y) * scale }))
    .sort((a, b) => a.distance - b.distance);
  const [first, second] = near;
  if (!first || !second) return null;
  if (first.distance <= DEAD_ON_PX || second.distance > REACH_PX || second.distance - first.distance >= MARGIN_PX) return null;
  const [left, right] = [first, second].sort((a, b) => a.x - b.x || a.y - b.y);
  return [left!.id, right!.id];
}
