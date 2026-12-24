// Cómo se ven las piezas del cuadro: luz de estudio (un foco arriba a la
// izquierda, claridad del cielo y reflejos), sombra arrojada y colores de los
// cables. Todo con sombreadores propios: la sombra solo se vuelve a calcular
// cuando algo se mueve, así que girar el cuadro cuesta lo mismo con ella que
// sin ella.

import * as THREE from "three";
import { WIRE_COLORS, type WireColor } from "@/lib/cuadro/aparatos";

/** Colores de la web. */
export const BRAND = { fluor: "#d7f53b", ink: "#0e1110", bad: "#e5362c", paper: "#f4f5f0" } as const;

export const WIRE_ORDER: readonly WireColor[] = ["L", "L2", "N", "PE"];
const EARTH_STRIPE = "#f2cf00";

/** Lo que comparten todos los materiales. */
export interface SharedUniforms {
  [name: string]: THREE.IUniform;
  uKeyDirection: THREE.IUniform<THREE.Vector3>;
  uKeyColor: THREE.IUniform<THREE.Color>;
  uSky: THREE.IUniform<THREE.Color>;
  uGround: THREE.IUniform<THREE.Color>;
  uShadowMap: THREE.IUniform<THREE.DepthTexture | null>;
  uShadowMatrix: THREE.IUniform<THREE.Matrix4>;
  uShadowTexel: THREE.IUniform<THREE.Vector2>;
  /** Centro del foco (x, y) y la inversa de lo que alcanza. */
  uSpot: THREE.IUniform<THREE.Vector3>;
  uTime: THREE.IUniform<number>;
}

/** Hacia el foco: arriba, a la izquierda y de frente. */
export const KEY_DIRECTION = new THREE.Vector3(-0.34, 0.56, 1).normalize();

export function createShared(): SharedUniforms {
  return {
    uKeyDirection: { value: KEY_DIRECTION.clone() },
    uKeyColor: { value: new THREE.Color() },
    uSky: { value: new THREE.Color() },
    uGround: { value: new THREE.Color() },
    uShadowMap: { value: null },
    uShadowMatrix: { value: new THREE.Matrix4() },
    uShadowTexel: { value: new THREE.Vector2(1 / 1024, 1 / 1024) },
    uSpot: { value: new THREE.Vector3(0, 0, 0.2) },
    uTime: { value: 0 },
  };
}

/** Luz de día o de noche (sigue al tema de la web). `night` va de 0 a 1. */
export function applyLight(shared: SharedUniforms, night: number) {
  const mix = (day: Triple, dark: Triple): Triple => [0, 1, 2].map((at) => day[at] + (dark[at] - day[at]) * night) as unknown as Triple;
  shared.uKeyColor.value.setRGB(...mix([0.6, 0.59, 0.57], [0.5, 0.5, 0.5]), THREE.LinearSRGBColorSpace);
  shared.uSky.value.setRGB(...mix([0.62, 0.63, 0.65], [0.4, 0.42, 0.44]), THREE.LinearSRGBColorSpace);
  shared.uGround.value.setRGB(...mix([0.42, 0.41, 0.39], [0.22, 0.22, 0.22]), THREE.LinearSRGBColorSpace);
}

type Triple = [number, number, number];

