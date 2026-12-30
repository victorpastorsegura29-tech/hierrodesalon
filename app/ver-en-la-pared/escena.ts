// Las mallas de una pieza, para three.js: las usan la vista previa y la foto de
// la pared. En directo las pinta el visor de Apple.

import * as THREE from "three";
import type { CameraMesh, CameraPicture } from "@/lib/pared/usdz";

/** Luz que le da a una pieza donde está puesta. */
export interface PieceLight {
  /** Por colores; en blanco, la de la habitación tal cual. */
  color: THREE.Color;
  /** Lo que cambia por metro, hacia la derecha y hacia arriba. */
  slope: THREE.Vector2;
}

export interface PieceModel {
  group: THREE.Group;
  light: PieceLight;
  dispose: () => void;
}

async function textureOf({ png }: CameraPicture): Promise<THREE.Texture> {
  const url = URL.createObjectURL(new Blob([new Uint8Array(png)], { type: "image/png" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const texture = new THREE.Texture(image);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    return texture;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** La luz de la foto multiplica la de la habitación. Lo que se enciende solo (una pantalla) no cambia. */
export function litBy(material: THREE.MeshStandardMaterial, { color, slope }: PieceLight): THREE.MeshStandardMaterial {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.spotColor = { value: color };
    shader.uniforms.spotSlope = { value: slope };
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vPlace;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvPlace = position.xy;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 spotColor;\nuniform vec2 spotSlope;\nvarying vec2 vPlace;")
      .replace("#include <opaque_fragment>", "outgoingLight = (outgoingLight - totalEmissiveRadiance) * spotColor * max(0.2, 1.0 + dot(vPlace, spotSlope)) + totalEmissiveRadiance;\n#include <opaque_fragment>");
  };
  material.customProgramCacheKey = () => "luz-del-sitio";
  return material;
}

function materialOf(mesh: CameraMesh, map: THREE.Texture | null, light: PieceLight): THREE.Material {
  if (mesh.picture?.shadow) return new THREE.MeshBasicMaterial({ color: 0x000000, map, transparent: true, depthWrite: false });
  const color = map ? new THREE.Color(1, 1, 1) : new THREE.Color().setRGB(...mesh.color, THREE.LinearSRGBColorSpace);
  return litBy(new THREE.MeshStandardMaterial({ color, map, emissive: color, emissiveMap: map, emissiveIntensity: mesh.glow, roughness: mesh.roughness, metalness: mesh.metallic ?? 0, dithering: true }), light);
}

/** Monta la pieza. Cada dibujo se carga una sola vez aunque lo lleven varias mallas. */
export async function buildModel(meshes: readonly CameraMesh[]): Promise<PieceModel> {
  const pictures = new Map(meshes.flatMap(({ picture }) => (picture ? [[picture.name, picture] as const] : [])));
  const textures = new Map(await Promise.all([...pictures].map(async ([name, picture]) => [name, await textureOf(picture)] as const)));
  const group = new THREE.Group();
  const light: PieceLight = { color: new THREE.Color(1, 1, 1), slope: new THREE.Vector2() };
  for (const mesh of meshes) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(mesh.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(mesh.normals, 3));
    if (mesh.uvs) geometry.setAttribute("uv", new THREE.BufferAttribute(mesh.uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(mesh.index, 1));
    group.add(new THREE.Mesh(geometry, materialOf(mesh, mesh.picture ? (textures.get(mesh.picture.name) ?? null) : null, light)));
  }
  return {
    group,
    light,
    dispose: () => {
      for (const child of group.children as THREE.Mesh[]) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      }
      for (const texture of textures.values()) texture.dispose();
    },
  };
}

/**
 * Luz de una habitación: claro por arriba y por delante, con una ventana a un
 * lado y más oscuro por abajo. Es la misma en la vista previa y en la foto.
 */
export function roomLight(renderer: THREE.WebGLRenderer): THREE.Texture {
  const room = new THREE.Scene();
  const panel = (color: number, power: number, width: number, height: number, at: [number, number, number]) => {
    const light = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    light.position.set(...at);
    light.lookAt(0, 0, 0);
    room.add(light);
  };
  const walls = new THREE.Mesh(new THREE.BoxGeometry(12, 6, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xe9e4da).multiplyScalar(0.72), side: THREE.BackSide }));
  room.add(walls);
  panel(0xfff6e8, 6, 5, 3, [-2.5, 2.7, 3]);
  panel(0xf2f6ff, 5, 1.6, 3.4, [5.6, 0.6, 2.4]);
  panel(0xb9b0a3, 1.5, 11, 11, [0, -2.9, 0]);
  const generator = new THREE.PMREMGenerator(renderer);
  const { texture } = generator.fromScene(room, 0.035, 0.1, 30);
  generator.dispose();
  room.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    (object.geometry as THREE.BufferGeometry).dispose();
    (object.material as THREE.Material).dispose();
  });
  return texture;
}

/** Luz que devuelve algo blanco y mate colgado de la pared con la luz de esa habitación, por colores. */
export function whiteOnWall(renderer: THREE.WebGLRenderer, light: THREE.Texture): THREE.Color {
  // Se pinta a la cuarta parte, para que no se pase de lo que cabe en un punto.
  const share = 0.25;
  const scene = new THREE.Scene();
  scene.environment = light;
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), litBy(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), { color: new THREE.Color(share, share, share), slope: new THREE.Vector2() }));
  scene.add(sheet);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2);
  camera.position.z = 1;
  const target = new THREE.WebGLRenderTarget(4, 4);
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  const pixel = new Uint8Array(4);
  renderer.readRenderTargetPixels(target, 1, 1, 1, 1, pixel);
  renderer.setRenderTarget(before);
  target.dispose();
  sheet.geometry.dispose();
  sheet.material.dispose();
  return new THREE.Color().setRGB(...([0, 1, 2].map((channel) => Math.max(0.05, pixel[channel] / 255 / share)) as [number, number, number]), THREE.LinearSRGBColorSpace);
}
