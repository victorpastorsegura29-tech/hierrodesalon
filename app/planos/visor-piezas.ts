// Piezas del modelo 3D que no son tubos: suelo, techo, muros, huecos,
// mecanismos, rótulos y los puntos de color que se ven desde lejos.
// Todo sale de la escena ya preparada en /lib/planos/escena.ts.

import * as THREE from "three";
import type { PlanAnalysis } from "@/lib/planos/analizar";
import type { PlanScene, PointScene, UprightPanel, WallFace } from "@/lib/planos/escena";
import { formatNumber } from "@/lib/formato";
import { circuitColor, pointColor } from "./colores";

/** Pasa del plano (x, y) y una altura al espacio 3D: la Y del plano es la profundidad. */
export type Placer = (x: number, y: number, h: number) => THREE.Vector3;

/** Lleva la cuenta de lo que hay que liberar al desmontar la escena. */
export type Tracker = <T extends { dispose: () => void }>(item: T) => T;

export interface Palette {
  dark: boolean;
  foreground: THREE.Color;
  mutedForeground: THREE.Color;
  card: THREE.Color;
  primary: THREE.Color;
  /** Suelo de baldosa (cocinas, baños y resto de estancias sin clasificar). */
  floor: THREE.Color;
  /** Suelo de madera (salón, dormitorios y pasillos). */
  wood: THREE.Color;
  wall: THREE.Color;
  footprint: THREE.Color;
  /** Remate de los muros visto desde arriba: el corte de la maqueta. */
  cap: THREE.Color;
  threshold: THREE.Color;
  ceiling: THREE.Color;
  glass: THREE.Color;
  leaf: THREE.Color;
}

/** Lee un color de la hoja de estilos (para seguir el tema claro u oscuro). */
function themeColor(name: string, fallback: string): THREE.Color {
  const value = typeof window === "undefined" ? "" : getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return new THREE.Color(value || fallback);
}

/** Colores del modelo, sacados del tema de la web. */
export function readPalette(): Palette {
  const foreground = themeColor("--foreground", "#0f172a");
  const card = themeColor("--card", "#ffffff");
  const muted = themeColor("--muted", "#f1f5f9");
  const primary = themeColor("--primary", "#1d4ed8");
  const mutedForeground = themeColor("--muted-foreground", "#475569");
  const dark = card.getHSL({ h: 0, s: 0, l: 0 }).l < 0.4;
  return {
    dark,
    foreground,
    mutedForeground,
    card,
    primary,
    floor: dark ? muted.clone().lerp(foreground, 0.12) : new THREE.Color("#e6eaf0"),
    wood: dark ? new THREE.Color("#6a5846") : new THREE.Color("#dfceb6"),
    wall: dark ? card.clone().lerp(foreground, 0.3) : new THREE.Color("#fbfbfc"),
    footprint: dark ? new THREE.Color("#060a14") : mutedForeground.clone().lerp(foreground, 0.35),
    cap: dark ? card.clone().lerp(foreground, 0.62) : mutedForeground.clone().lerp(foreground, 0.3),
    threshold: dark ? muted.clone().lerp(foreground, 0.16) : muted.clone().lerp(mutedForeground, 0.22),
    ceiling: dark ? card.clone().lerp(foreground, 0.16) : new THREE.Color("#ffffff"),
    glass: new THREE.Color(dark ? "#7cc4ff" : "#5aa9e6"),
    leaf: dark ? new THREE.Color("#9a7b57") : new THREE.Color("#d9b78c"),
  };
}

// ---------------------------------------------------------------------------
// Suelo y techo
// ---------------------------------------------------------------------------

/** Desenfoque de caja en las dos direcciones, sobre una tabla de `width` × `height`. */
function boxBlur(values: Float32Array, width: number, height: number, radius: number): Float32Array {
  if (radius < 1) return values;
  const pass = (source: Float32Array, horizontal: boolean): Float32Array => {
    const result = new Float32Array(source.length);
    const lines = horizontal ? height : width;
    const count = horizontal ? width : height;
    const stride = horizontal ? 1 : width;
    for (let line = 0; line < lines; line++) {
      const start = horizontal ? line * width : line;
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += source[start + Math.min(count - 1, Math.max(0, i)) * stride];
      for (let i = 0; i < count; i++) {
        result[start + i * stride] = sum / (2 * radius + 1);
        sum += source[start + Math.min(count - 1, i + radius + 1) * stride] - source[start + Math.max(0, i - radius) * stride];
      }
    }
    return result;
  };
  return pass(pass(values, true), false);
}

export interface FloorPieces {
  floor: THREE.Mesh;
  ceiling: THREE.Mesh;
  /** Remate de los muros: solo se ve desde arriba. */
  cap: THREE.Mesh;
  shadow: THREE.Mesh;
}

/** Medidas del dibujo del suelo, en metros: tablas de la tarima y baldosas (solo dibujo). */
const PLANK_WIDTH_M = 0.14;
const PLANK_LENGTH_M = 1.25;
const TILE_M = 0.45;
/** Hasta dónde llega un dintel sobre el paso de su hueco, en metros (solo dibujo). */
const LINTEL_REACH_M = 0.4;

/**
 * Suelo, techo y sombra de apoyo, pintados a partir de la misma cuadrícula con
 * la que se mide: cada estancia de un tono, la huella de los muros, el paso de
 * los huecos, una sombra suave junto a las paredes y la luz de cada punto de luz.
 */
