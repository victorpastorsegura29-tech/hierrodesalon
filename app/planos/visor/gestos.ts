// Cuentas de los gestos del visor 3D que no dependen del dibujo (se prueban
// sin navegador en tests/planos/gestos.test.ts).

/**
 * Con el dedo el giro va por píxel y es más suave que con el ratón: el ancho
 * de un móvil (unos 360 px) es algo menos de media vuelta. Con la regla del
 * ratón (0,9 vueltas por alto del visor), en un visor de móvil cada
 * centímetro de dedo giraba más de 50°.
 */
export const TOUCH_ORBIT_RAD_PER_PX = 0.0085;

/** Torcer dos dedos no gira la vista hasta pasar de este ángulo (10°): al pellizcar o mover siempre se tuercen un poco. */
export const TWIST_START_RAD = (10 * Math.PI) / 180;

/** Ángulo llevado a (-π, π]: el de los dedos salta de π a -π al pasar por la horizontal. */
export function wrapAngle(angle: number): number {
  let value = angle % (Math.PI * 2);
  if (value > Math.PI) value -= Math.PI * 2;
  if (value <= -Math.PI) value += Math.PI * 2;
  return value;
}

/** Lo que llevan torcido los dedos desde que se pusieron y lo que ya ha girado la vista. */
export interface TwistState {
  twist: number;
  turned: number;
  twisting: boolean;
}

/**
 * Giro de la vista cuando los dedos se tuercen `turn` radianes más. Hasta
 * pasar de TWIST_START_RAD no gira nada; después sigue a los dedos y
 * recupera poco a poco lo que se quedó atrás (como mucho otro tanto en cada
 * movimiento, sin saltos), así que al final ha girado lo mismo que los dedos.
 */
export function twistTurn(state: TwistState, turn: number): number {
  state.twist += turn;
  if (!state.twisting) {
    if (Math.abs(state.twist) < TWIST_START_RAD) return 0;
    state.twisting = true;
  }
  const behind = state.twist - state.turned - turn;
  const step = Math.abs(turn);
  const applied = turn + Math.min(step, Math.max(-step, behind));
  state.turned += applied;
  return applied;
}
