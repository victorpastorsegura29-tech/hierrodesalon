"use client";

import { useCallback, useEffect, useMemo, useReducer, useState, useSyncExternalStore } from "react";
import { Copy, Maximize2, Minimize2, Plug, Trash2, Undo2, Unplug } from "lucide-react";
import { LocalSaveNotice } from "@/components/nube/local-save-notice";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { WIRE_COLORS, type WireColor } from "@/lib/cuadro/aparatos";
import { runChecks, sortChecks, type CheckLevel } from "@/lib/cuadro/comprobar";
import { CUADRO_STORAGE_KEY, defaultDesign, parseDesign, setupOf, type CuadroDesign } from "@/lib/cuadro/diseno";
import { focusWires, layoutPanel, routeWires } from "@/lib/cuadro/disposicion";
import { editorReducer, hintText, initialEditor, timersRunning, type EditorAction } from "@/lib/cuadro/editor";
import { materialLines, moduleCount } from "@/lib/cuadro/material";
import { buildPanel } from "@/lib/cuadro/modelo";
import { snapshotFromExtract } from "@/lib/cuadro/origen";
import { buildFeedTree } from "@/lib/cuadro/red";
import { isPowered, settle } from "@/lib/cuadro/simular";
import { saveLocal, type LocalSaveProblem } from "@/lib/dispositivo/guardar";
import { usePendingSave } from "@/lib/dispositivo/use-guardado-local";
import { browserStorage } from "@/lib/obras/agenda-obras";
import { parsePlanExtract, PLAN_EXTRACT_STORAGE_KEY, PLAN_IMPORT_PENDING_KEY, type PlanExtract } from "@/lib/planos/extracto";
import { cn } from "@/lib/utils";
import { Configuration } from "./configuracion";
import { Board } from "./tablero";
import { SingleLine } from "./unifilar";

const subscribeNothing = () => () => {};

/** El cuadro vive en el dispositivo: solo se pinta en el navegador. */
export function CuadroApp() {
  const isClient = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
  if (!isClient) return <Skeleton className="mt-8 h-[40rem] rounded-card" />;
  return <CuadroEditor />;
}

/**
 * Se llega desde «Montar el cuadro» de /planos. Lo dice el aviso que deja
 * /planos (al navegar dentro de la web la dirección nueva aún no está puesta
 * cuando se pinta la página) o «?desde=plano» en la dirección.
 */
function arrivedFromPlan(): boolean {
  try {
    if (window.sessionStorage.getItem(PLAN_IMPORT_PENDING_KEY) === "cuadro") return true;
  } catch {
    // Sin almacenamiento: queda la dirección
  }
  return new URLSearchParams(window.location.search).get("desde") === "plano";
}

/** Lo guardado; y si se llega desde «Montar el cuadro» de /planos, el plano medido. */
function initialDesign(extract: PlanExtract | null): { design: CuadroDesign; fromPlan: boolean } {
  const saved = parseDesign(browserStorage()?.getItem(CUADRO_STORAGE_KEY) ?? null) ?? defaultDesign();
  const fromPlan = arrivedFromPlan();
  if (fromPlan && extract && extract.circuits.length > 0) {
    const fresh = saved.plan?.createdAt !== extract.createdAt;
    return {
      design: fresh
        ? { ...saved, source: "plan", plan: snapshotFromExtract(extract), planMainBreakerA: null, planRcdRatingA: null, overrides: { ...saved.overrides, plan: {} } }
        : { ...saved, source: "plan" },
      fromPlan: true,
    };
  }
  return { design: saved, fromPlan: false };
}

const COLOR_CHOICES: ReadonlyArray<{ value: "auto" | WireColor; label: string }> = [
  { value: "auto", label: "Color auto" },
  { value: "L", label: "Fase marrón" },
  { value: "L2", label: "Fase negro" },
  { value: "N", label: "Neutro" },
  { value: "PE", label: "Tierra" },
];

const CHECK_DOT: Record<CheckLevel, string> = { err: "bg-bad", warn: "bg-warn rounded-[2px]", ok: "bg-ok" };

const toolButton =
  "inline-flex min-h-11 items-center gap-1.5 rounded-control border-[1.5px] border-input bg-card px-3 text-[0.9375rem] font-medium text-foreground hover:bg-muted disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4";

