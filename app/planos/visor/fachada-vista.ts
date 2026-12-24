// Cómo se pinta la envolvente del edificio (la malla de fachada.ts): un solo
// material para forjados, petos, acera, cubierta y fachadas. El papel de cada cara
// decide su color y su dibujo (juntas, carpintería, vidrios, persianas), que se
// hace en el sombreador: de lejos no parpadea y no gasta triángulos.
//
// De noche cada ventana se enciende con las lámparas de su estancia.

import * as THREE from "three";
import { MergedLayer } from "./capas";
import { SHELL_ROLE, SHELL_ROLES, type FloorFacade, type FloorShell } from "./fachada";
import { LAMP_STATE, patch, type SharedUniforms, type SkyColors } from "./materiales";

/** Color de cada papel, por orden de `SHELL_ROLE`. */
const COLORS: Record<keyof typeof SHELL_ROLE, string> = {
  band: "#d3d4cf",
  infill: "#f6f4ef",
  deck: "#cdc7bc",
  under: "#b4b6b2",
  plaster: "#f6f4ef",
  stone: "#cbc3b6",
  basement: "#a5a7a3",
  reveal: "#dcd8cf",
  glass: "#e7eaec",
  door: "#2c3235",
  garage: "#b9bfc0",
  railing: "#a9bcc4",
  sill: "#dcdeda",
  parapet: "#f1efe9",
  coping: "#8b918d",
  roof: "#bcbcb7",
  pavement: "#c6c8c4",
  kerb: "#d9dad6",
};

/** Hasta qué altura del mundo está levantada (para que la fachada suba) y el color de su canto mientras sube. */
interface ShellRise {
  uShellTop: { value: number };
  uShellEdge: { value: THREE.Color };
  /** Metros que se adelanta la fachada a lo que lleva pegado detrás (muros, trazos, tubos) mientras se dibuja lo de dentro. */
  uShellNear: { value: number };
}

/** Todo levantado. */
const SHELL_UP = 1e6;
/** El grueso de un muro y lo que sobresale lo que lleva colgado. */
const SHELL_NEAR_M = 0.4;
/** Lo que tarda en cerrarse o en abrirse el edificio. */
const RISE_MS = 900;
/** Flúor de la marca. */
const EDGE_COLOR = "#c8ff2e";

const role = (name: keyof typeof SHELL_ROLE, side: 1 | -1) => (SHELL_ROLE[name] + side * 0.5).toFixed(1);
/** Condición de GLSL: si la cara es de uno de esos papeles seguidos. */
const between = (first: keyof typeof SHELL_ROLE, last: keyof typeof SHELL_ROLE = first) => `shellRole > ${role(first, -1)} && shellRole < ${role(last, 1)}`;

const VERTEX = {
  vertexPars: `${LAMP_STATE}
uniform float uShellNear;
attribute vec4 aFace;
attribute vec4 aPane;
uniform vec3 uShellColors[ ${SHELL_ROLES} ];
varying vec4 vFace;
varying vec3 vRow;
varying vec2 vSides;
varying vec3 vTone;
varying vec3 vFacing;
varying vec3 vAt;`,
  vertexMain: `
  float shellRole = floor( aFace.x + 0.001 );
  // Entre un techo y el forjado de encima, el color es el de la fachada de su planta.
  float toneOf = ${between("infill")} ? aFace.y : shellRole;
  vTone = uShellColors[ int( toneOf + 0.5 ) ];
  vFace = vec4( aFace.x, ${between("infill")} ? toneOf : engineLamps( aFace.y, aFloor ), aFace.z, toneOf );
  // Altura del suelo de su planta en el mundo, y por dónde empieza y cuánto mide la cara: el corte puede bajarla.
  vRow = vec3( position.y + engineLift - aFace.w, aFace.w - aPane.z, aPane.z + aPane.w );
  vSides = aPane.xy;
  vFacing = normal;
  vAt = position;
  if ( ${between("infill")} ) {
    // Solo con la planta de encima puesta y apoyada.
    vec4 above = engineFloor( aFloor + 1.0 );
    if ( above.y < 0.5 || abs( above.x - engineLift ) > 0.01 ) engineShow = 0.0;
  }
  // Con rayos X quedan los forjados: ni petos ni lo que hay entre plantas.
  bool shellFlat = ( ${between("deck", "under")} ) || ( ${between("pavement", "kerb")} );
  if ( uXray > 0.5 && !( shellRole < 0.5 || shellFlat ) ) engineShow = 0.0;
  // Lo que está de pie se adelanta a lo que lleva pegado detrás.
  float shellNear = shellFlat ? 0.0 : uShellNear;`,
};

