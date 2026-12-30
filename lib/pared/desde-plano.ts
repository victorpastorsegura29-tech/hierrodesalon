// De un punto del plano a la pieza que se ve en la pared.

import { clampPlan } from "@/lib/cuadro/diseno";
import { buildPanel } from "@/lib/cuadro/modelo";
import { setupFromPlan, snapshotFromExtract } from "@/lib/cuadro/origen";
import type { PlanPoint } from "@/lib/planos/analizar";
import type { BuildingAnalysis } from "@/lib/planos/edificio";
import { exportableUnits, extractUnit, planPanelProblem } from "@/lib/planos/extracto";
import { classifyTelecomSymbol, type TelecomService } from "@/lib/planos/simbolos-edificio";
import { MAX_ITEMS, wallLink, type MechanismKind, type PieceChoice } from "./catalogo";
import { packPanel } from "./cuadro";

/** Toma de cada servicio. Una configurable es de red; de una sin más datos no se sabe, y sale de antena. */
const OUTLETS: Record<TelecomService, MechanismKind> = { rtv: "tv", tba: "coax", data: "data", fiber: "fibre", configurable: "data", generic: "tv" };

/** El mismo cuadro que monta «Montar el cuadro», o `null` si no se puede montar o es un subcuadro. */
function panelAt(building: BuildingAnalysis, floorKey: string, pointId: number): Partial<PieceChoice> | null {
  const units = exportableUnits(building);
  const unit = units.find(({ panel }) => panel?.floorKey === floorKey && panel.pointId === pointId);
  const extract = unit && extractUnit(building, unit.key);
  if (!extract || planPanelProblem(extract)) return null;
  const panel = buildPanel(setupFromPlan(clampPlan(snapshotFromExtract(extract))), []);
  return { kind: "panel", panelId: packPanel({ panel, breakerModules: 1, name: extract.unitName.trim() || "Plano" }) };
}

/** Las tomas de teleco de ese punto, en un marco. `null` si es el registro de terminación de red. */
function outletAt(building: BuildingAnalysis, floorKey: string, { id, block, layer }: PlanPoint): Partial<PieceChoice> | null {
  const outlet = building.telecom.units.flatMap(({ outlets }) => outlets).find((item) => item.floorKey === floorKey && item.pointId === id);
  // Si no está en la red de ninguna unidad, lo que diga su símbolo.
  const symbol = outlet ? { kind: "outlet" as const, services: outlet.services } : classifyTelecomSymbol(block ?? "", layer);
  return symbol.kind === "pau" ? null : { items: [...new Set(symbol.services.map((service) => OUTLETS[service]))].slice(0, MAX_ITEMS) };
}

function pieceAt(building: BuildingAnalysis, floorKey: string, point: PlanPoint): Partial<PieceChoice> | null {
  switch (point.kind) {
    case "panel":
      return panelAt(building, floorKey, point.id);
    case "switch":
      return { items: ["switch"] };
    case "socket":
    case "wetSocket":
    case "washer":
    case "dryer":
      return { items: ["socket"] };
    case "cooker":
      return { items: ["cooker"] };
    case "telecom":
      return outletAt(building, floorKey, point);
    case "heating":
      return { kind: "radiator" };
    case "airConditioning":
      return { kind: "air" };
    case "ev":
      return { kind: "charger" };
    // Los puntos de luz van en el techo, y de la domótica no se sabe qué aparato es.
    default:
      return null;
  }
}

/** Dirección para ver en la pared lo que hay en ese punto, o `null` si no va en la pared o no se sabe qué es. */
export function pointWallLink(building: BuildingAnalysis, floorKey: string, point: PlanPoint): string | null {
  const piece = pieceAt(building, floorKey, point);
  return piece && wallLink(piece);
}