export function buildFloorPieces(analysis: PlanAnalysis, scene: PlanScene, place: Placer, palette: Palette, track: Tracker, maxAnisotropy: number): FloorPieces {
  const { grid, roomIds, inside } = analysis.floor;
  const step = Math.max(1, Math.ceil(Math.max(grid.nx, grid.ny) / 1280));
  const width = Math.ceil(grid.nx / step);
  const height = Math.ceil(grid.ny / step);
  const texel = grid.cell * step;
  const cellAt = (px: number, py: number): number => Math.min(grid.ny - 1, py * step) * grid.nx + Math.min(grid.nx - 1, px * step);

  // Sombra junto a las paredes: cuánto «no estancia» hay alrededor de cada punto.
  const solid = new Float32Array(width * height);
  const covered = new Float32Array(width * height);
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const cell = cellAt(px, py);
      solid[py * width + px] = roomIds[cell] > 0 || scene.threshold[cell] === 1 ? 0 : 1;
      covered[py * width + px] = inside[cell];
    }
  }
  const occlusion = boxBlur(solid, width, height, Math.max(1, Math.round(0.2 / texel)));

  // Luz de cada punto de luz, solo dentro de su estancia.
  const glow = new Float32Array(width * height);
  const glowRadiusM = 2;
  for (const point of scene.points) {
    if (point.kind !== "light") continue;
    const cx = Math.floor((point.position.x - grid.originX) / texel);
    const cy = Math.floor((point.position.y - grid.originY) / texel);
    if (cx < 0 || cy < 0 || cx >= width || cy >= height) continue;
    const room = roomIds[cellAt(cx, cy)];
    const reach = Math.ceil(glowRadiusM / texel);
    for (let py = Math.max(0, cy - reach); py <= Math.min(height - 1, cy + reach); py++) {
      for (let px = Math.max(0, cx - reach); px <= Math.min(width - 1, cx + reach); px++) {
        const gap = Math.hypot(px - cx, py - cy) / reach;
        if (gap >= 1 || roomIds[cellAt(px, py)] !== room) continue;
        glow[py * width + px] += (1 - gap) * (1 - gap);
      }
    }
  }

  /**
   * Pinta una imagen del tamaño de la planta. `detail` es cuántos píxeles de
   * imagen caben en cada celda de la cuadrícula: con más de uno se pueden
   * dibujar las juntas del suelo, que son más finas que una celda.
   */
  const paint = (pick: (index: number, cell: number, x: number, y: number) => [THREE.Color, number] | null, detail = 1): THREE.CanvasTexture => {
    const canvas = document.createElement("canvas");
    const imageWidth = width * detail;
    const imageHeight = height * detail;
    canvas.width = imageWidth;
    canvas.height = imageHeight;
    const context = canvas.getContext("2d")!;
    const image = context.createImageData(imageWidth, imageHeight);
    const pixel = texel / detail;
    for (let fy = 0; fy < imageHeight; fy++) {
      const py = Math.floor(fy / detail);
      for (let fx = 0; fx < imageWidth; fx++) {
        const px = Math.floor(fx / detail);
        const picked = pick(py * width + px, cellAt(px, py), grid.originX + (fx + 0.5) * pixel, grid.originY + (fy + 0.5) * pixel);
        if (!picked) continue;
        const [color, alpha] = picked;
        // La imagen va de arriba abajo; el plano, de abajo arriba.
        const offset = ((imageHeight - 1 - fy) * imageWidth + fx) * 4;
        image.data[offset] = Math.round(THREE.MathUtils.clamp(color.r, 0, 1) * 255);
        image.data[offset + 1] = Math.round(THREE.MathUtils.clamp(color.g, 0, 1) * 255);
        image.data[offset + 2] = Math.round(THREE.MathUtils.clamp(color.b, 0, 1) * 255);
        image.data[offset + 3] = Math.round(alpha * 255);
      }
    }
    context.putImageData(image, 0, 0);
    const texture = track(new THREE.CanvasTexture(canvas));
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, maxAnisotropy);
    return texture;
  };

  // Los colores de las imágenes se calculan tal como se ven (sRGB).
  const srgb = (color: THREE.Color): THREE.Color => color.clone().convertLinearToSRGB();
  const tile = srgb(palette.floor);
  const wood = srgb(palette.wood);
  const footprint = srgb(palette.footprint);
  const threshold = srgb(palette.threshold);
  const shade = srgb(palette.dark ? new THREE.Color("#000000") : palette.foreground);
  const warm = srgb(new THREE.Color("#ffd98a"));
  const working = new THREE.Color();
  // Acabado del suelo de cada estancia: madera donde se vive y baldosa en el resto.
  const wooden = new Set(analysis.rooms.filter((room) => room.type === "living" || room.type === "bedroom" || room.type === "hall").map((room) => room.id));
  const detail = Math.max(1, Math.min(2, Math.floor(2048 / Math.max(width, height))));
  const joint = texel / detail;
  /** Número fijo entre 0 y 1 para cada pareja de enteros: da a cada tabla su tono. */
  const hash = (a: number, b: number): number => {
    const value = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return value - Math.floor(value);
  };
  const plankTone = (x: number, y: number): number => {
    const row = Math.floor(y / PLANK_WIDTH_M);
    // Cada fila de tablas empieza en un sitio distinto, como en una tarima.
    const along = x + hash(row, 7) * PLANK_LENGTH_M;
    const column = Math.floor(along / PLANK_LENGTH_M);
    const inJoint = y - row * PLANK_WIDTH_M < joint || along - column * PLANK_LENGTH_M < joint;
    return (0.95 + hash(row, column) * 0.1) * (inJoint ? 0.86 : 1);
  };
  const tileTone = (x: number, y: number): number => {
    const column = Math.floor(x / TILE_M);
    const row = Math.floor(y / TILE_M);
    return x - column * TILE_M < joint || y - row * TILE_M < joint ? 0.9 : 0.985 + hash(column, row) * 0.03;
  };
  const floorTexture = paint((index, cell, x, y) => {
    const id = roomIds[cell];
    if (id > 0) {
      if (wooden.has(id)) working.copy(wood).multiplyScalar(plankTone(x, y));
      else working.copy(tile).multiplyScalar(tileTone(x, y));
      working.lerp(shade, Math.min(1, occlusion[index] * 2) * (palette.dark ? 0.45 : 0.2));
      working.lerp(warm, Math.min(1, glow[index]) * (palette.dark ? 0.3 : 0.2));
      return [working, 1];
    }
    if (scene.threshold[cell] === 1) return [threshold, 1];
    if (inside[cell] === 1) return [footprint, 1];
    return null;
  }, detail);

  const ceilingColor = srgb(palette.ceiling);
  const ceilingTexture = paint((index, cell) => {
    if (inside[cell] === 0) return null;
    working.copy(ceilingColor).lerp(warm, Math.min(1, glow[index] * 1.6) * (palette.dark ? 0.35 : 0.3));
    return [working, 1];
  });

  // Remate de los muros: su huella, más el paso de los huecos que tienen dintel encima.
  const lintelOver = new Uint8Array(grid.nx * grid.ny);
  for (const face of scene.faces) {
    if (face.fromM <= 0) continue;
    const dx = face.b.x - face.a.x;
    const dy = face.b.y - face.a.y;
    const lengthSq = dx * dx + dy * dy;
    const fromX = Math.max(0, Math.floor((Math.min(face.a.x, face.b.x) - LINTEL_REACH_M - grid.originX) / grid.cell));
    const toX = Math.min(grid.nx - 1, Math.floor((Math.max(face.a.x, face.b.x) + LINTEL_REACH_M - grid.originX) / grid.cell));
    const fromY = Math.max(0, Math.floor((Math.min(face.a.y, face.b.y) - LINTEL_REACH_M - grid.originY) / grid.cell));
    const toY = Math.min(grid.ny - 1, Math.floor((Math.max(face.a.y, face.b.y) + LINTEL_REACH_M - grid.originY) / grid.cell));
    for (let iy = fromY; iy <= toY; iy++) {
      for (let ix = fromX; ix <= toX; ix++) {
        const x = grid.originX + (ix + 0.5) * grid.cell;
        const y = grid.originY + (iy + 0.5) * grid.cell;
        // Solo lo que queda frente al dintel, no más allá de sus puntas.
        const along = lengthSq < 1e-12 ? 0 : ((x - face.a.x) * dx + (y - face.a.y) * dy) / lengthSq;
        if (along < 0 || along > 1) continue;
        if (Math.hypot(x - (face.a.x + dx * along), y - (face.a.y + dy * along)) <= LINTEL_REACH_M) lintelOver[iy * grid.nx + ix] = 1;
      }
    }
  }
  const capColor = srgb(palette.cap);
  const capTexture = paint((_index, cell) => {
    if (inside[cell] === 0 || roomIds[cell] > 0) return null;
    if (scene.threshold[cell] === 1 && lintelOver[cell] === 0) return null;
    return [capColor, 1];
  });

  // Sombra de apoyo: la planta entera, difuminada, un poco por debajo del suelo.
  const spread = boxBlur(covered, width, height, Math.max(1, Math.round(0.45 / texel)));
  const shadowColor = new THREE.Color("#000000");
  const shadowTexture = paint((index) => (spread[index] > 0.004 ? [shadowColor, spread[index] * (palette.dark ? 0.5 : 0.2)] : null));

  const planeWidth = grid.nx * grid.cell;
  const planeHeight = grid.ny * grid.cell;
  const geometry = track(new THREE.PlaneGeometry(planeWidth, planeHeight));
  const center = place(grid.originX + planeWidth / 2, grid.originY + planeHeight / 2, 0);

  const floor = new THREE.Mesh(geometry, track(new THREE.MeshLambertMaterial({ map: floorTexture, alphaTest: 0.5 })));
  floor.rotation.x = -Math.PI / 2;
  floor.position.copy(center);
  floor.receiveShadow = true;

  // El techo solo se pinta por debajo: desde arriba no se ve y deja mirar dentro.
  const ceiling = new THREE.Mesh(geometry, track(new THREE.MeshLambertMaterial({ map: ceilingTexture, alphaTest: 0.5, side: THREE.BackSide })));
  ceiling.rotation.x = -Math.PI / 2;
  ceiling.position.set(center.x, scene.ceilingM, center.z);

  // El remate va un pelo por encima y solo se pinta por arriba.
  const cap = new THREE.Mesh(geometry, track(new THREE.MeshBasicMaterial({ map: capTexture, alphaTest: 0.5 })));
  cap.rotation.x = -Math.PI / 2;
  cap.position.set(center.x, scene.ceilingM + 0.003, center.z);

  const shadow = new THREE.Mesh(geometry, track(new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false })));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(center.x, -0.03, center.z);
  shadow.renderOrder = -1;

  return { floor, ceiling, cap, shadow };
}

