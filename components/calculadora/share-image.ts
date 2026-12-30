"use client";

// Dibuja la imagen para compartir un resultado (1080 × 1350, formato
// vertical de redes y WhatsApp) con los colores de la pantalla del resultado
// y la comparte con el menú del móvil; si el navegador no deja, la descarga.

import type { ShareCard } from "@/lib/compartir/tarjeta";
import { countUse } from "@/lib/medida/cliente";

const WIDTH = 1080;
const HEIGHT = 1350;
const PAD = 88;

const COLORS = {
  background: "#0e1110",
  line: "#29302c",
  text: "#f1f3ee",
  muted: "#a3aba5",
  accent: "#d7f53b",
  ok: "#34d17f",
  bad: "#ff5a4f",
  warn: "#f5a524",
} as const;

function fontVar(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

/** Ajusta el tamaño de letra para que el texto quepa en `maxWidth`. */
function fitSize(context: CanvasRenderingContext2D, text: string, family: string, weight: number, start: number, maxWidth: number): number {
  let size = start;
  context.font = `${weight} ${size}px ${family}`;
  while (size > 24 && context.measureText(text).width > maxWidth) {
    size -= 4;
    context.font = `${weight} ${size}px ${family}`;
  }
  return size;
}

export async function drawShareImage(card: ShareCard): Promise<Blob> {
  await document.fonts?.ready;
  const sans = fontVar("--font-sans", "system-ui, sans-serif");
  const mono = fontVar("--font-mono", "ui-monospace, monospace");
  const display = fontVar("--font-display", "Arial, sans-serif");

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Sin lienzo");

  context.fillStyle = COLORS.background;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  // Rejilla suave de fondo, como la pantalla de un medidor
  context.strokeStyle = "rgba(241,243,238,0.05)";
  context.lineWidth = 1;
  for (let x = 0; x <= WIDTH; x += 54) {
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, HEIGHT);
    context.stroke();
  }
  for (let y = 0; y <= HEIGHT; y += 54) {
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(WIDTH, y);
    context.stroke();
  }
  // Línea flúor arriba
  context.fillStyle = COLORS.accent;
  context.fillRect(0, 0, WIDTH, 12);

  context.textBaseline = "alphabetic";
  let y = PAD + 60;
  context.fillStyle = COLORS.accent;
  context.font = `600 34px ${mono}`;
  context.fillText(card.title.toUpperCase(), PAD, y);

  // La magnitud solo si dice algo distinto del nombre de la calculadora
  if (card.label.toLowerCase() !== card.title.toLowerCase()) {
    y += 74;
    context.fillStyle = COLORS.muted;
    const labelSize = fitSize(context, card.label, sans, 500, 40, WIDTH - 2 * PAD);
    context.font = `500 ${labelSize}px ${sans}`;
    context.fillText(card.label, PAD, y);
  }

  // Cifra grande con su unidad
  y += 230;
  const valueSize = fitSize(context, `${card.value} ${card.unit}`, mono, 700, 220, WIDTH - 2 * PAD);
  context.font = `700 ${valueSize}px ${mono}`;
  context.fillStyle = COLORS.text;
  context.fillText(card.value, PAD, y);
  const valueWidth = context.measureText(card.value).width;
  context.font = `500 ${Math.round(valueSize * 0.36)}px ${mono}`;
  context.fillStyle = COLORS.muted;
  context.fillText(card.unit, PAD + valueWidth + 18, y);

  // Sello
  if (card.stamp && card.stampTone) {
    y += 110;
    const color = COLORS[card.stampTone];
    context.font = `800 46px ${mono}`;
    const width = context.measureText(card.stamp).width + 64;
    context.strokeStyle = color;
    context.lineWidth = 5;
    context.strokeRect(PAD, y - 62, width, 88);
    context.fillStyle = color;
    context.fillText(card.stamp, PAD + 32, y);
  }

  if (card.limitLine) {
    y += 90;
    context.fillStyle = COLORS.muted;
    context.font = `500 32px ${sans}`;
    fitSize(context, card.limitLine, sans, 500, 32, WIDTH - 2 * PAD);
    context.fillText(card.limitLine, PAD, y);
  }

  // Otras cifras, con línea de puntos
  y += 50;
  for (const row of card.rows) {
    y += 70;
    context.font = `500 34px ${sans}`;
    const labelWidth = context.measureText(row.label).width;
    context.font = `700 36px ${mono}`;
    const valueWidthRow = context.measureText(row.value).width;
    context.fillStyle = COLORS.text;
    // Si la cifra es un texto largo y no cabe junto a la etiqueta, va en la
    // línea de encima (a la derecha) en vez de montarse sobre la etiqueta.
    if (labelWidth + 48 + valueWidthRow > WIDTH - 2 * PAD) {
      context.fillText(row.value, WIDTH - PAD - valueWidthRow, y);
      y += 48;
      context.font = `500 34px ${sans}`;
      context.fillStyle = COLORS.muted;
      context.fillText(row.label, PAD, y);
      continue;
    }
    context.fillText(row.value, WIDTH - PAD - valueWidthRow, y);
    context.font = `500 34px ${sans}`;
    context.fillStyle = COLORS.muted;
    context.fillText(row.label, PAD, y);
    context.strokeStyle = "rgba(241,243,238,0.25)";
    context.setLineDash([3, 8]);
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(PAD + labelWidth + 16, y - 8);
    context.lineTo(WIDTH - PAD - valueWidthRow - 16, y - 8);
    context.stroke();
    context.setLineDash([]);
  }

  // Pie con la marca: es la publicidad de la web
  context.fillStyle = COLORS.line;
  context.fillRect(PAD, HEIGHT - PAD - 70, WIDTH - 2 * PAD, 2);
  context.font = `800 44px ${display}`;
  context.fillStyle = COLORS.text;
  context.fillText(card.footer.split(" · ")[0].replace("Calculado con ", ""), PAD, HEIGHT - PAD);
  context.font = `500 28px ${sans}`;
  context.fillStyle = COLORS.muted;
  const rest = card.footer.split(" · ").slice(1).join(" · ");
  context.fillText(rest, WIDTH - PAD - context.measureText(rest).width, HEIGHT - PAD);

  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Sin imagen"))), "image/png"));
}

/** Resultado de compartir, para el aviso. */
export type ShareOutcome = "shared" | "downloaded" | "cancelled";

/** Abre el menú de compartir del móvil con la imagen; si no se puede, la descarga. */
export async function shareImage(card: ShareCard): Promise<ShareOutcome> {
  const blob = await drawShareImage(card);
  const file = new File([blob], card.fileName, { type: "image/png" });
  if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: card.shareText });
      countUse("descargar");
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
      // Si falla por otra cosa, se descarga
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = card.fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  countUse("descargar");
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return "downloaded";
}
