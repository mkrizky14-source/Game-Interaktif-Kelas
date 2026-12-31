const express = require('express');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { Server } = require('socket.io');
const os = require('os');
const path = require('path');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const QRCode = require('qrcode');
const selfsigned = require('selfsigned');
const {
  formatQuestionsAsText,
  parseQuestionsFromText,
  extractTextFromDocxBuffer,
  buildQuestionsDocxBuffer
} = require('./lib/question-io');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const HTTP_PORT = Number(process.env.PORT) || 3000;
const HTTPS_PORT = Number(process.env.HTTPS_PORT) || 3443;
const IS_CLOUD_OR_PROD =
  process.env.NODE_ENV === 'production' ||
  Boolean(process.env.K_SERVICE) ||
  process.env.DISABLE_LOCAL_HTTPS === '1';

const PUBLIC_URL = String(process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
const HOST_ACCESS_CODE = String(process.env.HOST_ACCESS_CODE || '').trim();
const ALLOWED_ORIGINS = String(process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const MAX_ROOMS = 200;
const MAX_PARTICIPANTS_PER_ROOM = 200;
const MAX_QUESTIONS_PER_ROOM = 200;
const ROOM_IDLE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_FRAME_CHARS = 350000;
const FRAME_MIN_INTERVAL_MS = 120;

function sha256Buffer(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest();
}

function constantTimeEquals(a, b) {
  const bufA = sha256Buffer(a);
  const bufB = sha256Buffer(b);
  return crypto.timingSafeEqual(bufA, bufB);
}

function matchesHash(plain, expectedHashBuf) {
  if (!plain || !Buffer.isBuffer(expectedHashBuf)) return false;
  const candidate = sha256Buffer(plain);
  return candidate.length === expectedHashBuf.length && crypto.timingSafeEqual(candidate, expectedHashBuf);
}

function isPrivateOrLocalHostname(hostname) {
  const h = String(hostname || '').toLowerCase();
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]') return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  const m172 = h.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return false;
}

function isAllowedOrigin(origin, reqHost) {
  if (!origin) return true;
  const cleanOrigin = origin.replace(/\/+$/, '');
  if (ALLOWED_ORIGINS.includes(cleanOrigin)) return true;
  if (PUBLIC_URL && cleanOrigin === PUBLIC_URL) return true;
  try {
    const parsed = new URL(cleanOrigin);
    if (reqHost && parsed.host.toLowerCase() === String(reqHost).toLowerCase()) return true;
    if (!IS_CLOUD_OR_PROD && isPrivateOrLocalHostname(parsed.hostname)) return true;
  } catch (_) {
    return false;
  }
  return false;
}

function getLocalIpAddresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        addresses.push(iface.address);
      }
    }
  }
  return addresses.length > 0 ? addresses : ['localhost'];
}

function getRequestPublicBaseUrl(req) {
  if (PUBLIC_URL) return PUBLIC_URL;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || `localhost:${HTTP_PORT}`).split(',')[0].trim();
  return `${proto}://${host}`;
}

const PRAISE_COMMENTS = [
  'Tepat sasaran. Fokusmu lagi tajam hari ini.',
  'Bagus sekali. Konsep utamanya langsung kena tanpa ragu.',
  'Mantap. Jawaban ini pantas dapat apresiasi dari satu kelas.',
  'Lulus ujian dadakan. Poin penuh meluncur.',
  'Akurat dan jelas. Materi kuliah benar-benar nempel di kepala.'
];

const WARNING_COMMENTS = [
  'Hampir kena, tapi masih meleset ke opsi sebelah. Tarik napas dulu sebelum putaran berikutnya.',
  'Jawaban ini tampaknya datang dari jalur alternatif. Coba cek penjelasan kuncinya di bawah.',
  'Usaha sudah maksimal, cuma pilihan kuncinya masih beda. Jangan menyerah.',
  'Kreatif, tapi modul berkata lain. Bagus untuk bahan diskusi bareng di kelas.',
  'Sinyal konsentrasi sepertinya sedang antre. Simak pembahasannya biar makin paham.'
];