// ---------------------------------------------------------------------------
// Muros y huecos
// ---------------------------------------------------------------------------

/** Añade un rectángulo vertical entre dos puntos del plano, con una fila de vértices por altura. */
function addUpright(
  target: { positions: number[]; normals: number[]; colors: number[]; indices: number[] },
  place: Placer,
  a: { x: number; y: number },
  b: { x: number; y: number },
  rows: ReadonlyArray<{ h: number; shade: number }>,
  frontLeft: boolean,
) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-6) return;
  // Normal en planta hacia la izquierda de a→b, llevada al espacio 3D.
  const sign = frontLeft ? 1 : -1;
  const nx = (-dy / length) * sign;
  const nz = (-dx / length) * sign;
  const first = target.positions.length / 3;
  for (const row of rows) {
    for (const end of [a, b]) {
      const position = place(end.x, end.y, row.h);
      target.positions.push(position.x, position.y, position.z);
      target.normals.push(nx, 0, nz);
      target.colors.push(row.shade, row.shade, row.shade);
    }
  }
  for (let row = 0; row + 1 < rows.length; row++) {
    const a0 = first + row * 2;
    const b0 = a0 + 1;
    const a1 = a0 + 2;
    const b1 = a0 + 3;
    if (frontLeft) target.indices.push(a0, b1, b0, a0, a1, b1);
    else target.indices.push(a0, b0, b1, a0, b1, a1);
  }
}

