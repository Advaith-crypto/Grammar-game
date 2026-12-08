// Time-based celebration overlays for correct answers.
// Canvas particles + one text layer; no dependencies, no layout work in the loop.

const TIERS = {
  outstanding: {
    id: 1,
    label: "OUTSTANDING!",
    pattern: "burst",
    sound: "achievement",
    duration: 2800,
  },
  excellent: {
    id: 2,
    label: "EXCELLENT!",
    pattern: "shower",
    sound: "positive",
    duration: 2800,
  },
  veryGood: {
    id: 3,
    label: "VERY GOOD!",
    pattern: "moderate",
    sound: null,
    duration: 2300,
  },
  niceWork: {
    id: 4,
    label: "NICE WORK!",
    pattern: "sparkle",
    sound: null,
    duration: 2000,
  },
};

const PALETTE = ["#f4c95d", "#e07a5f", "#2a9d8f", "#7bdff2", "#f7a1c4", "#fffdf8"];

let active = null;
let audioCtx = null;

export function celebrate(taken) {
  if (!Number.isFinite(taken)) return;
  const tier = tierFor(taken);
  if (!tier) return;

  stopCelebration();

  const overlay = document.createElement("div");
  overlay.className = `celebration tier-${tier.id}`;
  overlay.setAttribute("aria-hidden", "true");

  const text = document.createElement("div");
  text.className = "celebration-text";
  text.textContent = tier.label;
  overlay.append(text);
  document.body.append(overlay);

  const reduce = prefersReducedMotion();
  let stopParticles = null;
  let timer = 0;

  if (reduce) {
    overlay.classList.add("reduced");
  } else {
    const canvas = document.createElement("canvas");
    canvas.className = "celebration-canvas";
    overlay.append(canvas);
    stopParticles = startParticles(canvas, tier.pattern);
  }

  if (tier.sound) playSound(tier.sound);

  const cleanup = () => {
    window.clearTimeout(timer);
    stopParticles?.();
    overlay.remove();
    if (active === cleanup) active = null;
  };
  active = cleanup;
  timer = window.setTimeout(cleanup, reduce ? 1500 : tier.duration);
}

export function stopCelebration() {
  active?.();
}

function tierFor(taken) {
  if (taken <= 10) return TIERS.outstanding;
  if (taken <= 20) return TIERS.excellent;
  if (taken <= 40) return TIERS.veryGood;
  if (taken <= 59) return TIERS.niceWork;
  return null;
}

function prefersReducedMotion() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
}

/* ---------------- particles ---------------- */

function startParticles(canvas, pattern) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = window.innerWidth;
  const height = window.innerHeight;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const particles = spawn(pattern, width, height);
  let raf = 0;
  let alive = true;
  let last = performance.now();

  const frame = (now) => {
    if (!alive) return;
    const dt = Math.min(0.032, Math.max(0.001, (now - last) / 1000));
    last = now;
    ctx.clearRect(0, 0, width, height);

    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      if (p.delay > 0) {
        p.delay -= dt;
        continue;
      }
      p.vy += p.gravity * dt;
      p.vx *= Math.max(0, 1 - p.drag * dt);
      p.vy *= Math.max(0, 1 - p.drag * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
      p.life -= dt;
      if (p.life <= 0 || p.y > height + 60 || p.x < -80 || p.x > width + 80) {
        particles.splice(i, 1);
        continue;
      }
      drawParticle(ctx, p);
    }

    if (particles.length) raf = requestAnimationFrame(frame);
    else alive = false;
  };

  raf = requestAnimationFrame(frame);

  return () => {
    alive = false;
    cancelAnimationFrame(raf);
    ctx.clearRect(0, 0, width, height);
  };
}

