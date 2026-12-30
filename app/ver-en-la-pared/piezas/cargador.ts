// Cargador de coche eléctrico: la caja de pared, el gancho y la manguera
// recogida, con el conector de tipo 2 puesto en su sitio.
//
// Medidas habituales de un cargador de casa, sin copiar ningún modelo. En
// milímetros; el origen es el centro de la espalda de la caja.

import * as THREE from "three";
import type { CameraMesh } from "@/lib/pared/usdz";
import { SKIN, type Skin } from "./acabados";
import { disc, rounded, Shape, slab, type Triple } from "./formas";
import { MeshCollector } from "./mallas";

const BOX = { side: 200, depth: 98 };
/** Centro del gancho en el que descansa el conector. */
const HOOK = { y: -218, radius: 41, depth: 62 };
/** Manguera de tres hilos de 6 mm². */
const CABLE = 6.6;
const LIT: Skin = { color: "#5be38a", rough: 0.6, glow: 1 };

/** Curva suave que pasa por los puntos. */
const smooth = (points: readonly Triple[], steps: number, closed = false): Triple[] =>
  new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)), closed, "centripetal").getPoints(steps).map(({ x, y, z }): Triple => [x, y, z]);

/** Una vuelta de manguera colgada del gancho: arriba lo abraza y abajo se abre. */
function loop(width: number, drop: number, z: number, lean: number): Triple[] {
  const steps = 52;
  const top = HOOK.y + HOOK.radius + CABLE + 1;
  return Array.from({ length: steps }, (_, step): Triple => {
    const angle = (step / steps) * Math.PI * 2;
    const down = (1 - Math.cos(angle)) / 2;
    return [Math.sin(angle) * width * (0.62 + 0.38 * down) + lean * down, top - down * drop, z - down * (z - CABLE - 1.5)];
  });
}

export function chargerMeshes(): Promise<CameraMesh[]> {
  const out = new MeshCollector();
  const { side, depth } = BOX;
  const body = slab(side, side, 40, {}, 12);
  /** Hacia la pared, menos luz. */
  const shade = (_x: number, _y: number, z: number) => Math.min(1, 0.6 + z / 70);

  // La caja: base oscura separada de la pared, cuerpo blanco y frontal
  out.shape(new Shape().sweep(body, [[9, 0], [9, 10]]), SKIN.black);
  out.shape(new Shape().sweep(body, [[9, 9], ...rounded([4, 9], [0, 13], "in", 3), ...rounded([0, depth - 20], [20, depth], "up", 8), [24, depth]]), { ...SKIN.white, rough: 0.52 }, { shade });
  out.shape(new Shape().sweep(body, [[24, depth], [24.6, depth - 1.2]]).cap(body(24.6), depth - 1.2), { color: "#1d2022", rough: 0.55 });
  // Raya de estado y un rayo
  out.shape(new Shape().cap(slab(58, 4.4, 2.2, { y: 42 }, 5)(0), depth - 1.1), LIT);
  const bolt = [[3, 22], [-13, -3], [-2, -3], [-5, -24], [13, 4], [2, 4]] as const;
  out.shape(new Shape().cap([...bolt], depth - 1.1).shift(0, -12), { color: "#e8ebe9", rough: 0.6, glow: 0.4 });

  // El gancho, con su labio para que no se escape la manguera
  const collar = disc(HOOK.radius, { y: HOOK.y }, 44);
  out.shape(
    new Shape()
      .sweep(collar, [[-13, 0], [-13, 5], ...rounded([-13, 5], [-10, 8], "up", 3), [0, 8], [0, HOOK.depth - 9], ...rounded([0, HOOK.depth - 9], [-9, HOOK.depth - 4], "in", 4), ...rounded([-9, HOOK.depth - 4], [-5, HOOK.depth], "up", 4), [7, HOOK.depth], [8.5, HOOK.depth - 2], [8.5, 14]])
      .cap(collar(8.5), 14),
    SKIN.black,
  );

  // El conector de tipo 2: cabeza metida en el gancho y empuñadura hacia abajo
  const tip = HOOK.depth;
  out.shape(new Shape().lathe([[30, 20], [30, tip + 3], [31.5, tip + 5], [31.5, tip + 20], [29, tip + 25]], { y: HOOK.y }, 40), SKIN.rubber);
  const grip = smooth(
    [
      [0, HOOK.y + 2, tip + 12],
      [0, HOOK.y - 3, tip + 30],
      [0, HOOK.y - 24, tip + 47],
      [0, HOOK.y - 70, tip + 50],
      [0, HOOK.y - 122, tip + 38],
      [0, HOOK.y - 140, tip + 33],
    ],
    34,
  );
  const thick = [30, 29.5, 26, 21.5, 20, 19.5, 18.5, 13];
  out.shape(
    new Shape().tube(grip, (share) => {
      const at = share * (thick.length - 1);
      const low = Math.min(thick.length - 2, Math.floor(at));
      return thick[low] + (thick[low + 1] - thick[low]) * (at - low);
    }, 22),
    { color: "#2b2e30", rough: 0.6 },
    { crease: 50 },
  );
  // Botón de soltar
  out.shape(new Shape().solid(slab(15, 26, 6, {}, 5), 0, 4, 2).turn("x", -14).shift(0, HOOK.y - 42, tip + 70), SKIN.fibre);

  // La manguera: del conector a las vueltas, y de las vueltas a la caja. Los dos
  // cabos acaban dentro de una vuelta, siguiéndola, para que no se vea el corte.
  const cable = new Shape();
  const loops = [loop(172, 400, 17, 4), loop(160, 372, 31, -9), loop(178, 424, 44, 7)];
  for (const points of loops) cable.tube(points, CABLE, 10, true);
  const join = (share: number) => CABLE * (share > 0.9 ? 0.96 : 1);
  cable.tube(smooth([[0, HOOK.y - 132, tip + 36], [2, HOOK.y - 190, tip + 18], [18, HOOK.y - 262, 58], ...loops[2].slice(17, 25).reverse()], 44), join, 10);
  cable.tube(smooth([[-58, -side / 2 + 8, 46], [-58, -side / 2 - 34, 46], [-72, HOOK.y - 6, 41], ...loops[1].slice(32, 40).reverse()], 40), join, 10);
  out.shape(cable, SKIN.rubber);
  // Prensaestopas por el que sale de la caja
  const gland = new Shape().lathe([[15, 0], [15, 11], [12.5, 13], [12.5, 20], [8, 24]], {}, 20).toFloor();
  out.shape(gland.shift(-58, -side / 2 + 3, 46), SKIN.black);
  return out.done();
}
