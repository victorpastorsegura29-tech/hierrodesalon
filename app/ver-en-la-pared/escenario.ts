// La vista previa de una pieza: colgada de una pared, se gira con el dedo, el
// ratón o las flechas. Solo se dibuja cuando algo cambia.

import * as THREE from "three";
import type { CameraMesh } from "@/lib/pared/usdz";
import { buildModel, roomLight, whiteOnWall, type PieceModel } from "./escena";

/** Desde dónde se mira, en radianes: a un lado y desde arriba (o desde abajo, si es negativo). */
export interface Pose {
  yaw: number;
  pitch: number;
}

const FOV = 26;
/** Hasta dónde se gira: la pieza va en una pared. */
const LIMITS = { yaw: 1.15, low: -0.6, high: 0.75 };
/** Parte del lienzo que ocupa la pieza. */
const FILL = 0.74;
const RAD_PER_PX = 0.0085;
/** Puntos por píxel de pantalla: el lienzo es pequeño y solo se pinta al girar. */
const MAX_RATIO = 3;
/** Luz de lo blanco: casi como el papel, para que se vean los relieves. */
const WHITE = 0.86;
/** Lo que se espera a que vuelva solo un lienzo que el navegador ha soltado. */
const COMES_BACK_MS = 1200;
/** Al cambiar de pieza se asienta girando un poco. */
const SETTLE = { turn: 0.32, ms: 620 };

