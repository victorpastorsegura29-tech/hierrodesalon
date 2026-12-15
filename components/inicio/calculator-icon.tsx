import {
  Activity,
  ArrowDownToLine,
  ArrowLeftRight,
  Building2,
  Cable,
  CircuitBoard,
  Cylinder,
  EthernetPort,
  EvCharger,
  FileCheck2,
  Gauge,
  RadioTower,
  SatelliteDish,
  Sun,
  Waypoints,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { CalculatorIcon as IconName } from "@/lib/calculadoras";
import { cn } from "@/lib/utils";

const icons: Record<IconName, LucideIcon> = {
  "voltage-drop": Activity,
  cable: Cable,
  power: Zap,
  loads: Building2,
  circuits: CircuitBoard,
  earth: ArrowDownToLine,
  "power-factor": Gauge,
  solar: Sun,
  signal: RadioTower,
  outlets: EthernetPort,
  conduits: Cylinder,
  fiber: Waypoints,
  units: ArrowLeftRight,
  satellite: SatelliteDish,
  "ev-charging": EvCharger,
  document: FileCheck2,
};

export function CalculatorIcon({ name, className }: { name: IconName; className?: string }) {
  const Icon = icons[name];
  return <Icon aria-hidden className={cn("size-5", className)} />;
}
