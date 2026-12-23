// Materiales del visor. Todos comparten unas pocas tablas que viven en la
// tarjeta gráfica (plantas y canales): enseñar u ocultar una planta, separar
// las plantas, ocultar un circuito o resaltarlo es cambiar un número de una
// tabla, sin rehacer geometría ni compilar nada.
//
// Los colores que dependen del tema van en valores sueltos (uniforms): cambiar
// de tema claro a oscuro no compila ningún programa nuevo.

import * as THREE from "three";
import { CONDUCTOR_DRAW_COLORS, PROTECTION_STRIPE_COLOR } from "../colores";
import { ATLAS_COLUMNS, SYMBOL_INDEX, SYMBOL_SLOTS } from "../simbolos-mecanismos";
import { ROOM_TABLE_WIDTH } from "./piezas";

/**
 * Plantas que caben en la tabla de plantas. Cada planta ocupa un texel:
 * x = cuánto sube (plantas separadas), y = si se ve, z = si está entre la más
 * baja y la más alta que se ven, w = altura del corte en el mundo (muy alta si
 * no se corta).
 */
export const FLOOR_TABLE_SIZE = 256;
/** Canales por fila de la tabla de canales (cada canal ocupa dos filas). */
export const CHANNEL_TABLE_WIDTH = 1024;

/** Valores que comparten todos los materiales. */
export interface SharedUniforms {
  uFloorTable: { value: THREE.DataTexture };
  uChannelTable: { value: THREE.DataTexture };
  uViewportHeight: { value: number };
  uPixelRatio: { value: number };
  /** 1 con la cámara dentro de una planta: los muros se pintan macizos. */
  uInterior: { value: number };
  /** 1 en «Rayos X». */
  uXray: { value: number };
  /** 1 si hay algún circuito resaltado (se pinta en una segunda pasada). */
  uEmphasisActive: { value: number };
  /** 1 si hay algún circuito elegido (los puntos de los demás se apagan). */
  uChosenActive: { value: number };
  /** 0 en «Solo instalación»: muros, suelos y forjados no se pintan. */
  uStructure: { value: number };
  /** 1 si se ven los mecanismos de cada símbolo (por su número en `SYMBOL_KEYS`), 0 si se han ocultado en la leyenda. */
  uSymbolShown: { value: Float32Array };
  /** 0 de día y 1 de noche (entre medias, mientras cambia). */
  uNight: { value: number };
  /** Cuánto manda la luz calculada de cada sitio: algo menos en la maqueta vista desde fuera que por dentro. */
  uBake: { value: number };
  /** Lámparas encendidas: una fila por planta y una columna por estancia. */
  uRoomTable: { value: THREE.DataTexture };
}

export function createFloorTable(): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Float32Array(FLOOR_TABLE_SIZE * 4), FLOOR_TABLE_SIZE, 1, THREE.RGBAFormat, THREE.FloatType);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createChannelTable(rows: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Float32Array(CHANNEL_TABLE_WIDTH * rows * 4), CHANNEL_TABLE_WIDTH, rows, THREE.RGBAFormat, THREE.FloatType);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Tabla de lámparas, con todas encendidas. */
export function createRoomTable(): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Uint8Array(ROOM_TABLE_WIDTH * FLOOR_TABLE_SIZE).fill(255), ROOM_TABLE_WIDTH, FLOOR_TABLE_SIZE, THREE.RedFormat);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createSharedUniforms(): SharedUniforms {
  return {
    uFloorTable: { value: createFloorTable() },
    uChannelTable: { value: createChannelTable(8) },
    uViewportHeight: { value: 1 },
    uPixelRatio: { value: 1 },
    uInterior: { value: 0 },
    uXray: { value: 0 },
    uEmphasisActive: { value: 0 },
    uChosenActive: { value: 0 },
    uStructure: { value: 1 },
    uSymbolShown: { value: new Float32Array(SYMBOL_SLOTS).fill(1) },
    uNight: { value: 0 },
    uBake: { value: BAKE_OUTSIDE },
    uRoomTable: { value: createRoomTable() },
  };
}

/** Cuánto manda la luz calculada: en la maqueta y por dentro. */
export const BAKE_OUTSIDE = 0.62;
export const BAKE_INSIDE = 1;

// ---------------------------------------------------------------------------
// Trozos de GLSL comunes
// ---------------------------------------------------------------------------

const VERTEX_PARS = /* glsl */ `
uniform highp sampler2D uFloorTable;
uniform highp sampler2D uChannelTable;
uniform float uStructure;
uniform float uEmphasisActive;
uniform float uXray;
uniform float uViewportHeight;
uniform float uSymbolShown[ ${SYMBOL_SLOTS} ];
varying float vEngineY;
varying float vEngineCut;
vec4 engineFloor( float index ) {
  return texelFetch( uFloorTable, ivec2( int( index + 0.5 ), 0 ), 0 );
}
vec4 engineChannel( float index, int row ) {
  int i = int( index + 0.5 );
  return texelFetch( uChannelTable, ivec2( i % ${CHANNEL_TABLE_WIDTH}, ( i / ${CHANNEL_TABLE_WIDTH} ) * 2 + row ), 0 );
}
// Metros que ocupa un píxel a esa distancia de la cámara (en las vistas sin perspectiva, a cualquiera).
float engineMetersPerPixel( float depth ) {
  return mix( 1.0, max( 0.0001, depth ), - projectionMatrix[ 2 ][ 3 ] ) * 2.0 / ( projectionMatrix[ 1 ][ 1 ] * uViewportHeight );
}
`;

/** Si las lámparas de una estancia están encendidas (la estancia 0 es ninguna: siempre). */
export const LAMP_STATE = /* glsl */ `
uniform sampler2D uRoomTable;
float engineLamps( float room, float floorIndex ) {
  if ( room < 0.5 ) return 1.0;
  return texelFetch( uRoomTable, ivec2( int( room + 0.5 ), int( floorIndex + 0.5 ) ), 0 ).r;
}
`;

/**
 * Color de la luz en un sitio, a partir de la que le llega de las ventanas y de
 * las lámparas (0–1). De día es casi blanca y algo azulada en la sombra; de
 * noche solo quedan la penumbra y la luz cálida de las lámparas encendidas.
 */
const LIGHT_COLOR = /* glsl */ `
uniform float uNight;
uniform float uBake;
vec3 engineLight( float day, float lamp ) {
  vec3 fromWindows = vec3( 0.60, 0.61, 0.635 ) + vec3( 0.66, 0.645, 0.60 ) * day;
  vec3 byDay = mix( vec3( 0.98 ), fromWindows, uBake ) + vec3( 0.10, 0.072, 0.03 ) * lamp;
  vec3 byNight = vec3( 0.05, 0.062, 0.092 ) + vec3( 1.24, 1.0, 0.72 ) * lamp * ( 0.6 + 0.7 * lamp );
  return mix( byDay, byNight, uNight );
}
`;

/** Planta de cada vértice: cuánto sube (plantas separadas) y si se ve. */
const FLOOR_SINGLE = /* glsl */ `
  vec4 engineF = engineFloor( aFloor );
  float engineLift = engineF.x;
  float engineShow = engineF.y;
`;

/** Tubos: cada extremo es de su planta (un montante va de una a otra). */
const FLOOR_PAIR = /* glsl */ `
  float engineA = mod( aFloors, 1024.0 );
  float engineB = floor( aFloors / 1024.0 + 0.0001 );
  vec4 engineF = engineFloor( engineA );
  vec4 engineFB = engineFloor( engineB );
  float engineLift = engineF.x;
  float engineShow = abs( engineA - engineB ) < 0.5 ? engineF.y : engineF.z * engineFB.z;
`;

/** Canal de cada vértice o copia: color y radio; oculto, resaltado, cuánto se ve y radio de sus conductores. Los negativos son piezas de obra. */
const CHANNEL = /* glsl */ `
  vec4 engineC0 = vec4( 0.5, 0.5, 0.5, 0.0 );
  vec4 engineC1 = vec4( 0.0, 0.0, 1.0, 0.0 );
  if ( aChannel > - 0.5 ) {
    engineC0 = engineChannel( aChannel, 0 );
    engineC1 = engineChannel( aChannel, 1 );
  } else if ( aChannel < - 1.5 ) {
    engineShow *= uStructure;
  }
  engineShow *= 1.0 - engineC1.x;
`;

/** Mecanismos: si su tipo se ha ocultado en la leyenda, no se pintan. */
const SYMBOL = /* glsl */ `
  if ( aSymbol > - 0.5 ) engineShow *= uSymbolShown[ int( aSymbol + 0.5 ) ];
`;

const PROJECT = /* glsl */ `
vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
mvPosition.y += engineLift;
vec4 engineWorld = modelMatrix * mvPosition;
vEngineY = engineWorld.y;
vEngineCut = engineF.w;
mvPosition = viewMatrix * engineWorld;
gl_Position = projectionMatrix * mvPosition;
if ( engineShow < 0.5 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
`;

/**
 * Lo macizo no se vacía al cortarlo: sus vértices bajan hasta la altura del
 * corte y así queda con su tapa, como una maqueta. Lo que empieza por encima
 * del corte no se pinta.
 */
const FLATTEN_AT_CUT = /* glsl */ `vec4 engineWorld = modelMatrix * mvPosition;
#ifdef USE_INSTANCING
  float engineLowest = ( modelMatrix * vec4( instanceMatrix[ 3 ].xyz, 1.0 ) ).y + engineLift - 0.5 * ( abs( instanceMatrix[ 0 ].y ) + abs( instanceMatrix[ 1 ].y ) + abs( instanceMatrix[ 2 ].y ) );
  if ( engineLowest >= engineF.w ) engineShow = 0.0;
#endif
engineWorld.y = min( engineWorld.y, engineF.w );`;
const flattened = (project: string) => project.replace("vec4 engineWorld = modelMatrix * mvPosition;", FLATTEN_AT_CUT).replace("vEngineCut = engineF.w;", "vEngineCut = engineF.w + 1.0;");