const FRAGMENT_PARS = /* glsl */ `
uniform float uNight;
uniform float uShellTop;
uniform vec3 uShellEdge;
uniform vec3 uSkyLow;
uniform vec3 uSkyHigh;
varying vec4 vFace;
varying vec3 vRow;
varying vec2 vSides;
varying vec3 vTone;
varying vec3 vFacing;
varying vec3 vAt;
vec3 shellGlow = vec3( 0.0 );
float shellLit = 1.0;
float shellHash( vec2 p ) {
  return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
}
// 1 por debajo de esa medida y 0 por encima, con el canto suavizado a un píxel.
float below( float value, float limit, float pixel ) {
  return 1.0 - smoothstep( limit - pixel * 0.6, limit + pixel * 0.6, value );
}
// Junta fina en una cuadrícula: de lejos se borra en vez de parpadear.
float joints( float value, float each, float width, float pixel ) {
  float gap = abs( fract( value / each + 0.5 ) - 0.5 ) * each;
  return below( gap, width * 0.5, pixel ) * clamp( width / max( pixel, 1e-5 ), 0.0, 1.0 );
}
`;

const FRAGMENT = /* glsl */ `
  float shellRole = floor( vFace.x + 0.001 );
  float height = vEngineY - vRow.x;
  float up = height - vRow.y;
  float down = vRow.z - up;
  float side = min( vSides.x, vSides.y );
  vec2 pixel = vec2( fwidth( vSides.x ), fwidth( height ) );
  vec2 ground = vAt.xz;
  vec2 groundPixel = fwidth( ground );
  vec3 tone = vTone;
  if ( ( ${between("infill")} ) || ( ${between("plaster", "basement")} ) ) {
    float cladding = vFace.w;
    if ( cladding > ${role("stone", -1)} && cladding < ${role("stone", 1)} ) {
      // Aplacado de la planta baja, y algo más oscuro junto a la acera.
      float row = floor( height / 0.625 );
      float seam = max( joints( height, 0.625, 0.01, pixel.y ), joints( vFace.z + mod( row, 2.0 ) * 0.6, 1.2, 0.01, pixel.x ) );
      tone *= ( 0.97 + 0.06 * shellHash( vec2( row, floor( ( vFace.z + mod( row, 2.0 ) * 0.6 ) / 1.2 + 0.5 ) ) + floor( vFacing.xz * 3.0 ) ) ) * ( 1.0 - 0.28 * seam );
      tone *= 1.0 - 0.2 * exp( - max( height, 0.0 ) * 4.5 );
    } else if ( cladding > ${role("basement", -1)} && cladding < ${role("basement", 1)} ) tone *= 1.0 - 0.14 * joints( height, 0.6, 0.012, pixel.y );
    // Sombra del forjado que sobresale por encima y arista de las esquinas.
    tone *= 1.0 - 0.2 * exp( - max( down, 0.0 ) * ( ${between("infill")} ? 9.0 : 16.0 ) );
    tone *= 1.0 - 0.16 * below( side, 0.012, pixel.x ) * clamp( 0.024 / max( pixel.x, 1e-5 ), 0.35, 1.0 );
  } else if ( ${between("glass", "railing")} ) {
    vec3 toEye = isOrthographic ? vec3( viewMatrix[ 0 ][ 2 ], viewMatrix[ 1 ][ 2 ], viewMatrix[ 2 ][ 2 ] ) : normalize( cameraPosition - vec3( vAt.x, vEngineY, vAt.z ) );
    float wide = vSides.x + vSides.y;
    float room = vFace.y;
    float shadow = 1.0 - 0.34 * exp( - max( down, 0.0 ) * 9.0 ) - 0.16 * exp( - side * 14.0 );
    if ( ${between("garage")} ) {
      // Puerta seccional: cuatro paneles con sus nervios.
      float panel = vRow.z / 4.0;
      float seam = max( joints( up, panel, 0.018, pixel.y ), 0.5 * joints( up + panel * 0.5, panel, 0.05, pixel.y ) );
      tone *= ( 1.0 - 0.34 * seam ) * shadow * ( 1.0 - 0.5 * below( min( side, down ), 0.05, pixel.x ) );
    } else {
      bool isDoor = ${between("door")};
      bool isRail = ${between("railing")};
      // Hojas: las mismas que lleva la ventana por dentro.
      float border = isDoor ? 0.1 : isRail ? 0.02 : 0.05;
      float clear = wide - border * 2.0;
      float sashes = isRail ? max( 1.0, floor( clear / 1.1 + 0.5 ) ) : isDoor ? ( clear < 1.05 ? 1.0 : 2.0 ) : clear < 0.75 ? 1.0 : clear < 2.0 ? 2.0 : min( 4.0, floor( clear / 0.8 + 0.5 ) );
      float each = clear / sashes;
      float at = ( vSides.x - border ) / each;
      float post = abs( fract( at + 0.5 ) - 0.5 ) * each;
      float frame = max( below( min( min( side, down ), up ), border, max( pixel.x, pixel.y ) ), below( post, isRail ? 0.012 : isDoor ? 0.05 : 0.036, pixel.x ) );
      if ( isDoor ) frame = max( frame, below( up, 0.3, pixel.y ) );
      // Cada vidrio queda un pelo girado respecto al de al lado: por eso no reflejan todos lo mismo.
      vec2 pane = vec2( floor( vFace.z + 0.5 ), floor( at ) );
      float tilt = shellHash( pane ) - 0.5;
      vec3 mirrored = reflect( - toEye, vFacing );
      float look = mirrored.y + tilt * 0.12;
      vec3 seen = mix( vec3( 0.36, 0.40, 0.42 ), uSkyLow, smoothstep( - 0.75, 0.06, look ) );
      seen = mix( seen, uSkyHigh, smoothstep( 0.02, 0.8, look ) );
      float grazing = 1.0 - clamp( abs( dot( toEye, vFacing ) ), 0.0, 1.0 );
      // Por dentro, de día casi oscuro; con visillos en alguna ventana.
      float curtain = step( 0.55, shellHash( pane.xx + 0.7 ) ) * smoothstep( 0.3, 0.22, min( side, 0.4 ) / max( wide, 0.01 ) );
      vec3 inside = mix( vec3( 0.055, 0.078, 0.095 ), vec3( 0.30, 0.32, 0.325 ), isDoor || isRail ? 0.0 : curtain ) * ( 0.75 + 0.5 * up / max( vRow.z, 0.01 ) );
      vec3 glass = mix( inside, seen, ( isRail ? 0.42 : 0.2 ) + 0.62 * grazing * grazing * grazing );
      // De noche, la luz de las lámparas de su estancia.
      vec3 warm = mix( vec3( 1.0, 0.72, 0.40 ), vec3( 1.0, 0.83, 0.58 ), shellHash( pane + 3.7 ) ) * ( 0.62 + 0.3 * shellHash( pane.yx ) );
      vec3 atNight = mix( vec3( 0.018, 0.026, 0.045 ) + seen * 0.5, warm * mix( 0.72 + 0.34 * up / max( vRow.z, 0.01 ), 0.9, curtain ), room );
      if ( isRail ) atNight *= 0.42;
      glass = mix( glass, atNight, uNight );
      // Persiana a medio bajar.
      float drop = fract( vFace.x + 0.001 ) / 0.99 * vRow.z;
      float shutter = isDoor || isRail ? 0.0 : below( down, drop, pixel.y ) * step( 0.03, drop );
      vec3 slats = vec3( 0.70, 0.715, 0.70 ) * ( 1.0 - 0.3 * joints( down, 0.05, 0.012, pixel.y ) ) * shadow;
      vec3 bars = tone * shadow;
      vec3 dimmed = mix( vec3( 1.0 ), vec3( 0.17, 0.2, 0.29 ), uNight );
      vec3 closed = mix( mix( glass * mix( shadow, 1.0, uNight ), slats * dimmed, shutter * ( 1.0 - frame ) ), bars * dimmed, frame * ( isRail ? 0.7 : 1.0 ) );
      shellGlow = closed;
      shellLit = 0.0;
    }
  } else if ( ${between("deck")} ) {
    tone *= ( 0.98 + 0.04 * shellHash( floor( ground / 0.4 ) ) ) * ( 1.0 - 0.18 * max( joints( ground.x + 0.2, 0.4, 0.008, groundPixel.x ), joints( ground.y + 0.2, 0.4, 0.008, groundPixel.y ) ) );
  } else if ( ${between("roof")} ) {
    // Cubierta plana: losa filtrante de 60 cm.
    tone *= ( 0.985 + 0.03 * shellHash( floor( ground / 0.6 ) ) ) * ( 1.0 - 0.2 * max( joints( ground.x + 0.3, 0.6, 0.012, groundPixel.x ), joints( ground.y + 0.3, 0.6, 0.012, groundPixel.y ) ) );
  } else if ( ${between("pavement")} ) {
    tone *= ( 0.98 + 0.045 * shellHash( floor( ground / 0.6 ) ) ) * ( 1.0 - 0.14 * max( joints( ground.x + 0.3, 0.6, 0.01, groundPixel.x ), joints( ground.y + 0.3, 0.6, 0.01, groundPixel.y ) ) );
  } else if ( ${between("band")} ) {
    // Goterón: una línea fina por abajo.
    tone *= 1.0 - 0.22 * below( up, 0.022, pixel.y ) * clamp( 0.044 / max( pixel.y, 1e-5 ), 0.0, 1.0 );
  } else if ( ${between("reveal")} ) tone *= 0.9;
  diffuseColor.rgb = tone;`;

