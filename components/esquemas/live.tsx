"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Da tensión a un trozo de esquema cuando llega a la vista: marca `data-live`
 * y los contactos de dentro se cierran (app/globals.css). Una sola vez.
 */
export function Live({ children, className }: { children: ReactNode; className?: string }) {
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
    <div ref={ref} data-live={live ? "" : undefined} className={className}>
      {children}
    </div>
  );
}
