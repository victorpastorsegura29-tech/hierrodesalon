// Las piezas encima de la foto: un lienzo transparente que las dibuja con la
// misma perspectiva que la cámara, a su tamaño y con la luz de su sitio.

import * as THREE from "three";
import type { CameraMesh } from "@/lib/pared/usdz";
import type { SpotLight } from "@/lib/pared/luz";
import { onWall, wallAxes, dot, type Lens, type Spot, type WallPose } from "@/lib/pared/plano";
import { buildModel, roomLight, whiteOnWall, type PieceModel } from "../escena";
import type { PieceBox } from "../piezas";

/** Trozo de la foto que se ve, en píxeles de la foto. */
export interface PhotoWindow {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayerPiece {
  id: string;
  /** Dónde está el centro de la pieza, en la foto. */
  spot: Spot;
  light: SpotLight;
  /** Lo que ocupa en la pared desde ese punto, en metros. */
  box: PieceBox;
}

export interface LayerFrame {
  pose: WallPose;
  pieces: readonly LayerPiece[];
  window: PhotoWindow;
  /** Tamaño del lienzo, en píxeles de pantalla. */
  size: { width: number; height: number };
}

/** Puntos por píxel de pantalla y puntos en total: más no se nota y gasta memoria. */
const MAX_RATIO = 3;
const MAX_POINTS = 5_000_000;
/** Lo que se espera a que vuelva solo un lienzo que el navegador ha soltado. */
const COMES_BACK_MS = 1200;
/** Al guardar se pinta más grande y luego se encoge, para que las líneas finas salgan enteras. */
const SAVE = { scale: 3, side: 4096, points: 12_000_000 };

export class PieceLayer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera();
  private room: THREE.Texture;
  /** Luz de lo blanco en la habitación de mentira: la de la foto se cuenta a partir de ella. */
  private readonly white: THREE.Color;
  private readonly models = new Map<string, PieceModel>();
  private last: LayerFrame | null = null;
  private waiting = 0;
  private closed = false;

  /**
   * `onGone`: el navegador ha soltado el lienzo (en el iPhone, al abrir la cámara
   * o cambiar de aplicación) y no lo ha devuelto: hay que hacer otra capa. Lanza
   * un error si no se puede dibujar en 3D.
   */
  constructor(
    host: HTMLElement,
    private readonly lens: Lens,
    onGone: () => void,
  ) {
    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.room = roomLight(this.renderer);
    this.white = whiteOnWall(this.renderer, this.room);
    this.scene.environment = this.room;
    this.camera.matrixAutoUpdate = false;
    const canvas = this.renderer.domElement;
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      if (!this.closed) this.waiting = window.setTimeout(onGone, COMES_BACK_MS);
    });
    canvas.addEventListener("webglcontextrestored", () => {
      window.clearTimeout(this.waiting);
      if (this.closed) return;
      // Los dibujos se vuelven a subir solos; la luz de la habitación, que se hizo ahí dentro, no.
      this.room.dispose();
      this.room = roomLight(this.renderer);
      this.scene.environment = this.room;
      this.restore();
    });
    host.append(canvas);
  }

  /** Pone una pieza o cambia la que había con ese nombre. */
  async load(id: string, meshes: readonly CameraMesh[]) {
    const model = await buildModel(meshes);
    if (this.closed) return model.dispose();
    this.drop(id);
    model.group.visible = false;
    this.models.set(id, model);
    this.scene.add(model.group);
  }

  drop(id: string) {
    const model = this.models.get(id);
    if (!model) return;
    this.scene.remove(model.group);
    model.dispose();
    this.models.delete(id);
  }

  draw(frame: LayerFrame) {
    this.last = frame;
    const { width, height } = frame.size;
    if (width < 1 || height < 1) return;
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_RATIO, Math.sqrt(MAX_POINTS / (width * height)));
    this.paint(frame, Math.round(width * ratio), Math.round(height * ratio));
  }

  /** Las piezas de un trozo de la foto, para pintarlas encima al guardarla. Vale hasta la siguiente vez que se dibuje. */
  piece(frame: Omit<LayerFrame, "size">): HTMLCanvasElement {
    // Sin esto se guardaría la foto sola, sin nada puesto.
    if (this.renderer.getContext().isContextLost()) throw new Error("El navegador ha soltado el lienzo de las piezas");
    const { width, height } = frame.window;
    const scale = Math.min(SAVE.scale, SAVE.side / Math.max(width, height), Math.sqrt(SAVE.points / (width * height)));
    this.paint(frame, Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    return this.renderer.domElement;
  }

  /** Vuelve a lo que se veía. */
  restore() {
    if (this.last) this.draw(this.last);
  }

  dispose() {
    this.closed = true;
    window.clearTimeout(this.waiting);
    for (const id of [...this.models.keys()]) this.drop(id);
    this.room.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private paint({ pose, pieces, window: seen }: Omit<LayerFrame, "size">, width: number, height: number) {
    const canvas = this.renderer.domElement;
    if (canvas.width !== width || canvas.height !== height) this.renderer.setSize(width, height, false);
    this.aim(pose, seen);
    const axes = wallAxes(pose);
    for (const model of this.models.values()) model.group.visible = false;
    for (const { id, spot, light, box } of pieces) {
      const model = this.models.get(id);
      const at = onWall(this.lens, pose, spot);
      if (!model || !at) continue;
      model.group.visible = true;
      model.group.position.set(dot(at, axes.right) + pose.depthM * axes.right[2], dot(at, axes.up) + pose.depthM * axes.up[2], 0);
      // La luz se ha medido desde el centro de lo que ocupa, y las medidas de la pieza no siempre salen de ahí.
      const [across, along] = [(light.slope[0] * 2) / (box.right - box.left), (light.slope[1] * 2) / (box.top - box.bottom)];
      const start = 1 - (across * (box.left + box.right) + along * (box.bottom + box.top)) / 2;
      model.light.color.setRGB((light.white[0] * start) / this.white.r, (light.white[1] * start) / this.white.g, (light.white[2] * start) / this.white.b, THREE.LinearSRGBColorSpace);
      model.light.slope.set(across / start, along / start);
    }
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * La pared no se mueve: es el plano z = 0, con X a la derecha e Y hacia arriba,
   * y así la luz de la habitación viene siempre de arriba. Se mueve la cámara.
   */
  private aim(pose: WallPose, { x, y, width, height }: PhotoWindow) {
    const { right, up, out } = wallAxes(pose);
    // Ejes de la cámara y su sitio, vistos desde la pared.
    this.camera.matrix.set(right[0], right[1], right[2], right[2] * pose.depthM, up[0], up[1], up[2], up[2] * pose.depthM, out[0], out[1], out[2], out[2] * pose.depthM, 0, 0, 0, 1);
    this.camera.matrixWorldNeedsUpdate = true;
    const near = Math.max(0.01, pose.depthM * 0.05);
    const far = pose.depthM * 60;
    const scale = near / this.lens.focalPx;
    const [cx, cy] = [this.lens.width / 2, this.lens.height / 2];
    this.camera.projectionMatrix.makePerspective((x - cx) * scale, (x + width - cx) * scale, (cy - y) * scale, (cy - y - height) * scale, near, far);
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
  }
}
