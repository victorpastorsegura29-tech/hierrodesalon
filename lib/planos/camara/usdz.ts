// Archivo USDZ: el formato con el que el iPhone y el iPad enseñan un modelo con
// la cámara (AR Quick Look), sin instalar nada. Es un zip sin comprimir con la
// escena en texto (USDA), los dibujos que lleve impresos el modelo y, si se
// coloca con la hoja, la imagen que tiene que buscar la cámara.
//
// El modelo va en metros, con la Y hacia arriba y mirando hacia +Z, y se cuelga
// de su sitio de una de estas formas (esquema de Apple para realidad aumentada):
//  - En el suelo: el origen del modelo cae en el punto del suelo que se toca.
//  - Suelto: el visor lo deja en la primera superficie que encuentre y luego se
//    arrastra del suelo a la pared, siempre derecho. Es lo que hace sin datos de
//    anclaje; con «vertical» gira el modelo y lo tumba contra la pared.
//  - En una imagen: el origen es el centro de la imagen, con la X hacia su
//    derecha, la Y hacia fuera del papel y la Z hacia abajo de la hoja.
//
// OJO con el tamaño: el visor no coloca nada hasta que encuentra una superficie
// en la que quepa el modelo entero. Uno de diez metros no sale nunca en una casa.
//
// Aquí no hay página ni three.js: entran listas de números y sale el archivo.

import { createZip } from "@/lib/zip";

/** Dibujo impreso en una pieza (un rótulo, una pantalla) o la sombra que deja en la pared. */
export interface CameraPicture {
  /** Nombre del archivo, sin extensión: letras y números. */
  name: string;
  png: Uint8Array;
  /** Es una sombra: todo negro, y lo oscura que es en cada punto lo dice la opacidad del dibujo. */
  shadow?: boolean;
}

/** Una pieza del modelo, de un solo material. */
export interface CameraMesh {
  /** Color en espacio lineal (0 a 1). Con dibujo, manda el dibujo. */
  color: readonly [number, number, number];
  /** Parte del color que da luz propia: así se ve también en una obra a oscuras. */
  glow: number;
  /** 0 = espejo, 1 = mate. */
  roughness: number;
  /** 0 = plástico o pintura, 1 = metal. */
  metallic?: number;
  /** Menos de 1, se ve a través: el cristal de una puerta. */
  opacity?: number;
  picture?: CameraPicture;
  positions: Float32Array;
  normals: Float32Array;
  /** Sitio de cada vértice en el dibujo, de 0 a 1 y con la V hacia arriba. */
  uvs?: Float32Array;
  /** Triángulos, con la cara buena en sentido antihorario. */
  index: Uint32Array;
}

/** De qué se cuelga el modelo. */
export type Anchoring = { kind: "floor" } | { kind: "free" } | { kind: "wall" } | { kind: "image"; image: AnchorImage };

/** Imagen que busca la cámara. */
export interface AnchorImage {
  png: Uint8Array;
  /** Ancho que tiene impresa. */
  widthM: number;
  /**
   * Unidad del ancho dentro del archivo. El esquema de Apple lo pide en
   * centímetros, pero desde iOS 18 el visor lo lee en metros (ver
   * `sheetWidthUnit`).
   */
  unit: SheetWidthUnit;
}

export type SheetWidthUnit = "m" | "cm";

export const USDZ_TYPE = "model/vnd.usdz+zip";
/** Cada archivo del zip empieza en un múltiplo de 64 bytes: lo pide el formato. */
const ALIGN_BYTES = 64;

/**
 * Unidad en la que esa versión del iPhone o el iPad lee el ancho de la imagen.
 * El cambio de iOS 18 no está en la documentación de Apple: lo tienen anotado
 * los programas que hacen estos archivos (Needle Engine, error FB16119331). Sin
 * versión conocida, la de ahora.
 */
export function sheetWidthUnit(userAgent: string): SheetWidthUnit {
  const version = /(?:iPhone )?OS (\d+)_\d+/.exec(userAgent.replace(/Mac OS X/g, "")) ?? /Version\/(\d+)\./.exec(userAgent);
  return version && Number(version[1]) < 18 ? "cm" : "m";
}