/** Material de la envolvente, levantada hasta donde diga `rise`. */
function createShellMaterial(shared: SharedUniforms, sky: SkyColors, rise: ShellRise): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff, dithering: true });
  const colors = (Object.keys(SHELL_ROLE) as Array<keyof typeof SHELL_ROLE>).sort((a, b) => SHELL_ROLE[a] - SHELL_ROLE[b]).map((name) => new THREE.Color(COLORS[name]));
  patch(material, shared, "shell", {
    floors: "single",
    channel: false,
    solid: true,
    shade: "front",
    nearer: "shellNear",
    ...VERTEX,
    fragmentPars: FRAGMENT_PARS,
    fragmentMain: "if ( vEngineY > uShellTop ) discard;",
    fragmentReplace: [
      ["#include <color_fragment>", FRAGMENT],
      [
        "#include <opaque_fragment>",
        `// Más relieve que con las luces de dentro: la fachada principal, la más clara, y la de su izquierda algo menos.
  float shellSun = smoothstep( - 0.35, 1.0, dot( vFacing.xz, vec2( - 0.37, 0.93 ) ) ) * ( 1.0 - abs( vFacing.y ) );
  outgoingLight *= mix( 1.06, 0.98 + 0.34 * shellSun, 1.0 - abs( vFacing.y ) );
  outgoingLight = outgoingLight * mix( vec3( 1.0 ), vec3( 0.17, 0.2, 0.29 ), uNight ) * shellLit + shellGlow;
  // Canto de la fachada mientras sube.
  outgoingLight = mix( outgoingLight, uShellEdge, 1.0 - smoothstep( 0.0, 0.09, uShellTop - vEngineY ) );
#include <opaque_fragment>`,
      ],
    ],
    uniforms: { ...sky, ...rise, uShellColors: { value: colors } } as unknown as Record<string, { value: unknown }>,
  });
  return material;
}

