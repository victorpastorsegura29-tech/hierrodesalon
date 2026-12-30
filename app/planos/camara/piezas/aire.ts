// Unidad interior de aire acondicionado de pared, en marcha: el frontal, la
// salida con su lama abierta y las aletas de dentro. Se ve casi siempre desde
// abajo, así que la salida de aire es lo que más se mira.
//
// Medidas habituales de una unidad de pared, sin copiar ningún modelo. En
// milímetros, con el centro de la espalda en el origen.

import type { CameraMesh } from "@/lib/planos/camara/usdz";
import { SKIN, type Skin } from "./acabados";
import { digits } from "./cifras";
import { fillet, polygon, rounded, Shape, type Pair, type Triple } from "./formas";
import { MeshCollector } from "./mallas";

export const AIR = { height: 290, depth: 205 } as const;

/** Perfil visto de lado, en (alto, fondo): la espalda en la pared y, abajo delante, la boca. */
const MOUTH_TOP: Pair = [-74, 202];
const MOUTH_BOTTOM: Pair = [-134, 118];
const HOUSING: readonly Pair[] = fillet([
  [-140, 0, 6],
  [145, 0, 4],
  [145, 176, 46],
  [118, 203, 60],
  [-20, 206, 60],
  [MOUTH_TOP[0], MOUTH_TOP[1], 0],
  [-112, 176, 40],
  [MOUTH_BOTTOM[0], MOUTH_BOTTOM[1], 0],
  [-140, 92, 24],
]);
const indexOf = ([y, z]: Pair) => HOUSING.findIndex((point) => point[0] === y && point[1] === z);
/** Lo que cierra la boca por dentro. */
const THROAT: readonly Pair[] = [MOUTH_TOP, [-70, 168], [-80, 128], [-100, 100], [-122, 98], MOUTH_BOTTOM];
/** Lo que queda macizo a cada lado de la boca. */
const CHEEK = 38;
const HINGE: Triple = [0, -126, 116];

const PANEL: Skin = { ...SKIN.white, rough: 0.5 };
const LIGHT: Skin = { color: "#1f93a8", rough: 0.6, glow: 0.8 };

export function airMeshes(widthMm: number): Promise<CameraMesh[]> {
  const half = widthMm / 2;
  const inner = half - CHEEK;
  const out = new MeshCollector();
  const housing = polygon(HOUSING);
  /** Junto a la pared y por debajo llega menos luz. */
  const shade = (_x: number, y: number, z: number) => Math.min(1, 0.62 + z / 110) * (y < -120 ? 0.86 : 1);

  // Los dos lados, macizos
  const side = new Shape().sweep(housing, [[0, inner], ...rounded([0, half - 9], [9, half], "up", 5)]).cap(housing(9), half);
  // Entre ellos, la carcasa sin la boca
  const [top, bottom] = [indexOf(MOUTH_TOP), indexOf(MOUTH_BOTTOM)];
  const open = [...HOUSING.slice(bottom), ...HOUSING.slice(0, top + 1)];
  const lift = (points: readonly Pair[], x: number) => points.map(([y, z]): Triple => [y, z, x]);
  const middle = new Shape().band(lift(open, -inner), lift(open, inner), false);
  out.shape(side.toSide().mirror().add(middle.toSide()), SKIN.white, { shade });

  // La boca por dentro: la garganta, sus paredes y las aletas
  const throat = new Shape().band(lift(THROAT, -inner), lift(THROAT, inner), false).toSide();
  const walls = new Shape().cap([...THROAT].reverse(), -inner).toSide().mirror();
  const deep = (_x: number, y: number, z: number) => 0.25 + 0.75 * Math.max(0, Math.min(1, (z - 95) / 110 - (y < -110 ? 0.05 : 0)));
  out.shape(throat.add(walls), { color: "#5a5e60", rough: 0.75 }, { shade: deep });
  const fins = new Shape();
  const count = Math.round((inner * 2) / 26);
  for (let at = 1; at < count; at++) {
    const x = -inner + (at / count) * inner * 2;
    const blade: Pair[] = [[-82, 162], [-90, 122], [-112, 112], [-122, 128], [-104, 158]];
    fins.add(new Shape().cap(blade, x + 0.7).cap(blade, x - 0.7, { back: true }).toSide());
  }
  out.shape(fins, { color: "#8d9193", rough: 0.7 }, { shade: deep });

  // Lama: sigue la curva de la carcasa y está abierta
  const curve = HOUSING.slice(top, bottom + 1);
  const inset = (points: readonly Pair[], amount: number) => {
    // Hacia dentro, en paralelo a la curva
    return points.map(([y, z], at): Pair => {
      const [a, b] = [points[Math.max(0, at - 1)], points[Math.min(points.length - 1, at + 1)]];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [y - ((b[1] - a[1]) / length) * amount, z + ((b[0] - a[0]) / length) * amount];
    });
  };
  const outline = polygon([...inset(curve, -1.5), ...[...inset(curve, 2.2)].reverse()]);
  const reach = inner - 2.5;
  const flap = new Shape().sweep(outline, [[0.8, -reach], [0, -reach + 0.8], [0, reach - 0.8], [0.8, reach]]).cap(outline(0.8), reach).cap(outline(0.8), -reach, { back: true }).toSide();
  out.shape(flap.turn("x", 19, HINGE), PANEL, { shade: (_x, _y, z) => 0.7 + 0.3 * Math.min(1, Math.max(0, (z - 120) / 60)) });

  // Frontal: una chapa que sobresale un poco, con su rendija alrededor
  const face = HOUSING.filter(([y, z]) => z > 150 && y >= -20 && y <= 139);
  const front: Pair[] = [...face, [-64, 203.4]];
  const plate = polygon([...inset(front, -3.4), ...[...inset(front, -0.4)].reverse()]);
  const wide = half - 3;
  out.shape(new Shape().sweep(plate, [[1.2, -wide], [0, -wide + 1.6], [0, wide - 1.6], [1.2, wide]]).cap(plate(1.2), wide).cap(plate(1.2), -wide, { back: true }).toSide(), PANEL);
  out.shape(new Shape().band(lift([[-68, 204.4], [-64.5, 204.2]], -wide), lift([[-68, 204.4], [-64.5, 204.2]], wide), false).toSide(), SKIN.dark);

  // Temperatura, que se ve a través del frontal
  out.shape(digits("22", 21).shift(half - 120, -32, 210.2), LIGHT);
  return out.done();
}