function toGeometry(source: { positions: number[]; normals: number[]; colors: number[]; indices: number[] }): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(source.positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(source.normals, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(source.colors, 3));
  geometry.setIndex(source.indices);
  return geometry;
}

const emptyBuffers = () => ({ positions: [] as number[], normals: [] as number[], colors: [] as number[], indices: [] as number[] });

/** Alto del rodapié, en metros, y cuánto se oscurece respecto a la pared (solo dibujo). */
const BASEBOARD_M = 0.08;
const BASEBOARD_SHADE = 0.6;

export interface WallPieces {
  group: THREE.Group;
  /** Cambia entre «maqueta abierta» (desde fuera se ve el interior) y «por dentro» (todo cerrado). */
  setInterior: (interior: boolean) => void;
  /** Piezas macizas contra las que se puede apuntar con el cursor. */
  solids: () => THREE.Mesh[];
}

/**
 * Muros. Cada cara que da a una estancia solo se pinta por ese lado: desde
 * fuera se ve el interior, como en una maqueta abierta, y las caras que no dan
 * a ninguna estancia (la fachada por fuera) quedan como un velo. Con la cámara
 * dentro de la vivienda todo se pinta macizo y por las dos caras.
 */
export function buildWallPieces(scene: PlanScene, place: Placer, palette: Palette, track: Tracker): WallPieces {
  const facing = emptyBuffers();
  const both = emptyBuffers();
  const none = emptyBuffers();
  const all = emptyBuffers();
  const edges: number[] = [];
  const rowsOf = (face: WallFace): Array<{ h: number; shade: number }> => {
    const tall = face.toM - face.fromM;
    if (face.fromM > 0 || tall < 0.8) return [{ h: face.fromM, shade: 0.9 }, { h: face.toM, shade: 0.94 }];
    // Un poco más oscuro junto al suelo y junto al techo, como la sombra de un rincón.
    const rows = [
      { h: 0.3, shade: 1 },
      { h: face.toM - 0.22, shade: 1 },
      { h: face.toM, shade: 0.88 },
    ];
    // Las caras que dan a una estancia llevan rodapié: una franja más oscura pegada al suelo.
    if (face.side === "none") return [{ h: 0, shade: 0.74 }, ...rows];
    return [{ h: 0, shade: BASEBOARD_SHADE }, { h: BASEBOARD_M, shade: BASEBOARD_SHADE }, { h: BASEBOARD_M + 0.002, shade: 0.86 }, ...rows];
  };
  for (const face of scene.faces) {
    const target = face.side === "both" ? both : face.side === "none" ? none : facing;
    addUpright(target, place, face.a, face.b, rowsOf(face), face.side !== "right");
    addUpright(all, place, face.a, face.b, [{ h: face.fromM, shade: 1 }, { h: face.toM, shade: 1 }], true);
    const low = [place(face.a.x, face.a.y, face.fromM), place(face.b.x, face.b.y, face.fromM)];
    const high = [place(face.a.x, face.a.y, face.toM), place(face.b.x, face.b.y, face.toM)];
    edges.push(low[0].x, low[0].y, low[0].z, low[1].x, low[1].y, low[1].z, high[0].x, high[0].y, high[0].z, high[1].x, high[1].y, high[1].z);
  }

  const group = new THREE.Group();
  const solidMaterial = (side: THREE.Side) => track(new THREE.MeshLambertMaterial({ color: palette.wall, vertexColors: true, side }));
  const veilMaterial = (side: THREE.Side) =>
    track(new THREE.MeshBasicMaterial({ color: palette.dark ? palette.foreground : palette.mutedForeground, transparent: true, opacity: palette.dark ? 0.07 : 0.09, side, depthWrite: false }));

  const facingGeometry = track(toGeometry(facing));
  const facingMaterial = solidMaterial(THREE.FrontSide);
  const facingMesh = new THREE.Mesh(facingGeometry, facingMaterial);
  // La misma cara vista por detrás: solo un velo.
  const facingVeil = new THREE.Mesh(facingGeometry, veilMaterial(THREE.BackSide));
  const bothMesh = new THREE.Mesh(track(toGeometry(both)), solidMaterial(THREE.DoubleSide));
  const noneGeometry = track(toGeometry(none));
  const noneSolid = new THREE.Mesh(noneGeometry, solidMaterial(THREE.DoubleSide));
  const noneVeil = new THREE.Mesh(noneGeometry, veilMaterial(THREE.DoubleSide));
  noneSolid.visible = false;
  for (const veil of [facingVeil, noneVeil]) veil.renderOrder = 2;
  for (const mesh of [facingMesh, bothMesh, noneSolid]) mesh.receiveShadow = true;
  // Para la sombra cuentan todas las caras, también las que desde fuera solo son un velo:
  // una pieza que no se pinta pero sí da sombra.
  const caster = new THREE.Mesh(track(toGeometry(all)), track(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide })));
  caster.castShadow = true;

  const edgeGeometry = track(new THREE.BufferGeometry());
  edgeGeometry.setAttribute("position", new THREE.Float32BufferAttribute(edges, 3));
  const edgeLines = new THREE.LineSegments(edgeGeometry, track(new THREE.LineBasicMaterial({ color: palette.foreground, transparent: true, opacity: palette.dark ? 0.32 : 0.42 })));

  group.add(facingMesh, facingVeil, bothMesh, noneSolid, noneVeil, caster, edgeLines);

  let interior = false;
  return {
    group,
    setInterior(next) {
      if (next === interior) return;
      interior = next;
      facingMaterial.side = next ? THREE.DoubleSide : THREE.FrontSide;
      facingMaterial.needsUpdate = true;
      facingVeil.visible = !next;
      noneVeil.visible = !next;
      noneSolid.visible = next;
      // Por dentro las aristas de arriba coinciden con el techo y parpadean: sobran.
      edgeLines.visible = !next;
    },
    solids: () => (interior ? [facingMesh, bothMesh, noneSolid] : [facingMesh, bothMesh]),
  };
}

