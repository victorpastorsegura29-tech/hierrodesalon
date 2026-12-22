"use client";

import { useEffect, useRef, useState } from "react";

interface CardImageProps {
  image: { src: string; width: number; height: number };
  alt: string;
  background: string;
}

/** Limita la anticipación en móvil para que las capturas no compitan con el visor. */
export function CardImage({ image, alt, background }: CardImageProps) {
  const frame = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    if (typeof IntersectionObserver === "undefined") {
      const timer = window.setTimeout(() => setNear(true), 0);
      return () => window.clearTimeout(timer);
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setNear(true);
        observer.disconnect();
      }
    }, { rootMargin: "200px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const props = { width: image.width, height: image.height, className: "h-full w-full object-cover object-center" };
  return (
    <div ref={frame} className="flex aspect-[16/9] items-center justify-center overflow-hidden border-b border-border" style={{ background }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Capturas WebP de la exportación estática. */}
      {near && <img {...props} alt={alt} src={image.src} decoding="async" />}
      <noscript>
        {/* eslint-disable-next-line @next/next/no-img-element -- Alternativa sin JavaScript. */}
        <img {...props} alt={alt} src={image.src} loading="lazy" />
      </noscript>
    </div>
  );
}
