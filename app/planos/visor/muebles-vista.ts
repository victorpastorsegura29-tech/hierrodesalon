// Los muebles dentro del visor: se ven los de una sola planta (la única que hay
// a la vista o aquella por la que se anda), aparecen y se aclaran poco a poco, y
// dicen por dónde no se puede pasar.

import * as THREE from "three";
import { FOOTPRINT_STRIDE, type FloorFurniture } from "./amueblar";
import { InstanceBatch } from "./capas";
import { BEVEL_SEEN_PX, GRAIN_M, setFurnitureFaded, type FurnitureMaterials, type SurfaceFloor } from "./materiales";

/** Cuánto se ven los muebles cuando se ha elegido un circuito o un punto. */
const FAINT = 0.14;
/** Lo que tardan en aparecer o en aclararse. */
const FADE_MS = 320;
/** Un mueble más alto que esto no se puede atravesar: los demás quedan por debajo de los ojos. */
const BLOCKING_M = 1.2;

/** Orden de pintado: después de los tubos (5) y antes que los símbolos (6). */
const ORDER = { depth: 5.4, solid: 5.5, over: 5.6, glass: 5.72 };
/** Una parte (una pata, un tirador) que mide menos píxeles que esto de ancho no se dibuja: solo parpadearía. */
const PART_PX = 0.7;

/** Pasadas de las piezas macizas: la primera deja solo la profundidad. */
const DEPTH_PASS = 0;

interface FurnishedFloor {
  group: THREE.Group;
  /** Todas las piezas y, de ellas, las macizas (las que no son de vidrio). */
  batches: InstanceBatch[];
  solids: InstanceBatch[];
  footprints: Float32Array;
  surface: SurfaceFloor;
  shade: THREE.DataTexture;
  /** Ya se pueden enseñar (la tarjeta gráfica los tiene preparados). */
  ready: boolean;
}

/** Sombra de los muebles de una planta que aún no los tiene. */
export const NO_FURNITURE_SHADE = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGFormat);
NO_FURNITURE_SHADE.needsUpdate = true;

export class FurnitureView {
  readonly group = new THREE.Group();
  private floors = new Map<number, FurnishedFloor>();
  private shown = -1;

  constructor(
    private geometries: { box: THREE.BufferGeometry; cylinder: THREE.BufferGeometry },
    private materials: FurnitureMaterials,
    /** Cuánto se ven ahora (0–1): lo leen los sombreadores. */
    private fade: { value: number },
  ) {
    fade.value = 0;
  }

  has(floorIndex: number): boolean {
    return this.floors.has(floorIndex);
  }

  /** Planta cuyos muebles se ven, o −1. */
  get floorIndex(): number {
    return this.shown;
  }

  /** Guarda los muebles de una planta (sin enseñarlos) y devuelve su grupo, para preparar sus sombreadores. */
  add(data: FloorFurniture, surface: SurfaceFloor): THREE.Group {
    const { depth, solid, solidFar, over, overFar, glass } = this.materials;
    const solids: InstanceBatch[] = [];
    const group = new THREE.Group();
    for (const [kind, base] of [["furnitureBox", this.geometries.box], ["furnitureSoft", this.geometries.box], ["furnitureRound", this.geometries.cylinder]] as const) {
      const chunk = data.instances[kind];
      if (!chunk) continue;
      const batch = new InstanceBatch(base, [depth, solid, over], [ORDER.depth, ORDER.solid, ORDER.over], [depth, solidFar, overFar]);
      batch.append(chunk);
      solids.push(batch);
    }
    const batches = [...solids];
    if (data.instances.furnitureGlass) {
      const batch = new InstanceBatch(this.geometries.box, [glass], [ORDER.glass]);
      batch.append(data.instances.furnitureGlass);
      batches.push(batch);
    }
    for (const batch of batches) for (const mesh of batch.meshes) group.add(mesh);
    const shade = new THREE.DataTexture(data.shade.data, data.shade.width, data.shade.height, THREE.RGFormat);
    shade.magFilter = THREE.LinearFilter;
    shade.minFilter = THREE.LinearFilter;
    shade.needsUpdate = true;
    surface.uFurnitureShade.value = shade;
    group.visible = false;
    this.group.add(group);
    this.floors.set(data.floorIndex, { group, batches, solids, footprints: data.footprints, surface, shade, ready: false });
    return group;
  }