/** Acerca a la cámara lo que se dibuja, lo que ocupan `pixels` píxeles a su distancia. */
const forwardStep = (pixels: number) => `mvPosition = viewMatrix * engineWorld;
float engineStep = ${pixels.toFixed(2)} * engineMetersPerPixel( 1.0 );
if ( projectionMatrix[ 2 ][ 3 ] == 0.0 ) mvPosition.z += engineStep;
else mvPosition.xyz *= 1.0 - engineStep;`;

/** Lo mismo con los metros que diga una variable de GLSL. */
const nearerStep = (metres: string) => `mvPosition = viewMatrix * engineWorld;
if ( projectionMatrix[ 2 ][ 3 ] == 0.0 ) mvPosition.z += ${metres};
else mvPosition.xyz *= 1.0 - min( ${metres} / max( length( mvPosition.xyz ), 0.0001 ), 0.45 );`;

const FRAGMENT_PARS = /* glsl */ `
uniform float uInterior;
uniform float uXray;
varying float vEngineY;
varying float vEngineCut;
`;

/** Corte por altura: cada planta guarda en su fila la altura (en el mundo) a la que se corta. */
const FRAGMENT_CUT = /* glsl */ `
  if ( vEngineY > vEngineCut ) discard;
`;

interface PatchOptions {
  floors: "single" | "pair";
  channel: boolean;
  /** Copias que pueden ser de un mecanismo (atributo `aSymbol`). */
  symbol?: boolean;
  /** Atributos y varyings propios del material. */
  vertexPars?: string;
  /** Código al principio de main(), después de calcular la planta y el canal. */
  vertexMain?: string;
  /** Píxeles que se acerca a la cámara (sin moverse en pantalla), para las rayas que van justo encima de una cara. */
  forward?: number;
  /** Variable de `vertexMain` con los metros que se acerca a la cámara (sin moverse en pantalla), para lo que tiene que tapar lo que lleva pegado detrás. */
  nearer?: string;
  /** Sustituye a begin_vertex (si hace falta otro `transformed`). */
  beginVertex?: string;
  /** Sustituye a beginnormal_vertex (si hace falta otro `objectNormal`). */
  beginNormal?: string;
  /** Pieza maciza: el corte le pone tapa en vez de dejarla hueca. */
  solid?: boolean;
  fragmentPars?: string;
  fragmentMain?: string;
  /** Sustituciones en el fragment shader: [trozo de three.js, código nuevo]. */
  fragmentReplace?: Array<[string, string]>;
  /** Pasada que solo deja la profundidad: no calcula ningún color. */
  bareFragment?: boolean;
  uniforms?: Record<string, { value: unknown }>;
}

/**
 * Las caras de menos de un píxel, vistas casi de canto, se dibujan con una
 * profundidad poco fiable y podían soltar puntos a través de una pared. Con
 * esto quedan siempre un pelo más atrás; en las demás no se nota.
 */
function settleSlivers(material: THREE.Material) {
  material.polygonOffset = true;
  material.polygonOffsetFactor = 0.08;
  material.polygonOffsetUnits = 0;
}

/** Paso al espacio de la cámara: con el corte aplanado o vacío y, si hace falta, un poco más cerca. */
function projectVertex({ solid, forward, nearer }: PatchOptions): string {
  const project = solid ? flattened(PROJECT) : PROJECT;
  const step = forward ? forwardStep(forward) : nearer ? nearerStep(nearer) : "";
  return step ? project.replace("mvPosition = viewMatrix * engineWorld;", step) : project;
}

/** Pone el código común (plantas, canales, corte) en un material de three.js. */
export function patch(material: THREE.Material, shared: SharedUniforms, key: string, options: PatchOptions) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, options.uniforms ?? {});
    const attributes = [options.floors === "single" ? "attribute float aFloor;" : "attribute float aFloors;", options.channel ? "attribute float aChannel;" : "", options.symbol ? "attribute float aSymbol;" : ""].join("\n");
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERTEX_PARS}\n${attributes}\n${options.vertexPars ?? ""}`)
      .replace("void main() {", `void main() {\n${options.floors === "single" ? FLOOR_SINGLE : FLOOR_PAIR}\n${options.channel ? CHANNEL : ""}\n${options.symbol ? SYMBOL : ""}\n  engineShow *= ${options.channel ? "1.0" : "uStructure"};\n${options.vertexMain ?? ""}`)
      .replace("#include <project_vertex>", projectVertex(options));
    if (options.beginNormal) shader.vertexShader = shader.vertexShader.replace("#include <beginnormal_vertex>", options.beginNormal);
    if (options.beginVertex) shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", options.beginVertex);
    if (options.bareFragment) {
      shader.fragmentShader = "void main() {\n  gl_FragColor = vec4( 1.0 );\n}";
      return;
    }
    let fragment = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAGMENT_PARS}\n${options.fragmentPars ?? ""}`)
      .replace("void main() {", `void main() {\n${FRAGMENT_CUT}\n${options.fragmentMain ?? ""}`);
    for (const [from, to] of options.fragmentReplace ?? []) fragment = fragment.replace(from, to);
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => `instalacalc-${key}-8`;
}

// ---------------------------------------------------------------------------
// Quién tapa a quién
// ---------------------------------------------------------------------------

/**
 * La instalación manda: un mueble nunca la tapa del todo. Cada píxel lleva unas
 * marcas (la plantilla o «stencil» de la imagen): `install`, si ahí se ve algo
 * de la instalación; `done`, si ya no hay que pintarle más mueble encima, y
 * `chosen`, si lo que se ve es un tubo resaltado. Los muebles se pintan después
 * que los tubos: macizos donde no hay marca y casi transparentes donde la hay.
 */
const MARK = { install: 1, done: 2, chosen: 4 } as const;

interface Marking {
  /** Marcas que mira para pintar (y cómo tienen que estar, en `ref`). Sin ellas, pinta siempre. */
  look?: number;
  ref: number;
  /** Marcas que cambia donde pinta: quedan como en `ref` o, con `flip`, del revés. */
  write?: number;
  flip?: boolean;
}

function mark(material: THREE.Material, { look = 0, ref, write = 0, flip = false }: Marking) {
  material.stencilWrite = true;
  material.stencilFunc = look > 0 ? THREE.EqualStencilFunc : THREE.AlwaysStencilFunc;
  material.stencilFuncMask = look > 0 ? look : 0xff;
  material.stencilRef = ref;
  material.stencilWriteMask = write;
  material.stencilZPass = write === 0 ? THREE.KeepStencilOp : flip ? THREE.InvertStencilOp : THREE.ReplaceStencilOp;
}

/** Lo translúcido que se pinta después de los tubos (velos, vidrios, halos) no los empaña. */
const behindInstall = (material: THREE.Material) => mark(material, { look: MARK.install, ref: 0 });

// ---------------------------------------------------------------------------
// Colores del modelo, de día y de noche
// ---------------------------------------------------------------------------

export interface Palette {
  /** Aristas de los muros y su opacidad. */
  edge: THREE.Color;
  edgeAlpha: number;
  /** Trazas de la carpintería en el suelo. */
  mark: THREE.Color;
  /** Muros vistos por detrás, casi transparentes. */
  veil: THREE.Color;
  veilAlpha: number;
  floor: THREE.Color;
  wood: THREE.Color;
  wall: THREE.Color;
  footprint: THREE.Color;
  cap: THREE.Color;
  threshold: THREE.Color;
  ceiling: THREE.Color;
  glass: THREE.Color;
  shade: THREE.Color;
  occlusion: number;
  shadowAlpha: number;
  /** Cielo que se ve por las ventanas desde dentro: abajo y arriba. */
  skyLow: THREE.Color;
  skyHigh: THREE.Color;
  haloAlpha: number;
}

const color = (hex: string) => new THREE.Color(hex);

/** De día: papel, madera clara y paredes blancas. */
const DAY_PALETTE: Palette = {
  edge: color("#0e1110"),
  edgeAlpha: 0.34,
  mark: color("#4f5650"),
  veil: color("#4f5650"),
  veilAlpha: 0.09,
  floor: color("#e7e8e6"),
  wood: color("#dcc6a6"),
  wall: color("#fbfaf8"),
  footprint: color("#3a403b"),
  cap: color("#3d433e"),
  threshold: color("#cfd2cb"),
  ceiling: color("#ffffff"),
  glass: color("#5aa9e6"),
  shade: color("#0e1110"),
  occlusion: 0.24,
  shadowAlpha: 0.2,
  skyLow: color("#f3f8fb"),
  skyHigh: color("#a9d2f0"),
  haloAlpha: 0.45,
};

/** De noche: los mismos materiales, con los remates claros para que se lea la planta sobre el fondo oscuro. */
const NIGHT_PALETTE: Palette = {
  edge: color("#f1f3ee"),
  edgeAlpha: 0.26,
  mark: color("#a3aba5"),
  veil: color("#f1f3ee"),
  veilAlpha: 0.055,
  floor: color("#dcdedd"),
  wood: color("#d3b58c"),
  wall: color("#f4f1ec"),
  footprint: color("#060a14"),
  cap: color("#8d948f"),
  threshold: color("#bfc2bc"),
  ceiling: color("#f6f4ef"),
  glass: color("#6fa8d8"),
  shade: color("#000000"),
  occlusion: 0.42,
  shadowAlpha: 0.5,
  skyLow: color("#22324f"),
  skyHigh: color("#0a1120"),
  haloAlpha: 0.9,
};

