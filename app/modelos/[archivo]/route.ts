import { gzipSync } from "node:zlib";
import { parseDxf } from "@/lib/planos/dxf";
import { analyzeBuilding } from "@/lib/planos/edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { packPreview, previewPaths } from "@/lib/planos/portada";

export const dynamic = "force-static";

export function generateStaticParams() {
  return Object.values(previewPaths).map(path => ({ archivo: path.split("/").pop()! }));
}

export async function GET(_: Request, { params }: { params: Promise<{ archivo: string }> }) {
  const { archivo } = await params;
  const plan = EXAMPLE_PLANS.find(item => item.id === "piso")!;
  const block = EXAMPLE_BUILDINGS.find(item => item.id === "edificio")!;
  const id = previewPaths.piso.endsWith("/" + archivo) ? "piso" : "edificio";
  const name = id === "piso" ? plan.fileName : block.fileName;
  const source = parseDxf(id === "piso" ? exampleDxf(plan) : exampleBuildingDxf(block));
  const bytes = packPreview(id, analyzeBuilding([{ name, source }]));
  return new Response(new Uint8Array(gzipSync(bytes)), { headers: { "Content-Type": "application/octet-stream" } });
}
