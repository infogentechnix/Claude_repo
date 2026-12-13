// Hero 3D scenes for the Infogentechnix site. Bundled with esbuild into js/scene3d.js.
// Each <canvas class="hero-3d" data-scene="orb|globe|knot|stack|wave"> gets its own scene.
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Color, BufferGeometry, Float32BufferAttribute,
  Points, PointsMaterial, LineSegments, LineBasicMaterial, EdgesGeometry, WireframeGeometry,
  IcosahedronGeometry, TorusKnotGeometry, SphereGeometry, BoxGeometry, TorusGeometry, Mesh,
  MeshStandardMaterial, AmbientLight, PointLight, AdditiveBlending, CanvasTexture, Vector3
} from 'three';

const VIOLET = new Color('#a855f7'), CYAN = new Color('#22d3ee'), MAGENTA = new Color('#e879f9');
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function dotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.35, 'rgba(255,255,255,.6)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new CanvasTexture(c);
}
const DOT = dotTexture();
const pts = (positions, color, size, opacity = 1) => {
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  return new Points(g, new PointsMaterial({ color, size, map: DOT, transparent: true, opacity, depthWrite: false, blending: AdditiveBlending }));
};
const lines = (geo, color, opacity) => new LineSegments(geo, new LineBasicMaterial({ color, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false }));
const glassCore = (geo, color, o = .85, e = .18) => new Mesh(geo, new MeshStandardMaterial({ color: '#1a0b33', emissive: color, emissiveIntensity: e, metalness: .6, roughness: .25, transparent: true, opacity: o }));

function ring(count, radius, spread, tilt) {
  const a = [];
  for (let i = 0; i < count; i++) {
    const t = Math.random() * Math.PI * 2, r = radius + (Math.random() - .5) * spread;
    a.push(Math.cos(t) * r, (Math.random() - .5) * spread * .4, Math.sin(t) * r);
  }
  const p = pts(a, CYAN, .05, .9); p.rotation.x = tilt; return p;
}
function fibSphere(n, r) {
  const a = [], phi = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 2, rad = Math.sqrt(1 - y * y), t = phi * i;
    a.push(Math.cos(t) * rad * r, y * r, Math.sin(t) * rad * r);
  }
  return a;
}
function arcs(r, count) {
  const a = [];
  for (let k = 0; k < count; k++) {
    const p1 = new Vector3().randomDirection().multiplyScalar(r), p2 = new Vector3().randomDirection().multiplyScalar(r);
    let prev = p1.clone();
    for (let s = 1; s <= 24; s++) {
      const t = s / 24, p = p1.clone().lerp(p2, t).normalize().multiplyScalar(r * (1 + Math.sin(Math.PI * t) * .35));
      a.push(prev.x, prev.y, prev.z, p.x, p.y, p.z); prev = p;
    }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(a, 3));
  return lines(g, MAGENTA, .55);
}

const builders = {
  orb(root) {
    const ico = new IcosahedronGeometry(1.35, 1);
    root.add(glassCore(new IcosahedronGeometry(1.0, 2), VIOLET));
    root.add(lines(new EdgesGeometry(ico), VIOLET, .9));
    root.add(pts(ico.attributes.position.array, CYAN, .09));
    const r1 = ring(900, 2.3, .5, .5), r2 = ring(500, 2.9, .3, -.35);
    root.add(r1, r2); return t => { r1.rotation.y = t * .15; r2.rotation.y = -t * .1; };
  },
  globe(root) {
    root.add(glassCore(new SphereGeometry(1.25, 48, 48), VIOLET, .7, .1));
    root.add(pts(fibSphere(1400, 1.32), VIOLET, .045));
    root.add(arcs(1.34, 14));
    const halo = new Mesh(new TorusGeometry(2.0, .006, 8, 160), new LineBasicMaterial({ color: CYAN, transparent: true, opacity: .5 }));
    halo.rotation.x = 1.2; root.add(halo);
    const r = ring(600, 2.4, .25, 1.2); root.add(r); return t => { r.rotation.y = t * .2; };
  },
  knot(root) {
    const k = new TorusKnotGeometry(1.0, .32, 180, 18, 2, 3);
    root.add(glassCore(k, MAGENTA));
    root.add(lines(new WireframeGeometry(new TorusKnotGeometry(1.0, .34, 90, 8, 2, 3)), VIOLET, .25));
    const r = ring(700, 2.4, .6, .3); root.add(r); return t => { r.rotation.y = -t * .12; };
  },
  stack(root) {
    const g = new Group(); root.add(g);
    for (let i = 0; i < 4; i++) {
      const b = new BoxGeometry(2.2 - i * .25, .18, 1.5 - i * .15);
      const m = glassCore(b, i % 2 ? CYAN : VIOLET); m.position.y = -0.9 + i * .55; g.add(m);
      const e = lines(new EdgesGeometry(b), i % 2 ? CYAN : VIOLET, .9); e.position.y = m.position.y; g.add(e);
    }
    const r = ring(600, 2.3, .5, .2); root.add(r);
    return t => { g.children.forEach((c, i) => { c.position.x = Math.sin(t * .8 + Math.floor(i / 2)) * .08; }); r.rotation.y = t * .1; };
  },
  wave(root) {
    const a = [], N = 60;
    for (let x = 0; x < N; x++) for (let z = 0; z < N; z++) a.push((x - N / 2) * .09, 0, (z - N / 2) * .09);
    const p = pts(a, VIOLET, .05); root.add(p); root.rotation.x = .55;
    const pos = p.geometry.attributes.position;
    return t => {
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        pos.setY(i, Math.sin(x * 2.2 + t) * .18 + Math.cos(z * 2.6 + t * .8) * .18);
      }
      pos.needsUpdate = true;
    };
  }
};

function mount(canvas) {
  let renderer;
  try { renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' }); }
  catch (_) { canvas.classList.add('no-webgl'); return; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  const scene = new Scene(), camera = new PerspectiveCamera(42, 1, .1, 50);
  camera.position.set(0, 0, 6.2);
  scene.add(new AmbientLight('#ffffff', .4));
  const l1 = new PointLight('#a855f7', 40, 20); l1.position.set(3, 2, 4); scene.add(l1);
  const l2 = new PointLight('#22d3ee', 30, 20); l2.position.set(-3, -2, 3); scene.add(l2);
  const root = new Group(); scene.add(root);
  const tick = (builders[canvas.dataset.scene] || builders.orb)(root);

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  resize(); new ResizeObserver(resize).observe(canvas);

  let mx = 0, my = 0, visible = true, t = 0, last = performance.now();
  window.addEventListener('pointermove', e => { mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5; }, { passive: true });
  new IntersectionObserver(([en]) => { visible = en.isIntersecting; }).observe(canvas);

  const frame = now => {
    const dt = Math.min((now - last) / 1000, .05); last = now;
    if (visible && !window.__motionPaused) {
      t += dt;
      root.rotation.y += dt * .18;
      root.rotation.x += ((my * .4 + (canvas.dataset.scene === 'wave' ? .55 : 0)) - root.rotation.x) * .04;
      root.position.x += (mx * .3 - root.position.x) * .04;
      tick(t);
      renderer.render(scene, camera);
    }
    requestAnimationFrame(frame);
  };
  if (reduce) { tick(0); root.rotation.y = .6; renderer.render(scene, camera); }
  else requestAnimationFrame(frame);
  canvas.classList.add('ready');
}

document.querySelectorAll('canvas.hero-3d').forEach(mount);
