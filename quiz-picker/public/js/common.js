// Shared browser utilities: SVG icons, safe escaping, audio synth, confetti, TTS, toasts.

const Icons = {
  target: '<svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/></svg>',
  camera: '<svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8a2 2 0 0 1 2-2h2l1.5-2h5L16 6h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8Z"/><circle cx="12" cy="12.5" r="3.5"/></svg>',
  cameraOff: '<svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 6h3.9L16 8h2a2 2 0 0 1 2 2v7"/><path d="M16 19H6a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1"/></svg>',
  hand: '<svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 11V6a1.5 1.5 0 0 0-3 0v5"/><path d="M15 11V4.5a1.5 1.5 0 0 0-3 0V11"/><path d="M12 11V6a1.5 1.5 0 0 0-3 0v8l-1.9-1.9a1.5 1.5 0 0 0-2.1 2.1L9.5 19A5 5 0 0 0 13 20.5h2a5 5 0 0 0 5-5V11a1.5 1.5 0 0 0-2-1.4"/></svg>',
  speaker: '<svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 6a9 9 0 0 1 0 12"/></svg>',
  mute: '<svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="m16 9 5 6"/><path d="m21 9-5 6"/></svg>',
  mic: '<svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/><path d="M8 21h8"/></svg>',
  check: '<svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7"/></svg>',
  close: '<svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12"/><path d="M18 6 6 18"/></svg>',
  refresh: '<svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0 1.2 4.3"/><path d="M20 4v7h-7"/></svg>',
  plus: '<svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg>',
  info: '<svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="8" r="0.8" fill="currentColor" stroke="none"/></svg>',
  alert: '<svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4 3 19h18L12 4Z"/><path d="M12 10v4"/><circle cx="12" cy="16.5" r="0.8" fill="currentColor" stroke="none"/></svg>'
};

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getInitials(name) {
  const cleaned = String(name || '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getAvatarTone(seed) {
  const tones = ['a', 'b', 'c', 'd', 'e'];
  const str = String(seed || '');
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) % 997;
  }
  return tones[Math.abs(hash) % tones.length];
}

function escapeCsvCell(value) {
  let str = String(value == null ? '' : value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

// Web Audio synthesizer (no external audio files required)
class SoundSynthesizer {
  constructor() {
    this.ctx = null;
    this.isMuted = false;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  toggleMute() {
    this.isMuted = !this.isMuted;
    return this.isMuted;
  }

  playTone({ freq = 440, type = 'sine', volume = 0.2, duration = 0.2, endFreq = null, delay = 0 }) {
    if (this.isMuted) return;
    this.ensureContext();
    if (!this.ctx) return;

    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  playCountdown(step) {
    const freq = step === 1 ? 880 : step === 2 ? 660 : 520;
    this.playTone({ freq, type: 'sine', volume: 0.22, duration: 0.28 });
  }

  playTick() {
    this.playTone({ freq: 420 + Math.random() * 140, type: 'triangle', volume: 0.09, duration: 0.045 });
  }

  playPop() {
    this.playTone({ freq: 520, endFreq: 760, type: 'sine', volume: 0.16, duration: 0.09 });
  }

  playScoreRoll() {
    this.playTone({ freq: 480 + Math.random() * 240, type: 'sine', volume: 0.06, duration: 0.035 });
  }

  playFanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this.playTone({
        freq,
        type: 'triangle',
        volume: 0.2,
        duration: idx === notes.length - 1 ? 0.85 : 0.22,
        delay: idx * 0.1
      });
    });
  }

  playWin() {
    this.playFanfare();
  }

  playDing() {
    this.playTone({ freq: 987.77, endFreq: 1318.51, type: 'sine', volume: 0.22, duration: 0.45 });
  }

  playBuzzer() {
    this.playTone({ freq: 165, endFreq: 112, type: 'sawtooth', volume: 0.18, duration: 0.35 });
  }

  playSelected() {
    [440, 554.37, 659.25, 880].forEach((freq, idx) => {
      this.playTone({ freq, type: 'sine', volume: 0.24, duration: 0.32, delay: idx * 0.075 });
    });
  }
}

const SoundFX = new SoundSynthesizer();

// Confetti engine honoring prefers-reduced-motion
class CanvasConfetti {
  constructor(canvasId = 'confettiCanvas') {
    this.canvas = document.getElementById(canvasId);
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.id = canvasId;
      document.body.appendChild(this.canvas);
    }
    this.ctx = this.canvas.getContext('2d');
    this.particles = [];
    this.animationId = null;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
  }

  fire(durationMs = 2600, count = 75) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.resize();
    const colors = ['#F3C895', '#98CDF8', '#C6A8F8', '#8EE0C2', '#F5A39B', '#FFFFFF'];
    const endAt = Date.now() + durationMs;

    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: window.innerWidth * (0.25 + Math.random() * 0.5),
        y: window.innerHeight * 0.32,
        size: Math.random() * 9 + 5,
        color: colors[Math.floor(Math.random() * colors.length)],
        vx: (Math.random() - 0.5) * 20,
        vy: (Math.random() - 0.8) * 18 - 4,
        rotation: Math.random() * 360,
        rotationSpeed: (Math.random() - 0.5) * 12,
        gravity: 0.52 + Math.random() * 0.18,
        endAt
      });
    }

    if (!this.animationId) this.loop();
  }

  loop() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const now = Date.now();

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.gravity;
      p.vx *= 0.985;
      p.rotation += p.rotationSpeed;

      const alpha = p.endAt - now < 500 ? Math.max(0, (p.endAt - now) / 500) : 1;
      this.ctx.save();
      this.ctx.translate(p.x, p.y);
      this.ctx.rotate((p.rotation * Math.PI) / 180);
      this.ctx.fillStyle = p.color;
      this.ctx.globalAlpha = alpha;
      this.ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.58);
      this.ctx.restore();

      if (p.y > this.canvas.height + 40 || now > p.endAt) {
        this.particles.splice(i, 1);
      }
    }

    if (this.particles.length > 0) {
      this.animationId = requestAnimationFrame(() => this.loop());
    } else {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.animationId = null;
    }
  }

  clear() {
    this.particles = [];
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }
}

