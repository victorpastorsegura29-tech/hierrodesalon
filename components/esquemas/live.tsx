"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/**
 * Da tensión a un trozo de esquema cuando llega a la vista: marca `data-live`
 * y los contactos de dentro se cierran (app/globals.css). Una sola vez.
 */
export function Live({ children, className, order = 0 }: {
  children: ReactNode;
  className?: string;
  /** Puesto en la fila cuando llegan varios a la vez: cada uno espera al anterior. */
  order?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setLive(true);
        observer.disconnect();
      },
      { threshold: 0.35 },
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} data-live={live ? "" : undefined} className={className} style={{ "--i": order } as CSSProperties}>
      {children}
    </div>
  );
}