function getRandomItem(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// Bank soal dimulai kosong agar guru bebas mengisi lewat impor .docx/.txt, tempel teks, atau tambah manual.
const DEFAULT_QUESTIONS = [];

function normalizeQuestion(raw, fallbackId) {
  if (!raw || typeof raw !== 'object') return null;
  const text = String(raw.text || '').trim().slice(0, 400);
  if (!text) return null;

  const opts = raw.options && typeof raw.options === 'object' ? {
    A: String(raw.options.A || '-').trim().slice(0, 200),
    B: String(raw.options.B || '-').trim().slice(0, 200),
    C: String(raw.options.C || '-').trim().slice(0, 200),
    D: String(raw.options.D || '-').trim().slice(0, 200)
  } : null;

  const rawKey = String(raw.keyAnswer || (opts ? 'A' : '')).trim();
  const keyAnswer = opts
    ? (['A', 'B', 'C', 'D'].includes(rawKey.toUpperCase()) ? rawKey.toUpperCase() : 'A')
    : rawKey.slice(0, 300);

  const pointsNum = Number(raw.points);
  const points = Number.isFinite(pointsNum) ? Math.min(100, Math.max(1, Math.round(pointsNum))) : 10;

  return {
    id: String(raw.id || fallbackId || `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
    text,
    options: opts,
    keyAnswer,
    points,
    category: String(raw.category || 'Umum').trim().slice(0, 60),
    explanation: String(raw.explanation || '').trim().slice(0, 400)
  };
}

// Strip answer key and explanation before sending questions to student sockets.
function sanitizeQuestionForStudent(q) {
  if (!q) return null;
  return {
    id: q.id,
    text: q.text,
    options: q.options ? { ...q.options } : null,
    points: q.points,
    category: q.category
  };
}

function tokenize(str) {
  const stopwords = new Set([
    'dan', 'atau', 'yang', 'untuk', 'dengan', 'di', 'ke', 'dari', 'ini', 'itu',
    'adalah', 'yaitu', 'seperti', 'karena', 'oleh', 'pada', 'dalam', 'bisa',
    'dapat', 'akan', 'sehingga', 'agar', 'jika', 'apabila', 'secara', 'sudah'
  ]);
  return String(str || '')
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w.length > 1 && !stopwords.has(w));
}

function detectSelectedOption(answerStr, options) {
  if (!answerStr) return null;
  const str = String(answerStr).trim();

  const singleMatch = str.match(/^[\[\(]?([A-D])[\]\)]?$/i);
  if (singleMatch) return singleMatch[1].toUpperCase();

  const wordMatch = str.match(/(?:pilihan|opsi|jawaban|gesture|gestur|huruf|pilih)\s*(?:ke\s*)?[:\-]?\s*([A-D])\b/i);
  if (wordMatch) return wordMatch[1].toUpperCase();

  const dotMatch = str.match(/^([A-D])[\.\:\-\)\s]/i);
  if (dotMatch) return dotMatch[1].toUpperCase();

  const lower = str.toLowerCase();
  if (['a', 'ha', 'ah', 'satu', '1', '1 jari', 'satu jari'].includes(lower)) return 'A';
  if (['b', 'be', 'bee', 'beh', 'dua', '2', '2 jari', 'dua jari'].includes(lower)) return 'B';
  if (['c', 'ce', 'see', 'se', 'seh', 'tiga', '3', '3 jari', 'tiga jari'].includes(lower)) return 'C';
  if (['d', 'de', 'dee', 'deh', 'empat', '4', '4 jari', 'empat jari'].includes(lower)) return 'D';

  if (options && typeof options === 'object') {
    const ansTokens = new Set(tokenize(str));
    if (ansTokens.size > 0) {
      const optionTokenLists = {};
      const tokenFreq = {};
      for (const optKey of ['A', 'B', 'C', 'D']) {
        const optText = options[optKey];
        if (!optText || optText === '-') continue;
        const uniqueOptTokens = [...new Set(tokenize(optText))];
        optionTokenLists[optKey] = uniqueOptTokens;
        uniqueOptTokens.forEach((t) => {
          tokenFreq[t] = (tokenFreq[t] || 0) + 1;
        });
      }

      const scored = [];
      for (const [optKey, optTokens] of Object.entries(optionTokenLists)) {
        const distinctiveTokens = optTokens.filter((t) => tokenFreq[t] === 1);
        const distinctiveMatches = distinctiveTokens.filter((t) => ansTokens.has(t)).length;
        if (distinctiveMatches === 0) continue;
        const totalMatches = optTokens.filter((t) => ansTokens.has(t)).length;
        const recall = totalMatches / optTokens.length;
        const precision = totalMatches / ansTokens.size;
        const f1 = (2 * precision * recall) / (precision + recall);
        scored.push({ key: optKey, score: f1, distinctiveMatches });
      }
      scored.sort((a, b) => b.distinctiveMatches - a.distinctiveMatches || b.score - a.score);
      if (scored.length > 0 && scored[0].score >= 0.35) {
        const runnerUp = scored[1];
        if (!runnerUp || scored[0].distinctiveMatches > runnerUp.distinctiveMatches || scored[0].score > runnerUp.score + 0.05) {
          return scored[0].key;
        }
      }
    }
  }

  return null;
}

function evaluateAnswerOffline(questionObj, keyAnswer, studentAnswer) {
  const isQuestionObj = typeof questionObj === 'object' && questionObj !== null;
  const options = isQuestionObj ? questionObj.options : null;
  const targetKey = String(isQuestionObj ? (questionObj.keyAnswer || keyAnswer) : keyAnswer || '').trim().toUpperCase();
  const maxPoints = isQuestionObj && Number(questionObj.points) > 0 ? Number(questionObj.points) : 10;
  const explanation = isQuestionObj ? (questionObj.explanation || '') : '';
  const cleanAns = String(studentAnswer || '').trim();

  if (!cleanAns) {
    return {
      score: 0,
      points: 0,
      isCorrect: false,
      selectedOption: null,
      verdict: 'KOSONG',
      feedback: 'Jawaban mahasiswa belum diisi atau dipilih.',
      funnyComment: 'Belum ada jawaban yang masuk. Pilih opsi A, B, C, atau D dulu.',
      source: 'offline_evaluator',
      model: 'offline-rule'
    };
  }

  if (options && (options.A || options.B || options.C || options.D)) {
    const detectedOpt = detectSelectedOption(cleanAns, options);
    const keyOptionText = options[targetKey] || targetKey;

    if (detectedOpt) {
      const chosenText = options[detectedOpt] || detectedOpt;
      const isCorrect = detectedOpt === targetKey;
      return {
        score: isCorrect ? 100 : 0,
        points: isCorrect ? maxPoints : 0,
        isCorrect,
        selectedOption: detectedOpt,
        verdict: isCorrect ? 'BENAR' : 'BELUM TEPAT',
        feedback: isCorrect
          ? `Pilihan ${detectedOpt} (${chosenText}) benar. ${explanation}`.trim()
          : `Pilihan ${detectedOpt} (${chosenText}) belum tepat. Kunci benar: ${targetKey} (${keyOptionText}). ${explanation}`.trim(),
        funnyComment: getRandomItem(isCorrect ? PRAISE_COMMENTS : WARNING_COMMENTS),
        source: 'offline_evaluator',
        model: 'offline-rule'
      };
    }
  }

  const keyTokens = tokenize(targetKey);
  const ansTokens = tokenize(cleanAns);
  const matchedKeywords = keyTokens.filter((k) =>
    ansTokens.some((a) => a.includes(k) || k.includes(a))
  );

  const keywordRatio = keyTokens.length > 0 ? matchedKeywords.length / keyTokens.length : 0.6;
  let score = Math.round(keywordRatio * 85);
  if (cleanAns.length > 25 && matchedKeywords.length >= 1) score += 15;
  score = Math.min(100, Math.max(0, score));

  const isCorrect = score >= 45;
  const verdict = score >= 70 ? 'BENAR' : score >= 45 ? 'MENDEKATI' : 'BELUM TEPAT';
  const points = Math.round((score / 100) * maxPoints);
  const feedback = matchedKeywords.length > 0
    ? `Jawaban memuat kata kunci relevan (${matchedKeywords.slice(0, 4).join(', ')}). Skor relevansi: ${score}%.`
    : 'Jawaban belum memuat kata kunci utama dari kunci jawaban.';

  return {
    score,
    points,
    isCorrect,
    selectedOption: null,
    verdict,
    feedback,
    funnyComment: score >= 70
      ? getRandomItem(PRAISE_COMMENTS)
      : score >= 45
        ? 'Sudah mengarah ke konsep inti. Sedikit lagi makin lengkap.'
        : getRandomItem(WARNING_COMMENTS),
    source: 'offline_evaluator',
    model: 'offline-rule'
  };
}

// In-memory store per room with idle TTL cleanup
const rooms = new Map();

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'QUIZ-';
  for (let i = 0; i < 4; i++) {
    code += chars.charAt(crypto.randomInt(0, chars.length));
  }
  return code;
}

function getOrNullRoom(roomCode) {
  const code = String(roomCode || '').trim().toUpperCase();
  if (!code || !rooms.has(code)) return null;
  return rooms.get(code);
}

function touchRoom(room) {
  if (room) room.lastActivityAt = Date.now();
}

function requireHostSocket(socket, data) {
  const room = getOrNullRoom(data?.roomCode || socket.data.roomCode);
  if (!room) return null;
  if (socket.data.isHost !== true || room.hostSocketId !== socket.id) {
    return null;
  }
  touchRoom(room);
  return room;
}

function requireHostHttp(req, res) {
  const roomCode = String(req.headers['x-room-code'] || req.body?.roomCode || '').trim().toUpperCase();
  const token = String(req.headers['x-host-token'] || '').trim();
  const room = getOrNullRoom(roomCode);
  if (!room) {
    res.status(404).json({ error: 'Room tidak ditemukan atau sudah berakhir.' });
    return null;
  }
  if (!matchesHash(token, room.hostTokenHash)) {
    res.status(403).json({ error: 'Akses ditolak: token host tidak valid.' });
    return null;
  }
  touchRoom(room);
  return room;
}

function checkSocketRate(socket, action, maxCount, windowMs) {
  if (!socket.data.rateBuckets) socket.data.rateBuckets = new Map();
  const now = Date.now();
  const bucket = socket.data.rateBuckets.get(action);
  if (!bucket || now - bucket.start > windowMs) {
    socket.data.rateBuckets.set(action, { start: now, count: 1 });
    return true;
  }
  if (bucket.count >= maxCount) return false;
  bucket.count += 1;
  return true;
}

function validateQrUrl(rawUrl, req) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch (_) {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (!parsed.pathname.endsWith('/join.html')) return false;

  const targetHost = parsed.hostname.toLowerCase();
  const reqHostname = String(req.hostname || '').toLowerCase();
  if (targetHost === reqHostname) return true;

  if (PUBLIC_URL) {
    try {
      if (targetHost === new URL(PUBLIC_URL).hostname.toLowerCase()) return true;
    } catch (_) {}
  }

  if (!IS_CLOUD_OR_PROD && isPrivateOrLocalHostname(targetHost)) return true;
  return false;
}

// Security headers via helmet
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'wasm-unsafe-eval'", 'https://cdn.jsdelivr.net'],
      scriptSrcAttr: ["'none'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'blob:'],
      connectSrc: ["'self'", 'ws:', 'wss:', 'https://cdn.jsdelivr.net', 'https://storage.googleapis.com'],
      workerSrc: ["'self'", 'blob:'],
      mediaSrc: ["'self'", 'blob:'],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      upgradeInsecureRequests: IS_CLOUD_OR_PROD ? [] : null
    }
  },
  crossOriginEmbedderPolicy: false
}));

// Rate limiters
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false
});
const qrLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false
});
const docLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Terlalu banyak permintaan dokumen. Coba lagi sebentar.' }
});

app.use('/api/', apiLimiter);
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    isProduction: IS_CLOUD_OR_PROD,
    hostAccessCodeRequired: Boolean(HOST_ACCESS_CODE)
  });
});

app.get('/api/network-info', (req, res) => {
  if (IS_CLOUD_OR_PROD) {
    const publicBaseUrl = getRequestPublicBaseUrl(req);
    return res.json({
      isProduction: true,
      publicBaseUrl,
      httpPort: HTTP_PORT,
      httpsPort: null,
      ips: [],
      primaryIp: new URL(publicBaseUrl).hostname,
      httpUrl: publicBaseUrl,
      httpsUrl: publicBaseUrl
    });
  }

  const ips = getLocalIpAddresses();
  const primaryIp = ips[0] || 'localhost';
  res.json({
    isProduction: false,
    publicBaseUrl: null,
    httpPort: HTTP_PORT,
    httpsPort: HTTPS_PORT,
    ips,
    primaryIp,
    httpUrl: `http://${primaryIp}:${HTTP_PORT}`,
    httpsUrl: `https://${primaryIp}:${HTTPS_PORT}`
  });
});