/** Grosor con el que se dibuja la hoja de una puerta y altura de su maneta, en metros (solo dibujo). */
const LEAF_THICKNESS_M = 0.04;
const HANDLE_HEIGHT_M = 1.05;

/** Vidrios de los huecos de fachada y hojas de las puertas. */
/** Hoja de puerta dibujada, con lo necesario para saber si tapa lo que se mira y poder aclararla. */
export interface DoorPiece {
  a: { x: number; y: number };
  b: { x: number; y: number };
  /** Altura hasta la que llega, en metros. */
  toM: number;
  /** Cuánto se ve ahora: 1 = maciza. */
  opacity: number;
  setOpacity(opacity: number): void;
}

export function buildOpeningPieces(scene: PlanScene, place: Placer, palette: Palette, track: Tracker): { group: THREE.Group; doors: DoorPiece[] } {
  const group = new THREE.Group();
  const doors: DoorPiece[] = [];
  const quads = (panels: UprightPanel[]): THREE.BufferGeometry => {
    const buffers = emptyBuffers();
    for (const panel of panels) addUpright(buffers, place, panel.a, panel.b, [{ h: 0, shade: 1 }, { h: panel.toM, shade: 1 }], true);
    return track(toGeometry(buffers));
  };
  if (scene.glass.length > 0) {
    const glass = new THREE.Mesh(quads(scene.glass), track(new THREE.MeshBasicMaterial({ color: palette.glass, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false })));
    glass.renderOrder = 3;
    group.add(glass);
    // Marco: el contorno de cada vidrio.
    const frame: number[] = [];
    for (const panel of scene.glass) {
      const corners = [place(panel.a.x, panel.a.y, 0), place(panel.b.x, panel.b.y, 0), place(panel.b.x, panel.b.y, panel.toM), place(panel.a.x, panel.a.y, panel.toM)];
      corners.forEach((corner, index) => {
        const next = corners[(index + 1) % 4];
        frame.push(corner.x, corner.y, corner.z, next.x, next.y, next.z);
      });
    }
    const frameGeometry = track(new THREE.BufferGeometry());
    frameGeometry.setAttribute("position", new THREE.Float32BufferAttribute(frame, 3));
    group.add(new THREE.LineSegments(frameGeometry, track(new THREE.LineBasicMaterial({ color: palette.glass, transparent: true, opacity: 0.85 }))));
  }
  if (scene.leaves.length > 0) {
    // Cada hoja lleva sus propios materiales, siempre con transparencia
    // activada: así se puede aclarar una sola sin recompilar nada.
    const woodOf = () => track(new THREE.MeshStandardMaterial({ color: palette.leaf, roughness: 0.6, metalness: 0, transparent: true }));
    const metalOf = () => track(new THREE.MeshStandardMaterial({ color: "#c3c8d0", roughness: 0.35, metalness: 0.25, transparent: true }));
    const lever = track(new THREE.BoxGeometry(0.11, 0.018, 0.018));
    const spindle = track(new THREE.BoxGeometry(0.02, 0.02, LEAF_THICKNESS_M + 0.09));
    // El canto libre de la hoja es el que queda más lejos de los muros.
    const walls = scene.faces.filter((face) => face.fromM <= 0);
    const gapToWalls = (point: { x: number; y: number }): number => {
      let best = Infinity;
      for (const face of walls) {
        const dx = face.b.x - face.a.x;
        const dy = face.b.y - face.a.y;
        const lengthSq = dx * dx + dy * dy;
        const along = lengthSq < 1e-12 ? 0 : THREE.MathUtils.clamp(((point.x - face.a.x) * dx + (point.y - face.a.y) * dy) / lengthSq, 0, 1);
        best = Math.min(best, Math.hypot(point.x - (face.a.x + dx * along), point.y - (face.a.y + dy * along)));
      }
      return best;
    };
    for (const leaf of scene.leaves) {
      const a = place(leaf.a.x, leaf.a.y, 0);
      const b = place(leaf.b.x, leaf.b.y, 0);
      const length = a.distanceTo(b);
      if (length < 0.25) continue;
      const door = new THREE.Group();
      door.position.set((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
      // El eje X de la pieza va de un canto al otro de la hoja.
      door.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
      const wood = woodOf();
      const metal = metalOf();
      const panel = new THREE.Mesh(track(new THREE.BoxGeometry(length, leaf.toM, LEAF_THICKNESS_M)), wood);
      panel.position.y = leaf.toM / 2;
      panel.castShadow = true;
      panel.receiveShadow = true;
      door.add(panel);
      // Maneta a los dos lados, junto al canto libre.
      const free = gapToWalls(leaf.b) >= gapToWalls(leaf.a) ? 1 : -1;
      const at = free * (length / 2 - 0.09);
      const height = Math.min(HANDLE_HEIGHT_M, leaf.toM - 0.2);
      const axle = new THREE.Mesh(spindle, metal);
      axle.position.set(at, height, 0);
      door.add(axle);
      for (const face of [1, -1]) {
        const grip = new THREE.Mesh(lever, metal);
        grip.position.set(at - free * 0.045, height, face * (LEAF_THICKNESS_M / 2 + 0.04));
        door.add(grip);
      }
      group.add(door);
      doors.push({
        a: leaf.a,
        b: leaf.b,
        toM: leaf.toM,
        opacity: 1,
        setOpacity(opacity) {
          this.opacity = opacity;
          for (const material of [wood, metal]) {
            material.opacity = opacity;
            // Casi transparente no tapa lo que tiene detrás.
            material.depthWrite = opacity > 0.98;
          }
        },
      });
    }
  }
  return { group, doors };
}

// ---------------------------------------------------------------------------
// Mecanismos
// ---------------------------------------------------------------------------

/** Medidas con las que se dibujan los mecanismos, en metros (solo dibujo). */
const PLATE_M = 0.082;
const BOX_DEPTH_M = 0.032;
const PANEL_HEIGHT_M = 0.42;
const PANEL_DEPTH_M = 0.1;
/** Ancho de un interruptor automático en el cuadro (un módulo de carril). */
const BREAKER_WIDTH_M = 0.018;

export interface MechanismKit {
  build: (point: PointScene) => THREE.Group;
}

/** Fábrica de mecanismos: comparte geometrías y materiales entre todos. */
export function createMechanismKit(place: Placer, palette: Palette, track: Tracker, colorOfCircuit: (id: string) => string): MechanismKit {
  const standard = (color: THREE.ColorRepresentation, roughness = 0.45) => track(new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 }));
  const white = standard(palette.dark ? "#e8eaf0" : "#fbfbfc", 0.38);
  const offWhite = standard(palette.dark ? "#cfd4de" : "#e9ebf0", 0.5);
  const dark = standard("#1c2333", 0.6);
  const body = standard(palette.dark ? "#aeb6c6" : "#dfe3ea", 0.55);
  const smoked = track(new THREE.MeshStandardMaterial({ color: "#2a3246", roughness: 0.2, metalness: 0, transparent: true, opacity: 0.72 }));
  const lamp = track(new THREE.MeshBasicMaterial({ color: "#ffe6ad" }));
  const accents = new Map<string, THREE.MeshBasicMaterial>();
  const accent = (color: string) => {
    let material = accents.get(color);
    if (!material) {
      material = track(new THREE.MeshBasicMaterial({ color }));
      accents.set(color, material);
    }
    return material;
  };

  const box = (width: number, height: number, depth: number) => track(new THREE.BoxGeometry(width, height, depth));
  /** Disco que mira hacia fuera de la pared. */
  const disc = (radius: number, depth: number, sides = 24) => {
    const geometry = track(new THREE.CylinderGeometry(radius, radius, depth, sides));
    geometry.rotateX(Math.PI / 2);
    return geometry;
  };
  const plate = box(PLATE_M, PLATE_M, BOX_DEPTH_M);
  const well = disc(0.0205, 0.002);
  const hole = disc(0.0024, 0.0024, 10);
  const rocker = box(0.056, 0.056, 0.007);
  const strip = box(0.05, 0.005, 0.002);
  const screen = box(0.044, 0.03, 0.002);
  const port = box(0.016, 0.014, 0.003);
  const rose = track(new THREE.CylinderGeometry(0.062, 0.062, 0.014, 28));
  const diffuser = track(new THREE.SphereGeometry(0.046, 20, 10));
  const charger = box(0.2, 0.3, 0.11);
  const breaker = box(BREAKER_WIDTH_M - 0.002, 0.07, 0.012);
  const lever = box(0.007, 0.016, 0.008);

  const part = (group: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };

  /** Caja de superficie con su marca del color del circuito. */
  const wallBox = (group: THREE.Group, point: PointScene) => {
    part(group, plate, white, 0, 0, BOX_DEPTH_M / 2);
    part(group, strip, accent(point.circuitId ? colorOfCircuit(point.circuitId) : pointColor(point.kind)), 0, -0.033, BOX_DEPTH_M + 0.001);
  };

  const build = (point: PointScene): THREE.Group => {
    const group = new THREE.Group();
    group.position.copy(place(point.position.x, point.position.y, point.position.h));
    if (point.facing) group.rotation.y = Math.atan2(point.facing.x, -point.facing.y);
    const front = BOX_DEPTH_M;

    switch (point.kind) {
      case "light": {
        part(group, rose, white, 0, -0.007, 0);
        const bulb = part(group, diffuser, lamp, 0, -0.016, 0);
        bulb.scale.y = 0.5;
        break;
      }
      case "panel": {
        const width = point.widthM ?? 0.3;
        part(group, track(new THREE.BoxGeometry(width, PANEL_HEIGHT_M, PANEL_DEPTH_M)), body, 0, 0, PANEL_DEPTH_M / 2);
        // Una fila de interruptores, cada uno con la maneta del color de su circuito.
        const count = point.circuitIds.length;
        const row = Math.min(width - 0.05, Math.max(count, 4) * BREAKER_WIDTH_M + 0.02);
        part(group, track(new THREE.BoxGeometry(row, 0.1, 0.004)), dark, 0, 0.03, PANEL_DEPTH_M + 0.002);
        point.circuitIds.forEach((id, index) => {
          const x = (index - (count - 1) / 2) * BREAKER_WIDTH_M;
          part(group, breaker, white, x, 0.03, PANEL_DEPTH_M + 0.008);
          part(group, lever, accent(colorOfCircuit(id)), x, 0.036, PANEL_DEPTH_M + 0.017);
        });
        part(group, track(new THREE.BoxGeometry(width - 0.03, PANEL_HEIGHT_M - 0.06, 0.006)), smoked, 0, 0, PANEL_DEPTH_M + 0.026);
        break;
      }
      case "switch": {
        wallBox(group, point);
        const key = part(group, rocker, offWhite, 0, 0.003, front + 0.003);
        key.rotation.x = 0.07;
        break;
      }
      case "telecom": {
        wallBox(group, point);
        part(group, port, dark, 0, 0.004, front + 0.001);
        break;
      }
      case "automation": {
        wallBox(group, point);
        part(group, screen, dark, 0, 0.006, front + 0.001);
        break;
      }
      case "ev": {
        part(group, charger, body, 0, 0, 0.055);
        part(group, track(new THREE.BoxGeometry(0.12, 0.012, 0.003)), accent("#22c55e"), 0, 0.09, 0.111);
        break;
      }
      default: {
        // Bases de enchufe de todo tipo (uso general, cocina, lavadora, aire…).
        wallBox(group, point);
        part(group, well, offWhite, 0, 0.003, front + 0.001);
        part(group, hole, dark, -0.0095, 0.003, front + 0.0015);
        part(group, hole, dark, 0.0095, 0.003, front + 0.0015);
      }
    }
    return group;
  };

  return { build };
}