/** Colores entre el día (0) y la noche (1). */
export function paletteAt(night: number): Palette {
  const result = {} as Record<keyof Palette, THREE.Color | number>;
  for (const key of Object.keys(DAY_PALETTE) as Array<keyof Palette>) {
    const from = DAY_PALETTE[key];
    const to = NIGHT_PALETTE[key];
    result[key] = typeof from === "number" ? from + ((to as number) - from) * night : from.clone().lerp(to as THREE.Color, night);
  }
  return result as unknown as Palette;
}

// ---------------------------------------------------------------------------
// Suelo, techo y remates
// ---------------------------------------------------------------------------

/** Valores del suelo que cambian con el día y la noche (compartidos por todas las plantas). */
export interface SurfaceTheme {
  uTile: { value: THREE.Color };
  uWood: { value: THREE.Color };
  uFootprint: { value: THREE.Color };
  uThreshold: { value: THREE.Color };
  uCapColor: { value: THREE.Color };
  uCeiling: { value: THREE.Color };
  uShade: { value: THREE.Color };
  uOcclusionStrength: { value: number };
  /** Cuánto oscurece la sombra del sol (0 por dentro y de noche). */
  uSunShadow: { value: number };
  /** Cuánto aclara el sol que entra por las ventanas (solo por dentro y de día). */
  uSunPatch: { value: number };
  uShadowAlpha: { value: number };
}

export function createSurfaceTheme(): SurfaceTheme {
  return {
    uTile: { value: new THREE.Color() },
    uWood: { value: new THREE.Color() },
    uFootprint: { value: new THREE.Color() },
    uThreshold: { value: new THREE.Color() },
    uCapColor: { value: new THREE.Color() },
    uCeiling: { value: new THREE.Color() },
    uShade: { value: new THREE.Color() },
    uOcclusionStrength: { value: 0.2 },
    uSunShadow: { value: 0.42 },
    uSunPatch: { value: 0 },
    uShadowAlpha: { value: 0.2 },
  };
}

export function applySurfaceTheme(theme: SurfaceTheme, palette: Palette) {
  theme.uTile.value.copy(palette.floor);
  theme.uWood.value.copy(palette.wood);
  theme.uFootprint.value.copy(palette.footprint);
  theme.uThreshold.value.copy(palette.threshold);
  theme.uCapColor.value.copy(palette.cap);
  theme.uCeiling.value.copy(palette.ceiling);
  theme.uShade.value.copy(palette.shade);
  theme.uOcclusionStrength.value = palette.occlusion;
  theme.uShadowAlpha.value = palette.shadowAlpha;
}

/** Valores propios de cada planta. */
export interface SurfaceFloor {
  /** Luz del suelo y del techo, y cuánto hay que estirar las coordenadas para mirarla. */
  uLight: { value: THREE.DataTexture };
  uLightScale: { value: THREE.Vector2 };
  /** Clase de suelo, unidad y estancia de cada píxel (sin suavizar). */
  uPlaces: { value: THREE.DataTexture };
  /** Rincones, sombra del sol y canto de los muros, y el sol que entra (suavizados). */
  uShades: { value: THREE.DataTexture };
  uSun: { value: THREE.DataTexture };
  uUnitTints: { value: THREE.DataTexture };
  /** Tamaño de la imagen en metros. */
  uSurfaceSize: { value: THREE.Vector2 };
  /** Sombra de los muebles (apoyo y sol) y cuánto se ven (0 sin muebles). */
  uFurnitureShade: { value: THREE.DataTexture };
  uFurnished: { value: number };
  /** Altura del remate del corte (en el mundo, sin separar), o muy bajo si no hay corte en esta planta. */
  uSectionY: { value: number };
  /** Altura del corte desde el suelo de la planta, en metros, y la de los dinteles. */
  uSectionH: { value: number };
  uLintelH: { value: number };
}

const SURFACE_FRAGMENT = /* glsl */ `
uniform sampler2D uLight;
uniform sampler2D uPlaces;
uniform sampler2D uShades;
uniform sampler2D uSun;
uniform sampler2D uUnitTints;
uniform sampler2D uFurnitureShade;
uniform float uFurnished;
uniform vec2 uSurfaceSize;
uniform vec2 uLightScale;
uniform float uSectionH;
uniform float uLintelH;
uniform vec3 uTile;
uniform vec3 uWood;
uniform vec3 uFootprint;
uniform vec3 uThreshold;
uniform vec3 uCapColor;
uniform vec3 uCeiling;
uniform vec3 uShade;
uniform float uOcclusionStrength;
uniform float uSunShadow;
uniform float uSunPatch;
varying vec2 vSurfaceUv;
varying float vSurfaceKind;
varying float vSurfaceFloor;
vec3 surfaceLight = vec3( 1.0 );
float engineHash( float a, float b ) {
  return fract( sin( a * 127.1 + b * 311.7 ) * 43758.5453 );
}
// Junta fina, que se borra de lejos en vez de parpadear.
float engineJoint( float distance, float width, float pixel ) {
  float line = 1.0 - smoothstep( width - pixel, width + pixel, distance );
  return line * clamp( width * 2.0 / max( pixel, 1e-5 ), 0.0, 1.0 );
}
// Tarima: tablas de 14 cm con su veta, que solo se ve de cerca.
float plankTone( vec2 p, vec2 pixel ) {
  float row = floor( p.y / 0.14 );
  float along = p.x + engineHash( row, 7.0 ) * 1.25;
  float column = floor( along / 1.25 );
  float joint = max( engineJoint( p.y - row * 0.14, 0.004, pixel.y ), engineJoint( along - column * 1.25, 0.004, pixel.x ) );
  float board = engineHash( row, column );
  float grain = 0.0;
  float close = 1.0 - smoothstep( 0.0015, 0.007, max( pixel.x, pixel.y ) );
  if ( close > 0.0 ) {
    float across = ( p.y - row * 0.14 ) / 0.14 + board * 9.0;
    grain = close * ( sin( across * 34.0 + sin( along * 3.1 + board * 40.0 ) * 1.7 ) * 0.5 + sin( across * 71.0 + along * 1.3 ) * 0.3 );
  }
  return ( 0.945 + board * 0.11 + grain * 0.022 ) * mix( 1.0, 0.72, joint );
}
float tileTone( vec2 p, vec2 pixel ) {
  float column = floor( p.x / 0.45 );
  float row = floor( p.y / 0.45 );
  float joint = max( engineJoint( p.x - column * 0.45, 0.006, pixel.x ), engineJoint( p.y - row * 0.45, 0.006, pixel.y ) );
  return mix( 0.985 + engineHash( column, row ) * 0.03, 0.84, joint );
}
// Un canal de la imagen de sombras, suavizado entre píxeles sin el redondeo de la tarjeta gráfica.
float smoothChannel( vec2 at, int channel ) {
  ivec2 base = ivec2( floor( at ) );
  ivec2 top = textureSize( uShades, 0 ) - 1;
  vec2 share = fract( at );
  float a = texelFetch( uShades, clamp( base, ivec2( 0 ), top ), 0 )[ channel ];
  float b = texelFetch( uShades, clamp( base + ivec2( 1, 0 ), ivec2( 0 ), top ), 0 )[ channel ];
  float c = texelFetch( uShades, clamp( base + ivec2( 0, 1 ), ivec2( 0 ), top ), 0 )[ channel ];
  float d = texelFetch( uShades, clamp( base + ivec2( 1, 1 ), ivec2( 0 ), top ), 0 )[ channel ];
  return mix( mix( a, b, share.x ), mix( c, d, share.x ), share.y );
}
// Parte de este píxel de pantalla que queda dentro de un muro (0–1), con el canto justo.
float insideWall( vec2 uv, vec4 shades, int channel ) {
  vec2 at = uv * vec2( textureSize( uShades, 0 ) ) - 0.5;
  vec2 texels = fwidth( at );
  float gap = shades[ channel ];
  // Muy de cerca, el suavizado de la tarjeta gráfica va a saltos y el canto saldría mellado.
  if ( max( texels.x, texels.y ) < 0.03 ) gap = smoothChannel( at, channel );
  gap -= 0.5;
  return clamp( 0.5 - gap / max( fwidth( gap ), 1e-4 ), 0.0, 1.0 );
}
`;

/**
 * Suelo, techo y remates de los muros. Va con las piezas translúcidas (se pinta
 * después de las macizas) para que el canto de los muros salga suavizado
 * también en los móviles, donde el lienzo no suaviza nada.
 */
