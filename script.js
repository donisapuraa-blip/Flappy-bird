/* ============================================================
   FLAPPY BIRD CLONE — script.js
   Struktur modular:
     CONFIG      → konstanta & tunable
     AudioEngine → efek suara via Web Audio API
     Renderer    → semua fungsi gambar canvas
     Game        → state machine & loop utama
     UI          → DOM & event listeners
   ============================================================ */

'use strict';

/* ────────────────────────────────────────────────────────────
   1. CONFIG
   ──────────────────────────────────────────────────────────── */
const CONFIG = {
  // Dimensi canvas (logika)
  W: 400,
  H: 600,

  // Burung
  BIRD_X: 90,
  BIRD_R: 18,           // radius kolisi
  GRAVITY: 0.45,
  JUMP_V: -8.5,
  MAX_FALL: 12,

  // Pipa
  PIPE_W: 58,
  PIPE_GAP: 160,        // jarak vertikal antar pipa
  PIPE_SPAWN: 240,      // jarak horizontal antar pasang pipa
  PIPE_MIN_H: 60,       // tinggi pipa minimum (dari atas/bawah)
  PIPE_SPEED_BASE: 2.4,

  // Tingkat kesulitan: [ambang_skor, multiplier_kecepatan, label, css_class]
  LEVELS: [
    { score: 0,  speed: 1.00, label: 'MUDAH',   cls: '' },
    { score: 10, speed: 1.30, label: 'SEDANG',  cls: 'medium' },
    { score: 25, speed: 1.65, label: 'SULIT',   cls: 'hard' },
    { score: 50, speed: 2.10, label: 'EKSTREM', cls: 'extreme' },
  ],

  // Background layers (parallax)
  BG_LAYERS: [
    { speed: 0.3, color: '#87CEEB' },   // langit
    { speed: 0.5, color: '#b0e0ff' },   // awan jauh
    { speed: 0.9, color: '#c8edff' },   // awan dekat
  ],

  // Ground
  GROUND_H: 80,
  GROUND_COLOR: '#5D8A3C',
  GRASS_COLOR: '#7ABF4D',
};

/* ────────────────────────────────────────────────────────────
   2. AUDIO ENGINE  (Web Audio API — tanpa file eksternal)
   ──────────────────────────────────────────────────────────── */
const AudioEngine = (() => {
  let ctx = null;

  // Buat AudioContext on-demand (menghindari autoplay policy)
  function init() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  }

  // Buat nada singkat dengan envelope
  function beep({ freq = 440, type = 'sine', dur = 0.1, vol = 0.3, detune = 0 } = {}) {
    if (!ctx) return;
    try {
      const osc  = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.type        = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      osc.detune.setValueAtTime(detune, ctx.currentTime);
      gain.gain.setValueAtTime(vol, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);

      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + dur);
    } catch (_) {}
  }

  return {
    init,

    /** Suara kepak sayap */
    flap() {
      beep({ freq: 520, type: 'triangle', dur: 0.08, vol: 0.2 });
    },

    /** Suara dapat poin */
    score() {
      beep({ freq: 880, type: 'sine', dur: 0.06, vol: 0.25 });
      setTimeout(() => beep({ freq: 1100, type: 'sine', dur: 0.1, vol: 0.2 }), 70);
    },

    /** Suara tabrakan / game over */
    hit() {
      beep({ freq: 200, type: 'sawtooth', dur: 0.18, vol: 0.4 });
      setTimeout(() => beep({ freq: 120, type: 'square', dur: 0.35, vol: 0.3 }), 90);
    },

    /** Suara menu */
    menuClick() {
      beep({ freq: 660, type: 'sine', dur: 0.1, vol: 0.2 });
    },
  };
})();

/* ────────────────────────────────────────────────────────────
   3. RENDERER
   ──────────────────────────────────────────────────────────── */
