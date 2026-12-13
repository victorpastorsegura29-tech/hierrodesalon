import type { Metadata } from "next";
import { ModuleIndex } from "@/components/inicio/module-index";

export const metadata: Metadata = {
  title: "Calculadoras de telecomunicaciones (ICT)",
  description:
    "Calculadoras de ICT según el RD 346/2011: niveles de señal en tomas, tomas y registros por vivienda, canalizaciones y fibra óptica.",
  alternates: { canonical: "/ict" },
};

export default function IctPage() {
  return <ModuleIndex category="ict" title="Calculadoras de telecomunicaciones (ICT)" />;
}
