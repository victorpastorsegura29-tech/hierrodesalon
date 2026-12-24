// Cámara del visor: perspectiva u ortográfica, con la misma posición y
// orientación (giro horizontal `yaw` y cabeceo `pitch`, sin alabeo). Sabe
// girar alrededor de un punto cualquiera, acercarse hacia un punto, moverse en
// paralelo a la pantalla, volar de una vista a otra (de perspectiva a
// ortográfica con un «dolly zoom», sin saltos) y seguir un poco por inercia.

import * as THREE from "three";

import type { ViewName } from "./estado";

export type { ViewName };
export { VIEW_NAMES, VIEW_ORDER } from "./estado";

/** Orientación de cada vista fija (pitch > 0 = mirando hacia abajo). */
export const VIEW_ANGLES: Record<Exclude<ViewName, "perspective">, { yaw: number; pitch: number }> = {
  top: { yaw: 0, pitch: Math.PI / 2 },
  front: { yaw: 0, pitch: 0 },
  back: { yaw: Math.PI, pitch: 0 },
  left: { yaw: -Math.PI / 2, pitch: 0 },
  right: { yaw: Math.PI / 2, pitch: 0 },
  iso: { yaw: -Math.PI / 4, pitch: Math.asin(1 / Math.sqrt(3)) },
};

/** Vistas ortográficas: todas menos la perspectiva. */
export const isOrthographicView = (view: ViewName) => view !== "perspective";
/** Vistas en las que arrastrar mueve el dibujo en vez de girarlo (como un plano). */
/** En las vistas ortográficas, la media altura que se ve llega como mucho a esta parte de la distancia máxima. */
export const ORTHO_MAX_SHARE = 0.8;

export const isFlatView = (view: ViewName) => view === "top" || view === "front" || view === "back" || view === "left" || view === "right";

/** Ángulo de vista equivalente a la ortográfica en los vuelos (casi paralela). */
const ORTHO_FOV = 5;
const MIN_PITCH = -1.25;
const MAX_ORBIT_PITCH = Math.PI / 2 - 0.0005;

const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const halfOf = (distance: number, fov: number) => distance * Math.tan(THREE.MathUtils.degToRad(fov) / 2);
const shortestAngle = (from: number, to: number) => {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
};

/** Pose de la cámara: a qué punto mira, desde dónde y con qué lente. */
export interface Pose {
  target: THREE.Vector3;
  yaw: number;
  pitch: number;
  distance: number;
  fov: number;
  ortho: boolean;
  /** Media altura de lo que se ve en ortográfica, en metros. */
  orthoHalf: number;
}

interface Flight {
  from: Pose;
  to: Pose;
  elapsed: number;
  duration: number;
  onDone?: () => void;
}

