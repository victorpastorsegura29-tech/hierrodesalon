"use client";

import { useEffect, useSyncExternalStore, type RefObject } from "react";
import { viewStore } from "./estado";

const isNight = () => viewStore.get().night;

/**
 * Con el modelo de noche, los botones que van encima también se ponen en oscuro
 * aunque la página esté en claro (los de dentro del visor ya lo hacen solos).
 */
export function useStageTheme(stageRef: RefObject<HTMLElement | null>, showing3D: boolean) {
  const night = useSyncExternalStore(viewStore.subscribe, isNight, () => false);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !night || !showing3D) return;
    stage.setAttribute("data-theme", "dark");
    return () => stage.removeAttribute("data-theme");
  }, [stageRef, showing3D, night]);
}
