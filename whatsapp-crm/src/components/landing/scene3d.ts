// The hero's 3D scene: glass chat bubbles and glowing orbs drifting in a teal
// light. Loaded only in the browser, after the page has painted, by
// hero-scene.tsx (dynamic import), so three.js never blocks the first view.
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  CanvasTexture,
  Clock,
  Color,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  PerspectiveCamera,
  PMREMGenerator,
  PointLight,
  Scene,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  WebGLRenderer,
  type BufferGeometry,
  type Material,
  type Texture,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export type SceneHandle = { start(): void; stop(): void; resize(): void; dispose(): void };

const TEAL = new Color("#14d3a8");
const CYAN = new Color("#12c2e9");
const GREEN = new Color("#3ee07a");

/** A soft round glow, drawn once on a canvas (no image download). */
function glowTexture(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  if (g) {
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.25, "rgba(255,255,255,0.55)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

type Floater = { obj: Group; base: [number, number, number]; speed: number; phase: number; spin: number };

export function createHeroScene(canvas: HTMLCanvasElement, opts: { dpr: number }): SceneHandle {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(opts.dpr, 1.75));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  const envTex: Texture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;

  const camera = new PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 0, 9);

  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const textures: Texture[] = [envTex];
  const geo = <G extends BufferGeometry>(g: G): G => {
    geometries.push(g);
    return g;
  };
  const mat = <M extends Material>(m: M): M => {
    materials.push(m);
    return m;
  };

  // Lights: a teal key, a cyan rim and a green fill.
  const key = new PointLight(TEAL, 40, 30);
  key.position.set(3, 3, 5);
  const rim = new PointLight(CYAN, 30, 30);
  rim.position.set(-4, -1, 3);
  const fill = new PointLight(GREEN, 18, 30);
  fill.position.set(0, -3, 4);
  scene.add(key, rim, fill);

  const glass = (tint: Color) =>
    mat(
      new MeshPhysicalMaterial({
        color: tint,
        metalness: 0,
        roughness: 0.08,
        transmission: 0.92,
        thickness: 0.6,
        ior: 1.35,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
        attenuationColor: tint,
        attenuationDistance: 2.5,
        envMapIntensity: 1.2,
        transparent: true,
      }),
    );

  const bubbleGeo = geo(new RoundedBoxGeometry(2.4, 1.3, 0.42, 6, 0.4));
  const tailGeo = geo(new SphereGeometry(0.22, 24, 16));
  const dotGeo = geo(new SphereGeometry(0.11, 16, 12));
  const dotMat = mat(new MeshBasicMaterial({ color: "#eafff8" }));
  const dots: { mesh: Mesh; i: number }[] = [];

  /** One chat bubble: rounded glass slab, a tail and three "typing" dots. */
  function bubble(tint: Color, scale: number, tailLeft: boolean): Group {
    const g = new Group();
    const material = glass(tint);
    const tail = new Mesh(tailGeo, material);
    // Tucked into the bubble's lower corner so it reads as one shape.
    tail.position.set(tailLeft ? -0.88 : 0.88, -0.56, 0);
    tail.scale.set(1.3, 1.1, 0.9);
    g.add(new Mesh(bubbleGeo, material), tail);
    for (let i = -1; i <= 1; i++) {
      const d = new Mesh(dotGeo, dotMat);
      d.position.set(i * 0.42, 0, 0.24);
      dots.push({ mesh: d, i });
      g.add(d);
    }
    g.scale.setScalar(scale);
    return g;
  }

  const floaters: Floater[] = [];
  const add = (obj: Group, base: Floater["base"], speed: number, spin = 0) => {
    obj.position.set(...base);
    scene.add(obj);
    floaters.push({ obj, base, speed, phase: Math.random() * Math.PI * 2, spin });
  };

  add(bubble(TEAL, 1, true), [-0.9, 0.9, 0], 0.6, 0.15);
  add(bubble(CYAN, 0.75, false), [1.5, -0.4, 0.8], 0.8, -0.2);
  add(bubble(GREEN, 0.55, true), [-1.4, -1.5, 1.4], 1, 0.25);

  // Glowing orbs: a solid core plus an additive halo.
  const glowTex = glowTexture();
  textures.push(glowTex);
  const coreGeo = geo(new IcosahedronGeometry(0.16, 3));
  const orbs: [[number, number, number], Color, number][] = [
    [[2.3, 1.5, -0.5], CYAN, 1.3],
    [[-2.6, 0, -1], GREEN, 1.1],
    [[0.6, -2.1, 0.2], TEAL, 0.9],
    [[0.2, 2.2, -1.5], GREEN, 0.7],
  ];
  for (const [pos, color, size] of orbs) {
    const g = new Group();
    g.add(new Mesh(coreGeo, mat(new MeshBasicMaterial({ color }))));
    const halo = new Sprite(mat(new SpriteMaterial({ map: glowTex, color, blending: AdditiveBlending, depthWrite: false, transparent: true })));
    halo.scale.setScalar(size);
    g.add(halo);
    add(g, pos, 0.5 + Math.random() * 0.5);
  }

  // A thin ring orbiting behind everything.
  const ring = new Mesh(geo(new TorusGeometry(2.9, 0.018, 12, 160)), mat(new MeshBasicMaterial({ color: TEAL, transparent: true, opacity: 0.45 })));
  ring.rotation.set(1.15, 0.2, 0);
  ring.position.z = -1.2;
  scene.add(ring);

  // Pointer parallax, eased.
  const target = { x: 0, y: 0 };
  const onPointer = (e: PointerEvent) => {
    target.x = (e.clientX / window.innerWidth - 0.5) * 0.6;
    target.y = (e.clientY / window.innerHeight - 0.5) * 0.4;
  };
  window.addEventListener("pointermove", onPointer, { passive: true });

  const clock = new Clock();
  let frame = 0;
  let running = false;

  function render() {
    const t = clock.getElapsedTime();
    for (const f of floaters) {
      const [x, y, z] = f.base;
      f.obj.position.set(x + Math.sin(t * f.speed * 0.5 + f.phase) * 0.12, y + Math.sin(t * f.speed + f.phase) * 0.18, z);
      if (f.spin) f.obj.rotation.set(Math.sin(t * 0.4 + f.phase) * 0.12, Math.sin(t * 0.3 + f.phase) * f.spin * 2, 0);
    }
    for (const d of dots) d.mesh.position.y = Math.max(0, Math.sin(t * 5 - d.i * 0.9)) * 0.09;
    ring.rotation.z = t * 0.08;
    camera.position.x += (target.x - camera.position.x) * 0.04;
    camera.position.y += (-target.y - camera.position.y) * 0.04;
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  }

  function loop() {
    if (!running) return;
    render();
    frame = requestAnimationFrame(loop);
  }

  return {
    start() {
      if (running) return;
      running = true;
      loop();
    },
    stop() {
      running = false;
      cancelAnimationFrame(frame);
    },
    resize() {
      const { clientWidth: w, clientHeight: h } = canvas;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // Pull back on narrow screens so nothing is cut off.
      camera.position.z = w / h < 0.9 ? 11.5 : 9;
      camera.updateProjectionMatrix();
      if (!running) render();
    },
    dispose() {
      running = false;
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onPointer);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