/** Número con los decimales justos, sin «-0» ni ceros de sobra. */
function short(value: number, scale: number): string {
  return String(Math.round(value * scale) / scale || 0);
}

/** Vectores de `size` números: centésimas de milímetro en las posiciones, milésimas en las normales. */
function vectors(values: Float32Array, size: 2 | 3, scale: number): string {
  const result: string[] = [];
  for (let i = 0; i < values.length; i += size) {
    const parts: string[] = [];
    for (let axis = 0; axis < size; axis++) parts.push(short(values[i + axis], scale));
    result.push(`(${parts.join(",")})`);
  }
  return `[${result.join(",")}]`;
}

function extentOf(positions: Float32Array): string {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  positions.forEach((value, i) => {
    min[i % 3] = Math.min(min[i % 3], value);
    max[i % 3] = Math.max(max[i % 3], value);
  });
  // Un pelo más de lo justo: las posiciones van redondeadas.
  return `[(${min.map((value) => short(value - 1e-4, 1e4)).join(",")}),(${max.map((value) => short(value + 1e-4, 1e4)).join(",")})]`;
}

const colorOf = (color: readonly number[], share = 1): string => `(${color.map((channel) => short(channel * share, 1e4)).join(",")})`;

/** Por dónde va cada dibujo dentro del archivo. */
const pictureFile = (picture: CameraPicture) => `dibujos/${picture.name}.png`;

/** Sitio de cada vértice en el dibujo y el propio dibujo, para el material `path`. */
function pictureShaders(picture: CameraPicture, path: string): string {
  return `

			def Shader "Sitio"
			{
				uniform token info:id = "UsdPrimvarReader_float2"
				string inputs:varname = "st"
				float2 outputs:result
			}

			def Shader "Dibujo"
			{
				uniform token info:id = "UsdUVTexture"
				asset inputs:file = @${pictureFile(picture)}@
				float2 inputs:st.connect = <${path}/Sitio.outputs:result>
				token inputs:sourceColorSpace = "sRGB"
				token inputs:wrapS = "clamp"
				token inputs:wrapT = "clamp"
				${picture.shadow ? "float outputs:a" : "float3 outputs:rgb"}
			}`;
}

function material(mesh: CameraMesh, index: number): string {
  const path = `/Root/Materials/M${index}`;
  const { picture, color, glow, roughness, metallic = 0, opacity = 1 } = mesh;
  const flat = `color3f inputs:diffuseColor = ${colorOf(color)}
				color3f inputs:emissiveColor = ${colorOf(color, glow)}`;
  // Lo que da luz propia y lleva dibujo es una pantalla: luce el dibujo entero.
  const printed = `color3f inputs:diffuseColor.connect = <${path}/Dibujo.outputs:rgb>
				${glow > 0 ? `color3f inputs:emissiveColor.connect = <${path}/Dibujo.outputs:rgb>` : "color3f inputs:emissiveColor = (0,0,0)"}`;
  // Una sombra no refleja nada: con el índice de refracción del aire no le queda brillo.
  const see = picture?.shadow
    ? `float inputs:opacity.connect = <${path}/Dibujo.outputs:a>
				float inputs:ior = 1`
    : `float inputs:opacity = ${short(opacity, 100)}`;
  return `
		def Material "M${index}"
		{
			token outputs:surface.connect = <${path}/Surface.outputs:surface>

			def Shader "Surface"
			{
				uniform token info:id = "UsdPreviewSurface"
				${picture && !picture.shadow ? printed : flat}
				float inputs:roughness = ${short(roughness, 100)}
				float inputs:metallic = ${short(metallic, 100)}
				${see}
				int inputs:useSpecularWorkflow = 0
				token outputs:surface
			}${picture ? pictureShaders(picture, path) : ""}
		}`;
}