export function createSurfaceMaterial(shared: SharedUniforms, theme: SurfaceTheme, floor: SurfaceFloor): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff, dithering: true, transparent: true });
  patch(material, shared, "surface", {
    floors: "single",
    channel: false,
    vertexPars: "attribute float aKind;\nuniform float uSectionY;\nuniform float uSectionH;\nvarying vec2 vSurfaceUv;\nvarying float vSurfaceKind;\nvarying float vSurfaceFloor;",
    vertexMain: `
  vSurfaceUv = uv;
  // Los remates de los antepechos llevan su altura en los decimales del tipo.
  vSurfaceKind = floor( aKind + 0.001 );
  vSurfaceFloor = aFloor;
  bool sectionPiece = vSurfaceKind > 2.5 && vSurfaceKind < 3.5;
  bool sillPiece = vSurfaceKind > 4.5 && vSurfaceKind < 5.5;
  // El remate del corte solo existe con corte en esta planta; techo y remates no se ven con rayos X.
  if ( sectionPiece && uSectionY < -1e5 ) engineShow = 0.0;
  if ( sillPiece && ( uSectionY < -1e5 || uSectionH > ( aKind - 5.0 ) * 10.0 ) ) engineShow = 0.0;
  if ( vSurfaceKind > 1.5 && vSurfaceKind != 4.0 && uXray > 0.5 ) engineShow = 0.0;`,
    beginVertex: `vec3 transformed = vec3( position );\nif ( sectionPiece || sillPiece ) transformed.y = uSectionY;`,
    fragmentPars: LAMP_STATE + LIGHT_COLOR + SURFACE_FRAGMENT,
    fragmentReplace: [
      [
        "#include <map_fragment>",
        `
  // Cuánto de este píxel se pinta: el borde de los muros se recorta aquí.
  float cover = 1.0;
  vec4 shades = texture2D( uShades, vSurfaceUv );
  if ( vSurfaceKind < 1.5 ) {
    // Qué suelo es, de qué unidad y de qué estancia, y la luz que le llega.
    vec3 place = floor( texture2D( uPlaces, vSurfaceUv ).rgb * 255.0 + 0.5 );
    float surfaceClass = place.r;
    float wallPart = insideWall( vSurfaceUv, shades, 2 );
    if ( surfaceClass < 0.5 ) cover = vSurfaceKind < 0.5 ? wallPart : 0.0;
    if ( cover < 0.02 ) discard;
    vec4 light = texture2D( uLight, vSurfaceUv * uLightScale );
    float lamps = engineLamps( place.b, vSurfaceFloor );
    if ( vSurfaceKind < 0.5 ) {
      vec2 plan = vSurfaceUv * uSurfaceSize;
      vec2 pixel = fwidth( plan );
      vec3 base = uFootprint;
      if ( surfaceClass > 0.5 ) {
        if ( surfaceClass < 1.5 ) base = uTile * tileTone( plan, pixel );
        else if ( surfaceClass < 2.5 ) base = uWood * plankTone( plan, pixel );
        else base = uThreshold;
        surfaceLight = engineLight( light.r, light.g * lamps );
        if ( surfaceClass < 2.5 ) {
          base = mix( base, uShade, shades.r * uOcclusionStrength );
          vec2 standing = texture2D( uFurnitureShade, vSurfaceUv ).rg * uFurnished;
          base *= ( 1.0 - standing.r * 0.46 ) * ( 1.0 - max( shades.g, standing.g ) * uSunShadow );
          if ( place.g > 0.5 ) {
            vec4 tint = texelFetch( uUnitTints, ivec2( int( place.g ), 0 ), 0 );
            base = mix( base, tint.rgb, tint.a );
          }
          surfaceLight += vec3( 1.0, 0.9, 0.7 ) * texture2D( uSun, vSurfaceUv ).r * uSunPatch;
        }
        base = mix( base, uFootprint, wallPart );
        surfaceLight = mix( surfaceLight, vec3( 1.0 ), wallPart );
      }
      diffuseColor.rgb = base;
    } else {
      diffuseColor.rgb = uCeiling;
      surfaceLight = engineLight( light.b, light.a * lamps );
    }
  } else if ( vSurfaceKind < 3.5 ) {
    // Remate de los muros: arriba del todo, o a la altura del corte (los dinteles, solo si el corte pasa por ellos).
    cover = insideWall( vSurfaceUv, shades, vSurfaceKind < 2.5 || uSectionH > uLintelH ? 3 : 2 );
    diffuseColor.rgb = uCapColor;
  } else if ( vSurfaceKind < 4.5 ) diffuseColor.rgb = uFootprint;
  else if ( vSurfaceKind < 5.5 ) diffuseColor.rgb = uCapColor;
  else {
    // Pletina entre dos suelos distintos, con la luz de su sitio.
    vec4 light = texture2D( uLight, vSurfaceUv * uLightScale );
    diffuseColor.rgb = uThreshold * 0.94;
    surfaceLight = engineLight( light.r, light.g );
  }
  if ( cover < 0.02 ) discard;
  diffuseColor.a = cover;`,
      ],
      ["#include <opaque_fragment>", "outgoingLight *= surfaceLight;\nif ( vSurfaceKind > 1.5 && vSurfaceKind < 5.5 && vSurfaceKind != 4.0 ) outgoingLight = diffuseColor.rgb;\n#include <opaque_fragment>"],
    ],
    uniforms: { ...theme, ...floor } as unknown as Record<string, { value: unknown }>,
  });
  // Lo que haya detrás de un suelo o de un remate deja de verse.
  mark(material, { ref: 0, write: MARK.install | MARK.done | MARK.chosen });
  return material;
}

/** Sombra suave bajo la planta más baja. */
export function createGroundShadowMaterial(shared: SharedUniforms, theme: SurfaceTheme, floor: SurfaceFloor): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: false });
  patch(material, shared, "ground", {
    floors: "single",
    channel: false,
    vertexPars: "varying vec2 vSurfaceUv;",
    vertexMain: "vSurfaceUv = uv;",
    fragmentPars: "uniform sampler2D uSun;\nuniform float uShadowAlpha;\nvarying vec2 vSurfaceUv;",
    fragmentReplace: [["#include <map_fragment>", "float groundAlpha = texture2D( uSun, vSurfaceUv ).r;\nif ( groundAlpha < 0.004 ) discard;\ndiffuseColor.a = groundAlpha * uShadowAlpha;"]],
    uniforms: { uSun: floor.uSun, uShadowAlpha: theme.uShadowAlpha },
  });
  return material;
}

// ---------------------------------------------------------------------------
// Muros, líneas y vidrios
// ---------------------------------------------------------------------------

const WALL_VERTEX = {
  vertexPars: `${LAMP_STATE}
attribute vec4 aWall;
attribute vec4 aLight;
varying vec4 vWall;
varying vec2 vWallLight;
varying float vKind;
varying float vStyle;
varying float vWallAlong;
varying float vSectionSeen;`,
  vertexMain: `
  vWall = aWall;
  vWallLight = vec2( aLight.x, aLight.y * engineLamps( aLight.z, aFloor ) );
  vStyle = floor( aLight.w / 4.0 + 0.01 );
  vKind = aLight.w - vStyle * 4.0;
  // Metros a lo largo de la pared, para el dibujo de los azulejos.
  vWallAlong = position.x * normal.z - position.z * normal.x;
  // El corte de un muro en una esquina solo se ve si se ve la cara de ese muro (aWall dice hacia dónde mira).
  vec3 sectionEye = isOrthographic ? vec3( viewMatrix[ 0 ][ 2 ], viewMatrix[ 1 ][ 2 ], viewMatrix[ 2 ][ 2 ] ) : cameraPosition - ( modelMatrix * vec4( position, 1.0 ) ).xyz;
  vSectionSeen = vStyle < 2.5 || aWall.z < 0.5 ? 1.0 : dot( vec3( aWall.x, 0.0, aWall.y ), sectionEye );`,
};

export function createWallMaterials(shared: SharedUniforms, theme: SurfaceTheme): { solid: THREE.MeshLambertMaterial; veil: THREE.MeshBasicMaterial } {
  const solid = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide, dithering: true });
  patch(solid, shared, "wall-solid", {
    floors: "single",
    channel: false,
    ...WALL_VERTEX,
    fragmentPars: `${LIGHT_COLOR}
uniform vec3 uCapColor;
varying vec4 vWall;
varying vec2 vWallLight;
varying float vKind;
varying float vStyle;
varying float vWallAlong;
varying float vSectionSeen;
float wallJoint( float distance, float width, float pixel ) {
  float line = 1.0 - smoothstep( width - pixel, width + pixel, distance );
  return line * clamp( width * 2.0 / max( pixel, 1e-5 ), 0.0, 1.0 );
}`,
    fragmentMain: `
  // Desde fuera, cada cara solo se pinta por el lado de su estancia (maqueta abierta).
  if ( uXray > 0.5 ) discard;
  if ( vKind > 0.5 && vKind < 1.5 && !gl_FrontFacing ) discard;
  if ( uInterior < 0.5 ) {
    if ( vKind < 0.5 && !gl_FrontFacing ) discard;
    if ( vKind > 1.5 ) discard;
  }
  if ( vStyle > 2.5 && ( vSectionSeen <= 0.0 || uInterior > 0.5 ) ) discard;`,
    fragmentReplace: [
      [
        "#include <color_fragment>",
        `#include <color_fragment>
  // Un poco más oscura junto al suelo, al techo y en los rincones, como en una habitación de verdad.
  float wallShade = 1.0 - 0.17 * exp( - vWall.y * 8.0 ) - 0.12 * exp( - vWall.w * 7.0 ) - 0.12 * exp( - min( vWall.x, vWall.z ) * 7.0 );
  vec2 wallPixel = vec2( fwidth( vWallAlong ), fwidth( vWall.y ) );
  if ( vStyle < 0.5 ) {
    // Rodapié de 8 cm con su canto.
    float board = 1.0 - smoothstep( 0.08 - wallPixel.y * 0.5, 0.08 + wallPixel.y * 0.5, vWall.y );
    float edge = wallJoint( abs( vWall.y - 0.081 ), 0.003, wallPixel.y );
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.93, 0.92, 0.90 ), board ) * ( 1.0 - 0.3 * edge );
  } else if ( vStyle < 1.5 && vWall.y < 2.1 ) {
    // Alicatado de 30 × 60 hasta la altura de la puerta.
    float row = floor( vWall.y / 0.3 );
    float along = vWallAlong + mod( row, 2.0 ) * 0.3;
    float joint = max( wallJoint( vWall.y - row * 0.3, 0.003, wallPixel.y ), wallJoint( mod( along, 0.6 ), 0.003, wallPixel.x ) );
    diffuseColor.rgb *= vec3( 0.965, 0.98, 0.985 ) * ( 1.0 - 0.2 * joint );
  }
  diffuseColor.rgb *= wallShade;`,
      ],
      // El muro cortado es una mancha lisa, del mismo color que su remate por arriba.
      ["#include <opaque_fragment>", "outgoingLight = vStyle > 2.5 ? uCapColor : outgoingLight * engineLight( vWallLight.x, vWallLight.y );\n#include <opaque_fragment>"],
    ],
    uniforms: { uCapColor: theme.uCapColor },
  });
  const veil = new THREE.MeshBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false });
  patch(veil, shared, "wall-veil", {
    floors: "single",
    channel: false,
    ...WALL_VERTEX,
    fragmentPars: "uniform float uXrayAlpha;\nvarying float vKind;\nvarying float vStyle;",
    fragmentMain: `
  if ( vStyle > 2.5 ) discard;
  if ( uXray < 0.5 ) {
    if ( uInterior > 0.5 ) discard;
    if ( vKind > 0.5 && vKind < 1.5 ) discard;
    if ( vKind < 0.5 && gl_FrontFacing ) discard;
  } else if ( vKind > 0.5 && vKind < 1.5 && !gl_FrontFacing ) discard;`,
    fragmentReplace: [["#include <color_fragment>", "#include <color_fragment>\nif ( uXray > 0.5 ) diffuseColor.a = uXrayAlpha;"]],
    uniforms: { uXrayAlpha: { value: 0.1 } },
  });
  behindInstall(veil);
  return { solid, veil };
}

