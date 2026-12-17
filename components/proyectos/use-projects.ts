"use client";

import { useSyncExternalStore } from "react";
import { projectsSnapshot, serverProjectsSnapshot, subscribeProjects, type ProjectsSnapshot } from "@/lib/proyectos/almacen";

/** Los proyectos guardados en la cuenta de quien ha entrado (lista null mientras no se sabe). */
export function useProjects(): ProjectsSnapshot {
  return useSyncExternalStore(subscribeProjects, projectsSnapshot, serverProjectsSnapshot);
}
