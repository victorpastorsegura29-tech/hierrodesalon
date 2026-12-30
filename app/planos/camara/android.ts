// La cámara con el modelo encima en los móviles Android, dentro de la propia web
// (WebXR, en Chrome y en móviles con los Servicios de Google Play para RA). El
// móvil busca el suelo y la persona toca dos puntos del pie de la pared (ver
// `dos-puntos.ts`).

import * as THREE from "three";
import type { CameraMesh } from "@/lib/planos/camara/usdz";
import { gapM, MIN_GAP_M, wallYaw } from "./dos-puntos";

/** Por dónde va: buscando el suelo, a falta del primer punto, a falta del segundo (y si aún está muy cerca del primero) o ya colocado. */
export type CameraStage = "searching" | "first" | "second" | "closer" | "placed";

export interface CameraSession {
  /** Vuelve a pedir los dos puntos. */
  again: () => void;
  /** Gira el modelo alrededor del primer punto, en grados. */
  turn: (degrees: number) => void;
  end: () => void;
}

interface SessionOptions {
  meshes: readonly CameraMesh[];
  /** Capa de la página que se ve encima de la cámara. */
  overlay: HTMLElement;
  onStage: (stage: CameraStage) => void;
  onEnd: () => void;
}

/** Si este navegador puede poner cosas en la cámara. */
export async function canUseWebCamera(): Promise<boolean> {
  try {
    return (await navigator.xr?.isSessionSupported("immersive-ar")) ?? false;
  } catch {
    return false;
  }
}

/** Un punto encontrado es de suelo (y no de pared) si mira hacia arriba: coseno de su inclinación. */
const FLAT = 0.9;

function modelOf(meshes: readonly CameraMesh[]): THREE.Group {
  const group = new THREE.Group();
  for (const mesh of meshes) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(mesh.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(mesh.normals, 3));
    geometry.setIndex(new THREE.BufferAttribute(mesh.index, 1));
    const color = new THREE.Color().setRGB(...mesh.color, THREE.LinearSRGBColorSpace);
    group.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: mesh.glow, roughness: mesh.roughness })));
  }
  return group;
}

/** Hay que llamarla justo al pulsar un botón: el navegador no deja abrir la cámara de otra forma. */
export async function startCameraSession({ meshes, overlay, onStage, onEnd }: SessionOptions): Promise<CameraSession> {
  const xr = navigator.xr;
  if (!xr) throw new Error("Sin WebXR");
  const session = await xr.requestSession("immersive-ar", { requiredFeatures: ["hit-test", "dom-overlay"], domOverlay: { root: overlay } });

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f8c, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(0.6, 2, 1);
  scene.add(sun);
  // three.js la pone en cada momento donde está el móvil.
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 60);

  const model = modelOf(meshes);
  model.visible = false;
  scene.add(model);
  const guide = new THREE.MeshBasicMaterial({ color: 0xd7f53b, side: THREE.DoubleSide });
  // Mira que va por el suelo, en el centro de la pantalla.
  const reticle = new THREE.Group();
  reticle.add(new THREE.Mesh(new THREE.RingGeometry(0.07, 0.085, 40).rotateX(-Math.PI / 2), guide), new THREE.Mesh(new THREE.CircleGeometry(0.012, 20).rotateX(-Math.PI / 2), guide));
  reticle.visible = false;
  // Tira del primer punto a la mira: tiene que ir por el pie de la pared.
  const line = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.015).rotateX(-Math.PI / 2).translate(0.5, 0, 0), guide);
  line.visible = false;
  scene.add(reticle, line);

  const dispose = () => {
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      (object.geometry as THREE.BufferGeometry).dispose();
      (object.material as THREE.Material).dispose();
    });
  };

  let renderer: THREE.WebGLRenderer | null = null;
  let hitSource: XRHitTestSource | undefined;
  let stage: CameraStage | null = null;
  const go = (next: CameraStage) => {
    if (next === stage) return;
    stage = next;
    onStage(next);
  };
  let first: THREE.Vector3 | null = null;

  session.addEventListener("end", () => {
    hitSource?.cancel();
    renderer?.setAnimationLoop(null);
    // three.js también cierra lo suyo con este aviso: se suelta todo después.
    window.setTimeout(() => {
      dispose();
      renderer?.dispose();
    }, 0);
    onEnd();
  });

  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType("local");
    await renderer.xr.setSession(session);
    hitSource = await session.requestHitTestSource?.({ space: await session.requestReferenceSpace("viewer") });
    if (!hitSource) throw new Error("Sin búsqueda del suelo");
  } catch (problem) {
    await session.end().catch(() => undefined);
    throw problem;
  }

  const seen = new THREE.Matrix4();
  renderer.setAnimationLoop((_, frame?: XRFrame) => {
    const space = renderer?.xr.getReferenceSpace();
    if (!frame || !space || !renderer) return;
    if (stage !== "placed") {
      const pose = hitSource ? frame.getHitTestResults(hitSource).map((hit) => hit.getPose(space)).find((item) => item && item.transform.matrix[5] > FLAT) : undefined;
      reticle.visible = Boolean(pose);
      if (pose) reticle.position.setFromMatrixPosition(seen.fromArray(pose.transform.matrix));
      const gap = first && pose ? gapM(first, reticle.position) : 0;
      line.visible = gap > 0.02;
      if (first && line.visible) {
        line.position.copy(first);
        line.scale.setX(gap);
        line.rotation.y = Math.atan2(first.z - reticle.position.z, reticle.position.x - first.x);
      }
      // Con un punto ya puesto, no se vuelve a «buscando» porque se pierda el suelo un momento.
      if (first) go(pose && gap < MIN_GAP_M ? "closer" : "second");
      else go(pose ? "first" : "searching");
    }
    renderer.render(scene, camera);
  });

  session.addEventListener("select", () => {
    if (!reticle.visible || stage === "placed") return;
    if (!first) {
      first = reticle.position.clone();
      return;
    }
    if (gapM(first, reticle.position) < MIN_GAP_M) return;
    model.position.copy(first);
    model.rotation.y = wallYaw(first, reticle.position, camera.position);
    model.visible = true;
    reticle.visible = line.visible = false;
    go("placed");
  });

  return {
    again: () => {
      first = null;
      model.visible = line.visible = false;
      go("searching");
    },
    turn: (degrees) => model.rotateY(THREE.MathUtils.degToRad(degrees)),
    end: () => void session.end().catch(() => undefined),
  };
}
