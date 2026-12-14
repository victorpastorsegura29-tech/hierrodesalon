// Tubos y conductores del modelo 3D.
//
// Un tubo de 16 o 20 mm visto desde lejos mide menos de un píxel: no se vería.
// Por eso el grosor lo decide la tarjeta gráfica en cada punto: nunca menos de
// unos píxeles (de lejos se distinguen los circuitos) y, al acercarse, el
// diámetro real. Cuando el tubo ya se ve grande se vuelve translúcido y deja
// ver los tres conductores que lleva dentro.

import * as THREE from "three";
import { CONDUCTOR_DRAW_COLORS, PROTECTION_STRIPE_COLOR } from "./colores";

export interface TubeSegment {
  a: THREE.Vector3;
  b: THREE.Vector3;
}

interface TubeBuildOptions {
  /** Número de caras alrededor del tubo. */
  radialSegments: number;
  /** Radio fijo metido en la geometría (conductores). Sin él, el radio lo pone el material (tubos). */
  bakedRadius?: number;
  /** Desplazamiento de toda la pieza: cada conductor va en su sitio dentro del tubo. */
  offset?: THREE.Vector3;
}

/** Cada cuántos metros se repite la textura a lo largo de un conductor. */
const UV_REPEAT_M = 0.05;
/**
 * Largo máximo de cada trozo de tubo, en metros. El grosor mínimo en pantalla
 * se calcula en los anillos de vértices: si un tramo largo solo los tuviera en
 * las puntas, visto de cerca por el medio saldría más gordo de lo que es.
 */
const TUBE_PIECE_M = 1;

/**
 * Geometría de un conjunto de tramos rectos unidos por codos redondeados (una
 * esfera en cada punta). Cada vértice guarda el centro del tubo y hacia dónde
 * sale la pared (`normal`); con eso el material puede darle el grosor.
 */
