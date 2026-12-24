"use client";

// Un menú desplegable de la barra del 3D: se abre con su botón, se recorre con
// las flechas y se cierra con Esc, con Tab o tocando fuera.

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

/** `first`: qué opción recibe el foco al abrir (si no hay ninguna que cumpla, la primera). */
export function useMenu(items: string, first = items) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    (menuRef.current?.querySelector<HTMLElement>(first) ?? menuRef.current?.querySelector<HTMLElement>(items))?.focus();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [open, items, first]);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const list = [...(menuRef.current?.querySelectorAll<HTMLElement>(items) ?? [])];
    const at = list.indexOf(document.activeElement as HTMLElement);
    const move = (index: number) => list[(index + list.length) % list.length]?.focus();
    if (event.key === "ArrowDown") move(at + 1);
    else if (event.key === "ArrowUp") move(at - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(list.length - 1);
    else if (event.key === "Escape") close();
    else if (event.key === "Tab") {
      setOpen(false);
      return;
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return { open, setOpen, close, triggerRef, menuRef, onKeyDown };
}