const LIGHT = /* glsl */ `
uniform vec3 uKeyDirection;
uniform vec3 uKeyColor;
uniform vec3 uSky;
uniform vec3 uGround;
uniform highp sampler2DShadow uShadowMap;
uniform mat4 uShadowMatrix;
uniform vec2 uShadowTexel;
uniform vec3 uSpot;

float shadowAt(vec3 world, vec3 normal) {
  vec3 at = (uShadowMatrix * vec4(world + normal * 0.012, 1.0)).xyz;
  if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0 || at.z > 1.0) return 1.0;
  float sum = 0.0;
#ifdef FEW_TAPS
  for (int i = 0; i < 4; i++) {
    vec2 offset = vec2(i % 2 == 0 ? -0.75 : 0.75, i < 2 ? -0.75 : 0.75);
    sum += texture(uShadowMap, vec3(at.xy + offset * uShadowTexel, at.z));
  }
  return sum * 0.25;
#else
  for (int y = 0; y < 4; y++)
    for (int x = 0; x < 4; x++)
      sum += texture(uShadowMap, vec3(at.xy + (vec2(float(x), float(y)) - 1.5) * 1.15 * uShadowTexel, at.z));
  return sum * 0.0625;
#endif
}

/** El foco no alumbra igual en todas partes: las caras grandes no quedan planas. */
float spot(vec3 world) {
  vec2 from = (world.xy - uSpot.xy) * uSpot.z;
  return 1.1 - 0.3 * smoothstep(0.0, 1.5, length(from));
}

/** Lo que se refleja mirando hacia una dirección: cielo, suelo y una pantalla de luz arriba. */
vec3 studio(vec3 direction, float rough) {
  vec3 color = mix(uGround, uSky, smoothstep(-0.9, 0.8, direction.y)) * 0.9;
  float panel = smoothstep(0.42 - 0.35 * rough, 0.62 + 0.3 * rough, direction.y * 0.75 + direction.z * 0.45 - abs(direction.x + 0.25) * 0.35);
  return color + uKeyColor * panel * (1.35 - rough);
}

/** Lo que pasa de blanco se oscurece sin cambiar de color: el flúor no se vuelve amarillo. */
vec3 fit(vec3 color) {
  return color / max(1.0, max(color.r, max(color.g, color.b)));
}

vec3 lit(vec3 albedo, float rough, float metal, float shade, vec3 normal, vec3 view, float shadow) {
  float facing = max(dot(normal, uKeyDirection), 0.0);
  // Además del cielo, la claridad que viene de donde está quien mira
  vec3 ambient = (mix(uGround, uSky, normal.y * 0.5 + 0.5) + uSky * 0.1 * max(normal.z, 0.0)) * shade;
  vec3 direct = uKeyColor * facing * shadow;
  vec3 halfway = normalize(uKeyDirection + view);
  float power = exp2(9.0 * (1.0 - rough) + 1.0);
  float glint = pow(max(dot(normal, halfway), 0.0), power) * (power + 8.0) * 0.075;
  vec3 base = mix(vec3(0.04), albedo, metal);
  float rim = pow(1.0 - max(dot(normal, view), 0.0), 5.0) * (1.0 - rough);
  vec3 mirror = base + (1.0 - base) * rim;
  vec3 color = albedo * (1.0 - metal) * (ambient + direct) + mirror * (direct * glint + studio(reflect(-view, normal), rough) * shade * mix(0.55 + 0.45 * shadow, 1.0, 1.0 - metal));
  // Lo muy claro no se quema
  float top = max(color.r, max(color.g, color.b));
  float soft = top > 0.8 ? 0.8 + 0.2 * (1.0 - exp(-(top - 0.8) / 0.2)) : top;
  return color * (soft / max(top, 1e-4));
}
`;

