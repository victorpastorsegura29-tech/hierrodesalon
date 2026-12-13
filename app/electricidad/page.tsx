import type { Metadata } from "next";
import { ModuleIndex } from "@/components/inicio/module-index";

export const metadata: Metadata = {
  title: "Calculadoras de electricidad (REBT)",
  description:
    "Calculadoras de baja tensión según el REBT: caída de tensión, sección de cable, previsión de cargas, circuitos de vivienda y más.",
  alternates: { canonical: "/electricidad" },
};

export default function ElectricidadPage() {
  return <ModuleIndex category="electricidad" title="Calculadoras de electricidad" />;
}