// ---------------------------------------------------------------------------
// Puntos de color que se ven desde lejos
// ---------------------------------------------------------------------------

export interface FarDots {
  object: THREE.Points;
  /** Opacidad de cada punto (0 = oculto), en el mismo orden que `scene.points`. */
  setVisibility: (alpha: (point: PointScene) => number) => void;
}

/**
 * Un punto de color por mecanismo, de tamaño fijo en pantalla. Se desvanece
 * cuando el mecanismo de verdad ya se ve más grande que el punto.
 */
export function buildFarDots(
  scene: PlanScene,
  place: Placer,
  palette: Palette,
  track: Tracker,
  shared: { viewportHeight: { value: number }; pixelRatio: { value: number } },
): FarDots {
  const count = scene.points.length;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const alphas = new Float32Array(count).fill(1);
  const color = new THREE.Color();
  scene.points.forEach((point, index) => {
    // Un poco separado de la pared o del techo, para que no lo tape el mecanismo.
    const out = point.facing ? 0.05 : 0;
    const position = place(point.position.x + (point.facing?.x ?? 0) * out, point.position.y + (point.facing?.y ?? 0) * out, point.position.h - (point.kind === "light" ? 0.05 : 0));
    positions.set([position.x, position.y, position.z], index * 3);
    color.set(point.kind === "panel" ? (palette.dark ? "#e2e8f0" : "#0f172a") : pointColor(point.kind));
    colors.set([color.r, color.g, color.b], index * 3);
    sizes[index] = point.kind === "panel" ? 12 : 8.5;
  });
  const geometry = track(new THREE.BufferGeometry());
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  const alphaAttribute = new THREE.BufferAttribute(alphas, 1);
  geometry.setAttribute("aAlpha", alphaAttribute);
  const material = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uViewportHeight: shared.viewportHeight,
        uPixelRatio: shared.pixelRatio,
        uRing: { value: palette.card.clone() },
        uRealSize: { value: PLATE_M },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        uniform float uViewportHeight;
        uniform float uPixelRatio;
        uniform float uRealSize;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 viewPosition = modelViewMatrix * vec4( position, 1.0 );
          gl_Position = projectionMatrix * viewPosition;
          float depth = max( 0.0001, - viewPosition.z );
          float metersPerPixel = depth * 2.0 / ( projectionMatrix[ 1 ][ 1 ] * uViewportHeight );
          // Cuando el mecanismo ya se ve más grande que el punto, el punto sobra.
          float realPx = uRealSize / metersPerPixel;
          vAlpha = aAlpha * ( 1.0 - smoothstep( aSize * 1.1, aSize * 2.6, realPx ) );
          gl_PointSize = aSize * uPixelRatio;
          vColor = aColor;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uRing;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float reach = length( gl_PointCoord - 0.5 ) * 2.0;
          if ( reach > 1.0 || vAlpha < 0.02 ) discard;
          vec3 color = mix( vColor, uRing, smoothstep( 0.62, 0.74, reach ) );
          gl_FragColor = vec4( color, vAlpha * smoothstep( 1.0, 0.88, reach ) );
          #include <colorspace_fragment>
        }`,
    }),
  );
  const object = new THREE.Points(geometry, material);
  object.renderOrder = 6;
  object.frustumCulled = false;
  return {
    object,
    setVisibility(alpha) {
      scene.points.forEach((point, index) => {
        alphas[index] = alpha(point);
      });
      alphaAttribute.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------------------
// Rótulos y luces
// ---------------------------------------------------------------------------

/** Rótulo de una estancia: un cartel que siempre mira a la cámara. */
export function buildRoomLabel(title: string, subtitle: string, palette: Palette, track: Tracker): THREE.Sprite {
  const canvas = document.createElement("canvas");
  const scale = 2;
  canvas.width = 512 * scale;
  canvas.height = 128 * scale;
  const context = canvas.getContext("2d")!;
  context.scale(scale, scale);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineJoin = "round";
  // Un borde del color del suelo alrededor de las letras, para que se lean encima de los tubos.
  const halo = `#${palette.floor.clone().convertLinearToSRGB().getHexString()}`;
  const draw = (text: string, font: string, color: THREE.Color, y: number) => {
    context.font = font;
    context.strokeStyle = halo;
    context.lineWidth = 7;
    context.strokeText(text, 256, y, 500);
    context.fillStyle = `#${color.clone().convertLinearToSRGB().getHexString()}`;
    context.fillText(text, 256, y, 500);
  };
  draw(title, "600 40px system-ui, sans-serif", palette.foreground, 44);
  draw(subtitle, "400 32px system-ui, sans-serif", palette.mutedForeground, 96);
  const texture = track(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true })));
  sprite.renderOrder = 10;
  return sprite;
}

