import type { RefObject } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { StageButton } from "./fichas";

/** Lo que queda del modelo a la vista al salir de él, en píxeles. */
const LEFT_IN_SIGHT_PX = 130;

/*
 * En la planta, a media altura tapaban mecanismos (el plano ocupa el ancho y deja
 * sitio arriba y abajo): van en fila abajo a la izquierda, encima de la escala.
 */
const ON_PLAN = "[[data-plan-2d]~&]:top-auto [[data-plan-2d]~&]:bottom-10 [[data-plan-2d]~&]:translate-y-0 [[data-plan-2d]~&]:flex-row";

/**
 * En el móvil el dedo sobre el modelo lo mueve, no baja la página. Estas dos
 * flechas la llevan arriba o abajo del modelo, donde ya se puede deslizar.
 */
export function PageArrows({ stageRef }: { stageRef: RefObject<HTMLElement | null> }) {
  const leave = (up: boolean) => {
    const stage = stageRef.current?.getBoundingClientRect();
    if (!stage) return;
    const top = up ? stage.top - window.innerHeight + LEFT_IN_SIGHT_PX : stage.bottom - LEFT_IN_SIGHT_PX;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollBy({ top, behavior: calm ? "auto" : "smooth" });
  };
  return (
    // Sobre el 3D, a media altura: a la vista tanto si asoma la parte de arriba como la de abajo.
    <div data-label-block className={cn("absolute top-1/2 left-3 z-10 hidden -translate-y-1/2 flex-col overflow-hidden rounded-control border border-border bg-card shadow-card pointer-coarse:flex", ON_PLAN)}>
      <StageButton label="Subir por la página" onClick={() => leave(true)}>
        <ArrowUp aria-hidden />
      </StageButton>
      <span aria-hidden className="h-px bg-border [[data-plan-2d]~*_&]:h-auto [[data-plan-2d]~*_&]:w-px" />
      <StageButton label="Bajar por la página" onClick={() => leave(false)}>
        <ArrowDown aria-hidden />
      </StageButton>
    </div>
  );
}