const SOLID_VERTEX = /* glsl */ `
attribute vec3 aColor;
attribute vec4 aSurface;
#ifdef SCREWS
attribute float aPart;
attribute float aLive;
varying float vLive;
flat varying float vPart;
#endif
#ifdef GLOWS
attribute float aGlow;
varying float vGlow;
#endif
varying vec3 vColor;
varying vec3 vSurface;
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  vec4 local = vec4(position, 1.0);
  vec3 turned = normal;
#ifdef USE_INSTANCING
  local = instanceMatrix * local;
  turned = mat3(instanceMatrix) * turned;
#endif
  vec4 world = modelMatrix * local;
  vNormalW = mat3(modelMatrix) * turned;
  vWorld = world.xyz;
  vColor = pow(aColor, vec3(2.2));
#ifdef USE_INSTANCING_COLOR
  vColor *= mix(instanceColor, vec3(1.0), aSurface.w);
#endif
  vSurface = aSurface.xyz;
#ifdef SCREWS
  vLive = aLive;
  vPart = aPart;
#endif
#ifdef GLOWS
  vGlow = aGlow;
#endif
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const SOLID_FRAGMENT = /* glsl */ `
${LIGHT}
uniform float uOpacity;
varying vec3 vColor;
varying vec3 vSurface;
varying vec3 vNormalW;
varying vec3 vWorld;
#ifdef SCREWS
varying float vLive;
flat varying float vPart;
uniform vec3 uFluor;
uniform vec3 uInk;
#endif
#ifdef GLOWS
varying float vGlow;
uniform vec3 uFluor;
#endif
void main() {
  vec3 normal = normalize(vNormalW);
  vec3 view = normalize(cameraPosition - vWorld);
  float shadow = shadowAt(vWorld, normal) * spot(vWorld);
  vec3 albedo = vColor;
  vec3 surface = vSurface;
  vec3 own = vec3(0.0);
#ifdef SCREWS
  // Con tensión, la borna es el punto flúor del logotipo sobre tinta
  if (vPart < 1.5) albedo = mix(albedo, uInk, vLive);
  else if (vPart < 2.5) {
    albedo = mix(albedo, uFluor, vLive);
    surface.y *= 1.0 - vLive;
    own = uFluor * 0.22 * vLive;
  }
#endif
#ifdef GLOWS
  own = uFluor * vGlow * 0.45;
  albedo = mix(albedo, uFluor, vGlow);
#endif
  vec3 color = lit(albedo, surface.x, surface.y, surface.z, normal, view, shadow) + own;
  gl_FragColor = vec4(fit(color), uOpacity);
  #include <colorspace_fragment>
}
`;

const DEPTH_FRAGMENT = /* glsl */ `void main() { gl_FragColor = vec4(1.0); }`;

export interface SolidOptions {
  screws?: boolean;
  glows?: boolean;
  fewTaps?: boolean;
  /** Se puede desvanecer. */
  fades?: boolean;
}

const linear = (hex: string) => new THREE.Color(hex);

export function solidMaterial(shared: SharedUniforms, options: SolidOptions = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: SOLID_VERTEX,
    fragmentShader: SOLID_FRAGMENT,
    uniforms: { ...shared, uOpacity: { value: 1 }, uFluor: { value: linear(BRAND.fluor) }, uInk: { value: linear(BRAND.ink) } },
    defines: { ...(options.screws ? { SCREWS: "" } : {}), ...(options.glows ? { GLOWS: "" } : {}), ...(options.fewTaps ? { FEW_TAPS: "" } : {}) },
    transparent: options.fades === true,
  });
}

/** Para la sombra: solo la profundidad. */
export function solidDepth(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
void main() {
  vec4 local = vec4(position, 1.0);
#ifdef USE_INSTANCING
  local = instanceMatrix * local;
#endif
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * local;
}`,
    fragmentShader: DEPTH_FRAGMENT,
    colorWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1.4,
    polygonOffsetUnits: 2,
  });
}

// ---------------------------------------------------------------------------
// Cables
// ---------------------------------------------------------------------------

/**
 * Datos de cada cable en una textura de dos filas: arriba, lo que va puesto (0 a
 * 1), lo apagado, el resalte y el parpadeo; abajo, su color, su largo y su radio.
 */
const WIRE_STATE = /* glsl */ `
uniform highp sampler2D uWires;
attribute float aWire;
attribute vec2 aAlong;
`;