  /**
   * Cantos, veta, reflejos y partes finas, solo donde lleguen a verse: `seen`
   * dice si algo de esos metros mide esos píxeles. De lejos sobra también la
   * pasada de profundidad: donde un tubo cruza un mueble da igual qué parte se vea
   * detrás. Aclarados hace falta siempre.
   */
  setDetail(seen: (sizeM: number, px: number) => boolean) {
    const near = seen(GRAIN_M, 1);
    for (const { batches, solids } of this.floors.values()) {
      for (const batch of batches) batch.setDetail(seen(batch.maxBevel, BEVEL_SEEN_PX), near, (widthM) => seen(widthM, PART_PX));
      for (const batch of solids) batch.setPassWanted(DEPTH_PASS, near || this.fade.value < 1);
    }
  }

  /** Los de esa planta ya se pueden enseñar. */
  release(floorIndex: number) {
    const floor = this.floors.get(floorIndex);
    if (floor) floor.ready = true;
  }

  /**
   * Enseña los de una planta (−1: ninguna). Aparecen poco a poco; con `faint`
   * se quedan casi transparentes. Devuelve si aún está cambiando.
   */
  update(floorIndex: number, faint: boolean, dt: number, now: boolean): boolean {
    const wanted = this.floors.get(floorIndex)?.ready ? floorIndex : -1;
    const old = this.floors.get(this.shown);
    const leaving = old !== undefined && wanted !== this.shown;
    const goal = leaving || wanted < 0 ? 0 : faint ? FAINT : 1;
    const before = this.fade.value;
    const step = (dt * 1000) / FADE_MS;
    const next = now ? goal : before < goal ? Math.min(goal, before + step) : Math.max(goal, before - step);
    if (next !== before) this.setFade(next);
    if (leaving && next === 0) {
      old.group.visible = false;
      old.surface.uFurnished.value = 0;
      this.shown = -1;
    }
    if (this.shown < 0 && wanted >= 0) {
      this.shown = wanted;
      this.floors.get(wanted)!.group.visible = true;
      if (now) this.setFade(faint ? FAINT : 1);
    }
    const floor = this.floors.get(this.shown);
    if (floor) floor.surface.uFurnished.value = this.fade.value;
    return next !== goal || (leaving && wanted >= 0) || next !== before;
  }

  private setFade(value: number) {
    this.fade.value = value;
    setFurnitureFaded(this.materials, value < 1);
  }

  /** Si en ese sitio hay un mueble de los que se ven: los altos cortan el paso; con `any`, cualquiera. */
  covers(floorIndex: number, x: number, z: number, margin: number, any = false): boolean {
    const floor = floorIndex === this.shown ? this.floors.get(floorIndex) : undefined;
    if (!floor) return false;
    const list = floor.footprints;
    for (let i = 0; i < list.length; i += FOOTPRINT_STRIDE) {
      if (!any && list[i + 6] < BLOCKING_M) continue;
      const dx = x - list[i];
      const dz = z - list[i + 1];
      const along = Math.abs(dx * list[i + 2] + dz * list[i + 3]);
      const across = Math.abs(dz * list[i + 2] - dx * list[i + 3]);
      if (along < list[i + 4] + margin && across < list[i + 5] + margin) return true;
    }
    return false;
  }

  dispose() {
    for (const floor of this.floors.values()) {
      for (const batch of floor.batches) batch.dispose();
      floor.shade.dispose();
    }
    this.floors.clear();
    this.fade.value = 0;
  }
}