app.get('/api/qr', qrLimiter, async (req, res) => {
  try {
    const targetUrl = String(req.query.url || '').trim();
    if (!targetUrl || !validateQrUrl(targetUrl, req)) {
      return res.status(400).json({ error: 'URL QR tidak valid atau tidak diizinkan.' });
    }
    const qrDataUrl = await QRCode.toDataURL(targetUrl, {
      width: 320,
      margin: 2,
      color: { dark: '#2B2244', light: '#FFFFFF' }
    });
    res.json({ qr: qrDataUrl });
  } catch (_) {
    res.status(500).json({ error: 'Gagal membuat QR Code.' });
  }
});

// Authenticated question document export (.docx) and import (.docx/.txt/.md)
app.post('/api/questions/export-docx', docLimiter, async (req, res) => {
  const room = requireHostHttp(req, res);
  if (!room) return;
  try {
    const includeAnswers = req.body?.includeAnswers !== false;
    const title = String(req.body?.title || room.title || 'Bank Soal Quiz Picker').trim().slice(0, 80);
    const buffer = await buildQuestionsDocxBuffer(room.questions, {
      title,
      roomCode: room.code,
      includeAnswers
    });
    const suffix = includeAnswers ? 'Lengkap' : 'Siswa';
    const filename = `Bank_Soal_${room.code}_${suffix}.docx`.replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buffer);
  } catch (err) {
    console.warn('[Export DOCX]', err.message);
    res.status(500).json({ error: 'Gagal membuat dokumen DOCX.' });
  }
});