const Confetti = new CanvasConfetti();

// Web Speech API narrator
class AiVoiceSynthesizer {
  constructor() {
    this.synth = window.speechSynthesis || null;
    this.isSpeaking = false;
    this.voice = null;
    this.autoNarrate = true;
    this.initVoices();
  }

  isAvailable() {
    return Boolean(this.synth && 'SpeechSynthesisUtterance' in window);
  }

  initVoices() {
    if (!this.isAvailable()) return;
    const loadVoices = () => {
      const voices = this.synth.getVoices();
      this.voice = voices.find((v) => v.lang.toLowerCase().includes('id')) || null;
    };
    loadVoices();
    if (this.synth.onvoiceschanged !== undefined) {
      this.synth.onvoiceschanged = loadVoices;
    }
  }

  speak(text, onStart = null, onEnd = null) {
    if (!this.isAvailable() || !text || !text.trim()) return;
    this.stop();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'id-ID';
    utterance.rate = 1.0;
    utterance.pitch = 1.0;
    if (this.voice) utterance.voice = this.voice;

    utterance.onstart = () => {
      this.isSpeaking = true;
      if (onStart) onStart();
    };
    utterance.onend = () => {
      this.isSpeaking = false;
      if (onEnd) onEnd();
    };
    utterance.onerror = () => {
      this.isSpeaking = false;
      if (onEnd) onEnd();
    };

    this.synth.speak(utterance);
  }

  stop() {
    if (this.isAvailable()) {
      this.synth.cancel();
      this.isSpeaking = false;
    }
  }

  toggleAutoNarrate() {
    this.autoNarrate = !this.autoNarrate;
    return this.autoNarrate;
  }
}

const AiVoice = new AiVoiceSynthesizer();

function animateScoreRoll(element, targetScore, durationMs = 1100, onComplete = null) {
  if (!element) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    element.innerText = String(targetScore);
    if (onComplete) onComplete();
    return;
  }

  const startTime = Date.now();
  function update() {
    const progress = Math.min((Date.now() - startTime) / durationMs, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    element.innerText = String(Math.round(targetScore * eased));
    if (progress < 1) {
      if (Math.random() < 0.45) SoundFX.playScoreRoll();
      requestAnimationFrame(update);
    } else {
      element.innerText = String(targetScore);
      if (onComplete) onComplete();
    }
  }
  requestAnimationFrame(update);
}

function showToast(message, type = 'info', duration = 3600) {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'toast-container';
    container.setAttribute('role', 'status');
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  const iconSvg = type === 'success' ? Icons.check : type === 'error' ? Icons.alert : Icons.info;
  toast.innerHTML = `${iconSvg}<span>${escapeHtml(message)}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.transition = 'opacity 220ms ease, transform 220ms ease';
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(20px)';
    setTimeout(() => toast.remove(), 240);
  }, duration);
}

function triggerVibrate(pattern = [200, 100, 200]) {
  if ('vibrate' in navigator) {
    try { navigator.vibrate(pattern); } catch (_) {}
  }
}

function formatTime(timestamp) {
  const d = new Date(timestamp);
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

// Accessible modal helpers: Escape to close and restore focus to trigger
const _modalTriggers = new WeakMap();

function openModal(modalEl, focusTarget) {
  if (!modalEl) return;
  _modalTriggers.set(modalEl, document.activeElement);
  modalEl.style.display = 'flex';
  const target = focusTarget || modalEl.querySelector('button, input, textarea, select, a[href]');
  if (target && typeof target.focus === 'function') {
    setTimeout(() => target.focus(), 20);
  }
}

function closeModal(modalEl) {
  if (!modalEl) return;
  modalEl.style.display = 'none';
  const trigger = _modalTriggers.get(modalEl);
  if (trigger && typeof trigger.focus === 'function') {
    trigger.focus();
  }
}