export function wireMaterial(shared: SharedUniforms, wires: THREE.IUniform<THREE.DataTexture | null>, backdrop: THREE.IUniform<THREE.Color>, tipLength: { ferrule: number; bare: number }, options: { fewTaps?: boolean } = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: { ...(options.fewTaps ? { FEW_TAPS: "" } : {}), FERRULE: tipLength.ferrule.toFixed(4), BARE: tipLength.bare.toFixed(4) },
    uniforms: {
      ...shared,
      uWires: wires,
      uBackdrop: backdrop,
      uPalette: { value: WIRE_ORDER.map((color) => linear(WIRE_COLORS[color].hex)) },
      uStripe: { value: linear(EARTH_STRIPE) },
      uBad: { value: linear(BRAND.bad) },
      uCopper: { value: linear("#c9834e") },
      uFerrule: { value: linear("#dfe3de") },
    },
    vertexShader: /* glsl */ `
${WIRE_STATE}
varying vec3 vNormalW;
varying vec3 vWorld;
varying vec2 vAlong;
flat varying vec4 vState;
flat varying vec4 vWire;
void main() {
  ivec2 at = ivec2(int(aWire + 0.5), 0);
  vState = texelFetch(uWires, at, 0);
  vWire = texelFetch(uWires, at + ivec2(0, 1), 0);
  vAlong = aAlong;
  vNormalW = normal;
  vWorld = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: /* glsl */ `
${LIGHT}
uniform vec3 uPalette[4];
uniform vec3 uStripe;
uniform vec3 uBad;
uniform vec3 uCopper;
uniform vec3 uFerrule;
uniform vec3 uBackdrop;
uniform float uTime;
varying vec3 vNormalW;
varying vec3 vWorld;
varying vec2 vAlong;
flat varying vec4 vState;
flat varying vec4 vWire;
void main() {
  float length_ = vWire.y;
  // Recién puesto: se dibuja de una punta a la otra
  if (vAlong.x > vState.x * (length_ + 0.02)) discard;
  vec3 normal = normalize(vNormalW);
  vec3 view = normalize(cameraPosition - vWorld);
  int kind = int(vWire.x + 0.5);
  vec3 albedo = uPalette[kind];
  float rough = 0.36;
  float metal = 0.0;
  if (kind == 3) {
    // Verde y amarillo a listas, con un poco de giro
    float turn = fract(vAlong.y * 2.0 + vAlong.x * 1.1);
    float soft = fwidth(vAlong.y * 2.0 + vAlong.x * 1.1);
    float stripe = smoothstep(0.0, soft + 0.02, turn - 0.62) * (1.0 - smoothstep(1.0 - soft - 0.02, 1.0, turn));
    albedo = mix(albedo, uStripe, stripe);
  }
  // Punteras en las bornas y cobre a la vista en los que esperan
  int tips = int(vWire.w + 0.5);
  float fromEnd = length_ - vAlong.x;
  if (((tips & 1) != 0 && vAlong.x < FERRULE) || ((tips & 2) != 0 && fromEnd < FERRULE)) {
    albedo = uFerrule;
    rough = 0.45;
  } else if ((tips & 4) != 0 && fromEnd < BARE) {
    albedo = uCopper;
    rough = 0.28;
    metal = 1.0;
  }
  float shadow = shadowAt(vWorld, normal) * spot(vWorld);
  // Al fondo de la caja y bajo otros cables llega menos luz
  float shade = mix(0.62, 1.0, smoothstep(0.05, 0.5, vWorld.z));
  vec3 color = lit(albedo, rough, metal, shade, normal, view, shadow);
  // Sin servicio, más pálido; si se resaltan otros, casi del color del fondo
  color = mix(color, uBackdrop * (0.55 + 0.45 * shadow) * (0.8 + 0.2 * normal.z), vState.y);
  // El culpable de un fallo parpadea en rojo
  color = mix(color, uBad * (0.75 + 0.25 * normal.z), vState.w);
  gl_FragColor = vec4(fit(color), 1.0);
  #include <colorspace_fragment>
}`,
  });
}

export function wireDepth(wires: THREE.IUniform<THREE.DataTexture | null>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uWires: wires },
    vertexShader: /* glsl */ `
${WIRE_STATE}
varying float vRest;
void main() {
  ivec2 at = ivec2(int(aWire + 0.5), 0);
  vRest = texelFetch(uWires, at, 0).x * (texelFetch(uWires, at + ivec2(0, 1), 0).y + 0.02) - aAlong.x;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: /* glsl */ `
varying float vRest;
void main() {
  if (vRest < 0.0) discard;
  gl_FragColor = vec4(1.0);
}`,
    colorWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1.4,
    polygonOffsetUnits: 2,
  });
}

/** Funda alrededor de los cables resaltados: el mismo cable, más gordo y del revés. `extra`: lo que sobresale, en centésimas de píxel. */
export function wireHull(wires: THREE.IUniform<THREE.DataTexture | null>, color: string, grow: THREE.IUniform<number>, extra: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uWires: wires, uGrow: grow, uExtra: { value: extra }, uTint: { value: linear(color) } },
    side: THREE.BackSide,
    vertexShader: /* glsl */ `
${WIRE_STATE}
uniform float uGrow;
uniform float uExtra;
varying float vRest;
void main() {
  ivec2 at = ivec2(int(aWire + 0.5), 0);
  vec4 state = texelFetch(uWires, at, 0);
  vRest = state.x * (texelFetch(uWires, at + ivec2(0, 1), 0).y + 0.02) - aAlong.x;
  if (state.z < 0.01) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  // Un ancho fijo en la pantalla, y de cerca nunca más fino que un tercio
  float depth = -(viewMatrix * vec4(position, 1.0)).z;
  vec4 grown = vec4(position + normal * max(uExtra * 0.33, uGrow * depth * uExtra * 100.0) * state.z, 1.0);
  gl_Position = projectionMatrix * viewMatrix * grown;
  // Con la profundidad de algo más adelante: la pared de la caja no se come el resalte del cable que va pegado a ella
  vec4 nearer = projectionMatrix * viewMatrix * vec4(grown.xyz + normalize(cameraPosition - position) * 0.022, 1.0);
  gl_Position.z = nearer.z / nearer.w * gl_Position.w;
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uTint;
varying float vRest;
void main() {
  if (vRest < 0.0) discard;
  gl_FragColor = vec4(uTint, 1.0);
  #include <colorspace_fragment>
}`,
  });
}