export function buildTubeGeometry(segments: TubeSegment[], options: TubeBuildOptions): THREE.BufferGeometry {
  const { radialSegments, bakedRadius } = options;
  const offset = options.offset ?? new THREE.Vector3();
  const positions: number[] = [];
  const normals: number[] = [];
  const axes: number[] = [];
  const alongs: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const radius = bakedRadius ?? 0;

  const pushVertex = (center: THREE.Vector3, normal: THREE.Vector3, axis: THREE.Vector3 | null, along: number, around: number) => {
    positions.push(center.x + offset.x + normal.x * radius, center.y + offset.y + normal.y * radius, center.z + offset.z + normal.z * radius);
    normals.push(normal.x, normal.y, normal.z);
    axes.push(axis ? axis.x : 0, axis ? axis.y : 0, axis ? axis.z : 0);
    alongs.push(along);
    uvs.push(around, along / UV_REPEAT_M);
  };

  const axis = new THREE.Vector3();
  const center = new THREE.Vector3();
  const side = new THREE.Vector3();
  const up = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const joints = new Map<string, THREE.Vector3>();
  const keyOf = (point: THREE.Vector3): string => `${Math.round(point.x * 1e4)}|${Math.round(point.y * 1e4)}|${Math.round(point.z * 1e4)}`;

  for (const segment of segments) {
    axis.subVectors(segment.b, segment.a);
    const length = axis.length();
    if (length < 1e-6) continue;
    axis.divideScalar(length);
    // Dos direcciones perpendiculares al tubo, con side × up = eje.
    if (Math.abs(axis.y) > 0.99) side.set(1, 0, 0);
    else side.set(0, 1, 0).cross(axis).normalize().negate();
    up.crossVectors(axis, side);
    const first = positions.length / 3;
    const pieces = bakedRadius === undefined ? Math.max(1, Math.ceil(length / TUBE_PIECE_M)) : 1;
    for (let step = 0; step <= pieces; step++) {
      center.lerpVectors(segment.a, segment.b, step / pieces);
      for (let i = 0; i <= radialSegments; i++) {
        const angle = (i / radialSegments) * Math.PI * 2;
        normal.copy(side).multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle));
        pushVertex(center, normal, axis, (step / pieces) * length, i / radialSegments);
      }
    }
    const ring = radialSegments + 1;
    for (let step = 0; step < pieces; step++) {
      for (let i = 0; i < radialSegments; i++) {
        const a0 = first + step * ring + i;
        const a1 = a0 + 1;
        const b0 = a0 + ring;
        const b1 = b0 + 1;
        indices.push(a0, a1, b0, a1, b1, b0);
      }
    }
    joints.set(keyOf(segment.a), segment.a);
    joints.set(keyOf(segment.b), segment.b);
  }

  // Codos y puntas: una esfera del mismo radio en cada extremo.
  const rings = Math.max(3, Math.floor(radialSegments / 2));
  for (const center of joints.values()) {
    const first = positions.length / 3;
    for (let j = 0; j <= rings; j++) {
      const latitude = (j / rings - 0.5) * Math.PI;
      for (let i = 0; i <= radialSegments; i++) {
        const longitude = (i / radialSegments) * Math.PI * 2;
        normal.set(Math.cos(latitude) * Math.cos(longitude), Math.sin(latitude), Math.cos(latitude) * Math.sin(longitude));
        pushVertex(center, normal, null, 0, i / radialSegments);
      }
    }
    const ring = radialSegments + 1;
    for (let j = 0; j < rings; j++) {
      for (let i = 0; i < radialSegments; i++) {
        const a0 = first + j * ring + i;
        const a1 = a0 + 1;
        const b0 = a0 + ring;
        const b1 = b0 + 1;
        indices.push(a0, b0, a1, a1, b0, b1);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  if (bakedRadius === undefined) {
    geometry.setAttribute("aAxis", new THREE.Float32BufferAttribute(axes, 3));
    geometry.setAttribute("aAlong", new THREE.Float32BufferAttribute(alongs, 1));
  }
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

/** Valores que comparten todos los tubos y que cambian con la ventana. */
export interface ConduitShared {
  /** Alto del visor en píxeles de CSS. */
  viewportHeight: { value: number };
}

export interface ConduitControls {
  /** Radio mínimo en pantalla, en píxeles (más al resaltar). */
  minRadiusPx: { value: number };
  /** 1 = normal; menos de 1 = atenuado porque hay otro circuito elegido. */
  fade: { value: number };
}

export type ConduitMaterial = THREE.MeshStandardMaterial & { userData: { controls: ConduitControls } };

/** Radio mínimo con el que se ve un tubo desde lejos, en píxeles. */
export const CONDUIT_MIN_RADIUS_PX = 1.5;
/** Radio mínimo del circuito resaltado. */
export const CONDUIT_HIGHLIGHT_RADIUS_PX = 2.6;
/** Tamaño en pantalla (diámetro, en píxeles) entre el que el tubo pasa de opaco a translúcido. */
const REVEAL_FROM_PX = 16;
const REVEAL_TO_PX = 46;
/** Separación de los anillos del tubo corrugado, en metros (solo dibujo). */
const RING_PITCH_M = 0.0036;

/**
 * Material de un tubo: un material estándar de three.js al que se le cambia
 * de dónde sale la posición de cada vértice (centro + pared × radio) y cuánto
 * se transparenta.
 */
export function createConduitMaterial(color: THREE.ColorRepresentation, radiusM: number, shared: ConduitShared): ConduitMaterial {
  const controls: ConduitControls = { minRadiusPx: { value: CONDUIT_MIN_RADIUS_PX }, fade: { value: 1 } };
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.46,
    metalness: 0,
    transparent: true,
    side: THREE.DoubleSide,
  }) as ConduitMaterial;
  material.emissive = new THREE.Color(color).multiplyScalar(0.16);
  material.userData.controls = controls;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRadius = { value: radiusM };
    shader.uniforms.uMinRadiusPx = controls.minRadiusPx;
    shader.uniforms.uViewportHeight = shared.viewportHeight;
    shader.uniforms.uFade = controls.fade;
    shader.uniforms.uRevealFrom = { value: REVEAL_FROM_PX };
    shader.uniforms.uRevealTo = { value: REVEAL_TO_PX };
    shader.uniforms.uRingPitch = { value: RING_PITCH_M };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute vec3 aAxis;
attribute float aAlong;
uniform float uRadius;
uniform float uMinRadiusPx;
uniform float uViewportHeight;
varying float vConduitDepth;
varying float vPixelsPerMeter;
varying vec3 vAxisView;
varying float vAlong;`,
      )
      .replace(
        "#include <begin_vertex>",
        `vec4 conduitCenter = modelViewMatrix * vec4( position, 1.0 );
float conduitDepth = max( 0.0001, - conduitCenter.z );
// Metros que ocupa un píxel a esa distancia de la cámara.
float metersPerPixel = conduitDepth * 2.0 / ( projectionMatrix[ 1 ][ 1 ] * uViewportHeight );
float conduitRadius = max( uRadius, uMinRadiusPx * metersPerPixel );
// Para saber en cada píxel cuánto ocupa el tubo en pantalla: la distancia a
// su eje cambia de forma lineal a lo largo del tramo, así que se interpola bien.
vConduitDepth = - conduitCenter.z;
vPixelsPerMeter = projectionMatrix[ 1 ][ 1 ] * uViewportHeight / 2.0;
vAxisView = normalMatrix * aAxis;
vAlong = aAlong;
vec3 transformed = position + normal * conduitRadius;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uFade;
uniform float uRingPitch;
uniform float uRadius;
uniform float uRevealFrom;
uniform float uRevealTo;
varying float vConduitDepth;
varying float vPixelsPerMeter;
varying vec3 vAxisView;
varying float vAlong;`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
// Cuánto se deja ver el interior: 0 de lejos, 1 cuando el tubo ya ocupa bastantes píxeles.
float conduitReveal = smoothstep( uRevealFrom, uRevealTo, 2.0 * uRadius * vPixelsPerMeter / max( vConduitDepth, 0.0001 ) );
// Cuánto mira esta parte de la pared del tubo hacia la cámara: 0 en el centro, 1 en el borde.
float conduitRim = pow( 1.0 - abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), 1.5 );
// Anillos del tubo corrugado: solo de cerca y solo en los tramos rectos.
float ringPhase = vAlong * 6.28318530718 / uRingPitch;
float ringStrength = conduitReveal * step( 0.25, dot( vAxisView, vAxisView ) );
float ringWave = 0.5 + 0.5 * cos( ringPhase );
normal = normalize( normal + normalize( vAxisView + vec3( 0.0, 0.0, 1e-6 ) ) * sin( ringPhase ) * 0.45 * ringStrength );
diffuseColor.rgb *= 1.0 - 0.2 * ringStrength * ringWave;
// De cerca el centro del tubo se aclara, para que los conductores se vean con su color.
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.95 ), conduitReveal * ( 1.0 - conduitRim ) * 0.55 );`,
      )
      .replace(
        "#include <opaque_fragment>",
        `// De cerca el tubo se vuelve translúcido: casi nada por el centro y bastante por los bordes.
float glassAlpha = mix( 0.12, 0.92, conduitRim ) + 0.12 * ringWave * ringStrength;
// La pared del fondo, vista a través de la de delante, apenas se pinta.
float backFade = gl_FrontFacing ? 1.0 : mix( 1.0, 0.3, conduitReveal );
diffuseColor.a *= mix( 1.0, glassAlpha, conduitReveal ) * backFade * uFade;
#include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => "instalacalc-conduit-3";
  return material;
}

/** Textura de dos bandas a lo largo del conductor de protección (verde y amarillo). */
export function createProtectionTexture(): THREE.DataTexture {
  const green = new THREE.Color(CONDUCTOR_DRAW_COLORS.protection);
  const yellow = new THREE.Color(PROTECTION_STRIPE_COLOR);
  const data = new Uint8Array(4 * 4);
  [green, yellow, green, yellow].forEach((band, index) => {
    // La textura guarda el color tal cual se escribe (sRGB), no el que usa three.js para calcular la luz.
    const hex = band.getHex(THREE.SRGBColorSpace);
    data.set([(hex >> 16) & 255, (hex >> 8) & 255, hex & 255, 255], index * 4);
  });
  const texture = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  // Un dieciseisavo de vuelta: el cambio de banda cae en mitad de una cara del
  // conductor (que tiene ocho) y no sobre una arista, donde saldría a trazos.
  texture.offset.set(1 / 16, 0);
  texture.needsUpdate = true;
  return texture;
}

/**
 * Sitio de cada conductor dentro del tubo, en radios de conductor. Van
 * repartidos en altura y en planta a la vez: así se ven separados tanto en un
 * tramo horizontal como en una bajada, y al doblar una esquina no se cortan.
 */
export function conductorOffsets(wireRadiusM: number): THREE.Vector3[] {
  const rise = 2.1 * wireRadiusM;
  const spread = 1.25 * wireRadiusM;
  return [0, 1, 2].map((index) => {
    const angle = (index / 3) * Math.PI * 2 + Math.PI / 6;
    return new THREE.Vector3(Math.cos(angle) * spread, (1 - index) * rise, Math.sin(angle) * spread);
  });
}
