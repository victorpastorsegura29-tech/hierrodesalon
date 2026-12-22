"use client";

// El ejemplo de la comunidad lleva dentro todos los impresos: no se descarga
// hasta que está a punto de verse (en Precios) o se abre (en Memorias).

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { FileSearch } from "lucide-react";
import { Sheet } from "@/components/agenda/hoja";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { RegionCode } from "@/lib/documentos/tipos";

const RegionExample = dynamic(() => import("./ejemplo-comunidad").then((module) => module.RegionExample), {
  ssr: false,
  loading: () => <Skeleton className="aspect-[210/297] w-full rounded-card" />,
});

/** En la página, se carga al acercarse a él. */
export function RegionExampleInline({ className }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || near) return;
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setNear(true), { rootMargin: "400px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [near]);
  return (
    <div ref={ref} className={className}>
      {near ? <RegionExample /> : <Skeleton className="aspect-[210/297] w-full rounded-card" />}
    </div>
  );
}

/** Botón que lo abre en una hoja, con la comunidad del expediente ya elegida. */
export function RegionExampleButton({ region, className }: { region: RegionCode; className?: string }) {
  const [open, setOpen] = useState(false);
  // Estable: si cambia, la hoja vuelve a llevarse el foco
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <Button variant="outline" size="compact" className={className} onClick={() => setOpen(true)}>
        <FileSearch aria-hidden />
        Ver cómo sale en tu comunidad
      </Button>
      {open ? (
        <Sheet title="Así sale en tu comunidad" onClose={close}>
          <RegionExample initialRegion={region} />
        </Sheet>
      ) : null}
    </>
  );
}