export interface RoomLabels {
  group: THREE.Group;
  /** Ajusta el tamaño de los rótulos a la distancia: de lejos se leen igual y de cerca no estorban. */
  layout: (camera: THREE.PerspectiveCamera, viewportWidth: number, viewportHeight: number) => void;
}

/** Ancho de un rótulo en pantalla, en píxeles: con 168 su letra queda de unos 13 px. En pantallas estrechas, algo menos. */
const LABEL_WIDTH_PX = { min: 104, max: 168, share: 0.2 };
/** Con la cámara muy lejos, un rótulo no pasa de esta parte del ancho de la planta. */
const LABEL_PLAN_SHARE = 0.42;

/** Rótulos de todas las estancias, sobre el suelo. */
export function buildRoomLabels(analysis: PlanAnalysis, place: Placer, palette: Palette, track: Tracker): RoomLabels {
  const group = new THREE.Group();
  const sprites: THREE.Sprite[] = [];
  let left = Infinity;
  let right = -Infinity;
  let near = Infinity;
  let far = -Infinity;
  for (const room of analysis.rooms) {
    const sprite = buildRoomLabel(room.name, `${formatNumber(room.areaM2, 2)} m²`, palette, track);
    sprite.position.copy(place(room.center.x, room.center.y, 0.05));
    sprites.push(sprite);
    group.add(sprite);
    left = Math.min(left, room.min.x);
    right = Math.max(right, room.max.x);
    near = Math.min(near, room.min.y);
    far = Math.max(far, room.max.y);
  }
  const widest = Math.max(2.2, Math.max(right - left, far - near) * LABEL_PLAN_SHARE);
  const forward = new THREE.Vector3();
  const offset = new THREE.Vector3();
  return {
    group,
    layout(camera, viewportWidth, viewportHeight) {
      const widthPx = THREE.MathUtils.clamp(viewportWidth * LABEL_WIDTH_PX.share, LABEL_WIDTH_PX.min, LABEL_WIDTH_PX.max);
      const metersPerPixelAtOne = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / viewportHeight;
      camera.getWorldDirection(forward);
      for (const sprite of sprites) {
        const depth = Math.max(0.1, offset.subVectors(sprite.position, camera.position).dot(forward));
        const width = Math.min(widest, widthPx * depth * metersPerPixelAtOne);
        sprite.scale.set(width, width / 4, 1);
      }
    },
  };
}

