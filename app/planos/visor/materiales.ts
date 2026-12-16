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
  };
}

// ---------------------------------------------------------------------------
// Trozos de GLSL comunes
// ---------------------------------------------------------------------------

const VERTEX_PARS = /* glsl */ `
uniform highp sampler2D uFloorTable;
uniform highp sampler2D uChannelTable;
uniform float uStructure;
uniform float uEmphasisActive;
uniform float uXray;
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

/** Canal de cada vértice o copia: color, radio, oculto y resaltado. Los negativos son piezas de obra. */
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
  /** Sustituye a begin_vertex (si hace falta otro `transformed`). */
  beginVertex?: string;
  fragmentPars?: string;
  fragmentMain?: string;
  /** Sustituciones en el fragment shader: [trozo de three.js, código nuevo]. */
  fragmentReplace?: Array<[string, string]>;
  uniforms?: Record<string, { value: unknown }>;
}

/** Pone el código común (plantas, canales, corte) en un material de three.js. */
function patch(material: THREE.Material, shared: SharedUniforms, key: string, options: PatchOptions) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, options.uniforms ?? {});
    const attributes = [options.floors === "single" ? "attribute float aFloor;" : "attribute float aFloors;", options.channel ? "attribute float aChannel;" : "", options.symbol ? "attribute float aSymbol;" : ""].join("\n");
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERTEX_PARS}\n${attributes}\n${options.vertexPars ?? ""}`)
      .replace("void main() {", `void main() {\n${options.floors === "single" ? FLOOR_SINGLE : FLOOR_PAIR}\n${options.channel ? CHANNEL : ""}\n${options.symbol ? SYMBOL : ""}\n  engineShow *= ${options.channel ? "1.0" : "uStructure"};\n${options.vertexMain ?? ""}`)
      .replace("#include <project_vertex>", PROJECT);
    if (options.beginVertex) shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", options.beginVertex);
    let fragment = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAGMENT_PARS}\n${options.fragmentPars ?? ""}`)
      .replace("void main() {", `void main() {\n${FRAGMENT_CUT}\n${options.fragmentMain ?? ""}`);
    for (const [from, to] of options.fragmentReplace ?? []) fragment = fragment.replace(from, to);
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => `instalacalc-${key}-1`;
}

// ---------------------------------------------------------------------------
// Colores del tema
// ---------------------------------------------------------------------------

export interface Palette {
  dark: boolean;
  foreground: THREE.Color;
  mutedForeground: THREE.Color;
  card: THREE.Color;
  primary: THREE.Color;
  floor: THREE.Color;
  wood: THREE.Color;
  wall: THREE.Color;
  footprint: THREE.Color;
  cap: THREE.Color;
  threshold: THREE.Color;
  ceiling: THREE.Color;
  glass: THREE.Color;
}

function themeColor(style: CSSStyleDeclaration | null, name: string, fallback: string): THREE.Color {
  const value = style ? style.getPropertyValue(name).trim() : "";
  const color = new THREE.Color();
  try {
    color.setStyle(value || fallback);
  } catch {
    color.setStyle(fallback);
  }
  return color;
}

/** Colores del modelo, sacados del tema de la web. */
export function readPalette(): Palette {
  // Los estilos se calculan una vez y de ahí se leen todos los colores.
  const style = typeof window === "undefined" ? null : getComputedStyle(document.documentElement);
  const foreground = themeColor(style, "--foreground", "#0f172a");
  const card = themeColor(style, "--card", "#ffffff");
  const muted = themeColor(style, "--muted", "#f1f5f9");
  const primary = themeColor(style, "--primary", "#1d4ed8");
  const mutedForeground = themeColor(style, "--muted-foreground", "#475569");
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
  };
}

// ---------------------------------------------------------------------------
// Suelo, techo y remates
// ---------------------------------------------------------------------------

/** Valores del suelo que dependen del tema (compartidos por todas las plantas). */
export interface SurfaceTheme {
  uTile: { value: THREE.Color };
  uWood: { value: THREE.Color };
  uFootprint: { value: THREE.Color };
  uThreshold: { value: THREE.Color };
  uCapColor: { value: THREE.Color };
  uCeiling: { value: THREE.Color };
  uShade: { value: THREE.Color };
  uWarm: { value: THREE.Color };
  uOcclusionStrength: { value: number };
  uGlowStrength: { value: number };
  uCeilingGlow: { value: number };
  /** Cuánto oscurece la sombra del sol (0 por dentro). */
  uSunShadow: { value: number };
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
    uWarm: { value: new THREE.Color("#ffd98a") },
    uOcclusionStrength: { value: 0.2 },
    uGlowStrength: { value: 0.2 },
    uCeilingGlow: { value: 0.3 },
    uSunShadow: { value: 0.42 },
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
  theme.uShade.value.copy(palette.dark ? new THREE.Color("#000000") : palette.foreground);
  theme.uOcclusionStrength.value = palette.dark ? 0.45 : 0.2;
  theme.uGlowStrength.value = palette.dark ? 0.3 : 0.2;
  theme.uCeilingGlow.value = palette.dark ? 0.35 : 0.3;
  theme.uShadowAlpha.value = palette.dark ? 0.5 : 0.2;
}

/** Valores propios de cada planta. */
export interface SurfaceFloor {
  uSurface: { value: THREE.DataTexture };
  uUnits: { value: THREE.DataTexture };
  uUnitTints: { value: THREE.DataTexture };
  /** Tamaño de la imagen en metros. */
  uSurfaceSize: { value: THREE.Vector2 };
  /** Altura del remate del corte (en el mundo, sin separar), o muy bajo si no hay corte en esta planta. */
  uSectionY: { value: number };
}

const SURFACE_FRAGMENT = /* glsl */ `
uniform sampler2D uSurface;
uniform sampler2D uUnits;
uniform sampler2D uUnitTints;
uniform vec2 uSurfaceSize;
uniform vec3 uTile;
uniform vec3 uWood;
uniform vec3 uFootprint;
uniform vec3 uThreshold;
uniform vec3 uCapColor;
uniform vec3 uCeiling;
uniform vec3 uShade;
uniform vec3 uWarm;
uniform float uOcclusionStrength;
uniform float uGlowStrength;
uniform float uCeilingGlow;
uniform float uSunShadow;
varying vec2 vSurfaceUv;
varying float vSurfaceKind;
float engineHash( float a, float b ) {
  return fract( sin( a * 127.1 + b * 311.7 ) * 43758.5453 );
}
// Junta fina, que se borra de lejos en vez de parpadear.
float engineJoint( float distance, float width, float pixel ) {
  float line = 1.0 - smoothstep( width - pixel, width + pixel, distance );
  return line * clamp( width * 2.0 / max( pixel, 1e-5 ), 0.0, 1.0 );
}
float plankTone( vec2 p, vec2 pixel ) {
  float row = floor( p.y / 0.14 );
  float along = p.x + engineHash( row, 7.0 ) * 1.25;
  float column = floor( along / 1.25 );
  float joint = max( engineJoint( p.y - row * 0.14, 0.01, pixel.y ), engineJoint( along - column * 1.25, 0.01, pixel.x ) );
  return ( 0.95 + engineHash( row, column ) * 0.1 ) * mix( 1.0, 0.86, joint );
}
float tileTone( vec2 p, vec2 pixel ) {
  float column = floor( p.x / 0.45 );
  float row = floor( p.y / 0.45 );
  float joint = max( engineJoint( p.x - column * 0.45, 0.01, pixel.x ), engineJoint( p.y - row * 0.45, 0.01, pixel.y ) );
  return mix( 0.985 + engineHash( column, row ) * 0.03, 0.9, joint );
}
`;

export function createSurfaceMaterial(shared: SharedUniforms, theme: SurfaceTheme, floor: SurfaceFloor): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
  patch(material, shared, "surface", {
    floors: "single",
    channel: false,
    vertexPars: "attribute float aKind;\nuniform float uSectionY;\nvarying vec2 vSurfaceUv;\nvarying float vSurfaceKind;",
    vertexMain: `
  vSurfaceUv = uv;
  vSurfaceKind = aKind;
  // El remate del corte solo existe con corte en esta planta; techo y remates no se ven con rayos X.
  if ( aKind > 2.5 && uSectionY < -1e5 ) engineShow = 0.0;
  if ( aKind > 1.5 && uXray > 0.5 ) engineShow = 0.0;`,
    beginVertex: `vec3 transformed = vec3( position );\nif ( aKind > 2.5 ) transformed.y = uSectionY;`,
    fragmentPars: SURFACE_FRAGMENT,
    fragmentReplace: [
      [
        "#include <map_fragment>",
        `
  vec4 surfaceData = texture2D( uSurface, vSurfaceUv );
  float surfaceCode = floor( surfaceData.r * 255.0 + 0.5 );
  float surfaceClass = mod( surfaceCode, 8.0 );
  float surfaceLintel = mod( floor( surfaceCode / 8.0 ), 2.0 );
  float surfaceSun = floor( surfaceCode / 16.0 ) / 15.0;
  if ( vSurfaceKind < 0.5 ) {
    if ( surfaceClass < 0.5 ) discard;
    vec2 plan = vSurfaceUv * uSurfaceSize;
    vec2 pixel = fwidth( plan );
    vec3 base = uFootprint;
    if ( surfaceClass < 1.5 ) base = uTile * tileTone( plan, pixel );
    else if ( surfaceClass < 2.5 ) base = uWood * plankTone( plan, pixel );
    else if ( surfaceClass < 3.5 ) base = uThreshold;
    if ( surfaceClass < 2.5 ) {
      base = mix( base, uShade, surfaceData.g * uOcclusionStrength );
      base = mix( base, uWarm, surfaceData.b * uGlowStrength );
      base *= 1.0 - surfaceSun * uSunShadow;
      float unit = floor( texture2D( uUnits, vSurfaceUv ).r * 255.0 + 0.5 );
      if ( unit > 0.5 ) {
        vec4 tint = texelFetch( uUnitTints, ivec2( int( unit ), 0 ), 0 );
        base = mix( base, tint.rgb, tint.a );
      }
    }
    diffuseColor.rgb = base;
  } else if ( vSurfaceKind < 1.5 ) {
    if ( surfaceClass < 0.5 ) discard;
    diffuseColor.rgb = mix( uCeiling, uWarm, min( 1.0, surfaceData.b * 1.6 ) * uCeilingGlow );
  } else {
    bool capHere = surfaceClass > 3.5 || ( vSurfaceKind < 2.5 && surfaceClass > 2.5 && surfaceLintel > 0.5 );
    if ( !capHere ) discard;
    diffuseColor.rgb = uCapColor;
  }`,
      ],
      ["#include <opaque_fragment>", "if ( vSurfaceKind > 1.5 ) outgoingLight = diffuseColor.rgb;\n#include <opaque_fragment>"],
    ],
    uniforms: { ...theme, ...floor } as unknown as Record<string, { value: unknown }>,
  });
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
    fragmentPars: "uniform sampler2D uSurface;\nuniform float uShadowAlpha;\nvarying vec2 vSurfaceUv;",
    fragmentReplace: [["#include <map_fragment>", "float groundAlpha = texture2D( uSurface, vSurfaceUv ).a;\nif ( groundAlpha < 0.004 ) discard;\ndiffuseColor.a = groundAlpha * uShadowAlpha;"]],
    uniforms: { uSurface: floor.uSurface, uShadowAlpha: theme.uShadowAlpha },
  });
  return material;
}

// ---------------------------------------------------------------------------
// Muros, líneas y vidrios
// ---------------------------------------------------------------------------

export function createWallMaterials(shared: SharedUniforms): { solid: THREE.MeshLambertMaterial; veil: THREE.MeshBasicMaterial } {
  const solid = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const wallVertex = { vertexPars: "attribute float aShade;\nattribute float aKind;\nvarying float vShade;\nvarying float vKind;", vertexMain: "vShade = aShade;\nvKind = aKind;" };
  patch(solid, shared, "wall-solid", {
    floors: "single",
    channel: false,
    ...wallVertex,
    fragmentPars: "varying float vShade;\nvarying float vKind;",
    fragmentMain: `
  // Desde fuera, cada cara solo se pinta por el lado de su estancia (maqueta abierta).
  if ( uXray > 0.5 ) discard;
  if ( uInterior < 0.5 ) {
    if ( vKind < 0.5 && !gl_FrontFacing ) discard;
    if ( vKind > 1.5 ) discard;
  }`,
    fragmentReplace: [["#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= vShade;"]],
  });
  const veil = new THREE.MeshBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false });
  patch(veil, shared, "wall-veil", {
    floors: "single",
    channel: false,
    ...wallVertex,
    fragmentPars: "uniform float uXrayAlpha;\nvarying float vShade;\nvarying float vKind;",
    fragmentMain: `
  if ( uXray < 0.5 ) {
    if ( uInterior > 0.5 ) discard;
    if ( vKind > 0.5 && vKind < 1.5 ) discard;
    if ( vKind < 0.5 && gl_FrontFacing ) discard;
  }`,
    fragmentReplace: [["#include <color_fragment>", "#include <color_fragment>\nif ( uXray > 0.5 ) diffuseColor.a = uXrayAlpha;"]],
    uniforms: { uXrayAlpha: { value: 0.1 } },
  });
  return { solid, veil };
}

/** Estilo de cada tipo de línea: color y opacidad. */
export interface LineStyles {
  uEdgeStyle: { value: THREE.Vector4 };
  uFrameStyle: { value: THREE.Vector4 };
  uMarkStyle: { value: THREE.Vector4 };
}

export function createLineMaterial(shared: SharedUniforms, styles: LineStyles): THREE.LineBasicMaterial {
  const material = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true });
  patch(material, shared, "lines", {
    floors: "single",
    channel: false,
    vertexPars: "attribute float aRole;\nvarying float vRole;",
    vertexMain: "vRole = aRole;",
    fragmentPars: "uniform vec4 uEdgeStyle;\nuniform vec4 uFrameStyle;\nuniform vec4 uMarkStyle;\nvarying float vRole;",
    fragmentReplace: [
      [
        "#include <color_fragment>",
        `#include <color_fragment>
  vec4 lineStyle = vRole < 0.5 ? uEdgeStyle : ( vRole < 1.5 ? uFrameStyle : uMarkStyle );
  // Por dentro las aristas de arriba coinciden con el techo y parpadean.
  if ( vRole < 0.5 && uInterior > 0.5 ) discard;
  diffuseColor = vec4( lineStyle.rgb, lineStyle.a * ( uXray > 0.5 && vRole < 0.5 ? 0.6 : 1.0 ) );`,
      ],
    ],
    uniforms: { ...styles } as unknown as Record<string, { value: unknown }>,
  });
  return material;
}

export function createGlassMaterial(shared: SharedUniforms): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ color: 0x5aa9e6, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false });
  patch(material, shared, "glass", { floors: "single", channel: false });
  return material;
}

// ---------------------------------------------------------------------------
// Copias (mecanismos, puertas, cajas)
// ---------------------------------------------------------------------------

const INSTANCE_OPACITY = { vertexPars: "attribute float aOpacity;\nvarying float vOpacity;", vertexMain: "vOpacity = aOpacity;" };

export function createInstanceMaterials(shared: SharedUniforms) {
  const lit = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0 });
  patch(lit, shared, "instance-lit", { floors: "single", channel: true, symbol: true });
  const unlit = new THREE.MeshBasicMaterial({ color: 0xffffff });
  patch(unlit, shared, "instance-unlit", { floors: "single", channel: true, symbol: true });
  const glass = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, metalness: 0, transparent: true, depthWrite: false });
  patch(glass, shared, "instance-glass", {
    floors: "single",
    channel: true,
    symbol: true,
    ...INSTANCE_OPACITY,
    fragmentPars: "varying float vOpacity;",
    fragmentReplace: [["#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= vOpacity;"]],
  });
  // Puertas: la pasada maciza se salta las hojas aclaradas, y la translúcida solo pinta esas.
  const doorVertex = (ghost: boolean) => `
  vOpacity = uXray > 0.5 ? min( aOpacity, ${DOOR_GHOST_OPACITY.toFixed(2)} ) : aOpacity;
  if ( ${ghost ? "vOpacity > 0.98" : "vOpacity <= 0.98"} ) engineShow = 0.0;`;
  const door = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.05 });
  patch(door, shared, "door", { floors: "single", channel: false, vertexPars: "attribute float aOpacity;\nvarying float vOpacity;", vertexMain: doorVertex(false) });
  const doorGhost = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.05, transparent: true, depthWrite: false });
  patch(doorGhost, shared, "door-ghost", {
    floors: "single",
    channel: false,
    vertexPars: "attribute float aOpacity;\nvarying float vOpacity;",
    vertexMain: doorVertex(true),
    fragmentPars: "varying float vOpacity;",
    fragmentReplace: [["#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= vOpacity;"]],
  });
  return { lit, unlit, glass, door, doorGhost };
}

/** Cuánto se ve una hoja de puerta aclarada (1 = maciza). */
export const DOOR_GHOST_OPACITY = 0.14;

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

/**
 * Tubos: el grosor lo pone la tarjeta gráfica en cada punto (nunca menos de
 * unos píxeles, de cerca el diámetro real) y, cuando el tubo se ve grande, se
 * vuelve translúcido y deja ver los conductores. La pasada 1 pinta, encima de
 * todo, los circuitos resaltados.
 */
export function createConduitMaterial(shared: SharedUniforms, pass: 0 | 1, far = false): THREE.MeshStandardMaterial {
  // De lejos el tubo nunca se aclara: basta su cara de fuera (y se dibuja en una sola pasada).
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.46, metalness: 0, transparent: true, side: far ? THREE.FrontSide : THREE.DoubleSide });
  patch(material, shared, "conduit", {
    floors: "pair",
    channel: true,
    uniforms: { uPass: { value: pass }, uMinRadiusPx: { value: CONDUIT_MIN_RADIUS_PX }, uHighlightRadiusPx: { value: CONDUIT_HIGHLIGHT_RADIUS_PX } },
    vertexPars: `
attribute vec3 aAxis;
attribute float aAlong;
uniform float uViewportHeight;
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
float metersPerPixel = conduitScale * 2.0 / ( projectionMatrix[ 1 ][ 1 ] * uViewportHeight );
float conduitRadius = max( engineC0.w, ( conduitEmphasis > 0.5 ? uHighlightRadiusPx : uMinRadiusPx ) * metersPerPixel );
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
float ringStrength = conduitReveal * step( 0.25, dot( vAxisView, vAxisView ) );
float ringWave = 0.5 + 0.5 * cos( ringPhase );
normal = normalize( normal + normalize( vAxisView + vec3( 0.0, 0.0, 1e-6 ) ) * sin( ringPhase ) * 0.45 * ringStrength );
diffuseColor.rgb *= 1.0 - 0.2 * ringStrength * ringWave;
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.95 ), conduitReveal * ( 1.0 - conduitRim ) * 0.55 );`,
      ],
      ["#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance = vChannelColor * ( vEmphasis > 0.5 ? 0.34 : 0.16 );"],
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
/** Cuánto se adelanta cada símbolo hacia la cámara (metros): más que el radio de un tubo y menos que el grueso de un tabique. */
const SYMBOL_LIFT_M = 0.18;

/**
 * Símbolos de lejos: cada mecanismo con el dibujo de su tipo, tomado de una
 * imagen con todos los símbolos (`drawSymbolAtlas`). Una sola llamada de
 * dibujo para todos; ocultar un tipo es cambiar un número de `uSymbolShown`.
 */
export function createDotsMaterial(shared: SharedUniforms, atlas: THREE.Texture | null): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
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
    },
    vertexShader: /* glsl */ `
