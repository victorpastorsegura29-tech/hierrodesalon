// Archivo USDZ: el formato con el que el iPhone y el iPad enseñan un modelo con
// la cámara (AR Quick Look), sin instalar nada. Es un zip sin comprimir con la
// escena en texto (USDA) y, si se coloca con la hoja impresa, la imagen que
// tiene que buscar la cámara.
//
// El modelo va en metros, con la Y hacia arriba, y se cuelga de su sitio de una
// de estas dos formas (esquema de Apple para realidad aumentada):
//  - En el suelo: el origen del modelo cae en el punto del suelo que se toca.
//  - En una imagen: el origen es el centro de la imagen, con la X hacia su
//    derecha, la Y hacia fuera del papel y la Z hacia abajo de la hoja.
//
// Aquí no hay página ni three.js: entran listas de números y sale el archivo.

import { createZip } from "@/lib/zip";

/** Una pieza del modelo, de un solo color. */
export interface CameraMesh {
  /** Color en espacio lineal (0 a 1). */
  color: readonly [number, number, number];
  /** Parte del color que da luz propia: así se ve también en una obra a oscuras. */
  glow: number;
  /** 0 = espejo, 1 = mate. */
  roughness: number;
  positions: Float32Array;
  normals: Float32Array;
  /** Triángulos, con la cara buena en sentido antihorario. */
  index: Uint32Array;
}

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

/** Lista de vectores: décimas de milímetro en las posiciones, milésimas en las normales. */
function triples(values: Float32Array, scale: number): string {
  const result: string[] = [];
  for (let i = 0; i < values.length; i += 3) result.push(`(${short(values[i], scale)},${short(values[i + 1], scale)},${short(values[i + 2], scale)})`);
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

function material(mesh: CameraMesh, index: number): string {
  return `
		def Material "M${index}"
		{
			token outputs:surface.connect = </Root/Materials/M${index}/Surface.outputs:surface>

			def Shader "Surface"
			{
				uniform token info:id = "UsdPreviewSurface"
				color3f inputs:diffuseColor = ${colorOf(mesh.color)}
				color3f inputs:emissiveColor = ${colorOf(mesh.color, mesh.glow)}
				float inputs:roughness = ${short(mesh.roughness, 100)}
				float inputs:metallic = 0
				token outputs:surface
			}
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
					normal3f[] normals = ${triples(mesh.normals, 1e3)} (
						interpolation = "vertex"
					)
					point3f[] points = ${triples(mesh.positions, 1e4)}
					rel material:binding = </Root/Materials/M${index}>
					uniform token subdivisionScheme = "none"
				}`;
}

const IMAGE_NAME = "hoja/hoja.png";

/** La escena en texto. */
export function usdScene(meshes: readonly CameraMesh[], image: AnchorImage | null): string {
  const anchoring = image
    ? `token preliminary:anchoring:type = "image"
			rel preliminary:imageAnchoring:referenceImage = </Root/Scenes/Scene/Hoja>

			def Preliminary_ReferenceImage "Hoja"
			{
				uniform asset image = @${IMAGE_NAME}@
				uniform double physicalWidth = ${short(image.widthM * (image.unit === "cm" ? 100 : 1), 1e6)}
			}`
    : `token preliminary:anchoring:type = "plane"
			token preliminary:planeAnchoring:alignment = "horizontal"`;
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
			${anchoring}

			def Xform "Instalacion"
			{${meshes.map(meshPrim).join("\n")}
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
export function buildUsdz(meshes: readonly CameraMesh[], image: AnchorImage | null = null, date?: Date): Blob {
  const files = [{ name: "modelo.usda", bytes: new TextEncoder().encode(usdScene(meshes, image)) }];
  if (image) files.push({ name: IMAGE_NAME, bytes: new Uint8Array(image.png) });
  return new Blob([createZip(files, date, ALIGN_BYTES)], { type: USDZ_TYPE });
}