/** Halo cálido bajo cada punto de luz. */
export function buildLightHalos(scene: PlanScene, place: Placer, palette: Palette, track: Tracker): { group: THREE.Group; byPoint: Map<number, THREE.Sprite> } {
  const group = new THREE.Group();
  const byPoint = new Map<number, THREE.Sprite>();
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "rgba(255, 221, 150, 0.95)");
  gradient.addColorStop(0.25, "rgba(255, 214, 130, 0.45)");
  gradient.addColorStop(1, "rgba(255, 210, 120, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  const texture = track(new THREE.CanvasTexture(canvas));
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = track(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, opacity: palette.dark ? 0.75 : 0.6 }));
  for (const point of scene.points) {
    if (point.kind !== "light") continue;
    const halo = new THREE.Sprite(material);
    halo.position.copy(place(point.position.x, point.position.y, point.position.h - 0.04));
    halo.scale.set(0.7, 0.7, 1);
    halo.renderOrder = 4;
    group.add(halo);
    byPoint.set(point.id, halo);
  }
  return { group, byPoint };
}

/** Color con el que se dibuja un circuito de la escena. */
export function sceneCircuitColor(scene: PlanScene, id: string): string {
  const circuit = scene.circuits.find((item) => item.id === id);
  return circuitColor(circuit ? circuit.code : id);
}