/** Cable que propone la guía o el que se va a poner: rayas flúor que avanzan, con canto de tinta. */
export function ghostMaterial(shared: SharedUniforms, edge: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uTint: { value: linear(edge ? BRAND.ink : BRAND.fluor) }, uGrowth: { value: edge ? 0.011 : 0.002 } },
    side: edge ? THREE.BackSide : THREE.FrontSide,
    vertexShader: /* glsl */ `
attribute vec2 aAlong;
uniform float uGrowth;
varying float vAlong;
varying vec3 vNormalW;
void main() {
  vAlong = aAlong.x;
  vNormalW = normal;
  gl_Position = projectionMatrix * viewMatrix * vec4(position + normal * uGrowth, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uTint;
uniform vec3 uKeyDirection;
uniform float uTime;
varying float vAlong;
varying vec3 vNormalW;
void main() {
  if (fract(vAlong * 8.5 - uTime * 1.1) > 0.56) discard;
  gl_FragColor = vec4(uTint * (0.78 + 0.22 * max(dot(normalize(vNormalW), uKeyDirection), 0.0)), 1.0);
  #include <colorspace_fragment>
}`,
  });
}

// ---------------------------------------------------------------------------
// Rótulos, pared, cristal, aros y brillos
// ---------------------------------------------------------------------------

/** Rótulos impresos en los aparatos y en la tapa: un recorte de una textura. */
export function decalMaterial(shared: SharedUniforms, map: THREE.Texture, options: { fewTaps?: boolean } = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: options.fewTaps ? { FEW_TAPS: "" } : {},
    uniforms: { ...shared, uMap: { value: map }, uOpacity: { value: 1 } },
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  vUv = uv;
  vNormalW = normal;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`,
    fragmentShader: /* glsl */ `
${LIGHT}
uniform sampler2D uMap;
uniform float uOpacity;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  vec4 texel = texture2D(uMap, vUv);
  if (texel.a < 0.01) discard;
  vec3 normal = normalize(vNormalW);
  vec3 color = lit(texel.rgb, 0.45, 0.0, 1.0, normal, normalize(cameraPosition - vWorld), shadowAt(vWorld, normal) * spot(vWorld));
  gl_FragColor = vec4(fit(color), texel.a * uOpacity);
  #include <colorspace_fragment>
}`,
  });
}

/** Pared: más clara alrededor del cuadro, con la sombra de la caja y la del foco. */
export function wallMaterial(shared: SharedUniforms, options: { fewTaps?: boolean } = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    defines: options.fewTaps ? { FEW_TAPS: "" } : {},
    uniforms: { ...shared, uCenter: { value: new THREE.Vector2() }, uHalf: { value: new THREE.Vector2(1, 1) }, uNear: { value: new THREE.Color() }, uFar: { value: new THREE.Color() } },
    vertexShader: /* glsl */ `
varying vec3 vWorld;
void main() {
  vWorld = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: /* glsl */ `
${LIGHT}
uniform vec2 uCenter;
uniform vec2 uHalf;
uniform vec3 uNear;
uniform vec3 uFar;
varying vec3 vWorld;
/** Sombra difuminada de un rectángulo (aproximación de la gaussiana). */
float boxShade(vec2 at, vec2 half_, float blur) {
  vec2 low = (at + half_) / blur;
  vec2 high = (at - half_) / blur;
  vec2 cover = 0.5 * (low / sqrt(1.0 + low * low) - high / sqrt(1.0 + high * high));
  return clamp(cover.x * cover.y, 0.0, 1.0);
}
void main() {
  vec2 at = vWorld.xy - uCenter;
  float far = length(at / (uHalf + 1.6));
  vec3 color = mix(uNear, uFar, smoothstep(0.35, 1.7, far));
  // Roce de la caja con la pared y sombra larga, hacia abajo a la derecha
  float touch = boxShade(at, uHalf, 0.12);
  float thrown = boxShade(at - vec2(0.24, -0.42), uHalf, 0.34);
  float sharp = 1.0 - shadowAt(vWorld, vec3(0.0, 0.0, 1.0));
  color *= 1.0 - 0.34 * touch - 0.2 * thrown * (1.0 - touch) - 0.1 * sharp;
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`,
  });
}

