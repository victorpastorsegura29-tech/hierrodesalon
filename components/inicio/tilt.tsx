"use client";

import type { PointerEvent, ReactNode } from "react";
import { useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import * as m from "motion/react-m";
import { cn } from "@/lib/utils";

interface TiltProps {
  children: ReactNode;
  className?: string;
  /** Inclinación máxima en grados. */
  maxDegrees?: number;
}

const spring = { stiffness: 180, damping: 18, mass: 0.6 };

/**
 * Inclinación 3D ligera al pasar el ratón (solo `transform`). En pantallas
 * táctiles y con el movimiento reducido no hace nada.
 */
export function Tilt({ children, className, maxDegrees = 9 }: TiltProps) {
  const reduceMotion = useReducedMotion();
  const pointerX = useMotionValue(0);
  const pointerY = useMotionValue(0);
  const rotateX = useSpring(useTransform(pointerY, [-0.5, 0.5], [maxDegrees, -maxDegrees]), spring);
  const rotateY = useSpring(useTransform(pointerX, [-0.5, 0.5], [-maxDegrees, maxDegrees]), spring);

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (reduceMotion || event.pointerType !== "mouse") return;
    const rect = event.currentTarget.getBoundingClientRect();
    pointerX.set((event.clientX - rect.left) / rect.width - 0.5);
    pointerY.set((event.clientY - rect.top) / rect.height - 0.5);
  };

  const onPointerLeave = () => {
    pointerX.set(0);
    pointerY.set(0);
  };

  return (
    <div
      className={cn("[perspective:1100px]", className)}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
    >
      <m.div style={{ rotateX, rotateY }} className="will-change-transform">
        {children}
      </m.div>
    </div>
  );
}
