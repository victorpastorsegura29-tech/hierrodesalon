"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { ReportProblemLink } from "@/components/contacto/aviso-fallo";
import { useRecovery } from "@/components/errores/use-recuperar";
import { LogoMark } from "@/components/layout/logo";
import { buttonVariants } from "@/components/ui/button";
import { countError } from "@/lib/medida/cliente";

// Lo que se ve cuando una página se cae: la cabecera y el menú siguen en su
// sitio y se dice en español qué ha pasado y qué hacer.
export default function ErrorPage({ error }: { error: unknown }) {
  const { loadError, state, tryAgain } = useRecovery(error);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    console.error(error);
    countError(error);
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [error]);

  return (
    <div className="mx-auto flex max-w-2xl flex-col items-start px-4 py-16 sm:px-6 sm:py-24">
      {/* El contacto abierto: aquí el circuito no llega a ninguna parte. */}
      <LogoMark className="mb-6 size-16" />
      <h1 ref={heading} tabIndex={-1} className="page-title outline-none">
        {loadError ? "No se ha podido descargar esta parte" : "Esta página ha fallado"}
      </h1>
      <p className="mt-3 text-lg leading-relaxed text-muted-foreground">
        {loadError
          ? "Suele pasar al quedarse sin cobertura o justo cuando actualizamos la web. En cuanto haya conexión, prueba otra vez."
          : "Ha sido un error nuestro, no tuyo. Prueba otra vez y, si sigue igual, avísanos para arreglarlo."}{" "}
        Lo que ya estaba guardado en este dispositivo no se pierde.
      </p>
      <p role="status" className="mt-4 min-h-6 text-base font-medium text-foreground">
        {state === "mirando" ? "Comprobando la conexión…" : null}
        {state === "sin-red" ? "La web sigue sin contestar. Comprueba la cobertura y vuelve a probar." : null}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={tryAgain} disabled={state === "mirando"} className={buttonVariants({ variant: "primary" })}>
          Probar otra vez
        </button>
        <Link href="/" className={buttonVariants({ variant: "outline" })}>
          Ir al inicio
        </Link>
      </div>
      <ReportProblemLink
        className="mt-6"
        details={() => [`Error: ${error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 300) : "desconocido"}`]}
      />
    </div>
  );
}