function meshPrim(mesh: CameraMesh, index: number): string {
  return `
				def Mesh "Mesh${index}" (
					prepend apiSchemas = ["MaterialBindingAPI"]
				)
				{
					float3[] extent = ${extentOf(mesh.positions)}
					int[] faceVertexCounts = [${new Array<number>(mesh.index.length / 3).fill(3).join(",")}]
					int[] faceVertexIndices = [${mesh.index.join(",")}]
					normal3f[] normals = ${vectors(mesh.normals, 3, 1e3)} (
						interpolation = "vertex"
					)
					point3f[] points = ${vectors(mesh.positions, 3, 1e5)}${
            mesh.uvs
              ? `
					texCoord2f[] primvars:st = ${vectors(mesh.uvs, 2, 1e5)} (
						interpolation = "vertex"
					)`
              : ""
          }
					rel material:binding = </Root/Materials/M${index}>
					uniform token subdivisionScheme = "none"
				}`;
}

const IMAGE_NAME = "hoja/hoja.png";

/** De qué se cuelga, en el esquema de Apple. */
function anchoringLines(anchoring: Anchoring): string {
  switch (anchoring.kind) {
    case "image": {
      const { widthM, unit } = anchoring.image;
      return `token preliminary:anchoring:type = "image"
			rel preliminary:imageAnchoring:referenceImage = </Root/Scenes/Scene/Hoja>

			def Preliminary_ReferenceImage "Hoja"
			{
				uniform asset image = @${IMAGE_NAME}@
				uniform double physicalWidth = ${short(widthM * (unit === "cm" ? 100 : 1), 1e6)}
			}

			`;
    }
    case "floor":
      return `token preliminary:anchoring:type = "plane"
			token preliminary:planeAnchoring:alignment = "horizontal"

			`;
    case "wall":
      return `token preliminary:anchoring:type = "plane"
			token preliminary:planeAnchoring:alignment = "vertical"

			`;
    case "free":
      return "";
  }
}

/** Con «vertical», la Y del visor sale de la pared y la Z baja por ella: el modelo se vuelve para que siga derecho. */
const WALL_TURN = `
				matrix4d xformOp:transform = ((1,0,0,0),(0,0,-1,0),(0,1,0,0),(0,0,0,1))
				uniform token[] xformOpOrder = ["xformOp:transform"]
`;

/** La escena en texto. */
export function usdScene(meshes: readonly CameraMesh[], anchoring: Anchoring): string {
  return `#usda 1.0
(
	customLayerData = {
		string creator = "InstalaCalc"
	}
	defaultPrim = "Root"
	metersPerUnit = 1
	upAxis = "Y"
)

def Xform "Root"
{
	def Scope "Scenes" (
		kind = "sceneLibrary"
	)
	{
		def Xform "Scene" (
			prepend apiSchemas = ["Preliminary_AnchoringAPI"]
			customData = {
				bool preliminary_collidesWithEnvironment = 0
				string sceneName = "Scene"
			}
			sceneName = "Scene"
		)
		{
			${anchoringLines(anchoring)}def Xform "Instalacion"
			{${anchoring.kind === "wall" ? WALL_TURN : ""}${meshes.map(meshPrim).join("\n")}
			}
		}
	}

	def Scope "Materials"
	{${meshes.map(material).join("\n")}
	}
}
`;
}

/** El archivo entero. La escena tiene que ir la primera. */
export function buildUsdz(meshes: readonly CameraMesh[], anchoring: Anchoring = { kind: "floor" }, date?: Date): Blob {
  const files = [{ name: "modelo.usda", bytes: new TextEncoder().encode(usdScene(meshes, anchoring)) }];
  const pictures = new Map(meshes.flatMap(({ picture }) => (picture ? [[pictureFile(picture), picture.png] as const] : [])));
  for (const [name, png] of pictures) files.push({ name, bytes: new Uint8Array(png) });
  if (anchoring.kind === "image") files.push({ name: IMAGE_NAME, bytes: new Uint8Array(anchoring.image.png) });
  return new Blob([createZip(files, date, ALIGN_BYTES)], { type: USDZ_TYPE });
}