/** Estilo de cada tipo de línea: color y opacidad. */
export interface LineStyles {
  uEdgeStyle: { value: THREE.Vector4 };
  uMarkStyle: { value: THREE.Vector4 };
}

export function createLineMaterial(shared: SharedUniforms, styles: LineStyles): THREE.LineBasicMaterial {
  const material = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true });
  patch(material, shared, "lines", {
    floors: "single",
    channel: false,
    forward: 1.6,
    vertexPars: "attribute float aRole;\nvarying float vRole;",
    vertexMain: "vRole = aRole;",
    fragmentPars: "uniform vec4 uEdgeStyle;\nuniform vec4 uMarkStyle;\nvarying float vRole;",
    fragmentReplace: [
      [
        "#include <color_fragment>",
        `#include <color_fragment>
  bool isMark = vRole > 1.5;
  vec4 lineStyle = isMark ? uMarkStyle : uEdgeStyle;
  // Por dentro las aristas de arriba coinciden con el techo y parpadean; las que tapa la carpintería, solo con rayos X.
  if ( !isMark && ( uInterior > 0.5 || ( vRole > 0.5 && uXray < 0.5 ) ) ) discard;
  diffuseColor = vec4( lineStyle.rgb, lineStyle.a * ( uXray > 0.5 && !isMark ? 0.6 : 1.0 ) );`,
      ],
    ],
    uniforms: { ...styles } as unknown as Record<string, { value: unknown }>,
  });
  return material;
}

/** Cielo de las ventanas vistas desde dentro. */
export interface SkyColors {
  uSkyLow: { value: THREE.Color };
  uSkyHigh: { value: THREE.Color };
}

/** Vidrio: desde fuera, un velo azulado; desde dentro, la claridad de la calle. */
export function createGlassMaterial(shared: SharedUniforms, sky: SkyColors): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ color: 0x5aa9e6, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false });
  patch(material, shared, "glass", {
    floors: "single",
    channel: false,
    vertexPars: "attribute float aPane;\nvarying float vPane;",
    vertexMain: "vPane = aPane;",
    fragmentPars: "uniform vec3 uSkyLow;\nuniform vec3 uSkyHigh;\nvarying float vPane;",
    fragmentReplace: [
      [
        "#include <color_fragment>",
        `#include <color_fragment>
  if ( uInterior > 0.5 && uXray < 0.5 ) diffuseColor = vec4( mix( uSkyLow, uSkyHigh, smoothstep( 0.1, 1.0, vPane ) ), 0.93 );
  else diffuseColor.a *= 0.8 + 0.5 * vPane;`,
      ],
    ],
    uniforms: { ...sky } as unknown as Record<string, { value: unknown }>,
  });
  behindInstall(material);
  return material;
}

/** Desde dentro, por la ventana solo se ve el cielo: lo que haya detrás (tubos o muebles de otra estancia) queda tapado. */
export function setGlassInside(material: THREE.Material, inside: boolean) {
  material.depthWrite = inside;
  material.stencilWrite = !inside;
}

// ---------------------------------------------------------------------------
// Copias (mecanismos, puertas, cajas)
// ---------------------------------------------------------------------------

/**
 * Canto matado: cada vértice se mete hacia dentro los milímetros que diga su
 * copia, sea cual sea el tamaño al que se ha estirado la pieza.
 */
const BEVEL = {
  pars: `${LAMP_STATE}
attribute vec4 aInset;
attribute vec4 aLight;
varying float vTone;
varying vec2 vPieceLight;`,
  main: `
  vTone = aInset.w;
  vPieceLight = vec2( aLight.x, aLight.y * engineLamps( aLight.z, aFloor ) );`,
  begin: `
// De lejos el canto mide menos que un píxel y parpadearía: se deshace, y del todo cuando ya no se ve.
vec4 pieceCentre = modelViewMatrix * ( instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) + vec4( 0.0, engineLift, 0.0, 0.0 ) );
float pieceBevelPx = aLight.w / engineMetersPerPixel( - pieceCentre.z );
float pieceBevel = pieceBevelPx < 0.45 ? 0.0 : aLight.w * smoothstep( 0.2, 1.0, pieceBevelPx );
vec3 pieceSize = vec3( length( instanceMatrix[ 0 ].xyz ), length( instanceMatrix[ 1 ].xyz ), length( instanceMatrix[ 2 ].xyz ) );
vec3 transformed = position + aInset.xyz * min( vec3( pieceBevel ) / max( pieceSize, vec3( 1e-6 ) ), vec3( 0.46 ) );`,
};
const PIECE_FRAGMENT = `${LIGHT_COLOR}\nvarying float vTone;\nvarying vec2 vPieceLight;`;
const PIECE_TONE: [string, string] = ["#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= vTone;"];
const PIECE_LIGHT: [string, string] = ["#include <opaque_fragment>", "outgoingLight *= engineLight( vPieceLight.x, vPieceLight.y );\n#include <opaque_fragment>"];
const PIECE_OPACITY: [string, string] = ["#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= vTone;\ndiffuseColor.a *= vOpacity;"];

export function createInstanceMaterials(shared: SharedUniforms) {
  const lit = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0 });
  patch(lit, shared, "instance-lit", {
    floors: "single",
    channel: true,
    symbol: true,
    vertexPars: BEVEL.pars,
    vertexMain: BEVEL.main,
    beginVertex: BEVEL.begin,
    solid: true,
    fragmentPars: PIECE_FRAGMENT,
    fragmentReplace: [PIECE_TONE, PIECE_LIGHT],
  });
  // Color propio, sin sombras: el filete y la maneta de cada circuito.
  const unlit = new THREE.MeshBasicMaterial({ color: 0xffffff });
  patch(unlit, shared, "instance-unlit", {
    floors: "single",
    channel: true,
    symbol: true,
    vertexPars: BEVEL.pars,
    vertexMain: BEVEL.main,
    beginVertex: BEVEL.begin,
    solid: true,
  });
  // Difusor de una lámpara: encendido, casi blanco; apagado, gris como el plástico.
  const lamp = new THREE.MeshBasicMaterial({ color: 0xffffff });
  patch(lamp, shared, "instance-lamp", {
    floors: "single",
    channel: true,
    symbol: true,
    vertexPars: `${BEVEL.pars}\nvarying float vLampOn;\nvarying float vLampRim;`,
    vertexMain: `${BEVEL.main}\n  vLampOn = engineLamps( aLight.z, aFloor );\n  vLampRim = 1.0 + normal.y;`,
    beginVertex: BEVEL.begin,
    fragmentPars: "uniform float uNight;\nvarying float vLampOn;\nvarying float vLampRim;",
    fragmentReplace: [
      [
        "#include <color_fragment>",
        `vec3 lampLit = mix( vec3( 1.0, 0.985, 0.94 ), vec3( 1.0, 0.93, 0.74 ), uNight ) * ( 1.0 - 0.14 * vLampRim );
  vec3 lampOff = mix( vec3( 0.72, 0.735, 0.75 ), vec3( 0.045, 0.05, 0.065 ), uNight ) * ( 1.0 - 0.3 * vLampRim );
  diffuseColor.rgb = mix( lampOff, lampLit, vLampOn );`,
      ],
    ],
  });
  const glass = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.12, metalness: 0, transparent: true, depthWrite: false });
  patch(glass, shared, "instance-glass", {
    floors: "single",
    channel: true,
    symbol: true,
    vertexPars: `${BEVEL.pars}\nattribute float aOpacity;\nvarying float vOpacity;`,
    vertexMain: `${BEVEL.main}\n  vOpacity = aOpacity;`,
    beginVertex: BEVEL.begin,
    fragmentPars: `${PIECE_FRAGMENT}\nvarying float vOpacity;`,
    fragmentReplace: [PIECE_OPACITY, PIECE_LIGHT],
  });
  // Carpintería: la pasada maciza se salta las hojas aclaradas, y la translúcida solo pinta esas.
  const joineryVertex = (ghost: boolean) => `${BEVEL.main}
  vOpacity = uXray > 0.5 ? min( aOpacity, ${DOOR_GHOST_OPACITY.toFixed(2)} ) : aOpacity;
  if ( ${ghost ? "vOpacity > 0.98" : "vOpacity <= 0.98"} ) engineShow = 0.0;`;
  const joinery = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.04 });
  patch(joinery, shared, "joinery", {
    floors: "single",
    channel: false,
    vertexPars: `${BEVEL.pars}\nattribute float aOpacity;\nvarying float vOpacity;`,
    vertexMain: joineryVertex(false),
    beginVertex: BEVEL.begin,
    solid: true,
    fragmentPars: PIECE_FRAGMENT,
    fragmentReplace: [PIECE_TONE, PIECE_LIGHT],
  });
  const joineryGhost = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.04, transparent: true, depthWrite: false });
  patch(joineryGhost, shared, "joinery-ghost", {
    floors: "single",
    channel: false,
    vertexPars: `${BEVEL.pars}\nattribute float aOpacity;\nvarying float vOpacity;`,
    vertexMain: joineryVertex(true),
    beginVertex: BEVEL.begin,
    solid: true,
    fragmentPars: `${PIECE_FRAGMENT}\nvarying float vOpacity;`,
    fragmentReplace: [PIECE_OPACITY, PIECE_LIGHT],
  });
  for (const material of [lit, unlit, lamp, joinery]) settleSlivers(material);
  for (const material of [lit, unlit, lamp]) mark(material, { ref: MARK.install, write: MARK.install });
  behindInstall(joineryGhost);
  return { lit, unlit, lamp, glass, joinery, joineryGhost };
}