const Renderer = (() => {
  /** Gambat background langit + gradasi */
  function drawSky(ctx, W, H, groundH) {
    const grad = ctx.createLinearGradient(0, 0, 0, H - groundH);
    grad.addColorStop(0,    '#1a6fa8');
    grad.addColorStop(0.4,  '#3ea0d4');
    grad.addColorStop(1,    '#87CEEB');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H - groundH);
  }

  /** Gambat awan (posisi dikontrol dari state) */
  function drawClouds(ctx, clouds) {
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    for (const c of clouds) {
      drawCloud(ctx, c.x, c.y, c.r);
    }
  }

  function drawCloud(ctx, x, y, r) {
    ctx.beginPath();
    ctx.arc(x,       y,      r,      0, Math.PI * 2);
    ctx.arc(x + r,   y - r * 0.5, r * 0.75, 0, Math.PI * 2);
    ctx.arc(x - r,   y - r * 0.4, r * 0.6,  0, Math.PI * 2);
    ctx.arc(x + r*2, y,      r * 0.65, 0, Math.PI * 2);
    ctx.fill();
  }

  /** Gambat bintang (malam opsional — tidak dipakai, tapi tersedia) */
  function drawStars(ctx, stars) {
    ctx.fillStyle = '#fff';
    for (const s of stars) {
      ctx.globalAlpha = s.a;
      ctx.fillRect(s.x, s.y, s.size, s.size);
    }
    ctx.globalAlpha = 1;
  }

  /** Tanah dengan gradien & tekstur garis */
  function drawGround(ctx, W, H, groundH, scrollX) {
    const top = H - groundH;

    // Lapisan rumput
    ctx.fillStyle = CONFIG.GRASS_COLOR;
    ctx.fillRect(0, top, W, 16);

    // Tanah utama
    const gGrad = ctx.createLinearGradient(0, top + 16, 0, H);
    gGrad.addColorStop(0, '#8B6914');
    gGrad.addColorStop(1, '#5a3e0a');
    ctx.fillStyle = gGrad;
    ctx.fillRect(0, top + 16, W, groundH - 16);

    // Garis tekstur tanah (bergerak)
    ctx.strokeStyle = 'rgba(0,0,0,0.12)';
    ctx.lineWidth = 1;
    const stripeW = 40;
    const offset  = ((scrollX * 1.5) % stripeW + stripeW) % stripeW;
    for (let x = -stripeW + offset; x < W + stripeW; x += stripeW) {
      ctx.beginPath();
      ctx.moveTo(x, top + 16);
      ctx.lineTo(x + stripeW * 0.5, H);
      ctx.stroke();
    }

    // Garis batas atas tanah
    ctx.strokeStyle = '#4a7a28';
    ctx.lineWidth   = 2;
    ctx.beginPath();
    ctx.moveTo(0, top); ctx.lineTo(W, top);
    ctx.stroke();
  }

  /** Gambat satu pasang pipa */
  function drawPipe(ctx, pipe, W, H, groundH) {
    const pipeTop    = pipe.y;                          // bawah pipa atas
    const pipeBottom = pipe.y + CONFIG.PIPE_GAP;        // atas pipa bawah
    const gameH      = H - groundH;

    // Warna pipa
    const bodyGrad = ctx.createLinearGradient(pipe.x, 0, pipe.x + CONFIG.PIPE_W, 0);
    bodyGrad.addColorStop(0,    '#217a00');
    bodyGrad.addColorStop(0.35, '#39b800');
    bodyGrad.addColorStop(0.6,  '#2db000');
    bodyGrad.addColorStop(1,    '#155200');

    // ── Pipa Atas ──
    ctx.fillStyle = bodyGrad;
    ctx.fillRect(pipe.x, 0, CONFIG.PIPE_W, pipeTop);

    // Kepala pipa atas
    const capH = 20, capPad = 6;
    ctx.fillStyle = '#39b800';
    ctx.fillRect(pipe.x - capPad, pipeTop - capH, CONFIG.PIPE_W + capPad * 2, capH);

    // Highlight pipa atas
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(pipe.x + 6, 0, 10, pipeTop - capH);
    ctx.fillRect(pipe.x + 6, pipeTop - capH, 10, capH);

    // Tepi pipa atas
    ctx.strokeStyle = '#155200';
    ctx.lineWidth = 2;
    ctx.strokeRect(pipe.x - capPad, pipeTop - capH, CONFIG.PIPE_W + capPad * 2, capH);
    ctx.strokeRect(pipe.x, 0, CONFIG.PIPE_W, pipeTop - capH);

    // ── Pipa Bawah ──
    ctx.fillStyle = bodyGrad;
    ctx.fillRect(pipe.x, pipeBottom, CONFIG.PIPE_W, gameH - pipeBottom);

    // Kepala pipa bawah
    ctx.fillStyle = '#39b800';
    ctx.fillRect(pipe.x - capPad, pipeBottom, CONFIG.PIPE_W + capPad * 2, capH);

    // Highlight pipa bawah
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(pipe.x + 6, pipeBottom + capH, 10, gameH - pipeBottom - capH);
    ctx.fillRect(pipe.x + 6, pipeBottom, 10, capH);

    ctx.strokeStyle = '#155200';
    ctx.lineWidth = 2;
    ctx.strokeRect(pipe.x - capPad, pipeBottom, CONFIG.PIPE_W + capPad * 2, capH);
    ctx.strokeRect(pipe.x, pipeBottom + capH, CONFIG.PIPE_W, gameH - pipeBottom - capH);
  }

  /** Gambat burung dengan sayap animasi */
  function drawBird(ctx, bird, tick) {
    const { x, y, angle, wingPhase } = bird;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // ── Bayangan ──
    ctx.fillStyle = 'rgba(0,0,0,0.15)';
    ctx.beginPath();
    ctx.ellipse(3, 6, 14, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    // ── Badan ──
    const bodyGrad = ctx.createRadialGradient(-4, -4, 2, 0, 0, 20);
    bodyGrad.addColorStop(0, '#FFE600');
    bodyGrad.addColorStop(0.6, '#FFC800');
    bodyGrad.addColorStop(1, '#e69500');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, 18, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    // ── Sayap (animasi naik-turun) ──
    const wingY = Math.sin(wingPhase) * 6;
    ctx.fillStyle = '#e09000';
    ctx.beginPath();
    ctx.ellipse(-4, wingY - 4, 11, 6, -0.5, 0, Math.PI * 2);
    ctx.fill();

    // ── Mata ──
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(7, -5, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#1a1a1a';
    ctx.beginPath();
    ctx.arc(9, -5, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // Kilap mata
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(10, -6.5, 1.2, 0, Math.PI * 2);
    ctx.fill();

    // ── Paruh ──
    ctx.fillStyle = '#FF7F00';
    ctx.beginPath();
    ctx.moveTo(14,  -2);
    ctx.lineTo(24,   1);
    ctx.lineTo(14,   4);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  /** Partikel skor (+1 melayang ke atas) */
  function drawParticles(ctx, particles) {
    for (const p of particles) {
      ctx.globalAlpha = p.life;
      ctx.fillStyle   = '#FFE600';
      ctx.font        = `bold ${Math.round(p.size)}px sans-serif`;
      ctx.textAlign   = 'center';
      ctx.fillText('+1', p.x, p.y);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign   = 'left';
  }

  /** Flash layar putih saat tabrakan */
  function drawHitFlash(ctx, W, H, alpha) {
    if (alpha <= 0) return;
    ctx.fillStyle = `rgba(255,50,50,${alpha})`;
    ctx.fillRect(0, 0, W, H);
  }

  return { drawSky, drawClouds, drawGround, drawPipe, drawBird, drawParticles, drawHitFlash };
})();

/* ────────────────────────────────────────────────────────────
   4. GAME  (state machine)
   State: 'menu' | 'ready' | 'playing' | 'dead'
   ──────────────────────────────────────────────────────────── */
const Game = (() => {
  // ── Elemen DOM ──
  const canvas     = document.getElementById('gameCanvas');
  const ctx        = canvas.getContext('2d');
  const logoCanvas = document.getElementById('logoCanvas');
  const logoCtx    = logoCanvas.getContext('2d');

  // ── State ──
  let state   = 'menu';
  let score   = 0;
  let best    = parseInt(localStorage.getItem('flappy_best') || '0', 10);
  let tick    = 0;
  let scrollX = 0;   // global scroll untuk efek paralaks

  // ── Entitas ──
  let bird, pipes, clouds, particles;
  let hitFlashAlpha  = 0;
  let levelIdx       = 0;

  // ── Konstanta layout ──
  let W, H, GROUND_H, GAME_H;

  /* ── Setup ukuran canvas responsif ── */
  function resize() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Pertahankan rasio 2:3 (400x600) namun sesuaikan ke layar
    let cw = Math.min(vw, 480);
    let ch = Math.round(cw * 1.5);
    if (ch > vh) { ch = vh; cw = Math.round(ch / 1.5); }

    canvas.style.width  = cw + 'px';
    canvas.style.height = ch + 'px';
    canvas.width        = CONFIG.W;
    canvas.height       = CONFIG.H;

    W       = CONFIG.W;
    H       = CONFIG.H;
    GROUND_H = CONFIG.GROUND_H;
    GAME_H   = H - GROUND_H;
  }

  /* ── Inisialisasi entitas game ── */
  function initEntities() {
    bird = {
      x: CONFIG.BIRD_X,
      y: GAME_H * 0.45,
      vy: 0,
      angle: 0,
      wingPhase: 0,
      dead: false,
    };

    pipes = [];
    particles = [];
    score    = 0;
    tick     = 0;
    levelIdx = 0;
    hitFlashAlpha = 0;

    // Spawn pipa awal (mulai dari kanan layar)
    spawnPipe(W + 60);
    spawnPipe(W + 60 + CONFIG.PIPE_SPAWN);
  }

  /* ── Spawn pipa baru ── */
  function spawnPipe(x) {
    const minY  = CONFIG.PIPE_MIN_H;
    const maxY  = GAME_H - CONFIG.PIPE_MIN_H - CONFIG.PIPE_GAP;
    const y     = minY + Math.random() * (maxY - minY);
    pipes.push({ x, y, scored: false });
  }

  /* ── Hitung level berdasarkan skor ── */
  function getCurrentLevel() {
    let lv = CONFIG.LEVELS[0];
    for (const l of CONFIG.LEVELS) {
      if (score >= l.score) lv = l;
    }
    return lv;
  }

  /* ── Kecepatan pipa saat ini ── */
  function pipeSpeed() {
    return CONFIG.PIPE_SPEED_BASE * getCurrentLevel().speed;
  }

  /* ── Burung melompat ── */
  function jump() {
    if (state === 'ready') {
      state = 'playing';
      UI.showHUD();
    }
    if (state !== 'playing') return;
    bird.vy = CONFIG.JUMP_V;
    AudioEngine.flap();
  }

  /* ── Inisialisasi awan ── */
  function initClouds() {
    clouds = [];
    for (let i = 0; i < 5; i++) {
      clouds.push({
        x: Math.random() * W,
        y: 30 + Math.random() * (GAME_H * 0.4),
        r: 18 + Math.random() * 22,
        speed: 0.3 + Math.random() * 0.4,
      });
    }
  }

  /* ── Update logika per frame ── */
  function update() {
    tick++;
    scrollX -= pipeSpeed() * 0.5;

    // Update awan (loop kanan ke kiri)
    for (const c of clouds) {
      c.x -= c.speed;
      if (c.x + c.r * 3 < 0) {
        c.x = W + c.r * 2;
        c.y = 30 + Math.random() * (GAME_H * 0.4);
        c.r = 18 + Math.random() * 22;
      }
    }

    if (state === 'ready') {
      // Burung melayang naik-turun di layar ready
      bird.y     = GAME_H * 0.45 + Math.sin(tick * 0.04) * 12;
      bird.angle = Math.sin(tick * 0.04) * 0.12;
      bird.wingPhase += 0.22;
      return;
    }

    if (state !== 'playing') return;

    // ── Fisika burung ──
    bird.vy = Math.min(bird.vy + CONFIG.GRAVITY, CONFIG.MAX_FALL);
    bird.y += bird.vy;

    // Rotasi: menukik saat jatuh, lurus saat naik
    const targetAngle = bird.vy > 0
      ? Math.min(bird.vy * 0.06, Math.PI / 2.5)
      : Math.max(bird.vy * 0.06, -0.4);
    bird.angle += (targetAngle - bird.angle) * 0.18;

    // Animasi sayap (lebih cepat saat naik)
    bird.wingPhase += bird.vy < 0 ? 0.4 : 0.18;

    // ── Batas atas layar ──
    if (bird.y - CONFIG.BIRD_R < 0) {
      bird.y  = CONFIG.BIRD_R;
      bird.vy = 0;
    }

    // ── Collision: tanah ──
    if (bird.y + CONFIG.BIRD_R >= GAME_H) {
      bird.y = GAME_H - CONFIG.BIRD_R;
      triggerDeath();
      return;
    }

    // ── Update pipa ──
    const speed = pipeSpeed();
    for (const p of pipes) {
      p.x -= speed;

      // Skor: burung melewati pipa
      if (!p.scored && bird.x > p.x + CONFIG.PIPE_W) {
        p.scored = true;
        score++;
        AudioEngine.score();
        UI.updateScore(score);
        updateLevel();

        // Partikel +1
        particles.push({
          x: bird.x, y: bird.y - 20,
          vy: -1.5,
          life: 1, size: 20,
        });
      }

      // Collision: pipa
      if (checkPipeCollision(bird, p)) {
        triggerDeath();
        return;
      }
    }

    // Hapus pipa yang sudah keluar layar & spawn yang baru
    if (pipes.length > 0 && pipes[0].x + CONFIG.PIPE_W < 0) {
      pipes.shift();
    }
    if (pipes.length === 0 || pipes[pipes.length - 1].x < W - CONFIG.PIPE_SPAWN) {
      spawnPipe(W + 10);
    }

    // ── Update partikel ──
    for (const p of particles) {
      p.y    += p.vy;
      p.life -= 0.025;
      p.size  = Math.max(10, p.size - 0.2);
    }
    particles = particles.filter(p => p.life > 0);

    // ── Flash memudar ──
    if (hitFlashAlpha > 0) hitFlashAlpha -= 0.04;
  }

  /* ── Deteksi tabrakan burung & pipa (lingkaran–AABB) ── */
  function checkPipeCollision(bird, pipe) {
    const bx = bird.x;
    const by = bird.y;
    const r  = CONFIG.BIRD_R - 3;  // sedikit toleransi

    const pLeft  = pipe.x;
    const pRight = pipe.x + CONFIG.PIPE_W;
    const gapTop = pipe.y;
    const gapBot = pipe.y + CONFIG.PIPE_GAP;

    // Hanya cek jika burung berada pada rentang X pipa
    if (bx + r < pLeft || bx - r > pRight) return false;

    // Apakah burung di dalam gap? Jika tidak → nabrak
    if (by - r >= gapTop && by + r <= gapBot) return false;

    return true;
  }

  /* ── Trigger kematian ── */
  function triggerDeath() {
    if (bird.dead) return;
    bird.dead    = true;
    state        = 'dead';
    hitFlashAlpha = 0.65;
    AudioEngine.hit();

    // Simpan best score
    if (score > best) {
      best = score;
      localStorage.setItem('flappy_best', best);
    }

    // Tampilkan game over setelah jeda singkat
    setTimeout(() => UI.showGameOver(score, best, getCurrentLevel()), 700);
  }

  /* ── Update badge level ── */
  function updateLevel() {
    const lv  = getCurrentLevel();
    const idx = CONFIG.LEVELS.indexOf(lv);
    if (idx !== levelIdx) {
      levelIdx = idx;
      UI.updateLevel(lv);
    }
  }

  /* ── Render frame ── */
  function render() {
    ctx.clearRect(0, 0, W, H);

    // Langit
    Renderer.drawSky(ctx, W, H, GROUND_H);

    // Awan
    Renderer.drawClouds(ctx, clouds);

    // Pipa
    for (const p of pipes) {
      Renderer.drawPipe(ctx, p, W, H, GROUND_H);
    }

    // Tanah
    Renderer.drawGround(ctx, W, H, GROUND_H, scrollX);

    // Partikel
    Renderer.drawParticles(ctx, particles);

    // Burung
    Renderer.drawBird(ctx, bird, tick);

    // Flash
    Renderer.drawHitFlash(ctx, W, H, hitFlashAlpha);
  }

  /* ── Loop utama ── */
  let rafId = null;
  function loop() {
    update();
    render();
    rafId = requestAnimationFrame(loop);
  }

  /* ── Mulai game (setelah menu) ── */
  function start() {
    resize();
    initClouds();
    initEntities();
    state = 'ready';
    UI.showTapHint();
    if (rafId) cancelAnimationFrame(rafId);
    loop();
  }

  /* ── Restart ── */
  function restart() {
    UI.hideScreens();
    initEntities();
    state = 'ready';
    UI.showTapHint();
    UI.updateScore(0);
    UI.updateLevel(CONFIG.LEVELS[0]);
  }

  /* ── Gambat logo di canvas menu ── */
  function drawLogo() {
    const lc = logoCanvas;
    const lx = logoCtx;
    lc.width = 220; lc.height = 72;

    lx.fillStyle = 'transparent';
    lx.clearRect(0, 0, lc.width, lc.height);

    // FLAPPY
    lx.font         = 'bold 32px sans-serif';
    lx.textAlign    = 'center';
    lx.textBaseline = 'middle';

    lx.fillStyle = '#1a1a1a';
    lx.fillText('FLAPPY', lc.width / 2 + 2, 24 + 2);

    const g1 = lx.createLinearGradient(0, 8, 0, 40);
    g1.addColorStop(0, '#FFE600');
    g1.addColorStop(1, '#ff9900');
    lx.fillStyle = g1;
    lx.fillText('FLAPPY', lc.width / 2, 24);

    // BIRD
    lx.font         = 'bold 28px sans-serif';
    lx.fillStyle    = '#1a1a1a';
    lx.fillText('BIRD', lc.width / 2 + 2, 54 + 2);

    const g2 = lx.createLinearGradient(0, 40, 0, 70);
    g2.addColorStop(0, '#39FF14');
    g2.addColorStop(1, '#00cc00');
    lx.fillStyle = g2;
    lx.fillText('BIRD', lc.width / 2, 54);
  }

  return { start, restart, jump, best: () => best, drawLogo };
})();

/* ────────────────────────────────────────────────────────────
   5. UI  (DOM management & event listeners)
   ──────────────────────────────────────────────────────────── */
const UI = (() => {
  // Elemen
  const screenMenu     = document.getElementById('screen-menu');
  const screenGameover = document.getElementById('screen-gameover');
  const hud            = document.getElementById('hud');
  const hudScore       = document.getElementById('hud-score');
  const hudDiff        = document.getElementById('hud-diff');
  const tapHint        = document.getElementById('tap-hint');
  const menuBest       = document.getElementById('menu-best');
  const goScore        = document.getElementById('go-score');
  const goBest         = document.getElementById('go-best');
  const diffBadge      = document.getElementById('difficulty-badge');

  const btnStart   = document.getElementById('btn-start');
  const btnRestart = document.getElementById('btn-restart');
  const btnMenu    = document.getElementById('btn-menu');

  /* ── Tampilkan HUD skor saat mulai bermain ── */
  function showHUD() {
    hud.classList.remove('hidden');
    tapHint.classList.add('hidden');
  }

  /* ── Tampilkan petunjuk tap ── */
  function showTapHint() {
    tapHint.classList.remove('hidden');
    hud.classList.remove('hidden');
    hudScore.textContent = '0';
  }

  /* ── Update skor HUD ── */
  function updateScore(n) {
    hudScore.textContent = n;

    // Animasi kilat skor
    hudScore.style.transform = 'scale(1.4)';
    setTimeout(() => { hudScore.style.transform = 'scale(1)'; }, 120);
  }

  /* ── Update label level ── */
  function updateLevel(lv) {
    hudDiff.textContent = lv.label;
    hudDiff.className   = 'hud-diff ' + lv.cls;
  }

  /* ── Tampilkan layar Game Over ── */
  function showGameOver(score, best, lv) {
    goScore.textContent = score;
    goBest.textContent  = best;
    diffBadge.textContent = lv.label;
    diffBadge.className   = 'diff-badge ' + lv.cls;
    hud.classList.add('hidden');
    screenGameover.classList.add('active');
  }

  /* ── Sembunyikan semua layar overlay ── */
  function hideScreens() {
    screenMenu.classList.remove('active');
    screenGameover.classList.remove('active');
  }

  /* ── Event listeners tombol ── */
  btnStart.addEventListener('click', () => {
    AudioEngine.init();
    AudioEngine.menuClick();
    screenMenu.classList.remove('active');
    Game.start();
  });

  btnRestart.addEventListener('click', () => {
    AudioEngine.init();
    AudioEngine.menuClick();
    Game.restart();
  });

  btnMenu.addEventListener('click', () => {
    AudioEngine.init();
    AudioEngine.menuClick();
    hideScreens();
    screenMenu.classList.add('active');
    menuBest.textContent = Game.best();
    hud.classList.add('hidden');
    tapHint.classList.add('hidden');
  });

  /* ── Input: Space, klik canvas, sentuh layar ── */
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.key === ' ') {
      e.preventDefault();
      AudioEngine.init();
      Game.jump();
    }
  });

  document.getElementById('gameCanvas').addEventListener('click', (e) => {
    AudioEngine.init();
    Game.jump();
  });

  document.getElementById('gameCanvas').addEventListener('touchstart', (e) => {
    e.preventDefault();
    AudioEngine.init();
    Game.jump();
  }, { passive: false });

  /* ── Resize responsif ── */
  window.addEventListener('resize', () => {
    const canvas = document.getElementById('gameCanvas');
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let cw = Math.min(vw, 480);
    let ch = Math.round(cw * 1.5);
    if (ch > vh) { ch = vh; cw = Math.round(ch / 1.5); }
    canvas.style.width  = cw + 'px';
    canvas.style.height = ch + 'px';
  });

  return { showHUD, showTapHint, updateScore, updateLevel, showGameOver, hideScreens };
})();

/* ────────────────────────────────────────────────────────────
   6. INIT  — jalankan saat halaman siap
   ──────────────────────────────────────────────────────────── */
(function init() {
  // Gambar logo di menu
  Game.drawLogo();

  // Tampilkan best score di menu
  document.getElementById('menu-best').textContent = Game.best();

  // Resize awal
  window.dispatchEvent(new Event('resize'));
})();