export interface ShellMaterials {
  /** Forjados, petos y acera: siempre levantados. */
  slabs: THREE.MeshBasicMaterial;
  /** Fachadas y cubierta. */
  facade: THREE.MeshBasicMaterial;
  rise: ShellRise;
}

export function createShellMaterials(shared: SharedUniforms, sky: SkyColors): ShellMaterials {
  const edge = { value: new THREE.Color(EDGE_COLOR) };
  const rise: ShellRise = { uShellTop: { value: SHELL_UP }, uShellEdge: edge, uShellNear: { value: 0 } };
  return { slabs: createShellMaterial(shared, sky, { ...rise, uShellTop: { value: SHELL_UP } }), facade: createShellMaterial(shared, sky, rise), rise };
}

const SPEC = { position: 3, normal: 3, aFace: 4, aPane: 4, aFloor: 1 };

/** Envolvente de un edificio en la escena: qué plantas la llevan, hasta dónde está levantada y qué tapa. */
export class BuildingShell {
  readonly group = new THREE.Group();
  private readonly slabs: MergedLayer;
  private readonly walls: MergedLayer;
  private readonly facades = new Map<number, Float32Array>();
  /** Plantas entre las que se dibuja (la acera va con la primera), la que lleva la cubierta (−1, ninguna) y las que tienen algo encima. */
  private range = { low: 0, high: 0, roof: -1, covered: "" };
  /** Cuánto se ha levantado (0–1) y si, cerrado del todo, ya no se dibuja lo de dentro. */
  private share = 0;
  private sealed = false;