/** Cuánto se ve una hoja de puerta aclarada (1 = maciza). */
export const DOOR_GHOST_OPACITY = 0.14;

// ---------------------------------------------------------------------------
// Muebles
// ---------------------------------------------------------------------------

/** Cuánto se ve un mueble por delante de un tubo o de un mecanismo. */
const OVER_INSTALL_ALPHA = 0.36;

export interface FurnitureMaterials {
  /** Solo la profundidad: al aclararlos no se ven las tripas de cada mueble. */
  depth: THREE.MeshBasicMaterial;
  /** Donde no hay instalación. */
  solid: THREE.MeshLambertMaterial;
  /** Por delante de la instalación. */
  over: THREE.MeshLambertMaterial;
  glass: THREE.MeshStandardMaterial;
}

/** Sitio de cada vértice de un mueble: canto matado y lo que se estrecha por abajo. Es el mismo en todas las pasadas. */
const FURNITURE_AT = `${BEVEL.begin}
if ( position.y < 0.0 ) transformed.xz *= aOpacity;`;

/** Lo que se vería reflejado en una habitación cualquiera mirando hacia ahí: suelo, pared y techo, más o menos borrosos. */
const ROOM_SEEN = /* glsl */ `
vec3 roomSeen( vec3 to, float blur ) {
  vec3 wall = mix( vec3( 0.74, 0.755, 0.76 ), vec3( 0.88, 0.895, 0.9 ), smoothstep( -0.2, 0.5, to.y ) );
  vec3 seen = mix( vec3( 0.66, 0.645, 0.62 ), wall, smoothstep( -0.23 - blur, -0.21 + blur, to.y ) );
  return mix( seen, vec3( 0.98 ), smoothstep( 0.52 - blur, 0.545 + blur, to.y ) );
}`;

/** Muebles: `fade` es cuánto se ven (0–1). */
export function createFurnitureMaterials(shared: SharedUniforms, fade: { value: number }): FurnitureMaterials {
  // En los muebles, `aChannel` es el acabado (el orden de `FINISH`), `aOpacity` lo ancho que es por abajo y `aSymbol` la altura de su centro.
  const make = (most: number) => {
    const material = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true });
    patch(material, shared, "furniture", {
      floors: "single",
      channel: false,
      solid: true,
      vertexPars: `${BEVEL.pars}
attribute float aChannel;
attribute float aOpacity;
attribute float aSymbol;
varying float vFinish;
varying float vPieceY;
varying float vPieceSide;
varying vec3 vPieceAt;`,
      vertexMain: `${BEVEL.main}
  vFinish = aChannel;`,
      // Lo que se estrecha por abajo tiene los costados inclinados.
      beginNormal: `vec3 objectNormal = vec3( normal );
objectNormal.y -= ( 1.0 - aOpacity ) * dot( normal.xz, position.xz ) * ( 1.0 - abs( normal.y ) );`,
      beginVertex: `${FURNITURE_AT}
vPieceY = aSymbol + dot( vec3( instanceMatrix[ 0 ].y, instanceMatrix[ 1 ].y, instanceMatrix[ 2 ].y ), transformed );
vPieceSide = 1.0 - abs( normal.y );
// La veta va a lo largo de la pieza; el resto es un número propio de cada una, para que no salgan calcadas.
vec3 pieceMetres = transformed * pieceSize;
vPieceAt = pieceSize.x >= max( pieceSize.y, pieceSize.z ) ? pieceMetres.xyz : ( pieceSize.y >= pieceSize.z ? pieceMetres.yxz : pieceMetres.zxy );
vPieceAt += fract( instanceMatrix[ 3 ].xyz * 7.31 ) * 5.0;`,
      fragmentPars: `${PIECE_FRAGMENT}
${ROOM_SEEN}
uniform float uFade;
uniform float uMostAlpha;
varying float vFinish;
varying float vPieceY;
varying float vPieceSide;
varying vec3 vPieceAt;
float pieceNoise( vec3 p ) {
  return fract( sin( dot( floor( p ), vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 );
}`,
      fragmentReplace: [
        [
          "#include <color_fragment>",
          `#include <color_fragment>
  diffuseColor.a = min( uFade, uMostAlpha );
  int finish = int( vFinish + 0.5 );
  vec3 piecePixel = fwidth( vPieceAt );
  if ( finish == 1 ) {
    // Veta de la madera, que solo se ve de cerca.
    float close = 1.0 - smoothstep( 0.0012, 0.006, max( piecePixel.y, piecePixel.z ) );
    if ( close > 0.0 ) {
      float ring = vPieceAt.y * 1.3 + vPieceAt.z + 0.012 * sin( vPieceAt.x * 4.2 + vPieceAt.z * 9.0 );
      diffuseColor.rgb *= 1.0 + close * ( 0.05 * sin( ring * 210.0 ) + 0.035 * sin( ring * 523.0 + vPieceAt.x * 2.0 ) );
    }
  } else if ( finish == 2 ) {
    // Trama de la tela.
    float close = 1.0 - smoothstep( 0.0012, 0.004, max( piecePixel.x, max( piecePixel.y, piecePixel.z ) ) );
    if ( close > 0.0 ) diffuseColor.rgb *= 1.0 + close * 0.1 * ( pieceNoise( vPieceAt * 260.0 ) - 0.5 );
  }
  // Más oscuro junto al suelo, que es donde menos luz llega.
  diffuseColor.rgb *= vTone * ( 1.0 - 0.26 * vPieceSide * exp( - max( vPieceY, 0.0 ) * 7.0 ) );`,
        ],
        [
          "#include <opaque_fragment>",
          `if ( finish == 3 || finish == 4 || finish == 6 ) {
    // Metal, brillo y espejo: reflejan una habitación inventada y la luz principal.
    vec3 pieceEye = isOrthographic ? vec3( 0.0, 0.0, 1.0 ) : normalize( vViewPosition );
    vec3 pieceBack = reflect( - pieceEye, normal );
    vec3 seen = roomSeen( transformDirectionByInverseViewMatrix( pieceBack, viewMatrix ), finish == 3 ? 0.3 : finish == 4 ? 0.07 : 0.0 );
    float rim = pow( 1.0 - saturate( dot( pieceEye, normal ) ), 5.0 );
    if ( finish == 3 ) outgoingLight = mix( outgoingLight, diffuseColor.rgb * seen * 1.2, 0.5 );
    else if ( finish == 4 ) outgoingLight = mix( outgoingLight, seen, 0.045 + 0.55 * rim );
    else outgoingLight = diffuseColor.rgb * seen;
#if NUM_DIR_LIGHTS > 0
    float glint = pow( saturate( dot( pieceBack, directionalLights[ 0 ].direction ) ), finish == 3 ? 22.0 : 110.0 );
    outgoingLight += glint * ( finish == 3 ? 0.22 : 0.5 );
#endif
  }
  outgoingLight *= engineLight( vPieceLight.x, vPieceLight.y );
  #include <opaque_fragment>`,
        ],
      ],
      uniforms: { uFade: fade, uMostAlpha: { value: most } },
    });
    settleSlivers(material);
    return material;
  };
  const depth = new THREE.MeshBasicMaterial({ transparent: true, colorWrite: false });
  patch(depth, shared, "furniture-depth", {
    floors: "single",
    channel: false,
    solid: true,
    vertexPars: `${BEVEL.pars}\nattribute float aOpacity;`,
    beginVertex: FURNITURE_AT,
    bareFragment: true,
  });
  // Un pelo más atrás que las otras dos, para que lo de delante pase siempre.
  settleSlivers(depth);
  depth.polygonOffsetFactor = 0.3;
  depth.polygonOffsetUnits = 2;
  const solid = make(1);
  mark(solid, { look: MARK.install, ref: 0 });
  const over = make(OVER_INSTALL_ALPHA);
  mark(over, { look: MARK.install | MARK.done, ref: MARK.install, write: MARK.done, flip: true });
  const glass = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.08, metalness: 0, transparent: true, depthWrite: false });
  patch(glass, shared, "furniture-glass", {
    floors: "single",
    channel: false,
    solid: true,
    vertexPars: `${BEVEL.pars}\nattribute float aOpacity;\nvarying float vOpacity;`,
    vertexMain: `${BEVEL.main}\n  vOpacity = aOpacity;`,
    beginVertex: BEVEL.begin,
    fragmentPars: `${PIECE_FRAGMENT}\nuniform float uFade;\nvarying float vOpacity;`,
    fragmentReplace: [["#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a = vOpacity * uFade;"], PIECE_LIGHT],
    uniforms: { uFade: fade },
  });
  behindInstall(glass);
  const materials = { depth, solid, over, glass };
  setFurnitureFaded(materials, false);
  return materials;
}

/**
 * Macizos, la profundidad se adelanta solo donde van por delante de la
 * instalación; aclarados, en todas partes (menos bajo los símbolos).
 */
