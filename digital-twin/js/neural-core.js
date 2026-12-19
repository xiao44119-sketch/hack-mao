/**
 * hack-mao · 数字孪生神经元引擎
 * 纯 Canvas 2D 零依赖，模拟漫威暖金琥珀立体神经元全息球。
 * 三光谱(amber/cyan/crimson) + 神经活性 + 情绪脉冲 + 突触脉冲光子。
 * 与松果 CAM 板端状态桥接：轮询 /status 或接收自定义事件。
 */
(function () {
  'use strict';

  const canvas = document.getElementById('neural');
  const ctx = canvas.getContext('2d', { alpha: false });
  let W = 0, H = 0, DPR = 1;

  const SPECTRUM = {
    amber:   { core: [255, 170, 40],  glow: [255, 210, 122], name: '琥珀' },
    cyan:    { core: [40, 220, 255],  glow: [150, 240, 255], name: '冰青' },
    crimson: { core: [255, 60, 70],   glow: [255, 150, 120], name: '赤金' },
  };
  const MOOD_SPEC = {
    idle: 'amber', listening: 'cyan', thinking: 'amber', excited: 'crimson',
  };
  const MOOD_NAME = {
    idle: '待机', listening: '聆听', thinking: '思考', excited: '兴奋',
  };

  const state = {
    spectrum: 'amber',
    mood: 'idle',
    activity: 55,
    head: 90,
    pulse: 0,          // 脉冲强度 0..1 衰减
    connected: false,
  };

  // ---- 神经元几何：球面分布的节点 + 连线 ----
  const NODES = 96;
  const nodes = [];
  for (let i = 0; i < NODES; i++) {
    // 斐波那契球面均匀分布
    const phi = Math.acos(1 - 2 * (i + 0.5) / NODES);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    nodes.push({
      x: Math.sin(phi) * Math.cos(theta),
      y: Math.sin(phi) * Math.sin(theta),
      z: Math.cos(phi),
      phase: Math.random() * Math.PI * 2,
      spd: 0.6 + Math.random() * 0.9,
    });
  }
  // 突触连线：就近连接
  const edges = [];
  for (let i = 0; i < NODES; i++) {
    let closest = -1, best = 1e9;
    for (let j = 0; j < NODES; j++) {
      if (i === j) continue;
      const d = (nodes[i].x-nodes[j].x)**2 + (nodes[i].y-nodes[j].y)**2 + (nodes[i].z-nodes[j].z)**2;
      if (d < best) { best = d; closest = j; }
    }
    if (closest >= 0) edges.push([i, closest]);
  }
  // 脉冲光子：沿连线跑
  const photons = [];
  for (let i = 0; i < 26; i++) {
    photons.push({ edge: Math.floor(Math.random()*edges.length), t: Math.random(), spd: 0.004 + Math.random()*0.008 });
  }

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = W * DPR; canvas.height = H * DPR;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  let rot = 0;

  function draw(now) {
    const t = now * 0.001;
    rot += 0.0016 + (state.activity / 100) * 0.0022;
    const spec = SPECTRUM[state.spectrum];
    const cx = W / 2, cy = H / 2;
    const R = Math.min(W, H) * 0.22 * (1 + state.pulse * 0.08);
    const boost = 1 + state.pulse * 0.9;

    // 背景：深空 + 径向辉光
    ctx.fillStyle = '#05070d';
    ctx.fillRect(0, 0, W, H);
    const bgGlow = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 3.2);
    bgGlow.addColorStop(0, rgba(spec.core, 0.10 * boost));
    bgGlow.addColorStop(0.5, rgba(spec.core, 0.03));
    bgGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bgGlow;
    ctx.fillRect(0, 0, W, H);

    // 旋转投影
    const cosR = Math.cos(rot), sinR = Math.sin(rot);
    const proj = nodes.map(n => {
      const x = n.x * cosR - n.z * sinR;
      const z = n.x * sinR + n.z * cosR;
      const scale = 1 + z * 0.32;             // 伪透视
      const breathe = 1 + Math.sin(t * n.spd + n.phase) * 0.02 + state.pulse * 0.05;
      return {
        sx: cx + x * R * scale * breathe,
        sy: cy + n.y * R * scale * breathe,
        z, scale, depth: (z + 1) / 2,
      };
    });

    // 突触连线（背面暗、正面亮）
    ctx.lineWidth = 1;
    for (const [a, b] of edges) {
      const pa = proj[a], pb = proj[b];
      const d = (pa.depth + pb.depth) / 2;
      ctx.strokeStyle = rgba(spec.core, (0.05 + d * 0.22) * boost);
      ctx.beginPath();
      ctx.moveTo(pa.sx, pa.sy);
      ctx.lineTo(pb.sx, pb.sy);
      ctx.stroke();
    }

    // 脉冲光子
    for (const ph of photons) {
      ph.t += ph.spd * (1 + state.activity / 100);
      if (ph.t > 1) ph.t -= 1;
      const [a, b] = edges[ph.edge];
      const pa = proj[a], pb = proj[b];
      const px = pa.sx + (pb.sx - pa.sx) * ph.t;
      const py = pa.sy + (pb.sy - pa.sy) * ph.t;
      ctx.fillStyle = rgba(spec.glow, 0.55 * boost);
      ctx.beginPath();
      ctx.arc(px, py, 1.6 + state.pulse * 1.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 节点
    for (let i = 0; i < proj.length; i++) {
      const p = proj[i];
      const twinkle = 0.5 + 0.5 * Math.sin(t * nodes[i].spd * 1.5 + nodes[i].phase);
      const r = (1 + p.depth * 2.2) * (1 + twinkle * 0.5 + state.pulse * 0.6);
      ctx.fillStyle = rgba(spec.glow, (0.25 + p.depth * 0.65) * boost);
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 内核晶核（高折射 multi-layer）
    const coreGrad = ctx.createRadialGradient(cx - R*0.15, cy - R*0.15, 0, cx, cy, R * 0.55);
    coreGrad.addColorStop(0, rgba(spec.glow, 0.95 * boost));
    coreGrad.addColorStop(0.35, rgba(spec.core, 0.55));
    coreGrad.addColorStop(1, rgba(spec.core, 0));
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.55 * (1 + state.pulse * 0.06), 0, Math.PI * 2);
    ctx.fill();

    // 星轨弧环（分段）
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot * 0.7);
    ctx.strokeStyle = rgba(spec.core, 0.28 * boost);
    ctx.lineWidth = 1.4;
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      ctx.ellipse(0, 0, R * (1.15 + k*0.12), R * (0.42 + k*0.06), k * 0.9, 0.2, 0.2 + Math.PI * (1.2 + k*0.15));
      ctx.stroke();
    }
    ctx.restore();

    // 食指激光束（excited 时）
    if (state.mood === 'excited') {
      ctx.strokeStyle = rgba(spec.glow, 0.5);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx + R*0.55, cy + R*0.2);
      ctx.lineTo(cx + R*2.4, cy + R*0.7);
      ctx.stroke();
    }

    // 脉冲衰减
    if (state.pulse > 0) state.pulse = Math.max(0, state.pulse - 0.012);

    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);

  // ---- UI 同步 ----
  const $ = id => document.getElementById(id);
  function syncUI() {
    $('mSpectrum').textContent = SPECTRUM[state.spectrum].name;
    $('mMood').textContent = MOOD_NAME[state.mood] || state.mood;
    $('mActivity').textContent = state.activity + '%';
    $('activityBar').style.width = state.activity + '%';
    $('mHead').textContent = state.head + '°';
    const dot = $('statusDot');
    dot.style.background = SPECTRUM[state.spectrum].core ? `rgb(${SPECTRUM[state.spectrum].core.join(',')})` : '';
    dot.style.boxShadow = `0 0 14px rgb(${SPECTRUM[state.spectrum].core.join(',')})`;
  }

  function applyStatus(s) {
    if (s.spectrum && SPECTRUM[s.spectrum]) state.spectrum = s.spectrum;
    if (s.mood) { state.mood = s.mood; if (MOOD_SPEC[s.mood]) state.spectrum = MOOD_SPEC[s.mood]; }
    if (typeof s.activity === 'number') state.activity = s.activity;
    if (typeof s.head === 'number') state.head = s.head;
    syncUI();
  }

  // ---- 板端桥接：轮询 /status（可改成 WebSocket）----
  const BOARD_STATUS_URL = window.BOARD_STATUS_URL || 'http://127.0.0.1:8000/status';
  async function pollBoard() {
    try {
      const r = await fetch(BOARD_STATUS_URL, { cache: 'no-store' });
      if (!r.ok) throw new Error('bad');
      const s = await r.json();
      if (s.ok) {
        applyStatus(s);
        if (!state.connected) {
          state.connected = true;
          $('linkState').textContent = '数字分身 · 已连接板端';
          $('linkState').classList.add('on');
        }
      }
    } catch (e) {
      if (state.connected) {
        state.connected = false;
        $('linkState').textContent = '数字分身 · 待连接';
        $('linkState').classList.remove('on');
      }
    }
  }
  setInterval(pollBoard, 1200);

  // ---- 本地模拟按钮（无板端也能演示）----
  document.querySelectorAll('.btn[data-mood]').forEach(btn => {
    btn.addEventListener('click', () => {
      const mood = btn.dataset.mood;
      state.mood = mood;
      state.spectrum = MOOD_SPEC[mood] || state.spectrum;
      state.activity = mood === 'excited' ? 92 : mood === 'thinking' ? 68 : mood === 'listening' ? 78 : 45;
      state.pulse = Math.max(state.pulse, 0.5);
      syncUI();
      // 若连着板端，同步动作过去
      fetch(`http://127.0.0.1:8000/set_mood`, {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({ mood })
      }).catch(()=>{});
    });
  });
  $('btnPulse').addEventListener('click', () => {
    state.pulse = 1;
    state.mood = 'excited';
    state.spectrum = 'crimson';
    syncUI();
    fetch(`http://127.0.0.1:8000/pulse`, {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ times: 5 })
    }).catch(()=>{});
  });

  // 允许外部 dispatch 自定义事件：window.dispatchEvent(new CustomEvent('jarvis',{detail:{...}}))
  window.addEventListener('jarvis', e => applyStatus(e.detail || {}));

  syncUI();
})();
