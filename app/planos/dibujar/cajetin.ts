// Lo que se escribe en el cajetín de los planos, para no repetirlo cada vez:
// la empresa y el papel valen para todos; la obra y el promotor, para cada plano.
// Se queda en este dispositivo.

import { z } from "zod";
import { saveLocal } from "@/lib/dispositivo/guardar";
import type { Paper } from "@/lib/planos/lamina/hoja";

export const TITLE_BLOCK_STORAGE_KEY = "instalacalc:planos:cajetin:v1";

/** Planos de los que se recuerda la obra. */
const MAX_PLANS = 60;

const text = z.string().max(200).catch("");
const schema = z.object({
  author: text,
  paper: z.enum(["A4", "A3"]).catch("A4"),
  plans: z.array(z.object({ id: z.string().max(200), site: text, holder: text })).max(MAX_PLANS).catch([]),
});
type Remembered = z.infer<typeof schema>;

export interface TitleBlockData {
  author: string;
  paper: Paper;
  site: string;
  holder: string;
}

function read(): Remembered {
  try {
    const parsed = schema.safeParse(JSON.parse(window.localStorage.getItem(TITLE_BLOCK_STORAGE_KEY) ?? "null"));
    if (parsed.success) return parsed.data;
  } catch {
    // Sin almacén o con un texto estropeado, se empieza de cero.
  }
  return { author: "", paper: "A4", plans: [] };
}

export function rememberedTitleBlock(id: string): TitleBlockData {
  const { author, paper, plans } = read();
  const plan = plans.find((item) => item.id === id);
  return { author, paper, site: plan?.site ?? "", holder: plan?.holder ?? "" };
}

export function rememberTitleBlock(id: string, { author, paper, site, holder }: TitleBlockData): void {
  const others = read().plans.filter((item) => item.id !== id);
  const plans = site.trim() || holder.trim() ? [{ id, site, holder }, ...others] : others;
  saveLocal(TITLE_BLOCK_STORAGE_KEY, JSON.stringify({ author, paper, plans: plans.slice(0, MAX_PLANS) } satisfies Remembered));
}

/** Al borrar un plano se olvida también de quién era. */
export function forgetTitleBlock(id: string): void {
  const known = read();
  if (known.plans.some((item) => item.id === id)) saveLocal(TITLE_BLOCK_STORAGE_KEY, JSON.stringify({ ...known, plans: known.plans.filter((item) => item.id !== id) }));
}
