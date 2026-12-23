// El suelo de una planta dentro del visor: sus imágenes de datos, sus caras
// (suelo, techo y remates de los muros) y la sombra del terreno.
//
// De cerca, cada píxel del suelo echa sus cuentas (juntas, luz, sombras, canto
// de los muros). De lejos serían las mismas en cada imagen al girar la maqueta:
// se pinta una sola vez en una imagen, mirado desde arriba, y se enseña esa. Solo
// se repite si cambia algo de lo que depende: la hora, una lámpara, los muebles o
// el color de una vivienda.

import * as THREE from "three";
import type { FloorBase } from "./datos";
import { createFarFloorMaterial, createFloorPictureMaterial, createGroundShadowMaterial, createSurfaceMaterials, type SharedUniforms, type SurfaceFloor, type SurfaceTheme } from "./materiales";
import { NO_FURNITURE_SHADE } from "./muebles-vista";
import { groundGeometry, SURFACE_PART, surfaceGeometry } from "./suelo";

/** Lado de cada píxel de la imagen de lejos, en metros, y píxeles que tiene como mucho. */
const PICTURE_TEXEL_M = 0.0125;
const PICTURE_MAX_PX = 1024;

/** Imagen de datos de una planta: con sus píxeles sueltos o suavizados. */
function dataTexture(data: Uint8Array, width: number, height: number, format: THREE.PixelFormat, smooth: boolean): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, width, height, format);
  texture.magFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
  texture.minFilter = texture.magFilter;
  texture.needsUpdate = true;
  return texture;
}

export class FloorSurface {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial[]>;
  readonly shadow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  readonly uniforms: SurfaceFloor;
  /** Color de cada vivienda en el suelo, en un edificio. */
  readonly tints = dataTexture(new Uint8Array(256 * 4), 256, 1, THREE.RGBAFormat, false);
  /** El suelo de cerca y el de lejos. */
  private near: THREE.MeshBasicMaterial;
  private far: THREE.MeshBasicMaterial;
  private picture: THREE.WebGLRenderTarget;
  private pictureTexelM: number;
  private painter = new THREE.Scene();
  private paint: THREE.MeshBasicMaterial;
  private camera = new THREE.Camera();
  /** Con qué se pintó la imagen. */
  private painted = "";

  constructor(
    base: FloorBase,
    private shared: SharedUniforms,
    private theme: SurfaceTheme,
  ) {
    const { surface, light } = base;
    const { width, height, texel } = surface;
    const [sizeX, sizeZ] = [width * texel, height * texel];
    this.uniforms = {
      uLight: { value: dataTexture(light.data, light.width, light.height, THREE.RGBAFormat, true) },
      uLightScale: { value: new THREE.Vector2(sizeX / (light.width * light.texel), sizeZ / (light.height * light.texel)) },
      uPlaces: { value: dataTexture(surface.places, width, height, THREE.RGBAFormat, false) },
      uShades: { value: dataTexture(surface.shades, width, height, THREE.RGBAFormat, true) },
      uSun: { value: dataTexture(surface.sun, width, height, THREE.RedFormat, true) },
      uUnitTints: { value: this.tints },
      uSurfaceSize: { value: new THREE.Vector2(sizeX, sizeZ) },
      uFurnitureShade: { value: NO_FURNITURE_SHADE },
      uFurnished: { value: 0 },
      uSectionY: { value: -1e6 },
      uSectionH: { value: 0 },
      uLintelH: { value: surface.lintelM },
    };
    const geometry = surfaceGeometry(surface, base.elevation, base.ceilingM, base.floorIndex);
    this.mesh = new THREE.Mesh(geometry, createSurfaceMaterials(shared, theme, this.uniforms));
    this.mesh.frustumCulled = false;
    this.shadow = new THREE.Mesh(groundGeometry(surface, base.elevation, base.floorIndex), createGroundShadowMaterial(shared, theme, this.uniforms));
    this.shadow.frustumCulled = false;
    this.shadow.renderOrder = -1;
    this.shadow.visible = false;

    this.pictureTexelM = Math.max(PICTURE_TEXEL_M, Math.max(sizeX, sizeZ) / PICTURE_MAX_PX);
    this.picture = new THREE.WebGLRenderTarget(Math.ceil(sizeX / this.pictureTexelM), Math.ceil(sizeZ / this.pictureTexelM), { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapNearestFilter, magFilter: THREE.LinearFilter });
    this.near = this.mesh.material[SURFACE_PART.floor];
    this.far = createFarFloorMaterial(shared, { value: this.picture.texture });
    this.paint = createFloorPictureMaterial(shared, theme, this.uniforms);
    // De la pieza solo se pinta el suelo: las demás partes se quedan sin material.
    const sheet = new THREE.Mesh(geometry, [this.paint]);
    sheet.frustumCulled = false;
    this.painter.add(sheet);
  }

  /** Qué caras se pueden ver desde donde está la cámara. */
  showParts(floor: boolean, ceiling: boolean, caps: boolean) {
    const parts = this.mesh.material;
    this.near.visible = floor;
    this.far.visible = floor;
    parts[SURFACE_PART.ceiling].visible = ceiling;
    parts[SURFACE_PART.caps].visible = caps;
  }

  /** De lejos, el suelo ya pintado: mientras sus píxeles no se vean más grandes que los de la pantalla. */
  setDetail(seen: (sizeM: number, px: number) => boolean) {
    this.mesh.material[SURFACE_PART.floor] = seen(this.pictureTexelM, 1) ? this.near : this.far;
  }

  /** Antes de cada imagen: si el suelo se va a ver de lejos, pone al día la suya. */
  refresh(renderer: THREE.WebGLRenderer) {
    if (this.mesh.material[SURFACE_PART.floor] !== this.far || !this.far.visible || !this.mesh.visible) return;
    const { uNight, uBake, uRoomTable, uSkyLight, uSunLight } = this.shared;
    const { uFurnished, uFurnitureShade } = this.uniforms;
    const now = [uNight.value, uBake.value, uRoomTable.value.version, uSkyLight.value.r, uSunLight.value.r, this.theme.uSunShadow.value, this.theme.uSunPatch.value, uFurnished.value, uFurnitureShade.value.id, this.tints.version].join();
    if (now === this.painted) return;
    this.painted = now;
    this.onPicture(renderer, () => renderer.render(this.painter, this.camera));
  }

  /** Si el suelo se ve de lejos, prepara el sombreador que pinta su imagen (tiene que ser con ella puesta, que es donde se usa). */
  prepare(renderer: THREE.WebGLRenderer): Promise<unknown>[] {
    if (this.mesh.material[SURFACE_PART.floor] !== this.far) return [];
    return [this.onPicture(renderer, () => renderer.compileAsync(this.painter, this.camera))];
  }

  /** Cada una de sus caras por separado, de cerca y de lejos, para preparar sus sombreadores poco a poco. */
  pieces(): THREE.Mesh[] {
    return [...new Set([this.near, this.far, ...this.mesh.material])].map((material) => new THREE.Mesh(this.mesh.geometry, material));
  }

  private onPicture<T>(renderer: THREE.WebGLRenderer, work: () => T): T {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.picture);
    const result = work();
    renderer.setRenderTarget(before);
    return result;
  }

  dispose() {
    this.mesh.geometry.dispose();
    for (const material of new Set([...this.mesh.material, this.near, this.far, this.paint])) material.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    this.picture.dispose();
    const { uLight, uPlaces, uShades, uSun } = this.uniforms;
    for (const image of [uLight, uPlaces, uShades, uSun]) image.value.dispose();
    this.tints.dispose();
  }
}