/** Pared lisa con la luz algo más fuerte por arriba. */
function wallTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [4, 128];
  const context = canvas.getContext("2d")!;
  const shade = context.createLinearGradient(0, 0, 0, canvas.height);
  shade.addColorStop(0, "#e9e5dd");
  shade.addColorStop(1, "#d3cec4");
  context.fillStyle = shade;
  context.fillRect(0, 0, canvas.width, canvas.height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class PieceStage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 60);
  private light: THREE.Texture;
  private readonly white: THREE.Color;
  private readonly wall: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly watcher: ResizeObserver;
  private model: PieceModel | null = null;
  private readonly box = new THREE.Box3();
  private home: Pose = { yaw: 0.42, pitch: 0.1 };
  private pose: Pose = { ...this.home };
  private frame = 0;
  private settling = 0;
  private turn = 0;
  private drag: { id: number; x: number; y: number } | null = null;
  private waiting = 0;
  private closed = false;

  /** `onGone`: el navegador ha soltado el lienzo y no lo ha devuelto: hay que hacer otro. Lanza un error si no puede dibujar en 3D. */
  constructor(
    private readonly host: HTMLElement,
    onGone: () => void,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_RATIO));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.light = roomLight(this.renderer);
    this.white = whiteOnWall(this.renderer, this.light);
    this.scene.environment = this.light;
    this.wall = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: wallTexture(), toneMapped: false }));
    this.wall.position.z = -0.0005;
    this.scene.add(this.wall);

    const canvas = this.renderer.domElement;
    canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:pan-y";
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      if (!this.closed) this.waiting = window.setTimeout(onGone, COMES_BACK_MS);
    });
    canvas.addEventListener("webglcontextrestored", () => {
      window.clearTimeout(this.waiting);
      if (this.closed) return;
      // Los dibujos se vuelven a subir solos; la luz de la habitación, que se hizo ahí dentro, no.
      this.light.dispose();
      this.light = roomLight(this.renderer);
      this.scene.environment = this.light;
      this.draw();
    });
    canvas.addEventListener("pointerdown", this.down);
    canvas.addEventListener("pointermove", this.move);
    canvas.addEventListener("pointerup", this.up);
    canvas.addEventListener("pointercancel", this.up);
    host.append(canvas);
    this.watcher = new ResizeObserver(() => this.resize());
    this.watcher.observe(host);
    this.resize();
  }

  /** Cambia la pieza que se ve. */
  async show(meshes: readonly CameraMesh[], home: Pose, settle: boolean) {
    const model = await buildModel(meshes);
    if (this.closed) return model.dispose();
    if (this.model) {
      this.scene.remove(this.model.group);
      this.model.dispose();
    }
    this.model = model;
    model.light.color.setRGB(WHITE / this.white.r, WHITE / this.white.g, WHITE / this.white.b, THREE.LinearSRGBColorSpace);
    this.scene.add(model.group);
    this.box.makeEmpty();
    meshes.forEach((mesh, at) => {
      if (!mesh.picture?.shadow) this.box.expandByObject(model.group.children[at]);
    });
    const changed = home.yaw !== this.home.yaw || home.pitch !== this.home.pitch;
    this.home = home;
    if (settle || changed) this.pose = { ...home };
    this.host.dataset.ready = "true";
    if (settle && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.settling = performance.now();
      this.turn = SETTLE.turn;
    }
    this.draw();
  }

  /** Gira lo que se le diga, en radianes. */
  rotate(yaw: number, pitch: number) {
    this.settling = 0;
    this.turn = 0;
    this.pose = { yaw: THREE.MathUtils.clamp(this.pose.yaw + yaw, -LIMITS.yaw, LIMITS.yaw), pitch: THREE.MathUtils.clamp(this.pose.pitch + pitch, LIMITS.low, LIMITS.high) };
    this.draw();
  }

  dispose() {
    this.closed = true;
    window.clearTimeout(this.waiting);
    cancelAnimationFrame(this.frame);
    this.watcher.disconnect();
    this.model?.dispose();
    this.light.dispose();
    this.wall.material.map?.dispose();
    this.wall.material.dispose();
    this.wall.geometry.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private readonly down = (event: PointerEvent) => {
    if (this.drag || (event.pointerType === "mouse" && event.button !== 0)) return;
    this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    this.renderer.domElement.setPointerCapture(event.pointerId);
  };

  private readonly move = (event: PointerEvent) => {
    if (this.drag?.id !== event.pointerId) return;
    const [dx, dy] = [event.clientX - this.drag.x, event.clientY - this.drag.y];
    this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    this.rotate(-dx * RAD_PER_PX, dy * RAD_PER_PX);
  };

  private readonly up = (event: PointerEvent) => {
    if (this.drag?.id === event.pointerId) this.drag = null;
  };

  private resize() {
    const { clientWidth, clientHeight } = this.host;
    if (clientWidth === 0 || clientHeight === 0) return;
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / clientHeight;
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  private draw() {
    if (this.frame || this.closed) return;
    this.frame = requestAnimationFrame((now) => {
      this.frame = 0;
      if (!this.model) return;
      if (this.settling > 0) {
        const share = Math.min(1, (now - this.settling) / SETTLE.ms);
        this.turn = SETTLE.turn * (1 - share) ** 3;
        if (share >= 1) this.settling = 0;
      }
      this.aim();
      this.renderer.render(this.scene, this.camera);
      if (this.settling > 0) this.draw();
    });
  }

  /** Pone la cámara a la distancia justa para que quepa la pieza, se gire lo que se gire. */
  private aim() {
    const target = this.box.getCenter(new THREE.Vector3());
    const size = this.box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const up = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * FILL;
    const side = up * this.camera.aspect;
    // La diagonal del ancho y el fondo es lo más que se ve al girarla.
    const across = Math.hypot(size.x, size.z);
    const distance = Math.max(across / side, (size.y + size.z * 0.5) / up) + size.z;
    const { yaw, pitch } = { yaw: this.pose.yaw + this.turn, pitch: this.pose.pitch };
    this.camera.position.set(target.x + Math.sin(yaw) * Math.cos(pitch) * distance, target.y + Math.sin(pitch) * distance, target.z + Math.cos(yaw) * Math.cos(pitch) * distance);
    this.camera.lookAt(target);
    this.camera.near = distance / 40;
    this.camera.far = distance * 30;
    this.camera.updateProjectionMatrix();
    this.wall.scale.setScalar(distance * 14);
    this.wall.position.setY(target.y);
  }
}