${POINTS_VERTEX_PARS}
attribute float aSymbol;
attribute float aSize;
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
  if ( projectionMatrix[ 2 ][ 3 ] == 0.0 ) viewPosition.z += ${SYMBOL_LIFT_M.toFixed(2)};
  else if ( depth > ${(SYMBOL_LIFT_M * 2).toFixed(2)} ) viewPosition.xyz *= 1.0 - ${SYMBOL_LIFT_M.toFixed(2)} / depth;
  gl_Position = projectionMatrix * viewPosition;
  float metersPerPixel = pointsMetersPerPixel( viewPosition );
  float size = aSize * mix( 1.0, ${FAR_SYMBOL_SCALE.toFixed(2)}, smoothstep( 0.03, 0.1, metersPerPixel ) );
  float realPx = uRealSize / metersPerPixel;
  int symbol = int( aSymbol + 0.5 );
  float alpha = floorData.y * ( 1.0 - c1.x ) * uSymbolShown[ symbol ] * ( 1.0 - smoothstep( size * 1.1, size * 2.6, realPx ) );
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
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uFloorTable: shared.uFloorTable,
      uChannelTable: shared.uChannelTable,
      uViewportHeight: shared.uViewportHeight,
      uPixelRatio: shared.uPixelRatio,
      uStructure: shared.uStructure,
      uSymbolShown: shared.uSymbolShown,
      uOpacity: { value: 0.7 },
    },
    vertexShader: /* glsl */ `
${POINTS_VERTEX_PARS}
uniform float uSymbolShown[ ${SYMBOL_SLOTS} ];
varying float vAlpha;
void main() {
  vec4 floorData = engineFloor( aFloor );
  vec4 c1 = aChannel > -0.5 ? engineChannel( aChannel, 1 ) : vec4( 0.0 );
  vec3 world = ( modelMatrix * vec4( position, 1.0 ) ).xyz + vec3( 0.0, floorData.x, 0.0 );
  vec4 viewPosition = viewMatrix * vec4( world, 1.0 );
  gl_Position = projectionMatrix * viewPosition;
  float sizePx = ${HALO_M.toFixed(2)} / pointsMetersPerPixel( viewPosition );
  // Si las luces se han ocultado en la leyenda, su halo tampoco se ve.
  vAlpha = floorData.y * ( 1.0 - c1.x ) * uSymbolShown[ ${SYMBOL_INDEX.light} ] * ( 1.0 - smoothstep( 300.0, 600.0, sizePx ) );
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
}
