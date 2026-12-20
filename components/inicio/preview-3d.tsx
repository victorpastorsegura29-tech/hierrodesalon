"use client";

import { useMemo, useRef, useState } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { useBuildingAnalysis } from "@/app/planos/use-analisis";
import Visor3D from "@/app/planos/visor/visor-3d";
import type { ViewerApi } from "@/app/planos/visor-tipos";

const hidden = new Set<string>();
const options = {};
const noop = () => {};
const controls = [
  { label: "Acercar", icon: Plus, run: (api: ViewerApi) => api.zoomBy(1.4) },
  { label: "Alejar", icon: Minus, run: (api: ViewerApi) => api.zoomBy(1 / 1.4) },
  { label: "Restablecer vista", icon: RotateCcw, run: (api: ViewerApi) => api.reset() },
];

export default function Preview3D({ id, title, separated }: { id: "piso" | "edificio"; title: string; separated: boolean }) {
  const apiRef = useRef<ViewerApi | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const files = useMemo(() => {
    const plan = EXAMPLE_PLANS.find(item => item.id === id);
    const block = EXAMPLE_BUILDINGS.find(item => item.id === id);
    if (plan) {
      const text = exampleDxf(plan);
      return [{ id: 1, name: plan.fileName, text, size: text.length }];
    }
    if (!block) return [];
    const text = exampleBuildingDxf(block);
    return [{ id: 2, name: block.fileName, text, size: text.length }];
  }, [id]);
  const { building, failure, busy } = useBuildingAnalysis(files, options, id);
  const floorKeys = useMemo(() => building?.floors.map(floor => floor.key) ?? [], [building]);

  if (unavailable || failure || !files.length) {
    return <p data-unavailable role="status" className="absolute bottom-2 left-2 z-20 rounded-control bg-card px-3 py-2 text-xs">Vista estática · 3D no disponible</p>;
  }
  if (!building || busy) return null;

  return (
    // Los rótulos de planta son informativos en portada. Un gesto que
    // empieza sobre ellos también debe llegar al lienzo.
    <div className="relative size-full [&_[role=application]_button]:pointer-events-none!">
      <Visor3D
        building={building} floorKeys={floorKeys} model="electric" separated={separated} preview
        hidden={hidden} hiddenSymbols={hidden} filterBy={building.single ? "circuit" : "code"}
        highlight={null} selection={null} selectedUnit={null} coverLeft={0}
        onSelect={noop} onSelectUnit={noop} onModeChange={noop} onIsolateFloor={noop}
        mode="orbit" apiRef={apiRef} onUnavailable={() => setUnavailable(true)}
        label={title + ". Arrastra para girar. Usa la rueda o dos dedos para acercar y alejar."}
      />
      <div data-label-block role="group" aria-label="Controles del plano" className="absolute right-2 bottom-2 z-[4] flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-card">
        {controls.map(({ label, icon: Icon, run }) => (
          <button key={label} type="button" aria-label={label} title={label} onClick={() => apiRef.current && run(apiRef.current)}
            className="grid size-11 place-items-center hover:bg-muted focus-visible:outline-offset-[-3px] active:bg-accent active:text-accent-foreground">
            <Icon aria-hidden className="size-5" />
          </button>
        ))}
      </div>
    </div>
  );
}
