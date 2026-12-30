"use client";

// En el iPhone y el iPad, la pieza también se puede ver en directo: el visor de
// Apple la cuelga de la pared a la que se apunta. Mover la pieza ahí dentro es
// cosa del visor y es menos fino que sobre una foto.

import { useState, useSyncExternalStore } from "react";
import { ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { countError } from "@/lib/medida/cliente";
import type { PieceChoice } from "@/lib/pared/catalogo";
import { canOpenAppleViewer, openAppleViewer } from "./apple";
import { panelModel } from "./cuadros";

const noChange = () => () => undefined;

export function LiveView({ choice }: { choice: PieceChoice }) {
  const possible = useSyncExternalStore(noChange, canOpenAppleViewer, () => false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!possible) return null;
  const open = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const [{ pieceMeshes }, { buildUsdz }] = await Promise.all([import("./piezas"), import("@/lib/pared/usdz")]);
      openAppleViewer(buildUsdz(await pieceMeshes(choice, () => panelModel(choice.panelId))), "en-la-pared.usdz");
    } catch (cause) {
      countError(cause);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col items-start gap-2 border-t border-border pt-5">
      <h2 className="text-lg font-bold tracking-tight text-foreground">O en directo, sin foto</h2>
      <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">Apunta despacio a la pared hasta que salga pegada a ella. Va a su tamaño sin medir nada, pero cuesta más dejarla en su sitio que en la foto.</p>
      <Button variant="outline" loading={busy} onClick={open}>
        <ScanLine aria-hidden />
        Verla en directo
      </Button>
      {failed ? (
        <p role="alert" className="text-sm font-medium text-bad-text">
          No se ha podido preparar. Prueba otra vez.
        </p>
      ) : null}
    </div>
  );
}
