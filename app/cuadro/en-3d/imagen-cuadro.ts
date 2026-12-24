// «Guardar imagen» del cuadro en 3D: lo que se ve, con sus rótulos, en la misma
// lámina que la de los planos (nombre, colores de los cables y la empresa).

import { composeImage, type ImageText } from "@/app/planos/visor/imagen";
import type { PanelShot } from "./motor";

const TONES = {
  day: { back: "#ffffff", line: "#c9cdc4", ink: "#0e1110", muted: "#4f5650" },
  night: { back: "#141816", line: "#3a423d", ink: "#f1f3ee", muted: "#a3aba5" },
} as const;

/** Rótulos de los circuitos encima de la imagen, como se ven en la pantalla. */
function drawChips(shot: PanelShot) {
  const context = shot.picture.getContext("2d");
  if (!context) return;
  const styles = getComputedStyle(document.documentElement);
  const font = styles.getPropertyValue("--font-sans").trim() || "system-ui, sans-serif";
  const colors = shot.night ? TONES.night : TONES.day;
  context.save();
  context.scale(shot.scale, shot.scale);
  context.textAlign = "center";
  context.textBaseline = "alphabetic";
  for (const chip of shot.chips) {
    const strong = chip.tone === "tag" || chip.tone === "alert";
    context.fillStyle = strong ? "#0e1110" : colors.back;
    context.strokeStyle = strong ? "#0e1110" : colors.line;
    context.lineWidth = 1;
    context.beginPath();
    context.roundRect(chip.x + 0.5, chip.y + 0.5, chip.width - 1, chip.height - 1, 5);
    context.fill();
    context.stroke();
    const middle = chip.x + chip.width / 2;
    context.fillStyle = strong ? "#ffffff" : colors.ink;
    context.font = `700 12px ${font}`;
    context.fillText(chip.title, middle, chip.y + (chip.subtitle ? 14 : chip.height / 2 + 4.3));
    if (!chip.subtitle) continue;
    context.fillStyle = strong ? "#ffffff" : colors.muted;
    context.font = `500 11px ${font}`;
    context.fillText(chip.subtitle, middle, chip.y + 27, chip.width - 8);
  }
  context.restore();
}

export async function composePanelImage(shot: PanelShot, info: { caption: string; legend: Array<{ label: string; color: string }> }, text: ImageText): Promise<Blob> {
  await document.fonts?.ready;
  drawChips(shot);
  return composeImage({ ...shot, labels: [], marker: null, measures: { lines: [], marks: [], labels: [] }, scaleBar: null, caption: info.caption, furniture: false, legend: info.legend }, text);
}