  constructor(private readonly materials: ShellMaterials) {
    const mesh = (material: THREE.Material, order: number) => {
      const object = new THREE.Mesh(new THREE.BufferGeometry(), [material]);
      object.frustumCulled = false;
      object.renderOrder = order;
      return object;
    };
    // Lo primero: así lo que tapan ya no se pinta.
    this.walls = new MergedLayer(SPEC, true, [mesh(materials.facade, -2)]);
    this.slabs = new MergedLayer(SPEC, true, [mesh(materials.slabs, -1)]);
    this.walls.setWanted(false);
    this.group.add(...this.walls.objects, ...this.slabs.objects);
    this.refresh();
  }

  addSlab(floorIndex: number, { slab, street }: FloorShell) {
    this.slabs.append(slab, floorIndex, null);
    if (street) this.slabs.append(street, floorIndex, "street");
  }

  addFacade({ floorIndex, walls, copies, faces, roof }: FloorFacade) {
    if (this.facades.has(floorIndex)) return;
    this.facades.set(floorIndex, faces);
    this.walls.append(walls, floorIndex, null);
    if (copies) this.walls.append(copies, floorIndex, "copies");
    if (roof) this.walls.append(roof, floorIndex, "roof");
  }

  has(floorIndex: number): boolean {
    return this.facades.has(floorIndex);
  }

  /** Paños de la fachada de una planta (ver `FloorFacade`), si está levantada. */
  facesOf(floorIndex: number): Float32Array | null {
    return this.raised ? (this.facades.get(floorIndex) ?? null) : null;
  }

  setRange(low: number, high: number, roof: number, covered: readonly number[]) {
    const range = { low, high, roof, covered: covered.join() };
    if (Object.entries(range).every(([key, value]) => this.range[key as keyof typeof range] === value)) return;
    this.range = range;
    this.refresh();
  }

  private refresh() {
    const { low, high, roof } = this.range;
    const covered = new Set(this.range.covered.split(","));
    const between = (floorIndex: number) => floorIndex >= low && floorIndex <= high;
    // La acera, solo si no hay a la vista ninguna planta bajo la calle.
    this.slabs.setFilter((floorIndex, model) => between(floorIndex) && (model === null || floorIndex === low));
    this.walls.setFilter((floorIndex, model) => between(floorIndex) && (model === null || (model === "roof" ? floorIndex === roof : floorIndex === roof || covered.has(String(floorIndex)))));
  }

  /** Levanta o baja la fachada entre dos alturas del mundo. Devuelve si sigue moviéndose. */
  update(up: boolean, from: number, to: number, dt: number, instant: boolean): boolean {
    const goal = up ? 1 : 0;
    if (this.share === goal) return false;
    const step = instant ? 1 : (dt * 1000) / RISE_MS;
    this.share = goal > this.share ? Math.min(goal, this.share + step) : Math.max(goal, this.share - step);
    const t = this.share;
    const eased = t < 0.5 ? 2 * t * t : 1 - (2 * (1 - t)) ** 2 / 2;
    this.materials.rise.uShellTop.value = t >= 1 ? SHELL_UP : from + (to - from) * eased;
    this.walls.setWanted(t > 0);
    this.stepNearer();
    return true;
  }

  setSealed(sealed: boolean) {
    this.sealed = sealed;
    this.stepNearer();
  }

  private stepNearer() {
    this.materials.rise.uShellNear.value = this.share > 0 && !this.sealed ? SHELL_NEAR_M : 0;
  }

  /** Levantada del todo. */
  get raised(): boolean {
    return this.share >= 1;
  }

  get shown(): boolean {
    return this.share > 0;
  }

  dispose() {
    this.slabs.dispose();
    this.walls.dispose();
  }
}