app.post('/api/questions/export-txt', docLimiter, (req, res) => {
  const room = requireHostHttp(req, res);
  if (!room) return;
  const includeAnswers = req.body?.includeAnswers !== false;
  const title = String(req.body?.title || room.title || 'Bank Soal Quiz Picker').trim().slice(0, 80);
  const text = formatQuestionsAsText(room.questions, { title, includeAnswers });
  const suffix = includeAnswers ? 'Lengkap' : 'Siswa';
  const filename = `Bank_Soal_${room.code}_${suffix}.txt`.replace(/[^a-zA-Z0-9._-]/g, '_');
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send('\uFEFF' + text);
});

app.post(
  '/api/questions/import-doc',
  docLimiter,
  express.raw({
    type: [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'text/plain',
      'text/markdown',
      'application/octet-stream'
    ],
    limit: '2mb'
  }),
  async (req, res) => {
    const room = requireHostHttp(req, res);
    if (!room) return;

    let rawName = '';
    try {
      rawName = decodeURIComponent(String(req.headers['x-filename'] || '')).trim().toLowerCase();
    } catch (_) {
      return res.status(400).json({ error: 'Nama file tidak valid.' });
    }
    const replaceExisting = String(req.headers['x-replace'] || '') === '1';
    const buffer = req.body;

    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      return res.status(400).json({ error: 'File dokumen kosong atau tidak terbaca.' });
    }

    try {
      let rawText = '';
      if (rawName.endsWith('.docx')) {
        rawText = await extractTextFromDocxBuffer(buffer);
      } else if (rawName.endsWith('.txt') || rawName.endsWith('.md')) {
        rawText = buffer.toString('utf8');
      } else {
        return res.status(400).json({ error: 'Format file belum didukung. Gunakan .docx, .txt, atau .md.' });
      }

      const parsed = parseQuestionsFromText(rawText, normalizeQuestion);
      if (parsed.questions.length === 0) {
        return res.status(400).json({
          error: parsed.errors[0] || 'Tidak ditemukan soal pilihan ganda valid di dalam dokumen.'
        });
      }

      const nextList = replaceExisting
        ? parsed.questions.slice(0, MAX_QUESTIONS_PER_ROOM)
        : [...room.questions, ...parsed.questions].slice(0, MAX_QUESTIONS_PER_ROOM);
      const addedCount = replaceExisting ? nextList.length : nextList.length - room.questions.length;
      room.questions = nextList;

      res.json({
        success: true,
        addedCount,
        skippedCount: parsed.skippedCount,
        errors: parsed.errors,
        questions: room.questions
      });
    } catch (err) {
      res.status(400).json({ error: String(err.message || 'Gagal membaca dokumen soal.').slice(0, 180) });
    }
  }
);

