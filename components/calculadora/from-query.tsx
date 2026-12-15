"use client";

import { Fragment, Suspense, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";

interface FromQueryProps {
  /** Pinta la calculadora con los datos que trae la dirección. */
  children: (params: URLSearchParams) => ReactNode;
  /** Lo que se pinta al generar la página (sin dirección): la calculadora con sus valores de partida. */
  fallback: ReactNode;
}

/**
 * Lee los datos que otra calculadora dejó en la dirección (?p=1500&s=1,5...).
 * Las páginas se generan de antemano sin dirección, así que el contenido va
 * dentro de un Suspense con la calculadora de siempre como reserva.
 */
export function FromQuery({ children, fallback }: FromQueryProps) {
  return (
    <Suspense fallback={fallback}>
      <Read>{children}</Read>
    </Suspense>
  );
}

function Read({ children }: { children: FromQueryProps["children"] }) {
  const params = useSearchParams();
  // La clave vuelve a montar la calculadora si cambian los datos de la dirección
  return <Fragment key={params.toString()}>{children(new URLSearchParams(params.toString()))}</Fragment>;
}
