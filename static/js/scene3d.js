// 3D 술자리 씬 — 원탁 + 캐릭터 아바타 + 지목/원샷/손탑 연출 + 취기 카메라 흔들림.
import * as THREE from "three";
import { charOf } from "./characters.js?v=15";

const TAU = Math.PI * 2;

export class Scene3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0710);
    this.scene.fog = new THREE.Fog(0x0b0710, 8, 26);

    this.camera = new THREE.PerspectiveCamera(52, 1, 0.1, 100);
    this.camBase = new THREE.Vector3(0, 4.4, 7.4);
    this.camera.position.copy(this.camBase);
    this.camera.lookAt(0, 0.9, 0);

    this.avatars = new Map();   // pid -> {group, body, head, ring, plate, seat}
    this.pointers = new Map();  // fromPid -> arrow mesh
    this.stackSlabs = [];
    this.tweens = [];
    this.drunk = 0;
    this.time = 0;
    this.viewAngle = 0;
    this.onAvatarClick = null;

    this._buildRoom();
    this._bindResize();
    this._bindPick();
    this._loop();
  }

  // ── 방 만들기: 바닥·원탁·소품·조명 ─────────────────────────────
  _buildRoom() {
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(14, 48),
      new THREE.MeshStandardMaterial({ color: 0x17101f, roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);

    const table = new THREE.Group();
    const top = new THREE.Mesh(
      new THREE.CylinderGeometry(2.5, 2.5, 0.16, 40),
      new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 0.55 }));
    top.position.y = 0.95;
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.34, 0.95, 12),
      new THREE.MeshStandardMaterial({ color: 0x3a2b22 }));
    leg.position.y = 0.47;
    table.add(top, leg);
    this.scene.add(table);

    // 소주병 + 잔
    const bottleMat = new THREE.MeshStandardMaterial({ color: 0x2e7d4f, roughness: 0.2, metalness: 0.1 });
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.42, 12), bottleMat);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.06, 0.14, 10), bottleMat);
      neck.position.y = 0.28;
      b.add(body, neck);
      const a = (i / 3) * TAU + 0.5;
      b.position.set(Math.cos(a) * 0.55, 1.24, Math.sin(a) * 0.55);
      this.scene.add(b);
    }
    const glassMat = new THREE.MeshStandardMaterial({ color: 0xcfe8e0, roughness: 0.1, transparent: true, opacity: 0.55 });
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.11, 10), glassMat);
      const a = (i / 6) * TAU;
      g.position.set(Math.cos(a) * 1.7, 1.09, Math.sin(a) * 1.7);
      this.scene.add(g);
    }

    // 조명: 포차 무드
    this.scene.add(new THREE.AmbientLight(0x584a70, 0.7));
    this.mainLight = new THREE.PointLight(0xffb347, 60, 20, 1.8);
    this.mainLight.position.set(0, 4.6, 0);
    this.scene.add(this.mainLight);
    const neon1 = new THREE.PointLight(0xff5c8a, 25, 16, 2);
    neon1.position.set(-6, 2.5, -4);
    const neon2 = new THREE.PointLight(0x3ee6c8, 20, 16, 2);
    neon2.position.set(6, 2.5, -4);
    this.scene.add(neon1, neon2);
  }

  // ── 아바타 ──────────────────────────────────────────────────────
  setPlayers(players, myPid) {
    for (const { group } of this.avatars.values()) this.scene.remove(group);
    this.avatars.clear();
    const n = players.length;
    const myIdx = Math.max(0, players.findIndex(p => p.pid === myPid));
    const R = 3.4;

    players.forEach((p, i) => {
      const ch = charOf(p.charId);
      // 내 자리가 화면 아래쪽(+90°). 인덱스 증가 = 반시계 방향(턴 진행 방향)
      const a = Math.PI / 2 - ((i - myIdx) / n) * TAU;
      const group = new THREE.Group();
      group.position.set(Math.cos(a) * R, 0, Math.sin(a) * R);
      group.lookAt(0, 0, 0);

      const body = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.34, 0.7, 6, 14),
        new THREE.MeshStandardMaterial({ color: ch.color, roughness: 0.6 }));
      body.position.y = 0.85;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.3, 18, 14),
        new THREE.MeshStandardMaterial({ color: 0xf2d5b1, roughness: 0.7 }));
      head.position.y = 1.66;
      // 눈 (정면 = 테이블 중앙)
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0x201620 });
      for (const dx of [-0.1, 0.1]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), eyeMat);
        eye.position.set(dx, 1.7, 0.27);
        group.add(eye);
      }
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.045, 10, 30),
        new THREE.MeshBasicMaterial({ color: 0x3a2b52 }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.03;

      const plate = this._nameplate(`${ch.emoji} ${p.name}`);
      plate.position.y = 2.25;

      group.add(body, head, ring, plate);
      group.userData.pid = p.pid;
      this.scene.add(group);
      this.avatars.set(p.pid, { group, body, head, ring, plate, seat: i, baseRot: group.rotation.clone() });
    });
  }

  _nameplate(text) {
    const cv = document.createElement("canvas");
    cv.width = 512; cv.height = 128;
    const g = cv.getContext("2d");
    g.font = "bold 58px sans-serif";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = "rgba(15,9,24,.72)";
    const w = Math.min(500, g.measureText(text).width + 50);
    g.beginPath(); g.roundRect((512 - w) / 2, 14, w, 100, 26); g.fill();
    g.fillStyle = "#f4eefc";
    g.fillText(text, 256, 68);
    const tex = new THREE.CanvasTexture(cv);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
    sp.scale.set(1.9, 0.48, 1);
    return sp;
  }

  // ── 연출 API ────────────────────────────────────────────────────
  highlight(pid, color = 0xffb347) {
    const av = this.avatars.get(pid);
    if (av) av.ring.material.color.setHex(color);
  }
  clearHighlights() {
    for (const av of this.avatars.values()) av.ring.material.color.setHex(0x3a2b52);
  }

  pointAt(fromPid, toPid, color = 0xff5c8a) {
    this.unpoint(fromPid);
    const a = this.avatars.get(fromPid), b = this.avatars.get(toPid);
    if (!a || !b) return;
    const from = a.group.position.clone().setY(1.45);
    const to = b.group.position.clone().setY(1.45);
    const dir = to.clone().sub(from);
    const len = dir.length() * 0.44;
    const arrow = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, len, 8),
      new THREE.MeshBasicMaterial({ color }));
    shaft.position.y = len / 2;
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.09, 0.2, 10),
      new THREE.MeshBasicMaterial({ color }));
    tip.position.y = len + 0.08;
    arrow.add(shaft, tip);
    arrow.position.copy(from);
    arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    this.scene.add(arrow);
    this.pointers.set(fromPid, arrow);
    // 몸도 살짝 타겟 쪽으로
    a.group.lookAt(b.group.position.x, 0, b.group.position.z);
  }
  unpoint(fromPid) {
    const old = this.pointers.get(fromPid);
    if (old) { this.scene.remove(old); this.pointers.delete(fromPid); }
    const av = this.avatars.get(fromPid);
    if (av) av.group.rotation.copy(av.baseRot);
  }
  clearPoints() { for (const pid of [...this.pointers.keys()]) this.unpoint(pid); }

  // 말풍선: 아바타 머리 위에 대사가 떠올랐다 사라진다
  say(pid, text) {
    const av = this.avatars.get(pid);
    if (!av) return;
    const bubble = this._nameplate(`💬 ${text}`);
    bubble.position.copy(av.group.position).setY(2.75);
    bubble.scale.set(2.3, 0.58, 1);
    this.scene.add(bubble);
    this._tween(1700, k => {
      bubble.position.y = 2.75 + k * 0.45;
      bubble.material.opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
    }, () => this.scene.remove(bubble));
  }

  // 전원이 지목당한 사람을 쳐다본다 (본인 제외)
  lookAtAll(pid) {
    const t = this.avatars.get(pid);
    if (!t) return;
    for (const [id, av] of this.avatars) {
      if (id === pid) continue;
      av.group.lookAt(t.group.position.x, 0, t.group.position.z);
    }
  }
  resetLook() {
    for (const av of this.avatars.values()) av.group.rotation.copy(av.baseRot);
  }

  converge(pid) {
    const av = this.avatars.get(pid);
    if (!av) return;
    this.highlight(pid, 0xff4d5e);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.6, 0.07, 10, 36),
      new THREE.MeshBasicMaterial({ color: 0xff4d5e, transparent: true }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(av.group.position).setY(0.1);
    this.scene.add(ring);
    this._tween(1100, k => {
      ring.scale.setScalar(1 + k * 2.4);
      ring.material.opacity = 1 - k;
    }, () => this.scene.remove(ring));
  }

  drink(pid) {
    const av = this.avatars.get(pid);
    if (!av) return;
    const head = av.head;
    this._tween(900, k => {
      const tilt = Math.sin(k * Math.PI) * 0.8;
      head.rotation.x = -tilt;
      av.group.position.y = Math.sin(k * Math.PI) * 0.06;
    });
  }

  jump(pid) {
    const av = this.avatars.get(pid);
    if (!av) return;
    this._tween(500, k => { av.group.position.y = Math.sin(k * Math.PI) * 0.5; });
  }

  shake(pid) {
    const av = this.avatars.get(pid);
    if (!av) return;
    const bx = av.group.position.x;
    this._tween(600, k => { av.group.position.x = bx + Math.sin(k * 26) * 0.08 * (1 - k); });
  }

  ko(pid) {
    const av = this.avatars.get(pid);
    if (!av) return;
    this._tween(1200, k => {
      av.group.rotation.x = av.baseRot.x + k * 1.15;   // 테이블에 엎어짐
      av.group.position.y = -k * 0.25;
    });
  }

  // ── 아파트: 손탑 ────────────────────────────────────────────────
  buildStack(order) {   // order: [{pid}] 아래→위
    this.clearStack();
    order.forEach((h, i) => {
      const ch = charOf(h.charId);
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(0.75, 0.09, 0.45),
        new THREE.MeshStandardMaterial({ color: ch.color, roughness: 0.5 }));
      slab.position.set(0, 1.12 + i * 0.1, 0);
      slab.rotation.y = (i % 2) * 0.5 - 0.25 + (Math.random() - 0.5) * 0.2;
      this.scene.add(slab);
      this.stackSlabs.push(slab);
    });
  }
  popBottom() {
    const slab = this.stackSlabs.shift();
    if (!slab) return;
    this.stackSlabs.forEach(s => this._tween(240, k => { s.position.y -= 0.1 * (k - (s._k || 0)); s._k = k; },
      () => { s._k = 0; }));
    const topY = 1.12 + this.stackSlabs.length * 0.1;
    const sx = slab.position.x, sy = slab.position.y;
    this._tween(300, k => {
      slab.position.y = sy + Math.sin(k * Math.PI) * 0.7 + k * (topY - sy);
      slab.position.x = sx + Math.sin(k * Math.PI) * 0.4;
    }, () => { slab.position.set(0, topY, 0); });
    this.stackSlabs.push(slab);
  }
  clearStack() { this.stackSlabs.forEach(s => this.scene.remove(s)); this.stackSlabs = []; }

  beatPulse(strong) {
    const base = 60;
    this.mainLight.intensity = base + (strong ? 55 : 28);
    this._tween(220, k => { this.mainLight.intensity = base + (strong ? 55 : 28) * (1 - k); });
  }

  setDrunk(v) { this.drunk = Math.max(0, Math.min(1, v)); }

  // ── 내부 ────────────────────────────────────────────────────────
  _tween(dur, fn, done) {
    this.tweens.push({ t0: performance.now(), dur, fn, done });
  }

  _bindResize() {
    const fit = () => {
      const w = innerWidth, h = innerHeight;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    };
    addEventListener("resize", fit);
    fit();
  }

  _bindPick() {
    const ray = new THREE.Raycaster();
    const v2 = new THREE.Vector2();
    this.canvas.addEventListener("pointerdown", e => {
      if (!this.onAvatarClick) return;
      v2.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      ray.setFromCamera(v2, this.camera);
      const groups = [...this.avatars.values()].map(a => a.group);
      const hits = ray.intersectObjects(groups, true);
      if (hits.length) {
        let obj = hits[0].object;
        while (obj && !obj.userData.pid) obj = obj.parent;
        if (obj) this.onAvatarClick(obj.userData.pid);
      }
    });
  }

  _loop() {
    requestAnimationFrame(() => this._loop());
    const now = performance.now();
    this.time = now / 1000;

    // 트윈
    this.tweens = this.tweens.filter(tw => {
      const k = Math.min(1, (now - tw.t0) / tw.dur);
      tw.fn(k);
      if (k >= 1) { tw.done?.(); return false; }
      return true;
    });

    // 취기 카메라 흔들림
    const d = this.drunk;
    const t = this.time;
    const sway = d * d * 0.9;
    this.camera.position.set(
      this.camBase.x + Math.sin(t * 1.3) * sway + Math.sin(t * 3.7) * sway * 0.3,
      this.camBase.y + Math.sin(t * 1.7) * sway * 0.5,
      this.camBase.z + Math.cos(t * 0.9) * sway * 0.4);
    this.camera.lookAt(Math.sin(t * 1.1) * sway * 0.6, 0.9 + Math.sin(t * 2.1) * sway * 0.3, 0);
    this.camera.rotation.z += Math.sin(t * 0.8) * d * d * 0.06;

    this.renderer.render(this.scene, this.camera);
  }
}
