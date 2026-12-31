(() => {
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const scoreEl = document.getElementById("scoreVal");
  const waveEl = document.getElementById("waveVal");
  const hpEl = document.getElementById("hpVal");
  const bestEl = document.getElementById("bestVal");
  const muteBtn = document.getElementById("muteBtn");
  const overlay = document.getElementById("overlay");
  const ovTitle = document.getElementById("ovTitle");
  const ovSub = document.getElementById("ovSub");
  const playBtn = document.getElementById("playBtn");
  const adBtn = document.getElementById("adBtn");

  const THUMB_MODE = new URLSearchParams(location.search).get("thumb") === "1";

  let W = 1280, H = 720, dpr = 1;
  let state = "menu";
  let score = 0, wave = 1, best = 0;
  let muted = false;
  let audioCtx = null;

  try { best = parseInt(localStorage.getItem("biplane_ace_best") || "0", 10) || 0; } catch (_) {}
  bestEl.textContent = String(best);

  function saveBest() {
    if (score > best) {
      best = score;
      bestEl.textContent = String(best);
      try { localStorage.setItem("biplane_ace_best", String(best)); } catch (_) {}
    }
  }

  function initAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
  }

  function sfx(type) {
    if (muted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    if (type === "shoot") {
      osc.type = "square";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.07);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.start(now); osc.stop(now + 0.08);
    } else if (type === "boom") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(36, now + 0.24);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.start(now); osc.stop(now + 0.26);
    } else if (type === "pickup") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.setValueAtTime(780, now + 0.07);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.start(now); osc.stop(now + 0.19);
    } else if (type === "roll") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(300, now);
      osc.frequency.exponentialRampToValueAtTime(640, now + 0.16);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.start(now); osc.stop(now + 0.19);
    }
  }

  const keys = { up: false, down: false, fire: false };
  const player = { x: 180, y: 360, vy: 0, hp: 5, maxHp: 5, fireCd: 0, rollTimer: 0, rollCd: 0, invuln: 0, spreadTimer: 0, pitch: 0 };
  let bullets = [], eBullets = [], enemies = [], particles = [], clouds = [], pickups = [];
  let spawnTimer = 0, waveKills = 0, shake = 0, elapsed = 0, usedAd = false;

  function initClouds() {
    clouds = [];
    for (let i = 0; i < 14; i++) {
      clouds.push({
        x: Math.random() * W,
        y: 60 + Math.random() * (H - 180),
        r: 28 + Math.random() * 52,
        speed: 32 + Math.random() * 58,
        alpha: 0.14 + Math.random() * 0.2
      });
    }
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth || window.innerWidth || 1280;
    H = canvas.clientHeight || window.innerHeight || 720;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    player.x = Math.max(90, Math.min(200, W * 0.16));
    player.y = Math.max(60, Math.min(H - 60, player.y));
  }

  function spawnParticles(x, y, color, count, spd) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.3 + Math.random() * 0.9) * spd;
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.35 + Math.random() * 0.4, maxLife: 0.75, r: 2 + Math.random() * 4.5, color });
    }
  }

  function resetGame() {
    score = 0; wave = 1; waveKills = 0; spawnTimer = 0.6; usedAd = false;
    player.y = H * 0.5; player.vy = 0; player.hp = 5; player.fireCd = 0;
    player.rollTimer = 0; player.rollCd = 0; player.invuln = 0; player.spreadTimer = 0;
    bullets = []; eBullets = []; enemies = []; particles = []; pickups = [];
    syncHud();
  }

  function syncHud() {
    scoreEl.textContent = String(score);
    waveEl.textContent = String(wave);
    hpEl.textContent = String(player.hp);
  }

  function triggerRoll() {
    if (state !== "playing" || player.rollCd > 0) return;
    player.rollTimer = 0.45;
    player.rollCd = 1.6;
    player.invuln = Math.max(player.invuln, 0.48);
    sfx("roll");
    spawnParticles(player.x - 16, player.y, "#7dd3fc", 10, 120);
  }

  function spawnEnemy() {
    const r = Math.random();
    const isBlimp = wave >= 2 && r < 0.16;
    const isAce = !isBlimp && r < 0.48;
    const y = 80 + Math.random() * (H - 170);
    if (isBlimp) {
      enemies.push({ kind: "blimp", x: W + 70, y, vx: -(78 + wave * 6), vy: 0, hp: 6 + wave * 2, maxHp: 6 + wave * 2, r: 42, fireCd: 1.1, phase: Math.random() * 6 });
    } else if (isAce) {
      enemies.push({ kind: "ace", x: W + 40, y, vx: -(210 + wave * 18), vy: 0, hp: 2 + Math.floor(wave / 3), maxHp: 2 + Math.floor(wave / 3), r: 22, fireCd: 0.9, phase: Math.random() * 6 });
    } else {
      enemies.push({ kind: "scout", x: W + 40, y, vx: -(165 + wave * 14), vy: 0, hp: 1, maxHp: 1, r: 19, fireCd: 1.5, phase: Math.random() * 6 });
    }
  }

  function update(dt) {
    elapsed += dt;
    if (shake > 0) shake = Math.max(0, shake - dt * 28);

    for (const c of clouds) {
      c.x -= c.speed * dt;
      if (c.x + c.r * 2.2 < 0) { c.x = W + c.r * 2; c.y = 60 + Math.random() * (H - 180); }
    }

    if (state !== "playing") return;

    const accel = 1350;
    if (keys.up) player.vy -= accel * dt;
    else if (keys.down) player.vy += accel * dt;
    else player.vy *= Math.pow(0.0012, dt);

    player.vy = Math.max(-410, Math.min(410, player.vy));
    player.y += player.vy * dt;
    if (player.y < 54) { player.y = 54; player.vy = 0; }
    if (player.y > H - 54) { player.y = H - 54; player.vy = 0; }
    player.pitch = player.vy / 420 * 0.34;

    if (player.fireCd > 0) player.fireCd -= dt;
    if (player.rollTimer > 0) player.rollTimer -= dt;
    if (player.rollCd > 0) player.rollCd -= dt;
    if (player.invuln > 0) player.invuln -= dt;
    if (player.spreadTimer > 0) player.spreadTimer -= dt;

    if (keys.fire && player.fireCd <= 0) {
      player.fireCd = 0.135;
      sfx("shoot");
      if (player.spreadTimer > 0) {
        bullets.push({ x: player.x + 28, y: player.y, vx: 760, vy: -95 });
        bullets.push({ x: player.x + 30, y: player.y, vx: 780, vy: 0 });
        bullets.push({ x: player.x + 28, y: player.y, vx: 760, vy: 95 });
      } else {
        bullets.push({ x: player.x + 28, y: player.y - 4, vx: 780, vy: 0 });
        bullets.push({ x: player.x + 28, y: player.y + 4, vx: 780, vy: 0 });
      }
    }

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnEnemy();
      spawnTimer = Math.max(0.36, 1.25 - wave * 0.08);
    }

    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x > W + 30 || b.y < -20 || b.y > H + 20) bullets.splice(i, 1);
    }

    for (let i = eBullets.length - 1; i >= 0; i--) {
      const b = eBullets[i];
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < -30 || b.y < -30 || b.y > H + 30) { eBullets.splice(i, 1); continue; }
      if (player.invuln <= 0 && Math.hypot(b.x - player.x, b.y - player.y) < 22) {
        eBullets.splice(i, 1);
        damagePlayer();
      }
    }

    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      e.phase += dt * 3;
      e.x += e.vx * dt;
      if (e.kind === "ace") e.y += Math.sin(e.phase) * 115 * dt;
      else if (e.kind === "blimp") e.y += Math.sin(e.phase * 0.5) * 35 * dt;
      e.y = Math.max(60, Math.min(H - 60, e.y));

      e.fireCd -= dt;
      if (e.fireCd <= 0 && e.x < W - 40 && e.x > player.x + 60) {
        if (e.kind === "blimp") {
          for (let k = -1; k <= 1; k++) {
            const ang = Math.atan2(player.y - e.y, player.x - e.x) + k * 0.22;
            eBullets.push({ x: e.x - 24, y: e.y, vx: Math.cos(ang) * 290, vy: Math.sin(ang) * 290, r: 6 });
          }
          e.fireCd = 1.65;
        } else {
          const ang = Math.atan2(player.y - e.y, player.x - e.x);
          eBullets.push({ x: e.x - 18, y: e.y, vx: Math.cos(ang) * 340, vy: Math.sin(ang) * 340, r: 5 });
          e.fireCd = e.kind === "ace" ? 1.25 : 1.85;
        }
      }

      for (let j = bullets.length - 1; j >= 0; j--) {
        const b = bullets[j];
        if (Math.hypot(b.x - e.x, b.y - e.y) < e.r + 8) {
          bullets.splice(j, 1);
          e.hp -= 1;
          spawnParticles(b.x, b.y, "#ffe082", 4, 140);
          if (e.hp <= 0) {
            const pts = e.kind === "blimp" ? 350 : e.kind === "ace" ? 150 : 80;
            score += pts;
            waveKills++;
            shake = e.kind === "blimp" ? 10 : 5;
            sfx("boom");
            spawnParticles(e.x, e.y, e.kind === "blimp" ? "#ff7043" : "#ffb74d", e.kind === "blimp" ? 26 : 14, 240);
            if (Math.random() < (e.kind === "blimp" ? 0.75 : 0.14)) {
              pickups.push({ x: e.x, y: e.y, kind: Math.random() < 0.5 ? "spread" : "heal", vx: -110 });
            }
            if (waveKills >= 8 + wave * 3) { wave++; waveKills = 0; }
            enemies.splice(i, 1);
            syncHud();
            break;
          }
        }
      }

      if (enemies[i] && player.invuln <= 0 && Math.hypot(e.x - player.x, e.y - player.y) < e.r + 18) {
        enemies.splice(i, 1);
        damagePlayer();
      } else if (enemies[i] && e.x < -80) {
        enemies.splice(i, 1);
      }
    }

    for (let i = pickups.length - 1; i >= 0; i--) {
      const p = pickups[i];
      p.x += p.vx * dt;
      if (Math.hypot(p.x - player.x, p.y - player.y) < 34) {
        sfx("pickup");
        if (p.kind === "spread") player.spreadTimer = 9;
        else player.hp = Math.min(player.maxHp, player.hp + 1);
        syncHud();
        pickups.splice(i, 1);
      } else if (p.x < -30) {
        pickups.splice(i, 1);
      }
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }
  }

  function damagePlayer() {
    player.hp -= 1;
    player.invuln = 1.2;
    shake = 12;
    sfx("boom");
    spawnParticles(player.x, player.y, "#ff5252", 18, 220);
    syncHud();
    if (player.hp <= 0) {
      state = "gameover";
      saveBest();
      ovTitle.textContent = "SHOT DOWN!";
      ovSub.textContent = "Score: " + score + "  |  Wave: " + wave + "  |  Best: " + best;
      playBtn.textContent = "FLY AGAIN";
      adBtn.classList.toggle("hidden", usedAd);
      overlay.classList.remove("hidden");
      if (window.PlayDeskAds) window.PlayDeskAds.onNaturalTransition();
    }
  }

  function drawBiplane(x, y, pitch, colorMain, colorWing, flip, rolling) {
    ctx.save();
    ctx.translate(x, y);
    if (flip) ctx.scale(-1, 1);
    ctx.rotate(pitch);
    if (rolling) ctx.scale(1, Math.cos(elapsed * 22) * 0.85 + 0.15);

    ctx.fillStyle = colorMain;
    ctx.beginPath();
    ctx.moveTo(26, 0);
    ctx.lineTo(-22, -7);
    ctx.lineTo(-26, 0);
    ctx.lineTo(-22, 7);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = colorWing;
    ctx.fillRect(-6, -16, 18, 5);
    ctx.fillRect(-4, 11, 16, 5);
    ctx.fillStyle = "#ffe0b2";
    ctx.fillRect(0, -11, 2, 22);
    ctx.fillRect(8, -11, 2, 22);

    ctx.fillStyle = colorWing;
    ctx.beginPath();
    ctx.moveTo(-18, -3); ctx.lineTo(-28, -13); ctx.lineTo(-24, -2); ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#e0f2fe";
    ctx.beginPath();
    ctx.arc(2, -3, 4.5, Math.PI, 0);
    ctx.fill();

    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 2.5;
    const propH = 9 + Math.sin(elapsed * 55) * 6;
    ctx.beginPath();
    ctx.moveTo(28, -propH); ctx.lineTo(28, propH);
    ctx.stroke();
    ctx.restore();
  }

  function drawBlimp(e) {
    ctx.save();
    ctx.translate(e.x, e.y);
    const grad = ctx.createLinearGradient(0, -34, 0, 34);
    grad.addColorStop(0, "#7c3aed");
    grad.addColorStop(0.5, "#4c1d95");
    grad.addColorStop(1, "#2e1065");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, 54, 28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fbbf24";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#1e1b4b";
    ctx.fillRect(-16, 26, 32, 10);
    ctx.fillStyle = "#fde047";
    ctx.fillRect(-10, 29, 6, 4);
    ctx.fillRect(4, 29, 6, 4);

    const hpPct = Math.max(0, e.hp / e.maxHp);
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    ctx.fillRect(-30, -38, 60, 5);
    ctx.fillStyle = "#f43f5e";
    ctx.fillRect(-30, -38, 60 * hpPct, 5);
    ctx.restore();
  }

  function render() {
    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#1d1135");
    sky.addColorStop(0.45, "#5c255c");
    sky.addColorStop(0.78, "#d95d47");
    sky.addColorStop(1, "#f7b267");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = "rgba(255, 224, 130, 0.25)";
    ctx.beginPath();
    ctx.arc(W * 0.72, H * 0.62, Math.min(W, H) * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffe082";
    ctx.beginPath();
    ctx.arc(W * 0.72, H * 0.62, Math.min(W, H) * 0.13, 0, Math.PI * 2);
    ctx.fill();

    for (const c of clouds) {
      ctx.fillStyle = "rgba(255, 232, 214, " + c.alpha + ")";
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
      ctx.arc(c.x + c.r * 0.75, c.y + 6, c.r * 0.78, 0, Math.PI * 2);
      ctx.arc(c.x - c.r * 0.7, c.y + 8, c.r * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const p of pickups) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.fillStyle = p.kind === "spread" ? "#38bdf8" : "#4ade80";
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#0f172a";
      ctx.font = "bold 13px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(p.kind === "spread" ? "3X" : "+H", 0, 1);
      ctx.restore();
    }

    for (const b of bullets) {
      ctx.fillStyle = "#fef08a";
      ctx.fillRect(b.x - 9, b.y - 2, 18, 4);
    }

    for (const b of eBullets) {
      ctx.fillStyle = "#fb7185";
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff1f2";
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const e of enemies) {
      if (e.kind === "blimp") drawBlimp(e);
      else drawBiplane(e.x, e.y, 0, e.kind === "ace" ? "#ef4444" : "#64748b", e.kind === "ace" ? "#fca5a5" : "#cbd5e1", true, false);
    }

    if (player.invuln <= 0 || Math.floor(elapsed * 20) % 2 === 0 || THUMB_MODE) {
      drawBiplane(player.x, player.y, player.pitch, "#f97316", "#fde047", false, player.rollTimer > 0);
    }

    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!THUMB_MODE) update(dt);
    render();
    requestAnimationFrame(loop);
  }

  window.addEventListener("keydown", (e) => {
    if (e.code === "ArrowUp" || e.code === "KeyW") keys.up = true;
    if (e.code === "ArrowDown" || e.code === "KeyS") keys.down = true;
    if (e.code === "Space") { e.preventDefault(); keys.fire = true; }
    if (e.code === "ShiftLeft" || e.code === "ShiftRight") triggerRoll();
  });
  window.addEventListener("keyup", (e) => {
    if (e.code === "ArrowUp" || e.code === "KeyW") keys.up = false;
    if (e.code === "ArrowDown" || e.code === "KeyS") keys.down = false;
    if (e.code === "Space") keys.fire = false;
  });

  canvas.addEventListener("pointerdown", (e) => {
    initAudio();
    if (state !== "playing") return;
    keys.fire = true;
    const rect = canvas.getBoundingClientRect();
    player.y = Math.max(54, Math.min(H - 54, e.clientY - rect.top));
  });
  canvas.addEventListener("pointermove", (e) => {
    if (state !== "playing" || e.buttons === 0) return;
    const rect = canvas.getBoundingClientRect();
    player.y = Math.max(54, Math.min(H - 54, e.clientY - rect.top));
  });
  window.addEventListener("pointerup", () => { keys.fire = false; });

  function bindTouch(id, downFn, upFn) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("pointerdown", (e) => { e.preventDefault(); initAudio(); downFn(); });
    el.addEventListener("pointerup", () => { if (upFn) upFn(); });
    el.addEventListener("pointerleave", () => { if (upFn) upFn(); });
  }
  bindTouch("btnUp", () => { keys.up = true; }, () => { keys.up = false; });
  bindTouch("btnDown", () => { keys.down = true; }, () => { keys.down = false; });
  bindTouch("btnFire", () => { keys.fire = true; }, () => { keys.fire = false; });
  bindTouch("btnRoll", () => { triggerRoll(); });

  muteBtn.addEventListener("click", () => {
    muted = !muted;
    muteBtn.textContent = muted ? "MUTE" : "SFX";
  });

  playBtn.addEventListener("click", () => {
    initAudio();
    resetGame();
    state = "playing";
    overlay.classList.add("hidden");
  });

  adBtn.addEventListener("click", () => {
    if (usedAd) return;
    const resume = () => {
      usedAd = true;
      player.hp = player.maxHp;
      player.invuln = 2.0;
      eBullets = [];
      state = "playing";
      overlay.classList.add("hidden");
      syncHud();
    };
    if (window.PlayDeskAds) window.PlayDeskAds.requestRewarded(resume, resume);
    else resume();
  });

  window.addEventListener("resize", resize);
  resize();
  initClouds();

  if (THUMB_MODE) {
    state = "playing";
    overlay.classList.add("hidden");
    score = 1840; wave = 3; player.hp = 4; player.y = H * 0.48;
    syncHud();
    enemies = [
      { kind: "blimp", x: W * 0.78, y: H * 0.34, vx: 0, vy: 0, hp: 7, maxHp: 12, r: 42, fireCd: 1, phase: 0 },
      { kind: "ace", x: W * 0.62, y: H * 0.56, vx: 0, vy: 0, hp: 2, maxHp: 2, r: 22, fireCd: 1, phase: 1 },
      { kind: "scout", x: W * 0.54, y: H * 0.28, vx: 0, vy: 0, hp: 1, maxHp: 1, r: 19, fireCd: 1, phase: 2 }
    ];
    bullets = [
      { x: W * 0.32, y: H * 0.47, vx: 0, vy: 0 },
      { x: W * 0.44, y: H * 0.49, vx: 0, vy: 0 },
      { x: W * 0.50, y: H * 0.44, vx: 0, vy: 0 }
    ];
    eBullets = [
      { x: W * 0.65, y: H * 0.38, vx: 0, vy: 0, r: 6 },
      { x: W * 0.55, y: H * 0.52, vx: 0, vy: 0, r: 5 }
    ];
    spawnParticles(W * 0.60, H * 0.42, "#ffb74d", 22, 160);
  }

  requestAnimationFrame(loop);
})();