function CuadroEditor() {
  const [extract] = useState<PlanExtract | null>(() => parsePlanExtract(browserStorage()?.getItem(PLAN_EXTRACT_STORAGE_KEY) ?? null));
  const [state, dispatch] = useReducer(editorReducer, extract, (plan) => {
    const { design, fromPlan } = initialDesign(plan);
    const first = initialEditor(design, Date.now());
    return fromPlan && plan ? { ...first, message: { tone: "ok" as const, text: `Circuitos de «${plan.unitName}» traídos del plano. Pulsa «Cablear todo» o cablea tú borna a borna.` } } : first;
  });
  const [real, setReal] = useState(() => window.matchMedia("(max-width: 700px)").matches);
  const [saveError, setSaveError] = useState<LocalSaveProblem | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const { design, now } = state;

  const setup = useMemo(() => setupOf(design), [design]);
  const panel = useMemo(() => buildPanel(setup, design.extras), [setup, design.extras]);
  const layout = useMemo(() => layoutPanel(panel), [panel]);
  const paths = useMemo(() => routeWires(layout, design.wires), [layout, design.wires]);
  const tree = useMemo(() => buildFeedTree(panel, design.wires), [panel, design.wires]);
  const result = useMemo(() => settle(panel, design.wires, design.states, now), [panel, design.wires, design.states, now]);
  const checks = useMemo(() => sortChecks(runChecks(panel, design.wires)), [panel, design.wires]);
  const lit = useMemo(() => {
    if (state.selectedWire >= 0) return new Set([state.selectedWire]);
    return state.focus ? focusWires(panel, design.wires, state.focus) : null;
  }, [panel, design.wires, state.focus, state.selectedWire]);
  const flash = useMemo(() => new Set(state.flash), [state.flash]);
  const sim = result.sim;
  const running = timersRunning(panel, result.states);

  // Guarda en el dispositivo (al rato de cada cambio y al salir de la página)
  const save = useCallback(() => {
    const { states, ...rest } = design;
    const calm = Object.fromEntries(Object.entries(states).map(([id, value]) => [id, { ...value, pressed: undefined }]));
    const problem = saveLocal(CUADRO_STORAGE_KEY, JSON.stringify({ ...rest, states: calm }));
    setSaveError(problem);
    return problem === null;
  }, [design]);
  usePendingSave(save);

  // Quita el aviso y «?desde=plano»: recargar no vuelve a traer el plano encima de lo cableado
  useEffect(() => {
    try {
      window.sessionStorage.removeItem(PLAN_IMPORT_PENDING_KEY);
    } catch {
      // Nada que quitar
    }
    // La dirección cambia justo después de pintar al navegar dentro de la web: se mira un momento después
    const timer = window.setTimeout(() => {
      const url = new URL(window.location.href);
      if (url.searchParams.get("desde") !== "plano") return;
      url.searchParams.delete("desde");
      window.history.replaceState(window.history.state, "", url);
    }, 300);
    return () => window.clearTimeout(timer);
  }, []);

  // Cuenta atrás de los automáticos de escalera
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => dispatch({ type: "tick", now: Date.now() }), 250);
    return () => window.clearInterval(timer);
  }, [running]);

  // Teclado: Supr quita el cable elegido; Esc suelta lo cogido
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = /INPUT|SELECT|TEXTAREA/.test((event.target as HTMLElement | null)?.tagName ?? "");
      if ((event.key === "Delete" || event.key === "Backspace") && !typing && state.selectedWire >= 0) {
        event.preventDefault();
        dispatch({ type: "removeWire", now: Date.now() });
      }
      if (event.key === "Escape") dispatch({ type: "background" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state.selectedWire]);

  const act: (action: EditorAction) => void = dispatch;
  const press = (id: string) => {
    dispatch({ type: "press", id, pressed: true, now: Date.now() });
    window.setTimeout(() => dispatch({ type: "press", id, pressed: false, now: Date.now() }), 420);
  };
  const powered = setup.circuits.filter((circuit) => isPowered(sim, { L: `O-${circuit.id}.L`, N: `O-${circuit.id}.N` })).length;
  const counts = { err: 0, warn: 0, ok: 0 } as Record<CheckLevel, number>;
  for (const check of checks) counts[check.level]++;
  const material = materialLines(panel);
  const copyList = async () => {
    const text = [
      setup.title,
      "",
      ...material,
      "",
      ...setup.circuits.map(
        (circuit) => `${circuit.name} ${circuit.use}: PIA ${circuit.breakerA} A, 2×${String(circuit.sectionMm2).replace(".", ",")}+TT mm²${circuit.conduitMm ? `, tubo ${circuit.conduitMm} mm` : ""}`,
      ),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied("Copiada");
    } catch {
      setCopied("No se pudo copiar");
    }
    window.setTimeout(() => setCopied(null), 1800);
  };

  return (
    <div className="mt-8 grid items-start gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <Card className="p-4 sm:p-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
        <Configuration design={design} setup={setup} panel={panel} extract={extract} dispatch={act} />
      </Card>

      <div className="grid min-w-0 gap-5">
        <LocalSaveNotice problem={saveError} />
        <Card className="min-w-0 p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-xl font-bold text-foreground">{setup.title}</h2>
            <p className="text-sm text-muted-foreground">
              {design.wires.length} cables · {powered} de {setup.circuits.length} circuitos con tensión
            </p>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <div role="radiogroup" aria-label="Color del próximo cable" className="flex flex-wrap rounded-control border-[1.5px] border-input bg-card p-[3px]">
              {COLOR_CHOICES.map((choice) => (
                <button
                  key={choice.value}
                  type="button"
                  role="radio"
                  aria-checked={design.color === choice.value}
                  className={cn("inline-flex min-h-10 items-center gap-1.5 rounded-[6px] px-2.5 text-sm font-medium", design.color === choice.value ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted")}
                  onClick={() => act({ type: "color", color: choice.value })}
                >
                  {choice.value !== "auto" ? <span aria-hidden className="size-3 rounded-full border border-black/20 dark:border-white/60" style={{ background: WIRE_COLORS[choice.value].hex }} /> : null}
                  {choice.label}
                </button>
              ))}
            </div>
            <button type="button" className={toolButton} disabled={state.undo.length === 0} onClick={() => act({ type: "undo", now: Date.now() })}>
              <Undo2 aria-hidden />
              Deshacer
            </button>
            <button type="button" className={toolButton} disabled={state.selectedWire < 0} onClick={() => act({ type: "removeWire", now: Date.now() })}>
              <Trash2 aria-hidden />
              Quitar cable
            </button>
            <button type="button" className={cn(toolButton, "border-foreground bg-primary text-primary-foreground hover:bg-primary-hover")} onClick={() => act({ type: "autoWire", now: Date.now() })}>
              <Plug aria-hidden />
              Cablear todo
            </button>
            <button type="button" className={toolButton} onClick={() => act({ type: "clearWires", now: Date.now() })}>
              <Unplug aria-hidden />
              Quitar todos
            </button>
            <button type="button" className={toolButton} aria-pressed={real} onClick={() => setReal((value) => !value)}>
              {real ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
              {real ? "Ajustar al ancho" : "Tamaño real"}
            </button>
          </div>
          <p aria-live="polite" className="mt-3 rounded-control bg-muted px-3.5 py-2.5 text-[0.9375rem] leading-relaxed text-foreground">
            {hintText(panel, state, sim)}
          </p>
          <div id="cuadro-tablero" className={cn("mt-3 scroll-mt-24 rounded-card bg-muted p-1.5", real && "overflow-x-auto")}>
            <Board
              panel={panel}
              layout={layout}
              paths={paths}
              wires={design.wires}
              sim={sim}
              states={result.states}
              now={now}
              selected={state.selected}
              selectedWire={state.selectedWire}
              lit={lit}
              flash={flash}
              real={real}
              onTerminal={(id) => act({ type: "terminal", id, now: Date.now() })}
              onWire={(index) => act({ type: "wire", index, now: Date.now() })}
              onFocus={(focus) => act({ type: "focus", focus })}
              onLever={(id) => act({ type: "lever", id, now: Date.now() })}
              onTest={(id) => act({ type: "test", id, now: Date.now() })}
              onPush={press}
              onBackground={() => act({ type: "background" })}
            />
          </div>
          {state.message ? (
            <p
              role="status"
              className={cn(
                "mt-3 rounded-control px-3.5 py-2.5 text-[0.9375rem] leading-relaxed",
                state.message.tone === "err" ? "bg-bad-soft text-bad-text" : state.message.tone === "ok" ? "bg-ok-soft text-ok-text" : "border border-border bg-card text-foreground",
              )}
            >
              {state.message.text}
            </p>
          ) : null}
        </Card>

        <Card className="min-w-0 p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-xl font-bold text-foreground">Esquema unifilar</h2>
            <p className="text-sm text-muted-foreground">Se dibuja con tus cables. Rojo con tensión. Toca un circuito para verlo en el cuadro.</p>
          </div>
          <div className={cn("mt-3", real && "overflow-x-auto")}>
            <SingleLine
              panel={panel}
              tree={tree}
              sim={sim}
              states={result.states}
              real={real}
              onFocus={(focus) => {
                act({ type: "focus", focus });
                document.getElementById("cuadro-tablero")?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
              }}
              onLever={(id) => act({ type: "lever", id, now: Date.now() })}
            />
          </div>
        </Card>

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <Card className="min-w-0 p-4 sm:p-5">
            <h2 className="text-xl font-bold text-foreground">Comprobación</h2>
            <p className="mt-1 flex gap-4 text-[0.9375rem]">
              <span className="text-bad-text">
                <b className="text-lg">{counts.err}</b> {counts.err === 1 ? "fallo" : "fallos"}
              </span>
              <span className="text-warn-text">
                <b className="text-lg">{counts.warn}</b> {counts.warn === 1 ? "aviso" : "avisos"}
              </span>
              <span className="text-ok-text">
                <b className="text-lg">{counts.ok}</b> bien
              </span>
            </p>
            <ul className="mt-2">
              {checks.map((check, index) => (
                <li key={index} className="grid grid-cols-[1rem_minmax(0,1fr)] gap-2 border-t border-border py-2 text-[0.9375rem]">
                  <span aria-hidden className={cn("mt-1.5 size-2.5 rounded-full", CHECK_DOT[check.level])} />
                  <div>
                    <span className="sr-only">{check.level === "err" ? "Fallo: " : check.level === "warn" ? "Aviso: " : "Bien: "}</span>
                    <b className="font-semibold text-foreground">{check.title}</b>
                    <span className="block text-sm text-muted-foreground">{check.text}</span>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          <Card className="min-w-0 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl font-bold text-foreground">Material del cuadro</h2>
              <button type="button" className={toolButton} onClick={copyList}>
                <Copy aria-hidden />
                {copied ?? "Copiar lista"}
              </button>
            </div>
            <ul className="mt-3 list-disc pl-5 text-[0.9375rem] leading-relaxed">
              {material.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <p className="mt-2 text-sm text-muted-foreground">
              Ocupan {moduleCount(panel)} módulos de carril (PIA 1P+N, telerruptor, minutero y relé contados como uno; hay modelos de dos). Deja hueco de reserva en la caja.
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-muted-foreground">
                    <th className="py-1.5 pr-2 font-medium">Circuito</th>
                    <th className="py-1.5 pr-2 font-medium">Uso</th>
                    <th className="py-1.5 pr-2 font-medium">PIA</th>
                    <th className="py-1.5 pr-2 font-medium">Cable (mm²)</th>
                    <th className="py-1.5 font-medium">Tubo</th>
                  </tr>
                </thead>
                <tbody>
                  {setup.circuits.map((circuit) => (
                    <tr key={circuit.id} className="border-t border-border">
                      <td className="py-1.5 pr-2 font-semibold">{circuit.name}</td>
                      <td className="py-1.5 pr-2">{circuit.use}</td>
                      <td className="py-1.5 pr-2 whitespace-nowrap">{circuit.breakerA} A</td>
                      <td className="py-1.5 pr-2 whitespace-nowrap">2×{String(circuit.sectionMm2).replace(".", ",")}+TT</td>
                      <td className="py-1.5 whitespace-nowrap">{circuit.conduitMm ? `${circuit.conduitMm} mm` : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