export function setFurnitureFaded(materials: FurnitureMaterials, faded: boolean) {
  mark(materials.depth, faded ? { look: MARK.done, ref: 0 } : { look: MARK.install | MARK.done, ref: MARK.install });
}

// ---------------------------------------------------------------------------
// Tubos y conductores
// ---------------------------------------------------------------------------

/** Radio mínimo con el que se ve un tubo desde lejos, en píxeles (más si está resaltado). */
export const CONDUIT_MIN_RADIUS_PX = 1.5;
export const CONDUIT_HIGHLIGHT_RADIUS_PX = 2.6;
/** Tamaño en pantalla (diámetro, en píxeles) entre el que el tubo pasa de opaco a translúcido. */
const REVEAL_FROM_PX = 16;
const REVEAL_TO_PX = 46;
/** Separación de los anillos del tubo corrugado, en metros. */
const RING_PITCH_M = 0.0036;
/** Metros de tubo entre un pulso y el siguiente. */
const FLOW_SPACING_M = 3.2;

/** Pulso que recorre el circuito elegido: metros que ha avanzado y cuánto se ve (0–1). */
export interface FlowUniforms {
  uFlow: { value: number };
  uFlowOn: { value: number };
}

/**
 * Tubos: el grosor lo pone la tarjeta gráfica en cada punto (nunca menos de
 * unos píxeles, de cerca el diámetro real) y, cuando el tubo se ve grande, se
 * vuelve translúcido y deja ver los conductores. La pasada 1 pinta, encima de
 * todo, los circuitos resaltados.
 */
export function createConduitMaterial(shared: SharedUniforms, flow: FlowUniforms, pass: 0 | 1, far = false): THREE.MeshStandardMaterial {
  // De lejos el tubo nunca se aclara: basta su cara de fuera (y se dibuja en una sola pasada).
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.46, metalness: 0, transparent: true, side: far ? THREE.FrontSide : THREE.DoubleSide });
  patch(material, shared, "conduit", {
    floors: "pair",
    channel: true,
    uniforms: { ...flow, uPass: { value: pass }, uMinRadiusPx: { value: CONDUIT_MIN_RADIUS_PX }, uHighlightRadiusPx: { value: CONDUIT_HIGHLIGHT_RADIUS_PX } },
    vertexPars: `
attribute vec3 aAxis;
attribute float aAlong;
uniform float uPass;
uniform float uMinRadiusPx;
uniform float uHighlightRadiusPx;
varying float vConduitDepth;
varying float vPixelsPerMeter;
varying vec3 vAxisView;
varying float vAlong;
varying vec3 vChannelColor;
varying float vEmphasis;
varying float vFade;
varying float vRadius;`,
    vertexMain: `
  float conduitEmphasis = engineC1.y;
  if ( uPass > 0.5 ) {
    if ( conduitEmphasis < 0.5 ) engineShow = 0.0;
  } else if ( uEmphasisActive > 0.5 && conduitEmphasis > 0.5 ) {
    engineShow = 0.0;
  }`,
    beginVertex: `
vec4 conduitCenter = modelViewMatrix * vec4( position + vec3( 0.0, engineLift, 0.0 ), 1.0 );
float conduitDepth = max( 0.0001, - conduitCenter.z );
// 1 en perspectiva y 0 en ortográfica: en ortográfica un metro ocupa lo mismo a cualquier distancia.
float conduitPerspective = - projectionMatrix[ 2 ][ 3 ];
float conduitScale = mix( 1.0, conduitDepth, conduitPerspective );
float conduitRadius = max( engineC0.w, ( conduitEmphasis > 0.5 ? uHighlightRadiusPx : uMinRadiusPx ) * engineMetersPerPixel( conduitDepth ) );
vConduitDepth = conduitScale;
vPixelsPerMeter = projectionMatrix[ 1 ][ 1 ] * uViewportHeight / 2.0;
vAxisView = normalMatrix * aAxis;
vAlong = aAlong;
vChannelColor = engineC0.rgb;
vEmphasis = conduitEmphasis;
vFade = engineC1.z;
vRadius = engineC0.w;
vec3 transformed = position + normal * conduitRadius;`,
    fragmentPars: `
uniform float uRevealFrom;
uniform float uRevealTo;
uniform float uRingPitch;
uniform float uFlow;
uniform float uFlowOn;
varying float vConduitDepth;
varying float vPixelsPerMeter;
varying vec3 vAxisView;
varying float vAlong;
varying vec3 vChannelColor;
varying float vEmphasis;
varying float vFade;
varying float vRadius;`,
    fragmentReplace: [
      ["#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = vChannelColor;"],
      [
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
float conduitReveal = smoothstep( uRevealFrom, uRevealTo, 2.0 * vRadius * vPixelsPerMeter / max( vConduitDepth, 0.0001 ) );
float conduitRim = pow( 1.0 - abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), 1.5 );
float ringPhase = vAlong * 6.28318530718 / uRingPitch;
// De lejos, o casi de punta, los anillos caben en menos de un píxel: se borran en vez de hacer aguas.
float ringStrength = conduitReveal * step( 0.25, dot( vAxisView, vAxisView ) ) * ( 1.0 - smoothstep( 0.22, 0.5, fwidth( vAlong ) / uRingPitch ) );
float ringWave = 0.5 + 0.5 * cos( ringPhase );
normal = normalize( normal + normalize( vAxisView + vec3( 0.0, 0.0, 1e-6 ) ) * sin( ringPhase ) * 0.45 * ringStrength );
diffuseColor.rgb *= 1.0 - 0.2 * ringStrength * ringWave;
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.95 ), conduitReveal * ( 1.0 - conduitRim ) * 0.55 );`,
      ],
      [
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
totalEmissiveRadiance = vChannelColor * ( vEmphasis > 0.5 ? 0.34 : 0.16 );
if ( uFlowOn > 0.0 && vEmphasis > 1.5 ) {
  // Pulso que sale del cuadro y recorre el circuito elegido, con su estela.
  float behind = uFlow - vAlong;
  float pulse = behind < 0.0 ? 0.0 : exp( - mod( behind, ${FLOW_SPACING_M.toFixed(1)} ) / 0.28 );
  totalEmissiveRadiance += ( vec3( 1.0 ) - vChannelColor * 0.4 ) * pulse * uFlowOn * 0.85;
}`,
      ],
      [
        "#include <opaque_fragment>",
        `float glassAlpha = mix( 0.12, 0.92, conduitRim ) + 0.12 * ringWave * ringStrength;
float backFade = gl_FrontFacing ? 1.0 : mix( 1.0, 0.3, conduitReveal );
diffuseColor.a *= mix( 1.0, glassAlpha, conduitReveal ) * backFade * vFade;
#include <opaque_fragment>`,
      ],
    ],
  });
  // Los valores del fragment se añaden aparte (no cambian nunca).
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.uniforms.uRevealFrom = { value: REVEAL_FROM_PX };
    shader.uniforms.uRevealTo = { value: REVEAL_TO_PX };
    shader.uniforms.uRingPitch = { value: RING_PITCH_M };
  };
  settleSlivers(material);
  // Lo resaltado se pinta primero y los demás tubos se apartan: así queda siempre por encima.
  if (pass === 1) mark(material, { ref: MARK.install | MARK.chosen, write: MARK.install | MARK.chosen });
  else mark(material, { look: MARK.chosen, ref: MARK.install, write: MARK.install });
  return material;
}

/** Luz propia de los conductores (dentro del tubo, y con el tema oscuro, siguen viéndose de su color). */
const WIRE_GLOW = 0.22;

export function createWireMaterial(shared: SharedUniforms): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0 });
  const linear = (hex: string) => new THREE.Color(hex);
  patch(material, shared, "wire", {
    floors: "pair",
    channel: true,
    uniforms: {
      uPhase: { value: linear(CONDUCTOR_DRAW_COLORS.phase) },
      uNeutral: { value: linear(CONDUCTOR_DRAW_COLORS.neutral) },
      uProtection: { value: linear(CONDUCTOR_DRAW_COLORS.protection) },
      uStripe: { value: linear(PROTECTION_STRIPE_COLOR) },
    },
    vertexPars: "attribute float aWire;\nvarying float vWire;",
    vertexMain: "vWire = aWire;",
    // Solo tienen grueso donde el tubo se aclara. Más lejos no se verían y, de tan finos, soltarían puntos a través de las paredes.
    beginVertex: `
vec4 wireCentre = modelViewMatrix * vec4( position + vec3( 0.0, engineLift, 0.0 ), 1.0 );
float wireShown = step( ${(REVEAL_FROM_PX * 0.9).toFixed(1)}, 2.0 * engineC0.w / engineMetersPerPixel( - wireCentre.z ) );
vec3 transformed = position + normal * engineC1.w * wireShown;`,
    fragmentPars: "uniform vec3 uPhase;\nuniform vec3 uNeutral;\nuniform vec3 uProtection;\nuniform vec3 uStripe;\nvarying float vWire;",
    fragmentReplace: [
      [
        "#include <color_fragment>",
        `#include <color_fragment>
  float wireRole = floor( vWire + 0.001 );
  float wireAround = fract( vWire ) * 1.01;
  // Protección: franjas verdes y amarillas a lo largo (cuatro bandas alrededor).
  vec3 wireColor = wireRole < 0.5 ? uPhase : ( wireRole < 1.5 ? uNeutral : ( fract( wireAround * 2.0 + 0.0625 ) < 0.5 ? uProtection : uStripe ) );
  diffuseColor.rgb = wireColor;`,
      ],
      ["#include <emissivemap_fragment>", `#include <emissivemap_fragment>\ntotalEmissiveRadiance = diffuseColor.rgb * ${WIRE_GLOW.toFixed(2)};`],
    ],
  });
  settleSlivers(material);
  mark(material, { ref: MARK.install, write: MARK.install });
  return material;
}

