import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { X0, X1, Z0, Z1, FORD_Z, bendPose, bridgeLayout, limitWalkZ, platePose, walkStart, walkSurface } from "@/creek/field";
import { buildPropKit } from "@/creek/props";
import { createWorld, type AssetStat, type WorldHandle } from "@/creek/world";
import { Notes, type DraftApi } from "@/components/notes";
import { applyLight, LIGHTS, type LightId } from "@/creek/light";

export type Mode = "plate" | "orbit" | "bend" | "walk" | "keepers" | "props" | "materials";

const MODES: { id: Mode; label: string }[] = [
  { id: "plate", label: "Plate" },
  { id: "orbit", label: "Orbit" },
  { id: "bend", label: "Bend" },
  { id: "walk", label: "Walk" },
  { id: "keepers", label: "Keepers" },
  { id: "props", label: "Props" },
  { id: "materials", label: "Materials" },
];

type MixerBag = {
  mixer: THREE.AnimationMixer;
  idle: THREE.AnimationAction;
  walk: THREE.AnimationAction;
  current: "idle" | "walk";
};

function playClip(bag: MixerBag, next: "idle" | "walk") {
  if (bag.current === next) return;
  const incoming = next === "walk" ? bag.walk : bag.idle;
  const outgoing = next === "walk" ? bag.idle : bag.walk;
  incoming.reset().fadeIn(0.25).play();
  outgoing.fadeOut(0.25);
  bag.current = next;
}

