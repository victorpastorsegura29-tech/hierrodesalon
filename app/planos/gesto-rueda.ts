// Rueda del ratón sobre el modelo: ¿acerca el modelo o desplaza la página?
//
// Se decide por gestos. Una serie de giros de rueda sin pausas de más de un
// cuarto de segundo es un solo gesto, y todo el gesto es de quien lo empezó:
//  - si empezó fuera del modelo, es de la página aunque el modelo pase por
//    debajo del cursor (bajando por la página no se queda uno atrapado);
//  - si empezó encima del modelo, es del modelo, aunque la página se esté
//    moviendo sola (por ejemplo, después de pulsar «Ver en el modelo»).
// Pellizcar en un panel táctil (la rueda con Ctrl) sobre el modelo siempre es
// del modelo: si no, el navegador ampliaría la página entera.

/** Pausa que separa un gesto de rueda del siguiente, en milisegundos. */
const WHEEL_GESTURE_GAP_MS = 280;

export interface WheelGestures {
  /** Dice si el gesto de rueda en curso es de la página. */
  belongsToPage(): boolean;
  /** El resto del gesto en curso pasa a ser de la página (el modelo ya no puede alejarse más). */
  handToPage(): void;
  dispose(): void;
}

export function watchWheelGestures(root: HTMLElement): WheelGestures {
  let owner: "page" | "model" = "page";
  let last = -Infinity;
  // Se escucha en toda la ventana y antes que nadie, para ver también los
  // giros de rueda que empiezan fuera del modelo.
  const onWheel = (event: WheelEvent) => {
    const now = performance.now();
    const inside = event.target instanceof Node && root.contains(event.target);
    if (now - last > WHEEL_GESTURE_GAP_MS || (event.ctrlKey && inside)) owner = inside ? "model" : "page";
    last = now;
  };
  window.addEventListener("wheel", onWheel, { capture: true, passive: true });
  return {
    belongsToPage: () => owner === "page",
    handToPage: () => {
      owner = "page";
    },
    dispose: () => window.removeEventListener("wheel", onWheel, { capture: true }),
  };
}