// ---------------------------------------------------------------------------
// Puntos de color de lejos y halos de las luces
// ---------------------------------------------------------------------------

const POINTS_VERTEX_PARS = /* glsl */ `
uniform highp sampler2D uFloorTable;
uniform highp sampler2D uChannelTable;
uniform float uViewportHeight;
uniform float uPixelRatio;
attribute float aFloor;
attribute float aChannel;
vec4 engineFloor( float index ) {
  return texelFetch( uFloorTable, ivec2( int( index + 0.5 ), 0 ), 0 );
}
vec4 engineChannel( float index, int row ) {
  int i = int( index + 0.5 );
  return texelFetch( uChannelTable, ivec2( i % ${CHANNEL_TABLE_WIDTH}, ( i / ${CHANNEL_TABLE_WIDTH} ) * 2 + row ), 0 );
}
float pointsMetersPerPixel( vec4 viewPosition ) {
  float depth = max( 0.0001, - viewPosition.z );
  return mix( 1.0, depth, - projectionMatrix[ 2 ][ 3 ] ) * 2.0 / ( projectionMatrix[ 1 ][ 1 ] * uViewportHeight );
}
`;

/** Tamaño real de un mecanismo: cuando ya se ve más grande que su símbolo, el símbolo sobra. */
const REAL_MECHANISM_M = 0.082;
/** De lejos (un píxel son varios centímetros) los símbolos se encogen hasta esta parte, para no taparse unos a otros. */
const FAR_SYMBOL_SCALE = 0.66;
const ATLAS_ROWS = Math.ceil(SYMBOL_SLOTS / ATLAS_COLUMNS);
/**
 * Cuánto se adelanta cada símbolo hacia la cámara (metros), para que no lo
 * cruce el tubo que le llega ni lo muerda el canto de una pared. En un edificio,
 * menos que el grueso de un forjado.
 */
export const SYMBOL_LIFT_M = { floor: 4, building: 0.18 };

/**
 * Símbolos de lejos: cada mecanismo con el dibujo de su tipo, tomado de una
 * imagen con todos los símbolos (`drawSymbolAtlas`). Una sola llamada de
 * dibujo para todos; ocultar un tipo es cambiar un número de `uSymbolShown`.
 */
export function createDotsMaterial(shared: SharedUniforms, atlas: THREE.Texture | null): { paint: THREE.ShaderMaterial; hold: THREE.ShaderMaterial } {
  const paint = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    uniforms: {
      uFloorTable: shared.uFloorTable,
      uChannelTable: shared.uChannelTable,
      uViewportHeight: shared.uViewportHeight,
      uPixelRatio: shared.uPixelRatio,
      uChosenActive: shared.uChosenActive,
      uSymbolShown: shared.uSymbolShown,
      uAtlas: { value: atlas },
      uRealSize: { value: REAL_MECHANISM_M },
      uLift: { value: SYMBOL_LIFT_M.building },
    },
    vertexShader: /* glsl */ `
${POINTS_VERTEX_PARS}
attribute float aSymbol;
attribute float aSize;
attribute float aSeen;
uniform float uLift;
uniform float uRealSize;
uniform float uChosenActive;
uniform float uSymbolShown[ ${SYMBOL_SLOTS} ];
varying vec2 vCell;
varying float vAlpha;
void main() {
  vec4 floorData = engineFloor( aFloor );
  vec4 c1 = aChannel > -0.5 ? engineChannel( aChannel, 1 ) : vec4( 0.0, 0.0, 1.0, 0.0 );
  vec3 world = ( modelMatrix * vec4( position, 1.0 ) ).xyz + vec3( 0.0, floorData.x, 0.0 );
  vec4 viewPosition = viewMatrix * vec4( world, 1.0 );
  // El símbolo se adelanta hacia la cámara (sin moverse en pantalla) para que
  // el tubo que llega al mecanismo no lo cruce por delante.
  float depth = length( viewPosition.xyz );
  float metersPerPixel = pointsMetersPerPixel( viewPosition );
  if ( projectionMatrix[ 2 ][ 3 ] == 0.0 ) viewPosition.z += uLift;
  else viewPosition.xyz *= 1.0 - min( uLift / depth, 0.45 );
  gl_Position = projectionMatrix * viewPosition;
  float size = aSize * mix( 1.0, ${FAR_SYMBOL_SCALE.toFixed(2)}, smoothstep( 0.03, 0.1, metersPerPixel ) );
  float realPx = uRealSize / metersPerPixel;
  int symbol = int( aSymbol + 0.5 );
  float alpha = aSeen * floorData.y * ( 1.0 - c1.x ) * uSymbolShown[ symbol ] * ( 1.0 - smoothstep( size * 0.95, size * 1.7, realPx ) );
  // Por encima del corte no se ve.
  if ( world.y > floorData.w ) alpha = 0.0;
  // Con un circuito elegido, los mecanismos de los demás se apagan (el cuadro no).
  if ( uChosenActive > 0.5 && symbol != ${SYMBOL_INDEX.panel} && c1.y < 1.5 ) alpha *= 0.3;
  vAlpha = alpha;
  gl_PointSize = size * uPixelRatio;
  vCell = vec2( float( symbol % ${ATLAS_COLUMNS} ), float( symbol / ${ATLAS_COLUMNS} ) );
  if ( alpha < 0.01 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
}`,
    fragmentShader: /* glsl */ `
uniform sampler2D uAtlas;
varying vec2 vCell;
varying float vAlpha;
void main() {
  if ( vAlpha < 0.02 ) discard;
  // La imagen va con el alfa ya multiplicado (así no salen cercos oscuros al reducirla).
  // Se lee un poco más nítida de lo normal (sesgo negativo): el dibujo es fino y se reduce mucho.
  vec4 texel = texture2D( uAtlas, ( vCell + gl_PointCoord ) / vec2( ${ATLAS_COLUMNS}.0, ${ATLAS_ROWS}.0 ), -0.7 );
  if ( texel.a < 0.004 ) discard;
  gl_FragColor = vec4( texel.rgb / texel.a, texel.a * vAlpha );
  #include <colorspace_fragment>
  gl_FragColor.rgb *= gl_FragColor.a;
}`,
  });
  // Antes de los muebles, cada símbolo guarda su sitio: ahí no se pinta ninguno.
  const hold = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    colorWrite: false,
    uniforms: paint.uniforms,
    vertexShader: paint.vertexShader,
    fragmentShader: /* glsl */ `
uniform sampler2D uAtlas;
varying vec2 vCell;
varying float vAlpha;
void main() {
  if ( vAlpha * texture2D( uAtlas, ( vCell + gl_PointCoord ) / vec2( ${ATLAS_COLUMNS}.0, ${ATLAS_ROWS}.0 ), -0.7 ).a < 0.5 ) discard;
  gl_FragColor = vec4( 1.0 );
}`,
  });
  mark(hold, { ref: MARK.install | MARK.done, write: MARK.install | MARK.done });
  return { paint, hold };
}

/** Imagen de los símbolos para el 3D: se dibuja una vez en un lienzo. */
export function createSymbolAtlas(draw: (canvas: HTMLCanvasElement) => boolean): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  if (!draw(canvas)) return null;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.premultiplyAlpha = true;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Tamaño del halo cálido bajo cada luz, en metros. */
const HALO_M = 0.85;

export function createHaloMaterial(shared: SharedUniforms): THREE.ShaderMaterial {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uFloorTable: shared.uFloorTable,
      uChannelTable: shared.uChannelTable,
      uViewportHeight: shared.uViewportHeight,
      uPixelRatio: shared.uPixelRatio,
      uStructure: shared.uStructure,
      uSymbolShown: shared.uSymbolShown,
      uRoomTable: shared.uRoomTable,
      uOpacity: { value: 0.7 },
    },
    vertexShader: /* glsl */ `
${POINTS_VERTEX_PARS}
${LAMP_STATE}
attribute float aRoom;
uniform float uSymbolShown[ ${SYMBOL_SLOTS} ];
varying float vAlpha;
void main() {
  vec4 floorData = engineFloor( aFloor );
  vec4 c1 = aChannel > -0.5 ? engineChannel( aChannel, 1 ) : vec4( 0.0 );
  vec3 world = ( modelMatrix * vec4( position, 1.0 ) ).xyz + vec3( 0.0, floorData.x, 0.0 );
  vec4 viewPosition = viewMatrix * vec4( world, 1.0 );
  gl_Position = projectionMatrix * viewPosition;
  float sizePx = ${HALO_M.toFixed(2)} / pointsMetersPerPixel( viewPosition );
  // Si las luces se han ocultado en la leyenda o están apagadas, su halo tampoco se ve.
  vAlpha = engineLamps( aRoom, aFloor ) * floorData.y * ( 1.0 - c1.x ) * uSymbolShown[ ${SYMBOL_INDEX.light} ] * ( 1.0 - smoothstep( 300.0, 600.0, sizePx ) );
  if ( world.y > floorData.w ) vAlpha = 0.0;
  gl_PointSize = min( sizePx, 600.0 ) * uPixelRatio;
  if ( vAlpha < 0.01 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
}`,
    fragmentShader: /* glsl */ `
uniform float uOpacity;
varying float vAlpha;
void main() {
  float reach = length( gl_PointCoord - 0.5 ) * 2.0;
  if ( reach > 1.0 ) discard;
  // Como el degradado de antes: muy cálido en el centro y nada en el borde.
  float alpha = reach < 0.25 ? mix( 0.95, 0.45, reach / 0.25 ) : mix( 0.45, 0.0, ( reach - 0.25 ) / 0.75 );
  gl_FragColor = vec4( 1.0, 0.85, 0.55, alpha * vAlpha * uOpacity );
  #include <colorspace_fragment>
}`,
  });
  behindInstall(material);
  return material;
}