/** Cristal ahumado de la puerta: oscurece un poco y refleja la pantalla de luz. */
export function glassMaterial(shared: SharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uOpacity: { value: 1 } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormalW = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * viewMatrix * world;
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uKeyColor;
uniform vec3 uSky;
uniform float uOpacity;
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  vec3 normal = normalize(vNormalW);
  vec3 view = normalize(cameraPosition - vWorld);
  float rim = pow(1.0 - abs(dot(normal, view)), 3.0);
  vec3 seen = reflect(-view, normal);
  // Dos franjas de luz en diagonal, como las de una ventana: cruzan el cristal al girar el cuadro
  float line = seen.x * 1.1 + seen.y * 1.5 + 0.62;
  float band = smoothstep(-0.02, 0.1, line) * (1.0 - smoothstep(0.24, 0.3, line)) + 0.55 * smoothstep(0.36, 0.4, line) * (1.0 - smoothstep(0.45, 0.5, line));
  vec3 color = mix(vec3(0.018, 0.026, 0.024), uSky + uKeyColor * 0.5, clamp(band * 0.42 + rim * 0.5, 0.0, 1.0));
  gl_FragColor = vec4(color, clamp(0.42 + band * 0.1 + rim * 0.4, 0.0, 1.0) * uOpacity);
  #include <colorspace_fragment>
}`,
  });
}

/** Aros de las bornas elegidas o señaladas: siempre de cara y por encima de todo. */
export function ringMaterial(shared: SharedUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uFluor: { value: linear(BRAND.fluor) }, uBad: { value: linear(BRAND.bad) }, uInk: { value: linear(BRAND.ink) }, uView: { value: new THREE.Vector2(1, 1) } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    // xyz: centro; w: radio en el cuadro. aLook: radio mínimo en píxeles, relleno, latido y presencia (2: en rojo, un fallo)
    vertexShader: /* glsl */ `
attribute vec4 aSpot;
attribute vec4 aLook;
uniform vec2 uView;
varying vec2 vAt;
varying float vRadius;
flat varying vec4 vLook;
void main() {
  vec4 center = viewMatrix * vec4(aSpot.xyz, 1.0);
  float pixels = aSpot.w * projectionMatrix[1][1] / -center.z * uView.y * 0.5;
  float radius = max(pixels, aLook.x);
  vRadius = radius;
  vLook = aLook;
  float reach = radius * 1.7 + 4.0;
  vAt = position.xy * reach;
  vec4 clip = projectionMatrix * center;
  clip.xy += position.xy * reach * 2.0 / uView * clip.w;
  gl_Position = clip;
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uFluor;
uniform vec3 uBad;
uniform vec3 uInk;
uniform float uTime;
varying vec2 vAt;
varying float vRadius;
flat varying vec4 vLook;
void main() {
  vec3 tint = vLook.w > 1.5 ? uBad : uFluor;
  float far = length(vAt);
  float fill = 1.0 - smoothstep(vRadius - 1.0, vRadius, far);
  float outer = 1.0 - smoothstep(vRadius + 1.6, vRadius + 2.6, far);
  float edge = outer * smoothstep(vRadius - 0.8, vRadius, far);
  float core = fill * smoothstep(vRadius - 3.6, vRadius - 2.8, far);
  vec3 color = mix(tint, uInk, edge);
  float alpha = max(max(edge, core), fill * vLook.y);
  if (vLook.z > 0.0) {
    float beat = fract(uTime / 1.2);
    float wave = vRadius * (0.8 + 0.8 * beat);
    float halo = (1.0 - smoothstep(1.0, 2.6, abs(far - wave))) * (1.0 - beat);
    color = mix(color, tint, halo * (1.0 - alpha));
    alpha = max(alpha, halo * vLook.z);
  }
  alpha *= min(vLook.w, 1.0);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}`,
  });
}

/** Resplandor de lo que tiene tensión: se suma a lo que hay detrás. */
export function haloMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uFluor: { value: linear(BRAND.fluor) }, uStrength: { value: 0.5 } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
attribute vec4 aSpot;
attribute float aGlow;
varying vec2 vAt;
varying float vGlow;
void main() {
  vAt = position.xy;
  vGlow = aGlow;
  vec4 center = viewMatrix * vec4(aSpot.xyz, 1.0);
  center.xy += position.xy * aSpot.w;
  gl_Position = projectionMatrix * center;
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uFluor;
uniform float uStrength;
varying vec2 vAt;
varying float vGlow;
void main() {
  float far = length(vAt);
  float alpha = pow(max(0.0, 1.0 - far), 2.2) * vGlow * uStrength;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(uFluor, alpha);
  #include <colorspace_fragment>
}`,
  });
}
