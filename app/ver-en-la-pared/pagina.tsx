"use client";

// Página «Ver en la pared»: se elige la pieza, se hace la foto de la pared y se
// coloca encima, a su tamaño.

import dynamic from "next/dynamic";
import { useEffect, useEffectEvent, useMemo, useState, useSyncExternalStore } from "react";
import { Camera, ImageUp } from "lucide-react";
import { encode } from "uqr";
import { Button } from "@/components/ui/button";
import { DEFAULT_CHOICE, readChoice, wallLink, writeChoice, type PieceChoice } from "@/lib/pared/catalogo";
import { PieceChooser } from "./elegir";
import { LiveView } from "./en-directo";
import { PiecePreview } from "./previa";
import { useWallPhoto } from "./usar-foto";

const PlaceWindow = dynamic(() => import("./foto/colocar").then((module) => module.PlaceWindow), { ssr: false });

export function WallApp() {
  const [choice, setChoice] = useState<PieceChoice>(DEFAULT_CHOICE);
  const picker = useWallPhoto();
  const { photo, change, problem, inputs } = picker;

  // Lo elegido va en la dirección: así se puede abrir en el móvil o mandárselo a alguien.
  const readAddress = useEffectEvent(() => setChoice(readChoice(window.location.hash)));
  useEffect(() => {
    const read = () => readAddress();
    const timer = window.setTimeout(read, 0);
    window.addEventListener("hashchange", read);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("hashchange", read);
    };
  }, []);
  const choose = (next: PieceChoice) => {
    setChoice(next);
    window.history.replaceState(null, "", `#${writeChoice(next)}`);
  };

  return (
    <div className="mt-6 grid items-start gap-6 lg:mt-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-10">
      <PiecePreview choice={choice} className="lg:sticky lg:top-24" />
      <div className="flex flex-col gap-6">
        <PieceChooser choice={choice} onChange={choose} />
        <div className="flex flex-col gap-3 border-t border-border pt-5">
          <h2 className="text-lg font-bold tracking-tight text-foreground">Ahora, la foto de la pared</h2>
          <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">Ponte de frente, a un par de metros, y que salga algo que puedas medir: un enchufe, una puerta, el ancho de un pilar. La foto no sale de tu dispositivo.</p>
          <div className="hidden lg:block pointer-fine:block">
            <PhotoButtons {...picker} />
            {problem ? <Problem>{problem}</Problem> : null}
            <PhoneCode choice={choice} />
          </div>
          {inputs}
        </div>
        <LiveView choice={choice} />
      </div>
      {/* En el móvil, siempre a mano, sin bajar hasta el final. */}
      <div data-bottom-bar className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] shadow-raised lg:hidden pointer-fine:hidden">
        {problem ? <Problem>{problem}</Problem> : null}
        <PhotoButtons {...picker} />
      </div>
      {photo ? <PlaceWindow photo={photo} first={choice} onPhoto={change} onClose={() => change(null)} /> : null}
    </div>
  );
}

/** Con el dedo, lo normal es hacer la foto en el momento; en el ordenador, tenerla ya. */
function PhotoButtons({ busy, take, choose }: Pick<ReturnType<typeof useWallPhoto>, "busy" | "take" | "choose">) {
  return (
    <>
      <div className="mx-auto flex max-w-xl gap-2.5 pointer-fine:hidden">
        <Button variant="accent" className="flex-1" loading={busy} onClick={take}>
          <Camera aria-hidden />
          Hacer la foto
        </Button>
        <Button variant="outline" disabled={busy} onClick={choose}>
          <ImageUp aria-hidden />
          Elegir una
        </Button>
      </div>
      <Button variant="accent" block className="hidden pointer-fine:inline-flex" loading={busy} onClick={choose}>
        <ImageUp aria-hidden />
        Elegir la foto de la pared
      </Button>
    </>
  );
}

function Problem({ children }: { children: string }) {
  return (
    <p role="alert" className="py-2 text-sm font-medium text-bad-text">
      {children}
    </p>
  );
}

const noChange = () => () => undefined;
/** Lo que mide cada punto del código en la pantalla: con menos, la cámara de un móvil no lo lee bien. */
const DOT_PX = 3;

/** En el ordenador: un código para seguir en el móvil, que es el que hace la foto, con la misma pieza. */
function PhoneCode({ choice }: { choice: PieceChoice }) {
  const origin = useSyncExternalStore(noChange, () => window.location.origin, () => "");
  const text = `${origin}${wallLink(choice)}`;
  const { size, path } = useMemo(() => {
    const code = encode(text, { border: 2 });
    return { size: code.size, path: code.data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join("") };
  }, [text]);
  if (!origin) return null;
  return (
    <div className="mt-4 hidden items-center gap-4 pointer-fine:flex">
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Código QR para abrirlo en el móvil" shapeRendering="crispEdges" style={{ width: Math.max(96, size * DOT_PX) }} className="shrink-0 rounded-thumb border border-border bg-white">
        <path d={path} fill="#000" />
      </svg>
      <p className="text-sm leading-relaxed text-muted-foreground">¿No la tienes hecha? Lee este código con el móvil y sigue allí con esta misma pieza.</p>
    </div>
  );
}