export class CameraRig {
  readonly perspective = new THREE.PerspectiveCamera(42, 1, 0.05, 1000);
  readonly orthographic = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 1000);
  readonly position = new THREE.Vector3(8, 8, 8);
  yaw = 0;
  pitch = 0.7;
  /** Distancia al punto al que se mira. */
  distance = 10;
  fov = 42;
  ortho = false;
  orthoHalf = 5;
  width = 1;
  height = 1;
  /** Píxeles que tapa la ficha por la izquierda: el centro de la imagen se corre a la derecha. */
  cover = 0;
  /** Centro y radio de lo que hay (para los planos de corte y los topes). */
  readonly sceneCenter = new THREE.Vector3();
  sceneRadius = 20;
  /** Distancia mínima a la que se acerca la cámara a lo que mira. */
  minDistance = 0.045;
  /** Distancia más cercana a la que empieza a verse (recorrido por dentro). */
  walkNear = false;
  private flight: Flight | null = null;
  private velocity = { yaw: 0, pitch: 0, pan: new THREE.Vector3(), pivot: new THREE.Vector3() };
  private quaternion = new THREE.Quaternion();
  private euler = new THREE.Euler(0, 0, 0, "YXZ");
  private raycaster = new THREE.Raycaster();

  get camera(): THREE.PerspectiveCamera | THREE.OrthographicCamera {
    return this.ortho ? this.orthographic : this.perspective;
  }

  get flying(): boolean {
    return this.flight !== null;
  }

  forward(out = new THREE.Vector3()): THREE.Vector3 {
    const cos = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cos, -Math.sin(this.pitch), -Math.cos(this.yaw) * cos);
  }

  right(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  up(out = new THREE.Vector3()): THREE.Vector3 {
    const forward = this.forward();
    return out.crossVectors(this.right(), forward);
  }

  target(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.position).addScaledVector(this.forward(), this.distance);
  }

  /** Media altura que se ve a la distancia del punto mirado. */
  visibleHalf(): number {
    return this.ortho ? this.orthoHalf : halfOf(this.distance, this.fov);
  }

  /** Metros que ocupa un píxel a una profundidad (en ortográfica, a cualquiera). */
  metersPerPixel(depth: number): number {
    if (this.ortho) return (2 * this.orthoHalf) / this.height;
    return (depth * 2 * Math.tan(THREE.MathUtils.degToRad(this.fov) / 2)) / this.height;
  }

  pose(): Pose {
    return { target: this.target(), yaw: this.yaw, pitch: this.pitch, distance: this.distance, fov: this.fov, ortho: this.ortho, orthoHalf: this.orthoHalf };
  }

  setPose(pose: Pose) {
    this.yaw = pose.yaw;
    this.pitch = pose.pitch;
    this.distance = pose.distance;
    this.fov = pose.fov;
    this.ortho = pose.ortho;
    this.orthoHalf = pose.orthoHalf;
    this.position.copy(pose.target).addScaledVector(this.forward(), -pose.distance);
  }

  /** Pone la cámara de three.js como dice la pose. */
  apply() {
    this.euler.set(-this.pitch, this.yaw, 0, "YXZ");
    this.quaternion.setFromEuler(this.euler);
    const aspect = this.width / this.height;
    const shift = Math.min(this.cover, this.width / 2) / 2;
    const reach = this.position.distanceTo(this.sceneCenter) + this.sceneRadius * 3;
    if (!this.ortho) {
      const camera = this.perspective;
      camera.position.copy(this.position);
      camera.quaternion.copy(this.quaternion);
      camera.fov = this.fov;
      camera.aspect = aspect;
      camera.near = this.walkNear ? 0.03 : THREE.MathUtils.clamp(this.distance * 0.05, 0.004, 0.08);
      camera.far = Math.max(camera.near * 10, this.distance + reach);
      if (shift >= 0.5) camera.setViewOffset(this.width, this.height, -shift, 0, this.width, this.height);
      else camera.clearViewOffset();
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      return;
    }
    const camera = this.orthographic;
    const back = this.sceneRadius * 3 + 10;
    camera.position.copy(this.target()).addScaledVector(this.forward(), -back);
    camera.quaternion.copy(this.quaternion);
    const halfWidth = this.orthoHalf * aspect;
    camera.left = -halfWidth;
    camera.right = halfWidth;
    camera.top = this.orthoHalf;
    camera.bottom = -this.orthoHalf;
    camera.near = 0.01;
    camera.far = back + this.sceneRadius * 4;
    if (shift >= 0.5) camera.setViewOffset(this.width, this.height, -shift, 0, this.width, this.height);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }

  /** Deja la cámara mirando solo una zona de la vista, en píxeles (hasta el siguiente `apply`). */
  window({ x, y, width, height }: { x: number; y: number; width: number; height: number }) {
    const shift = Math.min(this.cover, this.width / 2) / 2;
    this.camera.setViewOffset(this.width, this.height, x - shift, y, width, height);
    this.camera.updateProjectionMatrix();
  }

  /** Rayo que sale de un punto de la pantalla (en píxeles dentro del visor). */
  ray(x: number, y: number): THREE.Ray {
    this.apply();
    this.raycaster.setFromCamera(new THREE.Vector2((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1), this.camera);
    return this.raycaster.ray.clone();
  }

  /** Punto del mundo en píxeles del visor (o `null` si queda detrás). */
  project(point: THREE.Vector3, out = new THREE.Vector3()): { x: number; y: number } | null {
    out.copy(point).project(this.camera);
    if (out.z < -1 || out.z > 1) return null;
    return { x: ((out.x + 1) / 2) * this.width, y: ((1 - out.y) / 2) * this.height };
  }

  // ----- Movimientos -----

  /** Gira alrededor de un punto: el punto se queda quieto en la pantalla. */
  orbit(dYaw: number, dPitch: number, pivot: THREE.Vector3) {
    const nextPitch = THREE.MathUtils.clamp(this.pitch + dPitch, MIN_PITCH, MAX_ORBIT_PITCH);
    const appliedPitch = nextPitch - this.pitch;
    const relative = this.position.clone().sub(pivot);
    relative.applyAxisAngle(new THREE.Vector3(0, 1, 0), dYaw);
    this.yaw += dYaw;
    relative.applyAxisAngle(this.right(), -appliedPitch);
    this.pitch = nextPitch;
    this.position.copy(pivot).add(relative);
  }

  /** Gira la cabeza sin moverse (recorrido por dentro). */
  look(dYaw: number, dPitch: number) {
    this.yaw += dYaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dPitch, -1.45, 1.45);
  }

  /**
   * Se acerca (factor > 1) o se aleja hacia un punto. Nunca lo atraviesa: se
   * para a `minDistance` de él. En ortográfica cambia el tamaño de lo que se ve
   * y el punto se queda bajo el cursor.
   */
  dolly(factor: number, point: THREE.Vector3, maxDistance: number) {
    if (this.ortho) {
      const next = THREE.MathUtils.clamp(this.orthoHalf / factor, 0.05, maxDistance * ORTHO_MAX_SHARE);
      const scale = next / this.orthoHalf;
      const target = this.target();
      const forward = this.forward();
      // El punto, llevado al plano de lo que se mira.
      const onPlane = point.clone().addScaledVector(forward, target.clone().sub(point).dot(forward));
      const nextTarget = onPlane.clone().add(target.sub(onPlane).multiplyScalar(scale));
      this.orthoHalf = next;
      this.position.copy(nextTarget).addScaledVector(forward, -this.distance);
      return;
    }
    const relative = this.position.clone().sub(point);
    const gap = relative.length();
    if (gap < 1e-6) return;
    const next = THREE.MathUtils.clamp(gap / factor, this.minDistance, maxDistance);
    this.position.copy(point).addScaledVector(relative, next / gap);
    const depth = point.clone().sub(this.position).dot(this.forward());
    if (depth > this.minDistance) this.distance = depth;
    else this.distance = Math.max(this.minDistance, this.distance / factor);
  }

  /** Mueve la cámara en paralelo a la pantalla (en metros). */
  pan(dx: number, dy: number) {
    this.position.addScaledVector(this.right(), dx).addScaledVector(this.up(), dy);
  }

  // ----- Encuadres -----

  /**
   * Pose que encuadra una caja con una orientación dada. En perspectiva se
   * ajusta en unas vueltas (centrar y acercarse hasta llenar); en ortográfica
   * es directo. `also`: puntos de fuera de la caja que también tienen que caber.
   */
  frame(box: THREE.Box3, yaw: number, pitch: number, ortho: boolean, fill: number, fov = 42, also: readonly THREE.Vector3[] = []): Pose {
    const saved = { yaw: this.yaw, pitch: this.pitch };
    this.yaw = yaw;
    this.pitch = pitch;
    const forward = this.forward();
    const right = this.right();
    const up = this.up();
    this.yaw = saved.yaw;
    this.pitch = saved.pitch;
    const corners: THREE.Vector3[] = [...also];
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z));
    const usable = Math.max(0.25, (this.width - Math.min(this.cover, this.width / 2)) / this.height);
    const center = box.getCenter(new THREE.Vector3());
    if (ortho) {
      let left = Infinity;
      let rightmost = -Infinity;
      let bottom = Infinity;
      let top = -Infinity;
      for (const corner of corners) {
        const relative = corner.clone().sub(center);
        left = Math.min(left, relative.dot(right));
        rightmost = Math.max(rightmost, relative.dot(right));
        bottom = Math.min(bottom, relative.dot(up));
        top = Math.max(top, relative.dot(up));
      }
      const target = center.clone().addScaledVector(right, (left + rightmost) / 2).addScaledVector(up, (bottom + top) / 2);
      const orthoHalf = Math.max((top - bottom) / 2, (rightmost - left) / 2 / usable) / fill;
      const distance = Math.max(1, this.sceneRadius * 1.5);
      return { target, yaw, pitch, distance, fov: ORTHO_FOV, ortho: true, orthoHalf: Math.max(0.3, orthoHalf) };
    }
    const tanVertical = Math.tan(THREE.MathUtils.degToRad(fov) / 2);
    const tanHorizontal = tanVertical * usable;
    const target = center.clone();
    let distance = Math.max(2, box.getSize(new THREE.Vector3()).length() * 1.5);
    for (let round = 0; round < 6; round++) {
      let left = Infinity;
      let rightmost = -Infinity;
      let bottom = Infinity;
      let top = -Infinity;
      for (const corner of corners) {
        const relative = corner.clone().sub(target);
        const depth = Math.max(0.01, relative.dot(forward) + distance);
        const x = relative.dot(right) / (depth * tanHorizontal);
        const y = relative.dot(up) / (depth * tanVertical);
        left = Math.min(left, x);
        rightmost = Math.max(rightmost, x);
        bottom = Math.min(bottom, y);
        top = Math.max(top, y);
      }
      target.addScaledVector(right, ((left + rightmost) / 2) * distance * tanHorizontal).addScaledVector(up, ((bottom + top) / 2) * distance * tanVertical);
      distance *= Math.max((rightmost - left) / 2, (top - bottom) / 2) / fill;
    }
    return { target, yaw, pitch, distance, fov, ortho: false, orthoHalf: halfOf(distance, fov) };
  }

  // ----- Vuelos e inercia -----

  /**
   * Vuela hasta una pose. Entre perspectiva y ortográfica se hace un «dolly
   * zoom»: la lente se cierra mientras la cámara se aleja (o al revés), y lo
   * que se mira mantiene su tamaño.
   */
  flyTo(to: Pose, duration: number, onDone?: () => void) {
    this.stopInertia();
    const from = this.pose();
    if (from.ortho) {
      // Se sigue en perspectiva casi paralela, con el mismo encuadre.
      this.ortho = false;
      from.ortho = false;
      from.fov = ORTHO_FOV;
      from.distance = from.orthoHalf / Math.tan(THREE.MathUtils.degToRad(ORTHO_FOV) / 2);
      this.fov = from.fov;
      this.distance = from.distance;
      this.position.copy(from.target).addScaledVector(this.forward(), -from.distance);
    }
    const goal = { ...to, target: to.target.clone(), fov: to.ortho ? ORTHO_FOV : to.fov };
    if (duration <= 0) {
      this.flight = { from, to: goal, elapsed: 1, duration: 1, onDone };
      this.step(0);
      return;
    }
    this.flight = { from, to: goal, elapsed: 0, duration, onDone };
  }

  stopFlight() {
    if (!this.flight) return;
    const flight = this.flight;
    this.flight = null;
    // Si se corta a medias un vuelo a una vista ortográfica, se queda en perspectiva normal.
    if (flight.to.ortho && !this.ortho && this.fov < 20) {
      const half = this.visibleHalf();
      const target = this.target();
      this.fov = 42;
      this.distance = half / Math.tan(THREE.MathUtils.degToRad(21));
      this.position.copy(target).addScaledVector(this.forward(), -this.distance);
    }
  }

  /** Lleva la inercia de un giro (radianes por segundo) alrededor de un punto. */
  throwOrbit(yawSpeed: number, pitchSpeed: number, pivot: THREE.Vector3) {
    this.velocity.yaw = yawSpeed;
    this.velocity.pitch = pitchSpeed;
    this.velocity.pivot.copy(pivot);
    this.velocity.pan.set(0, 0, 0);
  }

  /** Lleva la inercia de un desplazamiento (metros por segundo). */
  throwPan(speed: THREE.Vector3) {
    this.velocity.pan.copy(speed);
    this.velocity.yaw = 0;
    this.velocity.pitch = 0;
  }

  stopInertia() {
    this.velocity.yaw = 0;
    this.velocity.pitch = 0;
    this.velocity.pan.set(0, 0, 0);
  }

  get coasting(): boolean {
    return Math.abs(this.velocity.yaw) > 1e-3 || Math.abs(this.velocity.pitch) > 1e-3 || this.velocity.pan.lengthSq() > 1e-8;
  }

  /** Avanza vuelos e inercia. Devuelve `true` si la cámara se ha movido en este paso. */
  step(dt: number): boolean {
    if (this.flight) {
      const flight = this.flight;
      flight.elapsed += dt * 1000;
      const t = Math.min(1, flight.elapsed / flight.duration);
      const k = easeInOut(t);
      const { from, to } = flight;
      const target = from.target.clone().lerp(to.target, k);
      this.yaw = from.yaw + shortestAngle(from.yaw, to.yaw) * k;
      this.pitch = from.pitch + (to.pitch - from.pitch) * k;
      this.fov = from.fov + (to.fov - from.fov) * k;
      const fromHalf = halfOf(from.distance, from.fov);
      const toHalf = to.ortho ? to.orthoHalf : halfOf(to.distance, to.fov);
      const half = fromHalf * Math.pow(toHalf / Math.max(1e-6, fromHalf), k);
      this.distance = half / Math.tan(THREE.MathUtils.degToRad(this.fov) / 2);
      this.position.copy(target).addScaledVector(this.forward(), -this.distance);
      if (t >= 1) {
        this.flight = null;
        this.yaw = to.yaw;
        this.pitch = to.pitch;
        if (to.ortho) {
          this.ortho = true;
          this.orthoHalf = to.orthoHalf;
          this.distance = to.distance;
          this.fov = 42;
        } else {
          this.fov = to.fov;
          this.distance = to.distance;
        }
        this.position.copy(to.target).addScaledVector(this.forward(), -this.distance);
        flight.onDone?.();
        // Este último paso también ha movido la cámara (de la perspectiva casi
        // paralela a la ortográfica, por ejemplo): hay que dibujarlo.
        return true;
      }
      return true;
    }
    if (!this.coasting || dt <= 0) return false;
    // Inercia corta: se apaga en unas décimas de segundo.
    const decay = Math.exp(-dt / 0.16);
    if (Math.abs(this.velocity.yaw) > 1e-3 || Math.abs(this.velocity.pitch) > 1e-3) this.orbit(this.velocity.yaw * dt, this.velocity.pitch * dt, this.velocity.pivot);
    if (this.velocity.pan.lengthSq() > 1e-8) this.position.addScaledVector(this.velocity.pan, dt);
    this.velocity.yaw *= decay;
    this.velocity.pitch *= decay;
    this.velocity.pan.multiplyScalar(decay);
    if (!this.coasting) this.stopInertia();
    return true;
  }
}