async function saveGLB(root: THREE.Object3D, animations: THREE.AnimationClip[], filename: string) {
  const exporter = new GLTFExporter();
  const bin = (await exporter.parseAsync(root, { binary: true, animations })) as ArrayBuffer;
  const blob = new Blob([bin], { type: "model/gltf-binary" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function CreekApp() {
  const mountRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode>("plate");
  const [notesOpen, setNotesOpen] = useState(false);
  const [guides, setGuides] = useState(true);
  const [silhouette, setSilhouette] = useState(false);
  const [parade, setParade] = useState(false);
  const [stats, setStats] = useState<AssetStat[]>([]);
  const [api, setApi] = useState<DraftApi | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [light, setLight] = useState<LightId>("midday");
  const modeRef = useRef<Mode>("plate");
  const guidesRef = useRef(true);
  const silRef = useRef(false);
  const paradeRef = useRef(false);
  const lightRef = useRef<LightId>("midday");
  modeRef.current = mode;
  guidesRef.current = guides;
  silRef.current = silhouette;
  paradeRef.current = parade;
  lightRef.current = light;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let world: WorldHandle;
    try {
      world = createWorld();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The ravine draft failed to build.");
      return;
    }
    setStats(world.stats);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "WebGL is unavailable.");
      return;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setClearColor(world.scene.background as THREE.Color);
    const canvas = renderer.domElement;
    canvas.className = "h-full w-full touch-none";
    mount.appendChild(canvas);

    const camera = new THREE.PerspectiveCamera(40, 1, 0.08, 320);
    const hemi = new THREE.HemisphereLight("#e7eee6", "#6a6258", 0.9);
    const sun = new THREE.DirectionalLight("#f4efe6", 1.02);
    sun.position.set(16, 28, 14);
    sun.castShadow = true;
    const shadowSize = Math.min(mount.clientWidth, mount.clientHeight) < 700 ? 1024 : 2048;
    sun.shadow.mapSize.set(shadowSize, shadowSize);
    const sc = sun.shadow.camera;
    sc.left = -40;
    sc.right = 40;
    sc.top = 40;
    sc.bottom = -40;
    sc.near = 1;
    sc.far = 80;
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.04;
    sun.target.position.set(0, 1, -6);
    const fill = new THREE.DirectionalLight("#d7ddd4", 0.46);
    fill.position.set(-14, 8, -6);
    world.scene.add(hemi, sun, sun.target, fill);

    const ink = new THREE.MeshBasicMaterial({ color: "#17201a" });
    const paper = new THREE.Color("#f3eee4");
    const fog = world.scene.fog;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const makeBag = (group: THREE.Group, idleClip: THREE.AnimationClip, walkClip: THREE.AnimationClip): MixerBag => {
      const mixer = new THREE.AnimationMixer(group);
      const idle = mixer.clipAction(idleClip);
      const walk = mixer.clipAction(walkClip);
      if (reduce) idle.timeScale = 0;
      idle.play();
      return { mixer, idle, walk, current: "idle" };
    };
    const ashBag = makeBag(world.ash.group, world.ash.idle, world.ash.walk);
    const reedBag = makeBag(world.reed.group, world.reed.idle, world.reed.walk);

    const keys = new Set<string>();
    let steerStick = 0;
    let throttleStick = 0;
    let steerOverride = 0;
    const start = walkStart();
    let yaw = start.yaw;
    let speed = 0;
    let px = start.x;
    let pz = start.z;
    let applied: Mode | "" = "";
    let lightApplied: LightId | "" = "";
    let snap = true;
    const fogColor = new THREE.Color("#d7ddd4");
    let oYaw = 0.7;
    let oPitch = 0.62;
    let oDist = 18;
    const desired = new THREE.Vector3();
    const look = new THREE.Vector3();
    const bridgePt = new THREE.Vector3();
    const farPt = new THREE.Vector3();
    const ndc = new THREE.Vector2();
    const ray = new THREE.Raycaster();
    const timer = new THREE.Timer();
    timer.connect(document);
    let dragging = false;
    let moved = 0;
    let lastX = 0;
    let lastY = 0;

    const guideBridge = document.createElement("div");
    const guideFar = document.createElement("div");
    for (const el of [guideBridge, guideFar]) {
      el.className = "pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-full bg-paper/90 px-2 py-1 text-xs text-ink";
      mount.appendChild(el);
    }
    guideBridge.textContent = "Bridge";
    guideFar.textContent = "Far hills";

    const applyMode = (next: Mode) => {
      const worldOn = next === "plate" || next === "orbit" || next === "bend" || next === "walk";
      world.terrainGroup.visible = worldOn;
      world.props.visible = worldOn;
      world.bridge.visible = worldOn;
      world.ford.visible = worldOn;
      world.studio.visible = !worldOn;
      world.studioProps.visible = next === "props";
      world.studioMats.visible = next === "materials";
      world.ash.group.visible = next !== "props" && next !== "materials";
      world.reed.group.visible = world.ash.group.visible;
      if (next === "walk") {
        const s = walkStart();
        px = s.x;
        pz = s.z;
        yaw = s.yaw;
        world.ash.group.position.set(px, walkSurface(px, pz), pz);
        world.ash.group.rotation.y = yaw + Math.PI;
      } else if (next === "keepers") {
        world.ash.group.position.set(-0.85, -40, 0);
        world.reed.group.position.set(0.85, -40, 0);
        world.ash.group.rotation.y = 0;
        world.reed.group.rotation.y = 0;
      } else if (worldOn) {
        const h = world.homes;
        world.ash.group.position.set(h.ash.x, h.ash.y, h.ash.z);
        world.ash.group.rotation.y = h.ash.rot;
        world.reed.group.position.set(h.reed.x, h.reed.y, h.reed.z);
        world.reed.group.rotation.y = h.reed.rot;
      }
      if (next === "keepers") {
        oYaw = 0.32;
        oPitch = 0.16;
        oDist = 4.7;
      } else if (next === "props") {
        oYaw = 0.9;
        oPitch = 0.4;
        oDist = 7.2;
      } else if (next === "materials") {
        oYaw = 0.5;
        oPitch = 0.35;
        oDist = 5.6;
      } else if (next === "orbit") {
        oYaw = -0.85;
        oPitch = 0.55;
        oDist = 13;
      }
      const fov = next === "walk" ? 52 : next === "keepers" ? 28 : next === "bend" ? 42 : next === "plate" ? 40 : 36;
      if (camera.fov !== fov) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    };

    const resize = () => {
      const w = mount.clientWidth;
      const h = mount.clientHeight;
      if (w < 2 || h < 2) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      const dpr = Math.min(window.devicePixelRatio || 1, w < 800 ? 1.5 : 1.75);
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(mount);
    resize();

    const onKeyDown = (e: KeyboardEvent) => {
      keys.add(e.code);
      if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);
    const clearKeys = () => keys.clear();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", clearKeys);
    document.addEventListener("visibilitychange", clearKeys);

    const onPointerDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement).dataset.stick) return;
      dragging = true;
      moved = 0;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      moved += Math.abs(dx) + Math.abs(dy);
      lastX = e.clientX;
      lastY = e.clientY;
      const m = modeRef.current;
      if (m === "plate" || m === "walk") return;
      oYaw -= dx * 0.005;
      oPitch = Math.min(1.2, Math.max(0.15, oPitch + dy * 0.005));
    };
    const onPointerUp = (e: PointerEvent) => {
      dragging = false;
      if (moved > 6) return;
      const rect = canvas.getBoundingClientRect();
      ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      ray.setFromCamera(ndc, camera);
      const hits = ray.intersectObjects(world.scene.children, true);
      const hit = hits.find((h) => h.object.name && h.object.name !== "Sky" && h.object.name !== "Studio_Floor");
      setPicked(hit ? hit.object.name : null);
    };
    canvas.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        oDist = Math.min(40, Math.max(2.2, oDist + e.deltaY * 0.01));
      },
      { passive: false },
    );

    window.__controlsTest = {
      getYaw: () => yaw,
      getSpeed: () => speed,
      setSteer: (v: number) => {
        steerOverride = v;
      },
      setKeys: (codes: string[]) => {
        keys.clear();
        for (const code of codes) keys.add(code);
        if (codes.length && modeRef.current !== "walk") {
          modeRef.current = "walk";
          setMode("walk");
        }
      },
    };

    const exportKeeper = async (id: "ash" | "reed") => {
      const k = id === "ash" ? world.ash : world.reed;
      const pos = k.group.position.clone();
      const rot = k.group.rotation.y;
      const parent = k.group.parent;
      k.group.position.set(0, 0, 0);
      k.group.rotation.y = 0;
      k.group.updateMatrixWorld(true);
      await saveGLB(k.group, [k.ready, k.idle, k.walk], `keeper-${id}.glb`);
      k.group.position.copy(pos);
      k.group.rotation.y = rot;
      parent?.add(k.group);
    };

    const draftApi: DraftApi = {
      exportTerrain: () => saveGLB(world.terrainGroup, [], "terrain-ravine.glb"),
      exportBridge: async () => {
        const pos = world.bridge.position.clone();
        world.bridge.position.set(0, 0, 0);
        world.bridge.updateMatrixWorld(true);
        await saveGLB(world.bridge, [], "bridge-plank.glb");
        world.bridge.position.copy(pos);
      },
      exportFord: () => saveGLB(world.ford, [], "ford-stones.glb"),
      exportProps: async () => {
        const kit = buildPropKit();
        const group = new THREE.Group();
        group.name = "Creek_Props";
        [...kit.rocks, ...kit.plants].forEach((item, i) => {
          const mesh = item.mesh;
          mesh.position.set((i % 6) * 1.7, 0, Math.floor(i / 6) * 1.8);
          group.add(mesh);
        });
        await saveGLB(group, [], "creek-props.glb");
        kit.rocks.forEach((r) => r.mesh.geometry.dispose());
        kit.plants.forEach((p) => p.mesh.geometry.dispose());
      },
      exportKeeper,
      exportGhosts: () => saveGLB(world.ghosts, [], "ghost-markers.glb"),
      exportDressing: async () => {
        const group = new THREE.Group();
        group.name = "Creek_Dressing";
        world.props.updateMatrixWorld(true);
        world.props.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return;
          const clone = mesh.clone();
          clone.position.set(0, 0, 0);
          clone.rotation.set(0, 0, 0);
          clone.scale.set(1, 1, 1);
          clone.applyMatrix4(mesh.matrixWorld);
          group.add(clone);
        });
        await saveGLB(group, [], "creek-dressing.glb");
      },
      downloadHeightmap: () => {
        void import("@/creek/field").then(({ sampleHeight, X0: x0, X1: x1, Z0: z0, Z1: z1 }) => {
          const size = 384;
          const c = document.createElement("canvas");
          c.width = size;
          c.height = size;
          const ctx = c.getContext("2d");
          if (!ctx) return;
          const img = ctx.createImageData(size, size);
          let min = Infinity;
          let max = -Infinity;
          const hs = new Float32Array(size * size);
          for (let j = 0; j < size; j++) {
            const z = z1 - (j / (size - 1)) * (z1 - z0);
            for (let i = 0; i < size; i++) {
              const x = x0 + (i / (size - 1)) * (x1 - x0);
              const h = sampleHeight(x, z);
              hs[j * size + i] = h;
              if (h < min) min = h;
              if (h > max) max = h;
            }
          }
          for (let i = 0; i < hs.length; i++) {
            const v = Math.round((((hs[i] ?? 0) - min) / (max - min || 1)) * 255);
            img.data[i * 4] = v;
            img.data[i * 4 + 1] = v;
            img.data[i * 4 + 2] = v;
            img.data[i * 4 + 3] = 255;
          }
          ctx.putImageData(img, 0, 0);
          c.toBlob((blob) => {
            if (!blob) return;
            const a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = `creek-heightmap-${min.toFixed(2)}-${max.toFixed(2)}.png`;
            a.click();
            URL.revokeObjectURL(a.href);
          });
        });
      },
    };
    setApi(draftApi);
    window.__draftReady = true;

    const onStick = (clientX: number, clientY: number, el: HTMLElement) => {
      const rect = el.getBoundingClientRect();
      const dx = Math.max(-1, Math.min(1, (clientX - (rect.left + rect.width / 2)) / (rect.width / 2)));
      const dy = Math.max(-1, Math.min(1, (rect.top + rect.height / 2 - clientY) / (rect.height / 2)));
      steerStick = -dx;
      throttleStick = dy;
    };

    renderer.setAnimationLoop((stamp) => {
      timer.update(stamp);
      const dt = Math.min(timer.getDelta(), 0.1);
      const time = timer.getElapsed();
      const next = modeRef.current;
      if (next !== applied) {
        applyMode(next);
        applied = next;
        snap = true;
      }
      if (lightRef.current !== lightApplied) {
        applyLight(LIGHTS.find((l) => l.id === lightRef.current) ?? LIGHTS[1]!, { hemi, sun, fill }, world.scene, world.sky, fogColor);
        lightApplied = lightRef.current;
        renderer.setClearColor(fogColor);
      }
      const sil = silRef.current && (next === "keepers" || next === "props");
      world.scene.overrideMaterial = sil ? ink : null;
      world.scene.background = sil ? paper : fogColor;
      world.scene.fog = sil ? null : fog;
      world.sky.visible = world.terrainGroup.visible && !sil;
      world.floor.visible = world.studio.visible && !sil;

      let steer = steerOverride;
      if (keys.has("KeyA") || keys.has("ArrowLeft")) steer += 1;
      if (keys.has("KeyD") || keys.has("ArrowRight")) steer -= 1;
      let throttle = throttleStick;
      if (keys.has("KeyW") || keys.has("ArrowUp")) throttle += 1;
      if (keys.has("KeyS") || keys.has("ArrowDown")) throttle -= 1;
      steer += steerStick;
      steer = Math.max(-1, Math.min(1, steer));
      throttle = Math.max(-1, Math.min(1, throttle));

      if (next === "walk") {
        yaw += steer * 1.85 * dt;
        speed = throttle * 0.95;
        const fx = -Math.sin(yaw);
        const fz = -Math.cos(yaw);
        px += fx * speed * dt;
        pz += fz * speed * dt;
        px = Math.min(X1 - 2, Math.max(X0 + 2, px));
        pz = Math.min(Z1 - 2, Math.max(Z0 + 2, pz));
        pz = limitWalkZ(px, pz);
        world.ash.group.position.set(px, walkSurface(px, pz), pz);
        world.ash.group.rotation.y = yaw + Math.PI;
        playClip(ashBag, Math.abs(speed) > 0.08 ? "walk" : "idle");
        playClip(reedBag, "idle");
      } else {
        speed = 0;
        const walking = next === "keepers" && paradeRef.current;
        playClip(ashBag, walking ? "walk" : "idle");
        playClip(reedBag, walking ? "walk" : "idle");
      }
      ashBag.mixer.update(dt);
      reedBag.mixer.update(dt);
      world.animateWater(time, reduce);
      world.animateGhosts(time, reduce);

      const lay = bridgeLayout();
      if (next === "plate") {
        const pose = platePose();
        desired.set(pose.eye[0], pose.eye[1], pose.eye[2]);
        look.set(pose.look[0], pose.look[1], pose.look[2]);
      } else if (next === "bend") {
        const pose = bendPose();
        desired.set(pose.eye[0], pose.eye[1], pose.eye[2]);
        look.set(pose.look[0], pose.look[1], pose.look[2]);
      } else if (next === "walk") {
        const fx = -Math.sin(yaw);
        const fz = -Math.cos(yaw);
        desired.set(px - fx * 4.3, world.ash.group.position.y + 1.7, pz - fz * 4.3);
        look.set(px + fx * 2, world.ash.group.position.y + 1.15, pz + fz * 2);
      } else if (next === "keepers") {
        const cy = Math.sin(oPitch) * oDist;
        const cd = Math.cos(oPitch) * oDist;
        desired.set(-40 * 0 + Math.sin(oYaw) * cd, -40 + 0.9 + cy, Math.cos(oYaw) * cd);
        look.set(0, -39.1, 0);
      } else if (next === "props" || next === "materials") {
        const cy = Math.sin(oPitch) * oDist;
        const cd = Math.cos(oPitch) * oDist;
        desired.set(Math.sin(oYaw) * cd, -40 + 0.4 + cy, Math.cos(oYaw) * cd);
        look.set(0, -39.7, 0);
      } else {
        const focus = new THREE.Vector3((lay.west + lay.east) / 2, lay.deckY, lay.z);
        const cy = Math.sin(oPitch) * oDist;
        const cd = Math.cos(oPitch) * oDist;
        desired.set(focus.x + Math.sin(oYaw) * cd, focus.y + cy, focus.z + Math.cos(oYaw) * cd);
        look.copy(focus);
      }
      if (snap) {
        camera.position.copy(desired);
        snap = false;
      } else {
        const blend = 1 - Math.exp(-4 * dt);
        camera.position.lerp(desired, blend);
      }
      camera.lookAt(look);

      const showGuides = guidesRef.current && (next === "plate" || next === "bend");
      guideBridge.textContent = next === "bend" ? "Ford" : "Bridge";
      guideFar.textContent = next === "bend" ? "Onward" : "Far hills";
      const placeGuide = (el: HTMLDivElement, point: THREE.Vector3) => {
        if (!showGuides) {
          el.style.display = "none";
          return;
        }
        const v = point.clone().project(camera);
        if (v.z > 1) {
          el.style.display = "none";
          return;
        }
        el.style.display = "block";
        el.style.left = `${(v.x * 0.5 + 0.5) * mount.clientWidth}px`;
        el.style.top = `${(-v.y * 0.5 + 0.5) * mount.clientHeight}px`;
      };
      if (next === "bend") {
        const stones = world.ford;
        bridgePt.copy(stones.position);
        const anchor = stones.userData.anchor as number[] | undefined;
        if (anchor) bridgePt.set(anchor[0]!, anchor[1]! + 0.5, anchor[2]!);
        else bridgePt.set(0, 1.4, FORD_Z);
        farPt.set(0, 4, FORD_Z - 14);
      } else {
        bridgePt.set((lay.west + lay.east) / 2, lay.deckY + 0.7, lay.z);
        farPt.set(0, 6, -28);
      }
      placeGuide(guideBridge, bridgePt);
      placeGuide(guideFar, farPt);
      renderer.render(world.scene, camera);
    });

    const stickEl = () => mount.querySelector<HTMLElement>("[data-stick]");
    const stickDown = (e: PointerEvent) => {
      const el = e.currentTarget as HTMLElement;
      el.setPointerCapture(e.pointerId);
      onStick(e.clientX, e.clientY, el);
    };
    const stickMove = (e: PointerEvent) => {
      if (!(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) return;
      onStick(e.clientX, e.clientY, e.currentTarget as HTMLElement);
    };
    const stickUp = (e: PointerEvent) => {
      steerStick = 0;
      throttleStick = 0;
      const el = e.currentTarget as HTMLElement;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    };
    const bindStick = () => {
      const el = stickEl();
      if (!el || el.dataset.bound) return;
      el.dataset.bound = "1";
      el.addEventListener("pointerdown", stickDown);
      el.addEventListener("pointermove", stickMove);
      el.addEventListener("pointerup", stickUp);
      el.addEventListener("pointercancel", stickUp);
    };
    const stickWatch = window.setInterval(bindStick, 400);
    bindStick();

    return () => {
      window.clearInterval(stickWatch);
      renderer.setAnimationLoop(null);
      timer.disconnect();
      observer.disconnect();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", clearKeys);
      document.removeEventListener("visibilitychange", clearKeys);
      canvas.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.__controlsTest = undefined;
      window.__draftReady = false;
      const seenG = new Set<THREE.BufferGeometry>();
      const seenM = new Set<THREE.Material>();
      world.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (mesh.geometry && !seenG.has(mesh.geometry)) {
          seenG.add(mesh.geometry);
          mesh.geometry.dispose();
        }
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if (mat && !seenM.has(mat)) {
            seenM.add(mat);
            const std = mat as THREE.MeshStandardMaterial;
            if (std.roughnessMap && std.roughnessMap !== world.detail) std.roughnessMap.dispose();
            mat.dispose();
          }
        }
      });
      world.detail.dispose();
      ink.dispose();
      renderer.dispose();
      mount.removeChild(canvas);
      guideBridge.remove();
      guideFar.remove();
    };
  }, []);

  const showSil = mode === "keepers" || mode === "props";

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-ink text-paper md:flex-row">
      <div className="relative min-h-0 flex-1">
        <div ref={mountRef} className="absolute inset-0" />
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 bg-gradient-to-b from-ink/80 to-transparent p-4">
          <p className="font-display text-xl leading-none">Creek Trail</p>
          <p className="mt-1 text-sm text-mist">Life Formed · creek-bed slice</p>
          {picked ? <p className="mt-2 text-sm">Selected · {picked}</p> : null}
          {picked?.startsWith("Ghost") ? (
            <p className="mt-1 max-w-xs text-sm text-mist">Dawn amber. A trail mark, not ground color.</p>
          ) : null}
          {error ? <p className="mt-2 text-sm">{error}</p> : null}
        </div>
        {mode === "walk" ? (
          <p className="pointer-events-none absolute left-4 top-20 z-10 max-w-xs text-sm text-paper">
            W walks forward. A turns left. D turns right.
          </p>
        ) : null}
        {mode === "walk" ? (
          <div
            data-stick
            className="absolute bottom-24 left-4 z-20 h-28 w-28 touch-none rounded-full border border-mist/80 bg-ink/40"
            aria-label="Move"
          />
        ) : null}
        <div className="absolute inset-x-0 bottom-0 z-10 flex gap-2 overflow-x-auto bg-gradient-to-t from-ink/85 to-transparent px-3 py-3">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={mode === m.id}
              onClick={() => setMode(m.id)}
              className={`h-11 shrink-0 rounded-full px-4 text-sm ${mode === m.id ? "bg-paper text-ink" : "border border-mist/70 text-paper"}`}
            >
              {m.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() =>
              setLight((cur) => {
                const i = LIGHTS.findIndex((l) => l.id === cur);
                return LIGHTS[(i + 1) % LIGHTS.length]!.id;
              })
            }
            className="h-11 shrink-0 rounded-full border border-mist/70 px-4 text-sm text-paper"
          >
            {LIGHTS.find((l) => l.id === light)?.label ?? "Midday"}
          </button>
          <button
            type="button"
            aria-pressed={guides}
            onClick={() => setGuides((v) => !v)}
            className={`h-11 shrink-0 rounded-full px-4 text-sm ${guides ? "bg-paper text-ink" : "border border-mist/70 text-paper"}`}
          >
            Guides
          </button>
          {showSil ? (
            <button
              type="button"
              aria-pressed={silhouette}
              onClick={() => setSilhouette((v) => !v)}
              className={`h-11 shrink-0 rounded-full px-4 text-sm ${silhouette ? "bg-paper text-ink" : "border border-mist/70 text-paper"}`}
            >
              Silhouette
            </button>
          ) : null}
          {mode === "keepers" ? (
            <button
              type="button"
              aria-pressed={parade}
              onClick={() => setParade((v) => !v)}
              className={`h-11 shrink-0 rounded-full px-4 text-sm ${parade ? "bg-paper text-ink" : "border border-mist/70 text-paper"}`}
            >
              {parade ? "Walking" : "Idle"}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setNotesOpen((v) => !v)}
            className="h-11 shrink-0 rounded-full border border-mist/70 px-4 text-sm text-paper md:hidden"
          >
            {notesOpen ? "Close notes" : "Notes"}
          </button>
        </div>
      </div>
      <aside
        className={`${notesOpen ? "absolute inset-0 z-30 overflow-y-auto bg-paper md:static" : "hidden"} md:block md:w-96 md:shrink-0 md:overflow-y-auto md:bg-paper`}
      >
        <div className="sticky top-0 z-10 flex justify-end bg-paper/95 p-2 md:hidden">
          <button type="button" onClick={() => setNotesOpen(false)} className="h-11 rounded-full bg-moss px-4 text-sm text-paper">
            Close notes
          </button>
        </div>
        <Notes stats={stats} api={api} picked={picked} />
      </aside>
    </div>
  );
}
