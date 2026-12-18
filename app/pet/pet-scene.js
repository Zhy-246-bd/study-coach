'use client';

import { useEffect, useRef } from 'react';

// 每个状态的"表演"，只影响动作，不改变模型本身
const PARAMS = {
  happy:   { bobAmp: 0.090, bobSpeed: 2.8, tiltX: 0.00, drop: 0.00, sway: 0.050, model: 'awake' },
  normal:  { bobAmp: 0.028, bobSpeed: 1.2, tiltX: 0.00, drop: 0.00, sway: 0.016, model: 'awake' },
  droopy:  { bobAmp: 0.012, bobSpeed: 0.7, tiltX: 0.15, drop: 0.08, sway: 0.010, model: 'awake' },
  sleepy:  { bobAmp: 0.008, bobSpeed: 0.5, tiltX: 0.24, drop: 0.13, sway: 0.006, model: 'sleep' },
  waiting: { bobAmp: 0.018, bobSpeed: 0.9, tiltX: 0.04, drop: 0.02, sway: 0.025, model: 'sleep' },
  empty:   { bobAmp: 0.020, bobSpeed: 1.0, tiltX: 0.00, drop: 0.00, sway: 0.020, model: 'awake' },
};

export default function PetScene({ state, interactive = true, pokeCount = 0, dragging = false, motionRef = null }) {
  const hostRef = useRef(null);
  const stateRef = useRef(state);
  const pokeRef = useRef(pokeCount);
  const dragRef = useRef(dragging);
  const lastPokeRef = useRef(pokeCount);

  useEffect(() => { stateRef.current = state; }, [state]);
  useEffect(() => { pokeRef.current = pokeCount; }, [pokeCount]);
  useEffect(() => { dragRef.current = dragging; }, [dragging]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let alive = true;
    let dispose = () => {};

    (async () => {
      const THREE = await import('three');
      const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
      const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js');
      if (!alive || !hostRef.current) return;

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
      camera.position.set(0, 1.2, 4.1);
      camera.lookAt(0, 0.95, 0);

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.NeutralToneMapping;
      renderer.toneMappingExposure = 1.12;
      host.appendChild(renderer.domElement);
      renderer.domElement.style.display = 'block';
      if (!interactive) renderer.domElement.style.pointerEvents = 'none';

      scene.add(new THREE.HemisphereLight(0xffffff, 0xdcd6cc, 1.55));
      const key = new THREE.DirectionalLight(0xfffefb, 1.35);
      key.position.set(1.6, 5.2, 2.6);
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      scene.add(key);
      const rim = new THREE.DirectionalLight(0xdfe8f0, 0.55);
      rim.position.set(-3, 2, -3);
      scene.add(rim);

      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(20, 20),
        new THREE.ShadowMaterial({ opacity: 0.13 }),
      );
      ground.rotation.x = -Math.PI / 2;
      ground.receiveShadow = true;
      scene.add(ground);

      const controls = interactive ? new OrbitControls(camera, renderer.domElement) : null;
      if (controls) {
        controls.target.set(0, 0.95, 0);
        controls.enablePan = false;
        controls.minDistance = 2.4;
        controls.maxDistance = 6;
        controls.enableDamping = true;
        controls.dampingFactor = 0.08;
        controls.minPolarAngle = Math.PI * 0.25;
        controls.maxPolarAngle = Math.PI * 0.62;
      }

      const root = new THREE.Group();
      scene.add(root);

      const awakeGroup = new THREE.Group();
      const sleepGroup = new THREE.Group();
      sleepGroup.visible = false;
      root.add(awakeGroup, sleepGroup);

      let sleepLoaded = false;

      const fitModel = (model) => {
        model.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = true;
            o.receiveShadow = true;
          }
        });
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        box.getSize(size);
        const s = 2.3 / Math.max(size.x, size.y, size.z);
        model.scale.setScalar(s);
        const box2 = new THREE.Box3().setFromObject(model);
        model.position.y -= box2.min.y;
        return model;
      };

      const setOpacity = (group, o) => {
        group.traverse((m) => {
          if (m.isMesh && m.material) {
            m.material.transparent = true;
            m.material.opacity = o;
            m.material.depthWrite = o > 0.98;
          }
        });
      };

      const loader = new GLTFLoader();

      // 新模型：自带骨骼和动画
      let mixer = null;
      let actions = {};
      let current = null;

      loader.load(
        '/models/owl.glb',
        (g) => {
          if (!alive) return;

          const model = fitModel(g.scene);
          awakeGroup.add(model);
          window.__owlLoaded = true; // 调试用

          mixer = new THREE.AnimationMixer(model);

          for (const clip of g.animations) {
            const action = mixer.clipAction(clip);
            actions[clip.name] = action;
          }

          if (actions.Idle) {
            actions.Idle.play();
            current = 'Idle';
          }

          window.__owlPlay = (name, once) => {
            const next = actions[name];
            if (!next) return;

            const prev = actions[current];
            next.reset();
            next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
            next.clampWhenFinished = !!once;
            next.fadeIn(0.18).play();
            if (prev && prev !== next) prev.fadeOut(0.18);
            current = name;
          };
        },
        undefined,
        (err) => {
          console.error('[owl2] 加载失败', err);
        },
      );

      loader.load('/models/owl-sleep.glb', (g) => {
        if (!alive) return;
        sleepGroup.add(fitModel(g.scene));
        setOpacity(sleepGroup, 0);
        sleepLoaded = true;
      });

      const resize = () => {
        const w = host.clientWidth || 320;
        const h = host.clientHeight || 320;
        renderer.setSize(w, h, true);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      };
      const ro = new ResizeObserver(resize);
      ro.observe(host);
      resize();

      /* ---------- 互动状态 ---------- */
      // 1. 视线跟随：指针在屏幕上相对宠物中心的横向位置
      const look = { x: 0, active: false };
      const onMove = (e) => {
        const r = host.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const x = (e.clientX - cx) / (window.innerWidth / 2);
        look.x = Math.max(-1, Math.min(1, x));
        look.active = true;
      };
      const onLeave = () => { look.active = false; };
      window.addEventListener('pointermove', onMove, { passive: true });
      window.addEventListener('pointerleave', onLeave);

      // 2. 空闲小动作：每隔几秒歪头 / 小跳 / 抖一下
      const idle = { type: null, start: 0, dur: 0, dir: 1, next: performance.now() + 3200 };
      const pickIdle = (now) => {
        const kinds = ['tilt', 'hop', 'shake', 'tilt'];
        idle.type = kinds[Math.floor(Math.random() * kinds.length)];
        idle.start = now;
        idle.dur = idle.type === 'hop' ? 520 : 900;
        idle.dir = Math.random() > 0.5 ? 1 : -1;
        idle.next = now + idle.dur + 3200 + Math.random() * 4200;
      };

      // 3. 被戳：跳一下
      const jump = { until: 0, start: 0, dur: 480 };

      // 4. 拖动：跟手倾斜
      const drag = { on: false, vel: 0 };

      const clock = new THREE.Clock();
      let awakeOp = 1;
      let sleepOp = 0;
      let raf = 0;
      let currentAnim = 'Idle';
      let animationLockUntil = 0;

      const tick = () => {
        if (!alive) return;
        const now = performance.now();
        const t = clock.getElapsedTime();
        const p = PARAMS[stateRef.current] || PARAMS.normal;

        // 被戳
        if (pokeRef.current !== lastPokeRef.current) {
          lastPokeRef.current = pokeRef.current;
          jump.start = now;
          jump.until = now + jump.dur;
          // 被戳时翅膀猛扇一下
          if (window.__owlPlay) window.__owlPlay('Flap', true);
        }

        // 按状态切动画：开心时扇得勤，困了就不扇
        if (window.__owlPlay) {
          const want =
            stateRef.current === 'happy' ? 'Flap'
            : stateRef.current === 'sleepy' || stateRef.current === 'waiting' ? 'Idle'
            : 'Idle';
          if (want !== currentAnim && now > animationLockUntil) {
            window.__owlPlay(want, false);
            currentAnim = want;
          }
        }

        // 驱动骨骼动画
        if (mixer) mixer.update(0.016);

        // 空闲动作调度（睡觉时不做）
        if (now > idle.next && stateRef.current !== 'sleepy') pickIdle(now);
        let idleRoll = 0;
        let idleYaw = 0;
        let idleY = 0;
        if (idle.type) {
          const k = (now - idle.start) / idle.dur;
          if (k >= 1) {
            idle.type = null;
          } else {
            const s = Math.sin(k * Math.PI);
            if (idle.type === 'tilt') idleRoll = s * 0.085 * idle.dir;
            else if (idle.type === 'hop') idleY = s * 0.16;
            else if (idle.type === 'shake') idleYaw = Math.sin(k * Math.PI * 6) * 0.10;
          }
        }

        // 跳起来
        let jumpY = 0;
        if (now < jump.until) {
          const k = (now - jump.start) / jump.dur;
          jumpY = Math.sin(k * Math.PI) * 0.34;
        }

        // 拖动倾斜
        drag.on = dragRef.current;
        drag.vel = motionRef?.current?.v || 0;
        const dragRoll = drag.on ? Math.max(-0.22, Math.min(0.22, -drag.vel * 0.0009)) : 0;

        // 模型切换
        const wantSleep = sleepLoaded && p.model === 'sleep';
        awakeOp += ((wantSleep ? 0 : 1) - awakeOp) * 0.1;
        sleepOp += ((wantSleep ? 1 : 0) - sleepOp) * 0.1;
        setOpacity(awakeGroup, awakeOp);
        setOpacity(sleepGroup, sleepOp);
        sleepGroup.visible = sleepOp > 0.01;

        // 姿态
        const lookYaw = look.active && !drag.on ? look.x * 0.42 : 0;
        root.rotation.y += (lookYaw + idleYaw - root.rotation.y) * 0.07;

        const y = -p.drop + Math.sin(t * p.bobSpeed) * p.bobAmp + idleY + jumpY;
        root.position.y += (y - root.position.y) * 0.18;

        const nod = stateRef.current === 'sleepy' ? Math.sin(t * 1.05) * 0.07 : 0;
        root.rotation.x += (p.tiltX + nod - root.rotation.x) * 0.05;

        const roll = Math.sin(t * p.bobSpeed * 0.5) * p.sway + idleRoll + dragRoll;
        root.rotation.z += (roll - root.rotation.z) * 0.1;

        controls?.update();
        renderer.render(scene, camera);
        raf = requestAnimationFrame(tick);
      };
      tick();

      dispose = () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        controls?.dispose();
        renderer.dispose();
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerleave', onLeave);
        if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
      };
    })();

    return () => {
      alive = false;
      dispose();
    };
  }, [interactive]);

  return <div ref={hostRef} className="pet-canvas" />;
}