async function startApplication() {
  const httpServer = http.createServer(app);
  let httpsServer = null;

  if (!IS_CLOUD_OR_PROD) {
    const primaryIp = getLocalIpAddresses()[0] || 'localhost';
    console.log('Membuat sertifikat SSL lokal untuk IP:', primaryIp);
    const pems = await selfsigned.generate(
      [
        { name: 'commonName', value: primaryIp },
        { name: 'organizationName', value: 'QuizPicker' }
      ],
      { days: 365, keySize: 2048, algorithm: 'sha256' }
    );
    httpsServer = https.createServer({ key: pems.private, cert: pems.cert }, app);
  }

  const io = new Server({
    ...(ALLOWED_ORIGINS.length > 0 ? { cors: { origin: ALLOWED_ORIGINS, methods: ['GET', 'POST'] } } : {}),
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      if (isAllowedOrigin(origin, host)) {
        callback(null, true);
      } else {
        callback('Origin tidak diizinkan.', false);
      }
    },
    maxHttpBufferSize: 1e6
  });

  io.attach(httpServer);
  if (httpsServer) io.attach(httpsServer);

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      if (now - (room.lastActivityAt || room.createdAt) > ROOM_IDLE_TTL_MS) {
        if (room.spinTimer) clearTimeout(room.spinTimer);
        rooms.delete(code);
      }
    }
  }, 15 * 60 * 1000);
  cleanupTimer.unref();

  io.on('connection', (socket) => {
    socket.on('host_create_room', (data, callback) => {
      if (!checkSocketRate(socket, 'host_create_room', 12, 60 * 1000)) {
        return callback && callback({ success: false, message: 'Terlalu banyak percobaan membuat room.' });
      }

      const requestedCode = String(data?.roomCode || '').trim().toUpperCase();
      if (requestedCode && !/^[A-Z0-9-]{4,20}$/.test(requestedCode)) {
        return callback && callback({ success: false, message: 'Format kode room tidak valid.' });
      }
      const roomCode = requestedCode || generateRoomCode();
      const title = String(data?.title || '').trim().slice(0, 80) || 'Kuis Kelas Interaktif';

      if (rooms.has(roomCode)) {
        const existing = rooms.get(roomCode);
        if (!matchesHash(String(data?.hostToken || '').trim(), existing.hostTokenHash)) {
          return callback && callback({
            success: false,
            code: 'ROOM_OWNED',
            message: 'Kode room ini sudah aktif dan dimiliki host lain.'
          });
        }
        existing.hostSocketId = socket.id;
        existing.lastActivityAt = Date.now();
        if (data?.title) existing.title = title;

        socket.data.roomCode = roomCode;
        socket.data.isHost = true;
        socket.data.isStudent = false;
        socket.join(roomCode);

        return callback && callback({
          success: true,
          reconnected: true,
          room: {
            code: existing.code,
            title: existing.title,
            participants: Array.from(existing.participants.values()),
            history: existing.history,
            allowRepeatPick: existing.allowRepeatPick,
            questions: existing.questions,
            currentQuestion: existing.currentQuestion
          }
        });
      }

      if (HOST_ACCESS_CODE) {
        const suppliedCode = String(data?.accessCode || '').trim();
        if (!suppliedCode || !constantTimeEquals(suppliedCode, HOST_ACCESS_CODE)) {
          return callback && callback({
            success: false,
            code: 'ACCESS_CODE_REQUIRED',
            message: 'Kode akses guru wajib diisi dan harus sesuai.'
          });
        }
      }

      if (rooms.size >= MAX_ROOMS) {
        return callback && callback({
          success: false,
          message: 'Kapasitas room server sedang penuh. Coba lagi nanti.'
        });
      }

      const hostToken = crypto.randomBytes(32).toString('hex');
      const room = {
        code: roomCode,
        title,
        hostSocketId: socket.id,
        hostTokenHash: sha256Buffer(hostToken),
        allowRepeatPick: false,
        questions: [],
        currentQuestion: null,
        currentWinner: null,
        currentRoundId: 0,
        scoredRounds: new Set(),
        spinTimer: null,
        participants: new Map(),
        history: [],
        createdAt: Date.now(),
        lastActivityAt: Date.now()
      };
      rooms.set(roomCode, room);

      socket.data.roomCode = roomCode;
      socket.data.isHost = true;
      socket.data.isStudent = false;
      socket.join(roomCode);

      if (typeof callback === 'function') {
        callback({
          success: true,
          hostToken,
          room: {
            code: room.code,
            title: room.title,
            participants: [],
            history: [],
            allowRepeatPick: false,
            questions: room.questions,
            currentQuestion: null
          }
        });
      }

      console.log(`[Host] Room aktif: ${roomCode} ("${room.title}")`);
    });

    socket.on('host_update_title', (data, callback) => {
      const room = requireHostSocket(socket, data);
      if (!room) return callback && callback({ success: false, message: 'Akses host tidak valid.' });
      const title = String(data?.title || '').trim().slice(0, 80);
      if (!title) return callback && callback({ success: false, message: 'Judul tidak boleh kosong.' });
      room.title = title;
      io.to(room.code).emit('room_title_updated', { title });
      if (callback) callback({ success: true, title });
    });

    socket.on('student_join', (data, callback) => {
      if (!checkSocketRate(socket, 'student_join', 15, 60 * 1000)) {
        return callback && callback({ success: false, message: 'Terlalu banyak percobaan bergabung.' });
      }

      const roomCode = String(data?.roomCode || '').trim().toUpperCase();
      const studentName = String(data?.name || '').trim().slice(0, 40);

      if (!roomCode || !studentName) {
        return callback && callback({ success: false, message: 'Kode room dan nama wajib diisi.' });
      }

      const room = rooms.get(roomCode);
      if (!room) {
        return callback && callback({
          success: false,
          message: `Sesi ${roomCode} tidak ditemukan atau belum dimulai oleh guru.`
        });
      }

      if (room.participants.size >= MAX_PARTICIPANTS_PER_ROOM) {
        const existsAlready = Array.from(room.participants.values()).some(
          (p) => p.name.toLowerCase() === studentName.toLowerCase()
        );
        if (!existsAlready) {
          return callback && callback({
            success: false,
            message: 'Kapasitas peserta pada sesi ini sudah penuh.'
          });
        }
      }

      for (const p of room.participants.values()) {
        if (
          p.isOnline &&
          !p.isImported &&
          p.name.toLowerCase() === studentName.toLowerCase() &&
          p.id !== socket.id
        ) {
          return callback && callback({
            success: false,
            message: `Nama "${studentName}" sudah digunakan oleh peserta aktif lain.`
          });
        }
      }

      let existingParticipant = null;
      for (const [sId, p] of room.participants.entries()) {
        if (p.name.toLowerCase() === studentName.toLowerCase()) {
          existingParticipant = p;
          room.participants.delete(sId);
          break;
        }
      }

      const participantData = existingParticipant
        ? {
            ...existingParticipant,
            id: socket.id,
            name: studentName,
            isOnline: true,
            isImported: false,
            cameraActive: Boolean(data.cameraActive),
            faceDetected: Boolean(data.faceDetected)
          }
        : {
            id: socket.id,
            name: studentName,
            isOnline: true,
            isImported: false,
            cameraActive: Boolean(data.cameraActive),
            faceDetected: Boolean(data.faceDetected),
            hasBeenPicked: false,
            pickedCount: 0,
            score: 0,
            joinedAt: Date.now()
          };

      room.participants.set(socket.id, participantData);
      touchRoom(room);
      socket.join(roomCode);
      socket.data.roomCode = roomCode;
      socket.data.studentName = studentName;
      socket.data.isStudent = true;
      socket.data.isHost = false;

      io.to(roomCode).emit('participants_updated', {
        participants: Array.from(room.participants.values()),
        recentJoined: participantData
      });

      if (typeof callback === 'function') {
        callback({
          success: true,
          room: {
            code: room.code,
            title: room.title,
            currentQuestion: sanitizeQuestionForStudent(room.currentQuestion)
          },
          participant: participantData
        });
      }
    });

    socket.on('host_import_participants', (data, callback) => {
      const room = requireHostSocket(socket, data);
      if (!room) return callback && callback({ success: false, message: 'Akses host tidak valid.' });

      const names = Array.isArray(data?.names) ? data.names.slice(0, MAX_PARTICIPANTS_PER_ROOM) : [];
      let added = 0;

      names.forEach((rawName) => {
        if (room.participants.size >= MAX_PARTICIPANTS_PER_ROOM) return;
        const cleanName = String(rawName || '').trim().slice(0, 40);
        if (!cleanName) return;
        const exists = Array.from(room.participants.values()).some(
          (p) => p.name.toLowerCase() === cleanName.toLowerCase()
        );
        if (!exists) {
          const id = `imp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
          room.participants.set(id, {
            id,
            name: cleanName,
            isOnline: true,
            isImported: true,
            cameraActive: false,
            faceDetected: false,
            hasBeenPicked: false,
            pickedCount: 0,
            score: 0,
            joinedAt: Date.now()
          });
          added++;
        }
      });

      const list = Array.from(room.participants.values());
      io.to(room.code).emit('participants_updated', { participants: list });
      if (callback) callback({ success: true, added, participants: list });
    });

    socket.on('student_status_update', (status) => {
      if (socket.data.isStudent !== true) return;
      const room = getOrNullRoom(socket.data.roomCode);
      if (!room) return;
      const participant = room.participants.get(socket.id);
      if (!participant) return;

      if (typeof status?.cameraActive === 'boolean') participant.cameraActive = status.cameraActive;
      if (typeof status?.faceDetected === 'boolean') participant.faceDetected = status.faceDetected;

      io.to(room.code).emit('participant_status_changed', {
        id: socket.id,
        name: participant.name,
        cameraActive: participant.cameraActive,
        faceDetected: participant.faceDetected
      });
    });

    // Privacy fix: send student webcam frames ONLY to the room host socket.
    socket.on('student_video_frame', (data) => {
      if (socket.data.isStudent !== true) return;
      const room = getOrNullRoom(socket.data.roomCode);
      if (!room || !room.participants.has(socket.id) || !room.hostSocketId) return;

      const frame = data?.frame;
      if (frame !== null) {
        const now = Date.now();
        if (now - (socket.data.lastFrameAt || 0) < FRAME_MIN_INTERVAL_MS) return;
        if (typeof frame !== 'string' || frame.length > MAX_FRAME_CHARS) return;
        if (!frame.startsWith('data:image/jpeg;base64,') && !frame.startsWith('data:image/webp;base64,')) return;
        socket.data.lastFrameAt = now;
      }

      io.to(room.hostSocketId).emit('stream_frame_update', {
        id: socket.id,
        name: socket.data.studentName,
        frame: frame || null
      });
    });

    socket.on('host_spin_request', (options, callback) => {
      const room = requireHostSocket(socket, options);
      if (!room) {
        return callback && callback({ success: false, message: 'Akses host tidak valid.' });
      }

      const allParticipants = Array.from(room.participants.values()).filter((p) => p.isOnline);
      if (allParticipants.length === 0) {
        return callback && callback({
          success: false,
          message: 'Belum ada peserta aktif untuk diundi.'
        });
      }

      const eligible = room.allowRepeatPick
        ? allParticipants
        : allParticipants.filter((p) => !p.hasBeenPicked);

      if (eligible.length === 0) {
        return callback && callback({
          success: false,
          allPicked: true,
          message: 'Semua peserta sudah pernah terpilih. Klik Reset Undian untuk mulai ulang.'
        });
      }

      if (room.spinTimer) {
        clearTimeout(room.spinTimer);
        room.spinTimer = null;
      }

      const winner = eligible[crypto.randomInt(0, eligible.length)];
      winner.hasBeenPicked = true;
      winner.pickedCount = (winner.pickedCount || 0) + 1;
      room.currentWinner = winner;
      room.currentRoundId += 1;
      const roundId = room.currentRoundId;

      let selectedQuestion = null;
      if (room.questions.length > 0) {
        const lastId = room.currentQuestion?.id;
        const pool = room.questions.length > 1
          ? room.questions.filter((q) => q.id !== lastId)
          : room.questions;
        selectedQuestion = pool[crypto.randomInt(0, pool.length)];
        room.currentQuestion = selectedQuestion;
      }

      room.history.unshift({
        roundId,
        id: winner.id,
        name: winner.name,
        pickedAt: Date.now(),
        score: winner.score || 0,
        delta: 0,
        question: selectedQuestion ? selectedQuestion.text : null
      });

      const durationMs = Math.min(8000, Math.max(2000, Number(options?.durationMs) || 4200));
      const candidates = allParticipants.map((p) => ({
        id: p.id,
        name: p.name,
        cameraActive: p.cameraActive
      }));

      io.to(room.code).emit('spin_started', {
        roundId,
        winnerId: winner.id,
        winnerName: winner.name,
        candidates,
        durationMs,
        eligibleRemaining: room.allowRepeatPick
          ? allParticipants.length
          : allParticipants.filter((p) => !p.hasBeenPicked).length
      });

      room.spinTimer = setTimeout(() => {
        room.spinTimer = null;
        const safeStudentQuestion = sanitizeQuestionForStudent(selectedQuestion);
        const participantsList = Array.from(room.participants.values());

        if (!winner.isImported) {
          io.to(winner.id).emit('you_are_selected', {
            roundId,
            roomCode: room.code,
            name: winner.name,
            question: safeStudentQuestion
          });
        }

        // Send full question (with key) ONLY to host socket; sanitized to everyone else.
        io.to(room.hostSocketId).emit('spin_completed', {
          roundId,
          winner,
          question: selectedQuestion,
          participants: participantsList,
          history: room.history
        });
        io.to(room.code).except(room.hostSocketId).emit('spin_completed', {
          roundId,
          winner,
          question: safeStudentQuestion,
          participants: participantsList,
          history: room.history
        });
      }, durationMs + 250);

      if (typeof callback === 'function') {
        callback({
          success: true,
          roundId,
          winner,
          question: selectedQuestion,
          eligibleRemaining: room.allowRepeatPick
            ? allParticipants.length
            : allParticipants.filter((p) => !p.hasBeenPicked).length
        });
      }

      console.log(`[Spin] Room ${room.code} round #${roundId}: ${winner.name}`);
    });

    socket.on('student_submit_answer', (data, callback) => {
      if (socket.data.isStudent !== true) {
        return callback && callback({ success: false, message: 'Hanya peserta yang dapat mengirim jawaban.' });
      }
      if (!checkSocketRate(socket, 'student_submit_answer', 6, 10 * 1000)) {
        return callback && callback({ success: false, message: 'Terlalu cepat. Tunggu sebentar.' });
      }

      const room = getOrNullRoom(socket.data.roomCode);
      if (!room || !room.participants.has(socket.id)) {
        return callback && callback({ success: false, message: 'Room tidak valid.' });
      }

      const answerText = String(data?.answer || '').trim().slice(0, 600);
      const rawOpt = String(data?.selectedOption || '').trim().toUpperCase();
      const selectedOption = ['A', 'B', 'C', 'D'].includes(rawOpt) ? rawOpt : null;
      const studentName = socket.data.studentName || 'Peserta';

      if (!answerText && !selectedOption) {
        return callback && callback({ success: false, message: 'Jawaban tidak boleh kosong.' });
      }

      touchRoom(room);
      io.to(room.hostSocketId).emit('student_answer_received', {
        studentId: socket.id,
        studentName,
        answer: answerText || `Pilihan ${selectedOption}`,
        selectedOption,
        isGesture: Boolean(data?.isGesture),
        submittedAt: Date.now()
      });

      if (callback) callback({ success: true, message: 'Jawaban terkirim.' });
    });

    socket.on('host_submit_gesture_answer', (data, callback) => {
      const roomByHost = requireHostSocket(socket, data);
      const candidateRoom = getOrNullRoom(data?.roomCode || socket.data.roomCode);
      const tokenAuthorized = candidateRoom && matchesHash(String(data?.hostToken || '').trim(), candidateRoom.hostTokenHash);
      const room = roomByHost || (tokenAuthorized ? candidateRoom : null);

      if (!room) {
        return callback && callback({ success: false, message: 'Akses host atau token gestur tidak valid.' });
      }
      touchRoom(room);

      const option = String(data?.option || '').trim().toUpperCase();
      if (!['A', 'B', 'C', 'D'].includes(option)) {
        return callback && callback({ success: false, message: 'Opsi harus A, B, C, atau D.' });
      }

      const winner = room.currentWinner;
      const studentName = winner ? winner.name : 'Peserta Terpilih';
      const studentId = winner ? winner.id : null;
      const optText = room.currentQuestion?.options?.[option] || '';
      const sourceLabel = String(data?.gestureLabel || `Isyarat tangan: Opsi ${option}`).slice(0, 80);
      const fullAnswer = optText ? `Pilihan ${option}: ${optText} (${sourceLabel})` : `Pilihan ${option} (${sourceLabel})`;

      io.to(room.hostSocketId).emit('student_answer_received', {
        studentId,
        studentName,
        answer: fullAnswer,
        selectedOption: option,
        isGesture: true,
        gestureFingers: Number(data?.fingers) || null,
        gestureLabel: sourceLabel,
        submittedAt: Date.now()
      });

      if (callback) callback({ success: true, option });
    });

    socket.on('host_evaluate_answer', (data, callback) => {
      const room = requireHostSocket(socket, data);
      if (!room) return callback && callback({ success: false, message: 'Akses host tidak valid.' });

      const studentAnswer = String(data?.studentAnswer || '').trim().slice(0, 600);
      const questionTarget = room.currentQuestion || data?.question;
      const keyTarget = room.currentQuestion?.keyAnswer || '';
      const evaluation = evaluateAnswerOffline(questionTarget, keyTarget, studentAnswer);

      const correctKey = questionTarget?.keyAnswer ? String(questionTarget.keyAnswer).toUpperCase() : null;
      const correctOptionText = (correctKey && questionTarget?.options?.[correctKey]) || correctKey || null;

      io.to(room.code).emit('ai_evaluation_result', {
        roundId: room.currentRoundId,
        studentId: room.currentWinner?.id || null,
        evaluation,
        studentAnswer,
        selectedOption: evaluation.selectedOption || null,
        correctKey,
        correctOptionText
      });

      if (callback) callback({ success: true, evaluation });
    });

    socket.on('host_import_questions_text', (data, callback) => {
      const room = requireHostSocket(socket, data);
      if (!room) return callback && callback({ success: false, message: 'Akses host tidak valid.' });

      const rawText = String(data?.text || '').slice(0, 200000);
      const replaceExisting = Boolean(data?.replace);
      const parsed = parseQuestionsFromText(rawText, normalizeQuestion);
      if (parsed.questions.length === 0) {
        return callback && callback({
          success: false,
          message: parsed.errors[0] || 'Tidak ditemukan soal valid dari teks.'
        });
      }

      const nextList = replaceExisting
        ? parsed.questions.slice(0, MAX_QUESTIONS_PER_ROOM)
        : [...room.questions, ...parsed.questions].slice(0, MAX_QUESTIONS_PER_ROOM);
      const addedCount = replaceExisting ? nextList.length : nextList.length - room.questions.length;
      room.questions = nextList;

      io.to(room.hostSocketId).emit('questions_updated', { questions: room.questions });
      if (callback) {
        callback({
          success: true,
          addedCount,
          skippedCount: parsed.skippedCount,
          errors: parsed.errors,
          questions: room.questions
        });
      }
    });

    function applyScoreToParticipant(room, participantId, delta, roundId) {
      const participant = room.participants.get(participantId);
      if (!participant) return null;

      if (roundId && room.scoredRounds.has(roundId)) {
        return { duplicate: true, score: participant.score };
      }

      const safeDelta = Number(delta);
      if (!Number.isFinite(safeDelta) || Math.abs(safeDelta) > 1000) return null;

      participant.score = Math.max(0, (participant.score || 0) + Math.round(safeDelta));
      if (roundId) room.scoredRounds.add(roundId);

      const historyItem = room.history.find((h) => h.id === participantId && (!roundId || h.roundId === roundId));
      if (historyItem) {
        historyItem.score = participant.score;
        historyItem.delta = Math.round(safeDelta);
      }

      if (!participant.isImported) {
        io.to(participantId).emit('score_updated', {
          newScore: participant.score,
          delta: Math.round(safeDelta)
        });
      }

      io.to(room.code).emit('participants_updated', {
        participants: Array.from(room.participants.values()),
        history: room.history
      });

      return { duplicate: false, score: participant.score };
    }

    socket.on('host_apply_ai_score', (data, callback) => {
      const room = requireHostSocket(socket, data);
      if (!room) return callback && callback({ success: false, message: 'Akses host tidak valid.' });
      const result = applyScoreToParticipant(room, data?.participantId, data?.points, data?.roundId);
      if (!result) return callback && callback({ success: false, message: 'Peserta tidak ditemukan.' });
      if (callback) callback({ success: true, newScore: result.score, duplicate: result.duplicate });
    });

    socket.on('host_update_score', (data, callback) => {
      const room = requireHostSocket(socket, data);
      if (!room) return callback && callback({ success: false, message: 'Akses host tidak valid.' });
      const result = applyScoreToParticipant(room, data?.participantId, data?.delta, data?.roundId);
      if (!result) return callback && callback({ success: false, message: 'Peserta tidak ditemukan.' });
      if (callback) callback({ success: true, score: result.score, duplicate: result.duplicate });
    });

    socket.on('host_update_questions', (data, callback) => {
      const room = requireHostSocket(socket, data);
      if (!room) return callback && callback({ success: false, message: 'Akses host tidak valid.' });
      if (!Array.isArray(data?.questions)) {
        return callback && callback({ success: false, message: 'Format daftar soal tidak valid.' });
      }
      room.questions = data.questions
        .slice(0, MAX_QUESTIONS_PER_ROOM)
        .map((q) => normalizeQuestion(q))
        .filter(Boolean);
      io.to(room.hostSocketId).emit('questions_updated', { questions: room.questions });
      if (callback) callback({ success: true, questions: room.questions });
    });

    socket.on('host_clear_questions', (data, callback) => {
      const room = requireHostSocket(socket, data);
      if (!room) return callback && callback({ success: false, message: 'Akses host tidak valid.' });
      room.questions = [];
      room.currentQuestion = null;
      io.to(room.hostSocketId).emit('questions_updated', { questions: room.questions });
      if (callback) callback({ success: true, questions: room.questions });
    });

    socket.on('host_set_active_question', (data, callback) => {
      const room = requireHostSocket(socket, data);
      if (!room) return callback && callback({ success: false });
      const normalized = normalizeQuestion(data?.question);
      room.currentQuestion = normalized;
      io.to(room.hostSocketId).emit('question_changed', { question: room.currentQuestion });
      io.to(room.code).except(room.hostSocketId).emit('question_changed', {
        question: sanitizeQuestionForStudent(room.currentQuestion)
      });
      if (callback) callback({ success: true, question: room.currentQuestion });
    });

    socket.on('host_reset_eligibility', (data, callback) => {
      const room = requireHostSocket(socket, data);
      if (!room) return callback && callback({ success: false });
      for (const p of room.participants.values()) p.hasBeenPicked = false;
      if (data?.clearHistory) room.history = [];
      room.scoredRounds.clear();
      io.to(room.code).emit('participants_updated', {
        participants: Array.from(room.participants.values()),
        history: room.history,
        message: 'Status undian direset.'
      });
      if (callback) callback({ success: true });
    });

    socket.on('host_reset_room', (data, callback) => {
      const room = requireHostSocket(socket, data);
      if (!room) return callback && callback({ success: false });
      if (room.spinTimer) {
        clearTimeout(room.spinTimer);
        room.spinTimer = null;
      }
      room.participants.clear();
      room.history = [];
      room.currentQuestion = null;
      room.currentWinner = null;
      room.scoredRounds.clear();
      io.to(room.code).emit('room_reset_by_host', {
        message: 'Sesi telah direset oleh guru.'
      });
      if (callback) callback({ success: true });
    });

    socket.on('host_toggle_repeat_pick', (data) => {
      const room = requireHostSocket(socket, data);
      if (!room) return;
      room.allowRepeatPick = Boolean(data?.allowRepeatPick);
      io.to(room.code).emit('settings_updated', { allowRepeatPick: room.allowRepeatPick });
    });

    socket.on('host_kick_participant', (data, callback) => {
      const room = requireHostSocket(socket, data);
      if (!room) return callback && callback({ success: false });
      const participantId = data?.participantId;
      if (room.participants.has(participantId)) {
        const p = room.participants.get(participantId);
        room.participants.delete(participantId);
        if (!p.isImported) {
          io.to(participantId).emit('kicked', { message: 'Kamu dikeluarkan dari sesi oleh guru.' });
        }
        io.to(room.code).emit('participants_updated', {
          participants: Array.from(room.participants.values())
        });
        io.to(room.hostSocketId).emit('stream_frame_update', { id: participantId, frame: null });
        if (callback) callback({ success: true });
      } else if (callback) {
        callback({ success: false, message: 'Peserta tidak ditemukan.' });
      }
    });

    socket.on('disconnect', () => {
      const room = getOrNullRoom(socket.data.roomCode);
      if (!room) return;
      if (socket.data.isStudent) {
        const participant = room.participants.get(socket.id);
        if (participant) {
          participant.isOnline = false;
          participant.cameraActive = false;
          participant.faceDetected = false;
          io.to(room.code).emit('participant_disconnected', {
            id: socket.id,
            name: participant.name,
            participants: Array.from(room.participants.values())
          });
          if (room.hostSocketId) {
            io.to(room.hostSocketId).emit('stream_frame_update', {
              id: socket.id,
              name: participant.name,
              frame: null
            });
          }
        }
      }
    });
  });

  httpServer.listen(HTTP_PORT, '0.0.0.0', () => {
    console.log('\nQuiz Picker Server Aktif');
    console.log(`  Mode: ${IS_CLOUD_OR_PROD ? 'PRODUKSI (Cloud/Reverse Proxy)' : 'LOKAL (LAN + Self-Signed HTTPS)'}`);
    console.log(`  HTTP Port: ${HTTP_PORT}`);
    if (!IS_CLOUD_OR_PROD) {
      const ips = getLocalIpAddresses();
      console.log(`  Host (Laptop Guru):  http://localhost:${HTTP_PORT}/host.html`);
      ips.forEach((ip) => {
        console.log(`  Mahasiswa (HTTPS):   https://${ip}:${HTTPS_PORT}/join.html`);
        console.log(`  Mahasiswa (HTTP):    http://${ip}:${HTTP_PORT}/join.html`);
      });
    }
    console.log(`  Penilaian: Otomatis lokal (tanpa API key)`);
    console.log(`  Host access code wajib: ${HOST_ACCESS_CODE ? 'YA' : 'TIDAK'}\n`);
  });

  if (httpsServer) {
    httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
      console.log(`HTTPS server siap di port ${HTTPS_PORT} untuk kamera ponsel.`);
    });
  }

  const shutdown = () => {
    clearInterval(cleanupTimer);
    rooms.forEach((room) => {
      if (room.spinTimer) clearTimeout(room.spinTimer);
    });
    httpServer.close();
    if (httpsServer) httpsServer.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startApplication().catch((err) => {
  console.error('Gagal menjalankan server:', err);
  process.exit(1);
});
