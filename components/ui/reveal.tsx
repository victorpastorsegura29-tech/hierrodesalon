"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface RevealProps {
  children: ReactNode;
  className?: string;
  /** Retraso en ms, para escalonar los elementos de una rejilla. */
  delay?: number;
  as?: "div" | "li" | "section";
}

/**
 * Aparición al hacer scroll: fundido y desplazamiento corto hacia arriba.
 * La animación es CSS (solo transform y opacity); aquí solo se detecta cuándo
 * entra el elemento en pantalla. Sin JavaScript o con el movimiento reducido,
 * el contenido se ve desde el principio.
 */
export function Reveal({ children, className, delay = 0, as: Tag = "div" }: RevealProps) {
  const ref = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.05 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const style = delay > 0 ? ({ "--reveal-delay": `${delay}ms` } as CSSProperties) : undefined;

  return (
    <Tag
      // El tipo del ref depende de la etiqueta; todas son HTMLElement.
      ref={ref as never}
      className={cn("reveal", visible && "is-visible", className)}
      style={style}
    >
      {children}
    </Tag>
  );
}