function spawn(pattern, width, height) {
  const parts = [];
  const random = (min, max) => min + Math.random() * (max - min);
  const color = () => PALETTE[Math.floor(Math.random() * PALETTE.length)];

  const push = (x, y, angle, speed, options = {}) => {
    parts.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      gravity: options.gravity ?? 900,
      drag: options.drag ?? 0.9,
      size: options.size ?? random(5, 10),
      color: options.color ?? color(),
      rot: random(0, Math.PI * 2),
      spin: random(-9, 9),
      life: options.life ?? random(1.8, 2.6),
      delay: options.delay ?? 0,
      shape: options.shape ?? (Math.random() < 0.78 ? "rect" : "circle"),
    });
  };

  if (pattern === "burst") {
    // Two side cannons firing up and inward.
    for (const side of [-1, 1]) {
      const x = side < 0 ? -12 : width + 12;
      for (let i = 0; i < 84; i += 1) {
        const angle = side < 0 ? random(-1.28, -0.42) : random(-2.72, -1.86);
        push(x, height * 0.66, angle, random(540, 980), {
          drag: 1.05,
          gravity: 980,
          delay: random(0, 0.16),
        });
      }
    }
    // Centre burst so the middle of the screen is covered too.
    for (let i = 0; i < 56; i += 1) {
      push(width / 2, height * 0.6, random(-2.25, -0.9), random(420, 780), {
        drag: 1.1,
        gravity: 940,
        delay: random(0, 0.12),
      });
    }
    return parts;
  }

  if (pattern === "shower") {
    for (let i = 0; i < 140; i += 1) {
      // Start a good share inside the viewport so the shower reads instantly.
      const y = i < 60 ? random(0, height * 0.3) : random(-height * 0.5, -10);
      push(random(0, width), y, random(1.4, 1.75), random(120, 250), {
        gravity: 90,
        drag: 0.15,
        delay: random(0, 0.45),
        life: random(3.2, 4.4),
      });
    }
    return parts;
  }

  if (pattern === "moderate") {
    for (let i = 0; i < 62; i += 1) {
      const y = i < 24 ? random(0, height * 0.22) : random(-80, -8);
      push(random(width * 0.2, width * 0.8), y, random(1.35, 1.8), random(130, 260), {
        gravity: 210,
        drag: 0.25,
        delay: random(0, 0.35),
        life: random(2.4, 3.4),
      });
    }
    return parts;
  }

  // Sparkles + tiny stars radiating from the middle of the card.
  const warm = ["#f4c95d", "#ffe6a3", "#fffdf8", "#7bdff2"];
  for (let i = 0; i < 44; i += 1) {
    const angle = random(0, Math.PI * 2);
    push(width / 2, height * 0.44, angle, random(110, 380), {
      gravity: 70,
      drag: 1.7,
      size: random(3, 8),
      life: random(0.8, 1.4),
      color: warm[i % warm.length],
      shape: i % 3 === 0 ? "star" : "dot",
    });
  }
  return parts;
}

function drawParticle(ctx, p) {
  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0, p.life / 0.65));
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rot);
  ctx.fillStyle = p.color;

  if (p.shape === "rect") {
    ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
  } else if (p.shape === "circle") {
    ctx.beginPath();
    ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (p.shape === "dot") {
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(1.2, p.size / 4), 0, Math.PI * 2);
    ctx.fill();
  } else {
    const s = p.size;
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.lineTo(s * 0.16, -s * 0.16);
    ctx.lineTo(s, 0);
    ctx.lineTo(s * 0.16, s * 0.16);
    ctx.lineTo(0, s);
    ctx.lineTo(-s * 0.16, s * 0.16);
    ctx.lineTo(-s, 0);
    ctx.lineTo(-s * 0.16, -s * 0.16);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/* ---------------- sound ---------------- */

function playSound(kind) {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    if (kind === "achievement") {
      burstNoise(ctx, 0);
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, index) => {
        chime(ctx, freq, 0.05 + index * 0.1, 0.34, 0.055);
      });
      chime(ctx, 1318.51, 0.47, 0.5, 0.045);
      return;
    }
    [659.25, 880].forEach((freq, index) => {
      chime(ctx, freq, index * 0.11, 0.3, 0.045);
    });
  } catch {
    // Audio is a bonus; never break the celebration because of it.
  }
}

function getAudioContext() {
  try {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    return audioCtx;
  } catch {
    return null;
  }
}

function chime(ctx, freq, at, duration, level) {
  const start = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(level, start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.05);
}

function burstNoise(ctx, at) {
  const duration = 0.16;
  const start = ctx.currentTime + at;
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * duration), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(1600, start);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.1, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start(start);
}
