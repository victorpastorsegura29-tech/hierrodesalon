import { useEffect, type RefObject } from "react";

/**
 * El modelo y la planta dejan el arrastre vertical de un dedo a la página
 * (`touch-pan-y`), para que no atrapen al bajar. Con dos dedos no: mover,
 * pellizcar y girar son del visor, así que se impide que la página se mueva.
 */
export function useTwoFingers(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const keep = (event: TouchEvent) => {
      if (event.touches.length > 1 && event.cancelable) event.preventDefault();
    };
    element.addEventListener("touchmove", keep, { passive: false });
    return () => element.removeEventListener("touchmove", keep);
  }, [ref]);
}
