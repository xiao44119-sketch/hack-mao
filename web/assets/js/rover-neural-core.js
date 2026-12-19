/**
 * 小猫 MOSS· 具身空间操作系统 V4.0 — 双层数字孪生空间 + UnrealBloom 光学辉光 + 三机位电影运镜引擎
 *   上层 (Y=+1.1)：漫威级体积光立体神经元意识主核
 *   下层 (Y=-3.5)：强透视三维极坐标空间沙盘 + 3D 线框四驱战车孪生体 + 目标锁定信标 + 神经脐带光束
 *   三机位切换：core（意识主核） | overwatch（空间俯冲 42°） | chase（贴地追击视角）
 */
(function (root) {
  'use strict';

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function lerp(a, b, k) { return a + (b - a) * k; }

  function makeCrispSparkTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 30);
    g.addColorStop(0.0, 'rgba(255,255,255,1)');
    g.addColorStop(0.2, 'rgba(255,240,198,0.94)');
    g.addColorStop(0.5, 'rgba(255,186,78,0.32)');
    g.addColorStop(1.0, 'rgba(255,140,24,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  const SPECTRA = {
    amber: {
      heart: 0xfff2cc, core: 0xffbe55, emissive: 0xff8c1a, edge: 0xffe29e,
      synapse: 0xffaa33, soma: 0xffe6a8, pulse: 0xfff7de,
      shell: 0xff9e2c, shellEdge: 0xffd57c, ringMain: 0xffbe55, ringSub: 0x38e2ff,
    },
    cyan: {
      heart: 0xe6fbff, core: 0x38e2ff, emissive: 0x0099ff, edge: 0xa4f6ff,
      synapse: 0x22d8ff, soma: 0xc2f8ff, pulse: 0xffffff,
      shell: 0x00c2ff, shellEdge: 0x8ef3ff, ringMain: 0x38e2ff, ringSub: 0xffbe55,
    },
    crimson: {
      heart: 0xffe2df, core: 0xff4d5e, emissive: 0xff1e38, edge: 0xffb38a,
      synapse: 0xff5247, soma: 0xffc6bd, pulse: 0xfff0ed,
      shell: 0xff2e44, shellEdge: 0xff9e66, ringMain: 0xff4d5e, ringSub: 0xffbe55,
    },
  };

  const CAM_VIEWS = {
    core:      { pos: [0, 0.35, 16.2],    look: [0, -0.55, 0],     fov: 44 },
    overwatch: { pos: [-9.5, 9.2, 13.6],  look: [0.3, -2.8, -0.4], fov: 48 },
    chase:     { pos: [-5.6, -2.65, 5.5], look: [2.8, -2.1, -1.6], fov: 52 },
  };

  class JarvisBountyCore {
    constructor(canvas) {
      this.canvas = canvas;
      this.spectrum = 'amber';
      this.viewMode = 'core';
      this.targetExpand = 0.20;
      this.currentExpand = 0.20;
      this.roverState = 'idle';
      this.telemetry = { wheelLeftMms: 0, wheelRightMms: 0, bearingDeg: 0, distanceM: 3.2, rollDeg: 0, pitchDeg: 0 };
      this.pulseBoost = 0;
      this.disposed = false;
      this.hidden = false;
      this.clock = new THREE.Clock();

      this.camCur = new THREE.Vector3(...CAM_VIEWS.core.pos);
      this.camTgt = new THREE.Vector3(...CAM_VIEWS.core.pos);
      this.lookCur = new THREE.Vector3(...CAM_VIEWS.core.look);
      this.lookTgt = new THREE.Vector3(...CAM_VIEWS.core.look);
      this.fovCur = CAM_VIEWS.core.fov;
      this.fovTgt = CAM_VIEWS.core.fov;
      this.zoomOffset = 0;

      this.mouse = { x: 0, y: 0 };
      this.pointer = { down: false, x: 0, y: 0, rotX: 0.08, rotY: 0, targetRotX: 0.08, targetRotY: 0 };

      this._initScene();
      this._buildUpperCore();
      this._buildSpatialTwinStage();
      this._bindEvents();
      this._animate();
    }

    _initScene() {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(window.innerWidth, window.innerHeight, false);
      this.renderer.setClearColor(0x03050a, 1);
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.12;

      this.scene = new THREE.Scene();
      this.scene.fog = new THREE.FogExp2(0x03050a, 0.018);

      this.camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.1, 180);
      this.camera.position.copy(this.camCur);

      this.composer = null;
      if (THREE.EffectComposer && THREE.RenderPass && THREE.UnrealBloomPass) {
        this.composer = new THREE.EffectComposer(this.renderer);
        this.composer.addPass(new THREE.RenderPass(this.scene, this.camera));
        this.bloomPass = new THREE.UnrealBloomPass(
          new THREE.Vector2(window.innerWidth, window.innerHeight),
          0.62, 0.48, 0.22
        );
        this.composer.addPass(this.bloomPass);
      }

      this.scene.add(new THREE.AmbientLight(0xfff4df, 0.58));
      this.coreLight = new THREE.PointLight(0xffbe55, 2.8, 42, 1.35);
      this.coreLight.position.set(0, 1.2, 2.5);
      this.scene.add(this.coreLight);

      const rim = new THREE.PointLight(0x38e2ff, 0.9, 46);
      rim.position.set(-12, 6, -10);
      this.scene.add(rim);

      this.sparkTex = makeCrispSparkTexture(THREE);
    }

    _buildUpperCore() {
      const sp = SPECTRA[this.spectrum];
      this.coreRoot = new THREE.Group();
      this.coreRoot.position.set(0, 0.85, 0);
      this.scene.add(this.coreRoot);

      // 1. 中心折射晶核
      this.heartMat = new THREE.MeshBasicMaterial({ color: sp.heart, transparent: true, opacity: 0.95 });
      this.heartMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.54, 2), this.heartMat);
      this.coreRoot.add(this.heartMesh);

      const crystalGeo = new THREE.IcosahedronGeometry(1.16, 1);
      this.crystalMat = new THREE.MeshPhysicalMaterial({
        color: sp.core, emissive: sp.emissive, emissiveIntensity: 0.48,
        roughness: 0.14, metalness: 0.12, transparent: true, opacity: 0.22,
        side: THREE.DoubleSide, depthWrite: false,
      });
      this.crystalMesh = new THREE.Mesh(crystalGeo, this.crystalMat);
      this.crystalEdgeMat = new THREE.LineBasicMaterial({
        color: sp.edge, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending,
      });
      this.crystalEdges = new THREE.LineSegments(new THREE.EdgesGeometry(crystalGeo, 8), this.crystalEdgeMat);
      this.coreRoot.add(this.crystalMesh, this.crystalEdges);

      // 2. 三层斐波那契立体神经元突触网
      this.neuronNodes = [];
      const shellRadii = [1.42, 2.38, 3.38];
      const shellCounts = [22, 48, 72];
      const ga = Math.PI * (3 - Math.sqrt(5));
      for (let s = 0; s < shellRadii.length; s++) {
        const rShell = shellRadii[s], cnt = shellCounts[s];
        for (let i = 0; i < cnt; i++) {
          const ny = 1 - (i / (cnt - 1)) * 2;
          const rr = Math.sqrt(Math.max(0, 1 - ny * ny));
          const th = ga * (i + s * 13);
          const j = 0.89 + ((i * 37 + s * 19) % 22) / 100;
          const v = new THREE.Vector3(Math.cos(th) * rr * rShell * j, ny * rShell * j, Math.sin(th) * rr * rShell * j);
          this.neuronNodes.push({ shell: s, base: v, cur: v.clone() });
        }
      }

      this.edgePairs = [];
      for (let a = 0; a < this.neuronNodes.length; a++) {
        const na = this.neuronNodes[a];
        let b1 = -1, b2 = -1, d1 = 999, d2 = 999;
        for (let b = a + 1; b < this.neuronNodes.length; b++) {
          const nb = this.neuronNodes[b];
          if (Math.abs(na.shell - nb.shell) > 1) continue;
          const dist = na.base.distanceTo(nb.base);
          if (dist < 2.12) {
            if (dist < d1) { d2 = d1; b2 = b1; d1 = dist; b1 = b; }
            else if (dist < d2) { d2 = dist; b2 = b; }
          }
        }
        if (b1 !== -1) this.edgePairs.push([a, b1]);
        if (b2 !== -1) this.edgePairs.push([a, b2]);
      }

      this.synapseLineGeo = new THREE.BufferGeometry();
      this.synapseLineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.edgePairs.length * 6), 3));
      this.synapseLineMat = new THREE.LineBasicMaterial({
        color: sp.synapse, transparent: true, opacity: 0.36, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      this.coreRoot.add(new THREE.LineSegments(this.synapseLineGeo, this.synapseLineMat));

      this.somaGeo = new THREE.BufferGeometry();
      this.somaGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.neuronNodes.length * 3), 3));
      this.somaMat = new THREE.PointsMaterial({
        map: this.sparkTex, color: sp.soma, size: 0.28, transparent: true, opacity: 0.92,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      this.coreRoot.add(new THREE.Points(this.somaGeo, this.somaMat));

      this.pulseCount = 64;
      this.pulseStates = Array.from({ length: this.pulseCount }, (_, i) => ({
        edgeIdx: (i * 7) % Math.max(1, this.edgePairs.length),
        t: i / this.pulseCount,
        speed: 0.55 + (i % 5) * 0.22,
      }));
      this.pulseGeo = new THREE.BufferGeometry();
      this.pulseGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pulseCount * 3), 3));
      this.pulseMat = new THREE.PointsMaterial({
        map: this.sparkTex, color: sp.pulse, size: 0.46, transparent: true, opacity: 0.98,
        blending: THREE.AdditiveBlending, depthWrite: false,
      });
      this.coreRoot.add(new THREE.Points(this.pulseGeo, this.pulseMat));

      // 3. 18 片带锐利金边的弧面半透明全息皮质
      this.shellSurfaceMat = new THREE.MeshPhysicalMaterial({
        color: sp.shell, emissive: sp.emissive, emissiveIntensity: 0.22,
        roughness: 0.16, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false,
      });
      this.shellBorderMat = new THREE.LineBasicMaterial({
        color: sp.shellEdge, transparent: true, opacity: 0.58, blending: THREE.AdditiveBlending,
      });
      this.cortexShells = [];
      [
        { count: 6, ts: 0.40, tl: 0.52, r: 3.78 },
        { count: 6, ts: 1.20, tl: 0.66, r: 3.94 },
        { count: 6, ts: 2.08, tl: 0.52, r: 3.78 },
      ].forEach((bd, bIdx) => {
        for (let si = 0; si < bd.count; si++) {
          const ps = (si / bd.count) * Math.PI * 2 + bIdx * 0.35;
          const pl = (Math.PI * 2 / bd.count) * 0.66;
          const patchGeo = new THREE.SphereGeometry(bd.r, 16, 9, ps, pl, bd.ts, bd.tl);
          const holder = new THREE.Group();
          holder.add(new THREE.Mesh(patchGeo, this.shellSurfaceMat));
          holder.add(new THREE.LineSegments(new THREE.EdgesGeometry(patchGeo, 20), this.shellBorderMat));
          this.coreRoot.add(holder);
          const dir = new THREE.Vector3(-Math.cos(ps + pl * 0.5) * Math.sin(bd.ts + bd.tl * 0.5), Math.cos(bd.ts + bd.tl * 0.5), Math.sin(ps + pl * 0.5) * Math.sin(bd.ts + bd.tl * 0.5)).normalize();
          this.cortexShells.push({ holder, dir, phase: si * 0.9 + bIdx * 1.4 });
        }
      });

      // 4. 分段式精密星轨弧环
      this.ringMainMat = new THREE.MeshBasicMaterial({ color: sp.ringMain, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      this.ringSubMat = new THREE.MeshBasicMaterial({ color: sp.ringSub, transparent: true, opacity: 0.48, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      this.astroRings = [];
      [
        { r: 4.45, tube: 0.020, arcs: 3, gap: 0.28, mat: this.ringMainMat, rx: 1.24, ry: 0.22, spd: 0.26 },
        { r: 4.92, tube: 0.014, arcs: 4, gap: 0.36, mat: this.ringSubMat,  rx: -0.66, ry: 0.48, spd: -0.20 },
        { r: 5.42, tube: 0.018, arcs: 2, gap: 0.42, mat: this.ringMainMat, rx: 0.32, ry: -0.74, spd: 0.16 },
      ].forEach((rs) => {
        const rg = new THREE.Group();
        rg.rotation.set(rs.rx, rs.ry, 0);
        const segArc = (Math.PI * 2 / rs.arcs) * (1 - rs.gap);
        for (let i = 0; i < rs.arcs; i++) {
          const m = new THREE.Mesh(new THREE.TorusGeometry(rs.r, rs.tube, 8, 52, segArc), rs.mat);
          m.rotation.z = (i / rs.arcs) * Math.PI * 2;
          rg.add(m);
        }
        rg.userData = { spd: rs.spd };
        this.astroRings.push(rg);
        this.coreRoot.add(rg);
      });
    }

    _buildSpatialTwinStage() {
      // 下层深透视三维空间沙盘 (Y = -3.75)：极坐标测距环 + 纵深消失点射线 + 3D 孪生战车 + 目标信标
      this.stageGroup = new THREE.Group();
      this.stageGroup.position.set(0, -3.75, 0);
      this.scene.add(this.stageGroup);

      // 纵深透视地平网格
      const gridLines = [];
      for (let x = -22; x <= 22; x += 2.2) gridLines.push(x, 0, 14, x, 0, -34);
      for (let z = 14; z >= -34; z -= 2.2) gridLines.push(-22, 0, z, 22, 0, z);
      const gridGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(gridLines, 3));
      this.stageGroup.add(new THREE.LineSegments(gridGeo, new THREE.LineBasicMaterial({
        color: 0x2c4563, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending,
      })));

      // 极坐标测距刻度环
      this.polarRingMat = new THREE.MeshBasicMaterial({
        color: 0xffbe55, transparent: true, opacity: 0.22, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      [2.8, 5.2, 7.8, 10.6].forEach((r) => {
        const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.03, 96), this.polarRingMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.02;
        this.stageGroup.add(ring);
      });

      // 扫描扇叶
      this.radarSweepMat = new THREE.MeshBasicMaterial({
        color: 0x38e2ff, transparent: true, opacity: 0.0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      this.radarSweep = new THREE.Mesh(new THREE.CircleGeometry(7.8, 40, 0, Math.PI / 3.8), this.radarSweepMat);
      this.radarSweep.rotation.x = -Math.PI / 2;
      this.radarSweep.position.y = 0.03;
      this.stageGroup.add(this.radarSweep);

      // 3D 线框四驱战车数字孪生体 (WHEELTEC R1 + 松果 CAM)
      this.roverNode = new THREE.Group();
      this.roverNode.position.set(-2.4, 0.32, 1.4);
      this.stageGroup.add(this.roverNode);

      const chassisMat = new THREE.LineBasicMaterial({ color: 0xffbe55, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending });
      this.roverNode.add(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.15, 0.12, 0.82)), chassisMat));
      const topDeck = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.96, 0.10, 0.72)), new THREE.LineBasicMaterial({ color: 0x38e2ff, transparent: true, opacity: 0.85 }));
      topDeck.position.y = 0.30;
      this.roverNode.add(topDeck);

      this.roverWheels = [];
      const wGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.15, 14);
      wGeo.rotateX(Math.PI / 2);
      [[-0.42, -0.08, 0.46], [0.42, -0.08, 0.46], [-0.42, -0.08, -0.46], [0.42, -0.08, -0.46]].forEach((p) => {
        const w = new THREE.LineSegments(new THREE.EdgesGeometry(wGeo, 12), chassisMat);
        w.position.set(p[0], p[1], p[2]);
        this.roverNode.add(w);
        this.roverWheels.push(w);
      });

      const camHead = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.24, 0.28, 0.36)), new THREE.LineBasicMaterial({ color: 0xfff2c6 }));
      camHead.position.set(0.22, 0.54, 0);
      this.roverNode.add(camHead);

      const coneGeo = new THREE.ConeGeometry(0.95, 3.2, 16, 1, true);
      coneGeo.translate(0, -1.6, 0);
      coneGeo.rotateZ(Math.PI / 2);
      this.roverConeMat = new THREE.MeshBasicMaterial({
        color: 0x38e2ff, transparent: true, opacity: 0.06, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      });
      const cone = new THREE.Mesh(coneGeo, this.roverConeMat);
      cone.position.set(0.32, 0.54, 0);
      const coneWireGeo = new THREE.ConeGeometry(0.95, 3.2, 8, 1, true);
      coneWireGeo.translate(0, -1.6, 0);
      coneWireGeo.rotateZ(Math.PI / 2);
      const coneWire = new THREE.LineSegments(new THREE.WireframeGeometry(coneWireGeo), new THREE.LineBasicMaterial({
        color: 0x38e2ff, transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      coneWire.position.set(0.32, 0.54, 0);
      this.roverNode.add(cone, coneWire);

      // 3D 目标锁定信标柱
      this.targetBeacon = new THREE.Group();
      this.targetBeacon.position.set(3.2, 0, -1.8);
      const bCyl = new THREE.CylinderGeometry(0.45, 0.45, 2.2, 16, 1, true);
      this.beaconMat = new THREE.LineBasicMaterial({ color: 0x38e2ff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending });
      const bMesh = new THREE.LineSegments(new THREE.EdgesGeometry(bCyl), this.beaconMat);
      bMesh.position.y = 1.1;
      this.beaconRing = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.025, 8, 48), new THREE.MeshBasicMaterial({ color: 0xffbe55, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending }));
      this.beaconRing.rotation.x = Math.PI / 2;
      this.beaconRing.position.y = 0.04;
      this.targetBeacon.add(bMesh, this.beaconRing);
      this.stageGroup.add(this.targetBeacon);

      // 连接上层小猫 MOSS意识核与下层 3D 战车的实时神经脐带光束
      this.umbilicalGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0.85, 0, -2.4, -3.2, 1.4], 3));
      this.umbilicalMat = new THREE.LineBasicMaterial({ color: 0xffbe55, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending });
      this.scene.add(new THREE.Line(this.umbilicalGeo, this.umbilicalMat));

      // 深空微粒星海
      const starPos = new Float32Array(360 * 3);
      for (let i = 0; i < 360; i++) {
        starPos[i * 3] = (Math.random() - 0.5) * 58;
        starPos[i * 3 + 1] = (Math.random() - 0.5) * 36;
        starPos[i * 3 + 2] = -6 - Math.random() * 34;
      }
      const starGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(starPos, 3));
      this.scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({
        map: this.sparkTex, color: 0xffe0a3, size: 0.17, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false,
      })));
    }

    setCameraView(mode) {
      const spec = CAM_VIEWS[mode] || CAM_VIEWS.core;
      this.viewMode = mode;
      this.camTgt.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      this.lookTgt.set(spec.look[0], spec.look[1], spec.look[2]);
      this.fovTgt = spec.fov;
      this.zoomOffset = 0;
    }

    setSpectrum(name) {
      const sp = SPECTRA[name];
      if (!sp) return;
      this.spectrum = name;
      this.heartMat.color.setHex(sp.heart);
      this.crystalMat.color.setHex(sp.core);
      this.crystalMat.emissive.setHex(sp.emissive);
      this.crystalEdgeMat.color.setHex(sp.edge);
      this.synapseLineMat.color.setHex(sp.synapse);
      this.somaMat.color.setHex(sp.soma);
      this.pulseMat.color.setHex(sp.pulse);
      this.shellSurfaceMat.color.setHex(sp.shell);
      this.shellSurfaceMat.emissive.setHex(sp.emissive);
      this.shellBorderMat.color.setHex(sp.shellEdge);
      this.ringMainMat.color.setHex(sp.ringMain);
      this.ringSubMat.color.setHex(sp.ringSub);
      this.coreLight.color.setHex(sp.core);
      this.umbilicalMat.color.setHex(sp.ringMain);
      this.pulseBoost = 1.0;
    }

    setExpand(val) {
      this.targetExpand = clamp(Number(val) || 0, 0, 1);
    }

    setTelemetry(t) {
      if (!t) return;
      if (typeof t.wheelLeftMms === 'number') this.telemetry.wheelLeftMms = t.wheelLeftMms;
      if (typeof t.wheelRightMms === 'number') this.telemetry.wheelRightMms = t.wheelRightMms;
      if (typeof t.bearingDeg === 'number') this.telemetry.bearingDeg = t.bearingDeg;
      if (typeof t.distanceM === 'number' && t.distanceM > 0) this.telemetry.distanceM = t.distanceM;
      if (t.imu) {
        this.telemetry.rollDeg = Number(t.imu.roll) || 0;
        this.telemetry.pitchDeg = Number(t.imu.pitch) || 0;
      }
    }

    setRoverState(state, bearingDeg) {
      this.roverState = state || 'idle';
      if (typeof bearingDeg === 'number') this.telemetry.bearingDeg = bearingDeg;
      if (state === 'searching') {
        this.setSpectrum('cyan');
        this.setExpand(0.65);
        this.roverConeMat.color.setHex(0x38e2ff);
        this.beaconMat.color.setHex(0x38e2ff);
      } else if (state === 'locked' || state === 'approaching') {
        this.setSpectrum('crimson');
        this.setExpand(0.82);
        this.roverConeMat.color.setHex(0xff4d5e);
        this.beaconMat.color.setHex(0xff4d5e);
      } else if (state === 'arrived') {
        this.setSpectrum('amber');
        this.setExpand(0.92);
        this.roverConeMat.color.setHex(0xffbe55);
        this.beaconMat.color.setHex(0x34d899);
        this.pulseBoost = 1.5;
      } else {
        this.setSpectrum('amber');
        this.setExpand(0.20);
        this.roverConeMat.color.setHex(0x38e2ff);
        this.beaconMat.color.setHex(0x38e2ff);
      }
    }

    triggerBurst() { this.pulseBoost = 1.4; }

    _bindEvents() {
      this._onResize = () => {
        const w = window.innerWidth, h = window.innerHeight;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h, false);
        if (this.composer) this.composer.setSize(w, h);
      };
      window.addEventListener('resize', this._onResize);

      this._onVis = () => { this.hidden = document.hidden; };
      document.addEventListener('visibilitychange', this._onVis);

      this.canvas.addEventListener('pointerdown', (e) => {
        this.pointer.down = true;
        this.pointer.x = e.clientX;
        this.pointer.y = e.clientY;
      });
      window.addEventListener('pointerup', () => { this.pointer.down = false; });
      window.addEventListener('pointermove', (e) => {
        this.mouse.x = (e.clientX / window.innerWidth - 0.5) * 2;
        this.mouse.y = (e.clientY / window.innerHeight - 0.5) * 2;
        document.documentElement.style.setProperty('--ux', `${(-this.mouse.x * 10).toFixed(1)}px`);
        document.documentElement.style.setProperty('--uy', `${(-this.mouse.y * 7).toFixed(1)}px`);
        if (!this.pointer.down) return;
        const dx = e.clientX - this.pointer.x;
        const dy = e.clientY - this.pointer.y;
        this.pointer.x = e.clientX;
        this.pointer.y = e.clientY;
        this.pointer.targetRotY += dx * 0.0055;
        this.pointer.targetRotX = clamp(this.pointer.targetRotX + dy * 0.0055, -0.75, 0.75);
      });
      this.canvas.addEventListener('wheel', (e) => {
        this.zoomOffset = clamp(this.zoomOffset + e.deltaY * 0.008, -4.5, 6.0);
      }, { passive: true });
    }

    _animate() {
      if (this.disposed) return;
      requestAnimationFrame(() => this._animate());
      if (this.hidden) return;

      const dt = Math.min(this.clock.getDelta(), 0.05);
      const t = this.clock.elapsedTime;

      // 三机位丝滑飞越 + 鼠标三维视差
      const camK = Math.min(1, dt * 3.4);
      const mobileExtraZ = window.innerWidth < 768 ? 4.2 : 0;
      this.camCur.lerp(this.camTgt, camK);
      this.lookCur.lerp(this.lookTgt, camK);
      this.fovCur = lerp(this.fovCur, this.fovTgt, camK);
      if (Math.abs(this.camera.fov - this.fovCur) > 0.05) {
        this.camera.fov = this.fovCur;
        this.camera.updateProjectionMatrix();
      }

      this.camera.position.set(
        this.camCur.x + this.mouse.x * 1.15,
        this.camCur.y - this.mouse.y * 0.75,
        this.camCur.z + this.zoomOffset + mobileExtraZ
      );
      this.camera.lookAt(this.lookCur.x + this.mouse.x * 0.35, this.lookCur.y - this.mouse.y * 0.25, this.lookCur.z);

      this.currentExpand = lerp(this.currentExpand, this.targetExpand, Math.min(1, dt * 3.8));
      this.pulseBoost = Math.max(0, this.pulseBoost - dt * 1.2);

      const speedNorm = clamp((Math.abs(this.telemetry.wheelLeftMms) + Math.abs(this.telemetry.wheelRightMms)) / 700, 0, 1.4);
      if (!this.pointer.down) {
        const spin = (this.roverState === 'searching' ? 0.34 : this.roverState === 'locked' ? 0.50 : 0.16) + speedNorm * 0.22;
        this.pointer.targetRotY += dt * spin;
      }
      this.pointer.rotX = lerp(this.pointer.rotX, this.pointer.targetRotX, 0.08);
      this.pointer.rotY = lerp(this.pointer.rotY, this.pointer.targetRotY, 0.08);
      this.coreRoot.rotation.set(this.pointer.rotX, this.pointer.rotY, 0);

      const br = 1 + Math.sin(t * 2.1) * 0.04 + this.pulseBoost * 0.12;
      this.heartMesh.scale.setScalar(br);
      this.crystalMesh.rotation.y += dt * 0.32;
      this.crystalEdges.rotation.y += dt * 0.32;

      const somaArr = this.somaGeo.attributes.position.array;
      for (let i = 0; i < this.neuronNodes.length; i++) {
        const nd = this.neuronNodes[i];
        const mul = 1 + this.currentExpand * (0.14 + nd.shell * 0.16) + Math.sin(t * 1.6 + i * 0.35) * 0.024;
        nd.cur.copy(nd.base).multiplyScalar(mul);
        somaArr[i * 3] = nd.cur.x; somaArr[i * 3 + 1] = nd.cur.y; somaArr[i * 3 + 2] = nd.cur.z;
      }
      this.somaGeo.attributes.position.needsUpdate = true;

      const lineArr = this.synapseLineGeo.attributes.position.array;
      for (let e = 0; e < this.edgePairs.length; e++) {
        const a = this.neuronNodes[this.edgePairs[e][0]].cur;
        const b = this.neuronNodes[this.edgePairs[e][1]].cur;
        const idx = e * 6;
        lineArr[idx] = a.x; lineArr[idx + 1] = a.y; lineArr[idx + 2] = a.z;
        lineArr[idx + 3] = b.x; lineArr[idx + 4] = b.y; lineArr[idx + 5] = b.z;
      }
      this.synapseLineGeo.attributes.position.needsUpdate = true;

      const pArr = this.pulseGeo.attributes.position.array;
      const spdMul = (this.roverState === 'searching' || this.roverState === 'locked' ? 1.85 : 1.0) + speedNorm * 0.65;
      for (let pi = 0; pi < this.pulseCount; pi++) {
        const ps = this.pulseStates[pi];
        ps.t += dt * ps.speed * spdMul;
        if (ps.t >= 1) { ps.t = 0; ps.edgeIdx = (ps.edgeIdx + 17) % Math.max(1, this.edgePairs.length); }
        const pair = this.edgePairs[ps.edgeIdx];
        if (!pair) continue;
        const a = this.neuronNodes[pair[0]].cur;
        const b = this.neuronNodes[pair[1]].cur;
        pArr[pi * 3] = lerp(a.x, b.x, ps.t);
        pArr[pi * 3 + 1] = lerp(a.y, b.y, ps.t);
        pArr[pi * 3 + 2] = lerp(a.z, b.z, ps.t);
      }
      this.pulseGeo.attributes.position.needsUpdate = true;

      for (let i = 0; i < this.cortexShells.length; i++) {
        const cs = this.cortexShells[i];
        cs.holder.position.copy(cs.dir).multiplyScalar(this.currentExpand * 1.35 + Math.sin(t * 1.4 + cs.phase) * 0.07);
      }
      for (let i = 0; i < this.astroRings.length; i++) {
        const rg = this.astroRings[i];
        rg.rotation.z += dt * rg.userData.spd * (1 + this.currentExpand * 0.8 + speedNorm * 0.8);
      }

      // 下层 3D 孪生战车真实空间位移与转向动画！
      const scanActive = this.roverState === 'searching' || this.roverState === 'locked' || this.roverState === 'approaching';
      this.radarSweepMat.opacity = lerp(this.radarSweepMat.opacity, scanActive ? 0.16 : 0.0, 0.08);
      this.radarSweep.rotation.z -= dt * (this.roverState === 'searching' ? 2.2 : 1.0);

      const distNorm = clamp((3.4 - clamp(this.telemetry.distanceM, 0.45, 3.4)) / 2.95, 0, 1);
      const startX = -2.8, startZ = 1.75;
      const endX = 0.65, endZ = 0.05;
      const parkedAtStart = this.roverState === 'idle' || this.roverState === 'stopped';
      const wantX = parkedAtStart ? startX : lerp(startX, endX, distNorm);
      const wantZ = parkedAtStart ? startZ : lerp(startZ, endZ, distNorm);
      this.roverNode.position.x = lerp(this.roverNode.position.x, wantX, 0.08);
      this.roverNode.position.z = lerp(this.roverNode.position.z, wantZ, 0.08);

      const targetAngle = Math.atan2(-(this.targetBeacon.position.z - this.roverNode.position.z), this.targetBeacon.position.x - this.roverNode.position.x);
      if (this.roverState === 'searching') {
        this.roverNode.rotation.y += dt * 1.8;
      } else {
        this.roverNode.rotation.y = lerp(this.roverNode.rotation.y, targetAngle, 0.1);
      }

      const wheelSpin = (this.roverState === 'searching' || this.roverState === 'locked' || this.roverState === 'approaching') ? 4.2 : 0;
      this.roverWheels.forEach((w) => { w.rotation.z -= dt * wheelSpin; });
      this.beaconRing.scale.setScalar(1 + Math.sin(t * 3.8) * 0.10);

      // 更新神经脐带光束顶点（上连主核，下连移动中的 3D 战车）
      const uArr = this.umbilicalGeo.attributes.position.array;
      uArr[0] = 0; uArr[1] = 0.85; uArr[2] = 0;
      uArr[3] = this.roverNode.position.x;
      uArr[4] = -3.75 + 0.85;
      uArr[5] = this.roverNode.position.z;
      this.umbilicalGeo.attributes.position.needsUpdate = true;

      if (this.composer) this.composer.render();
      else this.renderer.render(this.scene, this.camera);
    }

    dispose() {
      this.disposed = true;
      window.removeEventListener('resize', this._onResize);
      document.removeEventListener('visibilitychange', this._onVis);
      this.renderer.dispose();
    }
  }

  root.JarvisBountyCore = JarvisBountyCore;
})(window);
