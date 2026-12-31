import { DurableObject } from 'cloudflare:workers';
import QRCode from 'qrcode';
import {
  MAX_PARTICIPANTS_PER_ROOM,
  MAX_QUESTIONS_PER_ROOM,
  normalizeQuestion,
  sanitizeQuestionForStudent,
  evaluateAnswerOffline,
  formatQuestionsAsText,
  parseQuestionsFromText,
  extractTextFromDocxArrayBuffer,
  buildQuestionsDocxBytes
} from './quiz-core.js';

const MAX_FRAME_CHARS = 350000;
const FRAME_MIN_INTERVAL_MS = 120;
const MAX_DOC_BYTES = 2 * 1024 * 1024;
const ROOM_IDLE_TTL_MS = 6 * 60 * 60 * 1000;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net; script-src-attr 'none'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self' ws: wss: https://cdn.jsdelivr.net https://storage.googleapis.com; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
};

function withSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS
    }
  });
}

function randomHex(byteLen = 32) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomInt(max) {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return arr[0] % max;
}

async function sha256Hex(value) {
  const data = new TextEncoder().encode(String(value || ''));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqualStr(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  const len = Math.max(sa.length, sb.length);
  let diff = sa.length ^ sb.length;
  for (let i = 0; i < len; i++) {
    diff |= (sa.charCodeAt(i) || 0) ^ (sb.charCodeAt(i) || 0);
  }
  return diff === 0;
}

async function matchesHash(plain, expectedHex) {
  if (!plain || !expectedHex) return false;
  const candidate = await sha256Hex(plain);
  return timingSafeEqualStr(candidate, expectedHex);
}

function isAllowedOrigin(origin, reqHost, env) {
  if (!origin) return true;
  const cleanOrigin = origin.replace(/\/+$/, '');
  const publicUrl = String(env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (publicUrl && cleanOrigin === publicUrl) return true;

  const extra = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  if (extra.includes(cleanOrigin)) return true;

  try {
    const parsed = new URL(cleanOrigin);
    if (reqHost && parsed.host.toLowerCase() === String(reqHost).toLowerCase()) return true;
  } catch (_) {
    return false;
  }
  return false;
}

function validateQrUrl(rawUrl, requestUrl, env) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch (_) {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (!parsed.pathname.endsWith('/join.html') && !parsed.pathname.endsWith('/join')) return false;

  const targetHost = parsed.hostname.toLowerCase();
  if (targetHost === new URL(requestUrl).hostname.toLowerCase()) return true;

  const publicUrl = String(env.PUBLIC_URL || '').trim();
  if (publicUrl) {
    try {
      if (targetHost === new URL(publicUrl).hostname.toLowerCase()) return true;
    } catch (_) {}
  }
  return false;
}

function isValidRoomCode(code) {
  return /^[A-Z0-9-]{4,20}$/.test(String(code || '').trim().toUpperCase());
}

export class QuizRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.env = env;
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS kv (
        k TEXT PRIMARY KEY,
        v TEXT NOT NULL
      )
    `);
  }

  getKV(key, fallback) {
    const rows = this.ctx.storage.sql.exec('SELECT v FROM kv WHERE k = ?', key).toArray();
    if (rows.length === 0) return fallback;
    try {
      return JSON.parse(rows[0].v);
    } catch (_) {
      return fallback;
    }
  }

  setKV(key, value) {
    this.ctx.storage.sql.exec(
      'INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v',
      key,
      JSON.stringify(value)
    );
  }

  getMeta() {
    const meta = this.getKV('meta', null);
    if (!meta) return null;
    if (Date.now() - (meta.lastActivityAt || meta.createdAt || 0) > ROOM_IDLE_TTL_MS) {
      return null;
    }
    return meta;
  }

  saveMeta(meta) {
    meta.lastActivityAt = Date.now();
    this.setKV('meta', meta);
  }

  getQuestions() {
    return this.getKV('questions', []);
  }

  setQuestions(list) {
    this.setKV('questions', list);
  }

  getParticipants() {
    return this.getKV('participants', []);
  }

  setParticipants(list) {
    this.setKV('participants', list);
  }

  getHistory() {
    return this.getKV('history', []);
  }

  setHistory(list) {
    this.setKV('history', list);
  }

  sendJson(ws, obj) {
    try {
      ws.send(JSON.stringify(obj));
    } catch (_) {}
  }

  sendEvent(ws, event, data) {
    this.sendJson(ws, { t: 'ev', e: event, d: data });
  }

  sendAck(ws, id, data) {
    if (id !== undefined && id !== null) {
      this.sendJson(ws, { t: 'ack', id, d: data });
    }
  }

  getSockets() {
    return this.ctx.getWebSockets();
  }

  getAttachment(ws) {
    return ws.deserializeAttachment() || {};
  }

  setAttachment(ws, next) {
    ws.serializeAttachment(next);
  }

  emitToHosts(event, data) {
    for (const ws of this.getSockets()) {
      const att = this.getAttachment(ws);
      if (att.role === 'host') this.sendEvent(ws, event, data);
    }
  }

  emitToStudents(event, data) {
    for (const ws of this.getSockets()) {
      const att = this.getAttachment(ws);
      if (att.role !== 'host') this.sendEvent(ws, event, data);
    }
  }

  emitToRoom(event, data) {
    for (const ws of this.getSockets()) {
      this.sendEvent(ws, event, data);
    }
  }

  emitToParticipant(participantId, event, data) {
    for (const ws of this.getSockets()) {
      const att = this.getAttachment(ws);
      if (att.role === 'student' && att.participantId === participantId) {
        this.sendEvent(ws, event, data);
      }
    }
  }

  checkRate(ws, action, maxCount, windowMs) {
    const att = this.getAttachment(ws);
    const buckets = att.rateBuckets && typeof att.rateBuckets === 'object' ? att.rateBuckets : {};
    const now = Date.now();
    const cur = buckets[action];
    if (!cur || now - cur.start > windowMs) {
      buckets[action] = { start: now, count: 1 };
      this.setAttachment(ws, { ...att, rateBuckets: buckets });
      return true;
    }
    if (cur.count >= maxCount) return false;
    cur.count += 1;
    buckets[action] = cur;
    this.setAttachment(ws, { ...att, rateBuckets: buckets });
    return true;
  }

  requireHostWs(ws) {
    const meta = this.getMeta();
    const att = this.getAttachment(ws);
    if (!meta || att.role !== 'host' || !att.hostSessionId || att.hostSessionId !== meta.activeHostSessionId) {
      return null;
    }
    this.saveMeta(meta);
    return meta;
  }

  async requireHostHttp(request) {
    const meta = this.getMeta();
    if (!meta) {
      return { error: jsonResponse({ error: 'Room tidak ditemukan atau sudah berakhir.' }, 404) };
    }
    const token = String(request.headers.get('x-host-token') || '').trim();
    if (!(await matchesHash(token, meta.hostTokenHashHex))) {
      return { error: jsonResponse({ error: 'Akses ditolak: token host tidak valid.' }, 403) };
    }
    this.saveMeta(meta);
    return { meta };
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === '/ws') {
      const origin = request.headers.get('origin');
      const host = request.headers.get('host');
      if (!isAllowedOrigin(origin, host, this.env)) {
        return new Response('Origin tidak diizinkan.', { status: 403 });
      }
      if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
        return new Response('Expected WebSocket upgrade', { status: 426 });
      }

      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      const socketId = 'ws_' + randomHex(8);

      this.ctx.acceptWebSocket(server);
      this.setAttachment(server, {
        socketId,
        role: 'guest',
        participantId: null,
        name: '',
        hostSessionId: null,
        lastFrameAt: 0,
        rateBuckets: {}
      });

      this.sendJson(server, { t: 'welcome', id: socketId });
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === '/api/questions/export-docx' && request.method === 'POST') {
      const auth = await this.requireHostHttp(request);
      if (auth.error) return auth.error;
      try {
        const body = await request.json().catch(() => ({}));
        const includeAnswers = body?.includeAnswers !== false;
        const title = String(body?.title || auth.meta.title || 'Bank Soal Quiz Picker').trim().slice(0, 80);
        const bytes = await buildQuestionsDocxBytes(this.getQuestions(), {
          title,
          roomCode: auth.meta.code,
          includeAnswers
        });
        const suffix = includeAnswers ? 'Lengkap' : 'Siswa';
        const filename = `Bank_Soal_${auth.meta.code}_${suffix}.docx`.replace(/[^a-zA-Z0-9._-]/g, '_');
        return new Response(bytes, {
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'Content-Disposition': `attachment; filename="${filename}"`,
            ...SECURITY_HEADERS
          }
        });
      } catch (err) {
        return jsonResponse({ error: 'Gagal membuat dokumen DOCX: ' + String(err.message || '').slice(0, 120) }, 500);
      }
    }

    if (url.pathname === '/api/questions/export-txt' && request.method === 'POST') {
      const auth = await this.requireHostHttp(request);
      if (auth.error) return auth.error;
      const body = await request.json().catch(() => ({}));
      const includeAnswers = body?.includeAnswers !== false;
      const title = String(body?.title || auth.meta.title || 'Bank Soal Quiz Picker').trim().slice(0, 80);
      const text = formatQuestionsAsText(this.getQuestions(), { title, includeAnswers });
      const suffix = includeAnswers ? 'Lengkap' : 'Siswa';
      const filename = `Bank_Soal_${auth.meta.code}_${suffix}.txt`.replace(/[^a-zA-Z0-9._-]/g, '_');
      return new Response('\uFEFF' + text, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          ...SECURITY_HEADERS
        }
      });
    }

    if (url.pathname === '/api/questions/import-doc' && request.method === 'POST') {
      const auth = await this.requireHostHttp(request);
      if (auth.error) return auth.error;

      let rawName = '';
      try {
        rawName = decodeURIComponent(String(request.headers.get('x-filename') || '')).trim().toLowerCase();
      } catch (_) {
        return jsonResponse({ error: 'Nama file tidak valid.' }, 400);
      }
      const replaceExisting = String(request.headers.get('x-replace') || '') === '1';

      const arrBuf = await request.arrayBuffer();
      if (!arrBuf || arrBuf.byteLength === 0) {
        return jsonResponse({ error: 'File dokumen kosong atau tidak terbaca.' }, 400);
      }
      if (arrBuf.byteLength > MAX_DOC_BYTES) {
        return jsonResponse({ error: 'Ukuran file maksimal 2 MB.' }, 400);
      }

      try {
        let rawText = '';
        if (rawName.endsWith('.docx')) {
          rawText = await extractTextFromDocxArrayBuffer(arrBuf);
        } else if (rawName.endsWith('.txt') || rawName.endsWith('.md')) {
          rawText = new TextDecoder('utf-8').decode(arrBuf);
        } else {
          return jsonResponse({ error: 'Format file belum didukung. Gunakan .docx, .txt, atau .md.' }, 400);
        }

        const parsed = parseQuestionsFromText(rawText);
        if (parsed.questions.length === 0) {
          return jsonResponse(
            { error: parsed.errors[0] || 'Tidak ditemukan soal pilihan ganda valid di dalam dokumen.' },
            400
          );
        }

        const current = this.getQuestions();
        const nextList = replaceExisting
          ? parsed.questions.slice(0, MAX_QUESTIONS_PER_ROOM)
          : [...current, ...parsed.questions].slice(0, MAX_QUESTIONS_PER_ROOM);
        const addedCount = replaceExisting ? nextList.length : nextList.length - current.length;
        this.setQuestions(nextList);

        return jsonResponse({
          success: true,
          addedCount,
          skippedCount: parsed.skippedCount,
          errors: parsed.errors,
          questions: nextList
        });
      } catch (err) {
        return jsonResponse({ error: String(err.message || 'Gagal membaca dokumen soal.').slice(0, 180) }, 400);
      }
    }

    return jsonResponse({ error: 'Endpoint room tidak ditemukan.' }, 404);
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string' || message.length > 1000000) return;
    let parsed;
    try {
      parsed = JSON.parse(message);
    } catch (_) {
      return;
    }
    if (!parsed || parsed.t !== 'ev' || !parsed.e) return;

    const event = String(parsed.e);
    const data = parsed.d && typeof parsed.d === 'object' ? parsed.d : {};
    const msgId = parsed.id;

    try {
      await this.handleEvent(ws, event, data, msgId);
    } catch (err) {
      this.sendAck(ws, msgId, { success: false, message: String(err.message || 'Terjadi kesalahan server.') });
    }
  }

  async handleEvent(ws, event, data, msgId) {
    const att = this.getAttachment(ws);

    if (event === 'host_create_room') {
      if (!this.checkRate(ws, 'host_create_room', 12, 60000)) {
        return this.sendAck(ws, msgId, { success: false, message: 'Terlalu banyak percobaan membuat room.' });
      }
      const roomCode = String(data.roomCode || '').trim().toUpperCase();
      if (!isValidRoomCode(roomCode)) {
        return this.sendAck(ws, msgId, { success: false, message: 'Format kode room tidak valid.' });
      }
      const title = String(data.title || '').trim().slice(0, 80) || 'Kuis Kelas Interaktif';
      const existing = this.getMeta();

      if (existing) {
        const providedToken = String(data.hostToken || '').trim();
        if (!(await matchesHash(providedToken, existing.hostTokenHashHex))) {
          return this.sendAck(ws, msgId, {
            success: false,
            code: 'ROOM_OWNED',
            message: 'Kode room ini sudah aktif dan dimiliki host lain.'
          });
        }
        existing.activeHostSessionId = att.socketId;
        if (data.title) existing.title = title;
        this.saveMeta(existing);
        this.setAttachment(ws, { ...att, role: 'host', hostSessionId: att.socketId });

        return this.sendAck(ws, msgId, {
          success: true,
          reconnected: true,
          room: {
            code: existing.code,
            title: existing.title,
            participants: this.getParticipants(),
            history: this.getHistory(),
            allowRepeatPick: Boolean(existing.allowRepeatPick),
            questions: this.getQuestions(),
            currentQuestion: existing.currentQuestion || null
          }
        });
      }

      const requiredCode = String(this.env.HOST_ACCESS_CODE || '').trim();
      if (requiredCode) {
        const supplied = String(data.accessCode || '').trim();
        const suppliedHash = await sha256Hex(supplied);
        const expectedHash = await sha256Hex(requiredCode);
        if (!supplied || !timingSafeEqualStr(suppliedHash, expectedHash)) {
          return this.sendAck(ws, msgId, {
            success: false,
            code: 'ACCESS_CODE_REQUIRED',
            message: 'Kode akses guru wajib diisi dan harus sesuai.'
          });
        }
      }

      const hostToken = randomHex(32);
      const hostTokenHashHex = await sha256Hex(hostToken);
      const meta = {
        code: roomCode,
        title,
        hostTokenHashHex,
        activeHostSessionId: att.socketId,
        allowRepeatPick: false,
        currentQuestion: null,
        currentWinner: null,
        currentRoundId: 0,
        scoredRounds: [],
        pendingSpin: null,
        createdAt: Date.now(),
        lastActivityAt: Date.now()
      };
      this.saveMeta(meta);
      this.setQuestions([]);
      this.setParticipants([]);
      this.setHistory([]);
      this.setAttachment(ws, { ...att, role: 'host', hostSessionId: att.socketId });

      return this.sendAck(ws, msgId, {
        success: true,
        hostToken,
        room: {
          code: meta.code,
          title: meta.title,
          participants: [],
          history: [],
          allowRepeatPick: false,
          questions: [],
          currentQuestion: null
        }
      });
    }

    if (event === 'student_join') {
      if (!this.checkRate(ws, 'student_join', 15, 60000)) {
        return this.sendAck(ws, msgId, { success: false, message: 'Terlalu banyak percobaan bergabung.' });
      }
      const meta = this.getMeta();
      const roomCode = String(data.roomCode || '').trim().toUpperCase();
      const studentName = String(data.name || '').trim().slice(0, 40);

      if (!roomCode || !studentName) {
        return this.sendAck(ws, msgId, { success: false, message: 'Kode room dan nama wajib diisi.' });
      }
      if (!meta) {
        return this.sendAck(ws, msgId, {
          success: false,
          message: `Sesi ${roomCode} tidak ditemukan atau belum dimulai oleh guru.`
        });
      }

      const participants = this.getParticipants();
      const existingIdx = participants.findIndex(
        (p) => p.name.toLowerCase() === studentName.toLowerCase()
      );

      if (existingIdx === -1 && participants.length >= MAX_PARTICIPANTS_PER_ROOM) {
        return this.sendAck(ws, msgId, {
          success: false,
          message: 'Kapasitas peserta pada sesi ini sudah penuh.'
        });
      }

      if (existingIdx !== -1) {
        const existingP = participants[existingIdx];
        if (existingP.isOnline && !existingP.isImported && existingP.id !== att.socketId) {
          return this.sendAck(ws, msgId, {
            success: false,
            message: `Nama "${studentName}" sudah digunakan oleh peserta aktif lain.`
          });
        }
      }

      let participantData;
      if (existingIdx !== -1) {
        const prev = participants[existingIdx];
        participantData = {
          ...prev,
          id: prev.isImported ? att.socketId : prev.id,
          name: studentName,
          isOnline: true,
          isImported: false,
          cameraActive: Boolean(data.cameraActive),
          faceDetected: Boolean(data.faceDetected)
        };
        participants[existingIdx] = participantData;
      } else {
        participantData = {
          id: att.socketId,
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
        participants.push(participantData);
      }

      this.setParticipants(participants);
      this.saveMeta(meta);
      this.setAttachment(ws, {
        ...att,
        role: 'student',
        participantId: participantData.id,
        name: studentName
      });

      this.emitToRoom('participants_updated', {
        participants,
        recentJoined: participantData
      });

      return this.sendAck(ws, msgId, {
        success: true,
        room: {
          code: meta.code,
          title: meta.title,
          currentQuestion: sanitizeQuestionForStudent(meta.currentQuestion)
        },
        participant: participantData
      });
    }

    if (event === 'student_status_update') {
      if (att.role !== 'student' || !att.participantId) return;
      const participants = this.getParticipants();
      const p = participants.find((x) => x.id === att.participantId);
      if (!p) return;
      if (typeof data.cameraActive === 'boolean') p.cameraActive = data.cameraActive;
      if (typeof data.faceDetected === 'boolean') p.faceDetected = data.faceDetected;
      this.setParticipants(participants);
      this.emitToRoom('participant_status_changed', {
        id: p.id,
        name: p.name,
        cameraActive: p.cameraActive,
        faceDetected: p.faceDetected
      });
      return;
    }

    if (event === 'student_video_frame') {
      if (att.role !== 'student' || !att.participantId) return;
      const frame = data.frame;
      if (frame !== null) {
        const now = Date.now();
        if (now - (att.lastFrameAt || 0) < FRAME_MIN_INTERVAL_MS) return;
        if (typeof frame !== 'string' || frame.length > MAX_FRAME_CHARS) return;
        if (!frame.startsWith('data:image/jpeg;base64,') && !frame.startsWith('data:image/webp;base64,')) return;
        this.setAttachment(ws, { ...att, lastFrameAt: now });
      }
      this.emitToHosts('stream_frame_update', {
        id: att.participantId,
        name: att.name,
        frame: frame || null
      });
      return;
    }

    if (event === 'student_submit_answer') {
      if (att.role !== 'student' || !att.participantId) {
        return this.sendAck(ws, msgId, { success: false, message: 'Hanya peserta yang dapat mengirim jawaban.' });
      }
      if (!this.checkRate(ws, 'student_submit_answer', 6, 10000)) {
        return this.sendAck(ws, msgId, { success: false, message: 'Terlalu cepat. Tunggu sebentar.' });
      }
      const meta = this.getMeta();
      if (!meta) return this.sendAck(ws, msgId, { success: false, message: 'Room tidak valid.' });
      const answerText = String(data.answer || '').trim().slice(0, 600);
      const rawOpt = String(data.selectedOption || '').trim().toUpperCase();
      const selectedOption = ['A', 'B', 'C', 'D'].includes(rawOpt) ? rawOpt : null;
      if (!answerText && !selectedOption) {
        return this.sendAck(ws, msgId, { success: false, message: 'Jawaban tidak boleh kosong.' });
      }
      this.saveMeta(meta);
      this.emitToHosts('student_answer_received', {
        studentId: att.participantId,
        studentName: att.name || 'Peserta',
        answer: answerText || `Pilihan ${selectedOption}`,
        selectedOption,
        isGesture: Boolean(data.isGesture),
        submittedAt: Date.now()
      });
      return this.sendAck(ws, msgId, { success: true, message: 'Jawaban terkirim.' });
    }

    // All events below require an authorized host WebSocket
    if (event === 'host_update_title') {
      const meta = this.requireHostWs(ws);
      if (!meta) return this.sendAck(ws, msgId, { success: false, message: 'Akses host tidak valid.' });
      const title = String(data.title || '').trim().slice(0, 80);
      if (!title) return this.sendAck(ws, msgId, { success: false, message: 'Judul tidak boleh kosong.' });
      meta.title = title;
      this.saveMeta(meta);
      this.emitToRoom('room_title_updated', { title });
      return this.sendAck(ws, msgId, { success: true, title });
    }

    if (event === 'host_import_participants') {
      const meta = this.requireHostWs(ws);
      if (!meta) return this.sendAck(ws, msgId, { success: false, message: 'Akses host tidak valid.' });
      const participants = this.getParticipants();
      const names = Array.isArray(data.names) ? data.names.slice(0, MAX_PARTICIPANTS_PER_ROOM) : [];
      let added = 0;
      for (const rawName of names) {
        if (participants.length >= MAX_PARTICIPANTS_PER_ROOM) break;
        const cleanName = String(rawName || '').trim().slice(0, 40);
        if (!cleanName) continue;
        if (!participants.some((p) => p.name.toLowerCase() === cleanName.toLowerCase())) {
          participants.push({
            id: `imp_${Date.now().toString(36)}_${randomHex(3)}`,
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
      }
      this.setParticipants(participants);
      this.emitToRoom('participants_updated', { participants });
      return this.sendAck(ws, msgId, { success: true, added, participants });
    }

    if (event === 'host_spin_request') {
      const meta = this.requireHostWs(ws);
      if (!meta) return this.sendAck(ws, msgId, { success: false, message: 'Akses host tidak valid.' });
      const participants = this.getParticipants();
      const online = participants.filter((p) => p.isOnline);
      if (online.length === 0) {
        return this.sendAck(ws, msgId, { success: false, message: 'Belum ada peserta aktif untuk diundi.' });
      }
      const eligible = meta.allowRepeatPick ? online : online.filter((p) => !p.hasBeenPicked);
      if (eligible.length === 0) {
        return this.sendAck(ws, msgId, {
          success: false,
          allPicked: true,
          message: 'Semua peserta sudah pernah terpilih. Klik Reset Undian untuk mulai ulang.'
        });
      }

      const winner = eligible[randomInt(eligible.length)];
      winner.hasBeenPicked = true;
      winner.pickedCount = (winner.pickedCount || 0) + 1;
      meta.currentWinner = winner;
      meta.currentRoundId = (meta.currentRoundId || 0) + 1;
      const roundId = meta.currentRoundId;

      const questions = this.getQuestions();
      let selectedQuestion = null;
      if (questions.length > 0) {
        const lastId = meta.currentQuestion?.id;
        const pool = questions.length > 1 ? questions.filter((q) => q.id !== lastId) : questions;
        selectedQuestion = pool[randomInt(pool.length)];
        meta.currentQuestion = selectedQuestion;
      } else {
        meta.currentQuestion = null;
      }

      const history = this.getHistory();
      history.unshift({
        roundId,
        id: winner.id,
        name: winner.name,
        pickedAt: Date.now(),
        score: winner.score || 0,
        delta: 0,
        question: selectedQuestion ? selectedQuestion.text : null
      });
      this.setParticipants(participants);
      this.setHistory(history);

      const durationMs = Math.min(8000, Math.max(2000, Number(data.durationMs) || 4200));
      meta.pendingSpin = { roundId, winnerId: winner.id };
      this.saveMeta(meta);

      const eligibleRemaining = meta.allowRepeatPick
        ? online.length
        : participants.filter((p) => p.isOnline && !p.hasBeenPicked).length;

      this.emitToRoom('spin_started', {
        roundId,
        winnerId: winner.id,
        winnerName: winner.name,
        candidates: online.map((p) => ({ id: p.id, name: p.name, cameraActive: p.cameraActive })),
        durationMs,
        eligibleRemaining
      });

      await this.ctx.storage.setAlarm(Date.now() + durationMs + 250);

      return this.sendAck(ws, msgId, {
        success: true,
        roundId,
        winner,
        question: selectedQuestion,
        eligibleRemaining
      });
    }

    if (event === 'host_submit_gesture_answer') {
      const meta = this.requireHostWs(ws);
      if (!meta) return this.sendAck(ws, msgId, { success: false, message: 'Akses host tidak valid.' });
      const option = String(data.option || '').trim().toUpperCase();
      if (!['A', 'B', 'C', 'D'].includes(option)) {
        return this.sendAck(ws, msgId, { success: false, message: 'Opsi harus A, B, C, atau D.' });
      }
      const winner = meta.currentWinner;
      const optText = meta.currentQuestion?.options?.[option] || '';
      const sourceLabel = String(data.gestureLabel || `Isyarat tangan: Opsi ${option}`).slice(0, 80);
      const fullAnswer = optText
        ? `Pilihan ${option}: ${optText} (${sourceLabel})`
        : `Pilihan ${option} (${sourceLabel})`;

      this.emitToHosts('student_answer_received', {
        studentId: winner ? winner.id : null,
        studentName: winner ? winner.name : 'Peserta Terpilih',
        answer: fullAnswer,
        selectedOption: option,
        isGesture: true,
        gestureFingers: Number(data.fingers) || null,
        gestureLabel: sourceLabel,
        submittedAt: Date.now()
      });
      return this.sendAck(ws, msgId, { success: true, option });
    }

    if (event === 'host_evaluate_answer') {
      const meta = this.requireHostWs(ws);
      if (!meta) return this.sendAck(ws, msgId, { success: false, message: 'Akses host tidak valid.' });
      const studentAnswer = String(data.studentAnswer || '').trim().slice(0, 600);
      const questionTarget = meta.currentQuestion || data.question;
      const keyTarget = meta.currentQuestion?.keyAnswer || '';
      const evaluation = evaluateAnswerOffline(questionTarget, keyTarget, studentAnswer);

      const correctKey = questionTarget?.keyAnswer ? String(questionTarget.keyAnswer).toUpperCase() : null;
      const correctOptionText = (correctKey && questionTarget?.options?.[correctKey]) || correctKey || null;

      this.emitToRoom('ai_evaluation_result', {
        roundId: meta.currentRoundId,
        studentId: meta.currentWinner?.id || null,
        evaluation,
        studentAnswer,
        selectedOption: evaluation.selectedOption || null,
        correctKey,
        correctOptionText
      });
      return this.sendAck(ws, msgId, { success: true, evaluation });
    }

    if (event === 'host_apply_ai_score' || event === 'host_update_score') {
      const meta = this.requireHostWs(ws);
      if (!meta) return this.sendAck(ws, msgId, { success: false, message: 'Akses host tidak valid.' });
      const participantId = data.participantId;
      const roundId = data.roundId;
      const deltaRaw = event === 'host_apply_ai_score' ? data.points : data.delta;
      const safeDelta = Number(deltaRaw);
      if (!Number.isFinite(safeDelta) || Math.abs(safeDelta) > 1000) {
        return this.sendAck(ws, msgId, { success: false, message: 'Nilai poin tidak valid.' });
      }
      const participants = this.getParticipants();
      const p = participants.find((x) => x.id === participantId);
      if (!p) return this.sendAck(ws, msgId, { success: false, message: 'Peserta tidak ditemukan.' });

      const scoredRounds = Array.isArray(meta.scoredRounds) ? meta.scoredRounds : [];
      if (roundId && scoredRounds.includes(roundId)) {
        return this.sendAck(ws, msgId, { success: true, score: p.score, newScore: p.score, duplicate: true });
      }

      p.score = Math.max(0, (p.score || 0) + Math.round(safeDelta));
      if (roundId) {
        scoredRounds.push(roundId);
        meta.scoredRounds = scoredRounds.slice(-500);
      }

      const history = this.getHistory();
      const hItem = history.find((h) => h.id === participantId && (!roundId || h.roundId === roundId));
      if (hItem) {
        hItem.score = p.score;
        hItem.delta = Math.round(safeDelta);
      }

      this.setParticipants(participants);
      this.setHistory(history);
      this.saveMeta(meta);

      if (!p.isImported) {
        this.emitToParticipant(participantId, 'score_updated', {
          newScore: p.score,
          delta: Math.round(safeDelta)
        });
      }
      this.emitToRoom('participants_updated', { participants, history });
      return this.sendAck(ws, msgId, { success: true, score: p.score, newScore: p.score, duplicate: false });
    }

    if (event === 'host_update_questions') {
      const meta = this.requireHostWs(ws);
      if (!meta) return this.sendAck(ws, msgId, { success: false, message: 'Akses host tidak valid.' });
      if (!Array.isArray(data.questions)) {
        return this.sendAck(ws, msgId, { success: false, message: 'Format daftar soal tidak valid.' });
      }
      const normalized = data.questions
        .slice(0, MAX_QUESTIONS_PER_ROOM)
        .map((q) => normalizeQuestion(q))
        .filter(Boolean);
      this.setQuestions(normalized);
      this.emitToHosts('questions_updated', { questions: normalized });
      return this.sendAck(ws, msgId, { success: true, questions: normalized });
    }

    if (event === 'host_import_questions_text') {
      const meta = this.requireHostWs(ws);
      if (!meta) return this.sendAck(ws, msgId, { success: false, message: 'Akses host tidak valid.' });
      const parsed = parseQuestionsFromText(String(data.text || '').slice(0, 200000));
      if (parsed.questions.length === 0) {
        return this.sendAck(ws, msgId, {
          success: false,
          message: parsed.errors[0] || 'Tidak ditemukan soal valid dari teks.'
        });
      }
      const current = this.getQuestions();
      const nextList = data.replace
        ? parsed.questions.slice(0, MAX_QUESTIONS_PER_ROOM)
        : [...current, ...parsed.questions].slice(0, MAX_QUESTIONS_PER_ROOM);
      const addedCount = data.replace ? nextList.length : nextList.length - current.length;
      this.setQuestions(nextList);
      this.emitToHosts('questions_updated', { questions: nextList });
      return this.sendAck(ws, msgId, {
        success: true,
        addedCount,
        skippedCount: parsed.skippedCount,
        errors: parsed.errors,
        questions: nextList
      });
    }

    if (event === 'host_clear_questions') {
      const meta = this.requireHostWs(ws);
      if (!meta) return this.sendAck(ws, msgId, { success: false, message: 'Akses host tidak valid.' });
      meta.currentQuestion = null;
      this.setQuestions([]);
      this.saveMeta(meta);
      this.emitToHosts('questions_updated', { questions: [] });
      return this.sendAck(ws, msgId, { success: true, questions: [] });
    }

    if (event === 'host_set_active_question') {
      const meta = this.requireHostWs(ws);
      if (!meta) return this.sendAck(ws, msgId, { success: false });
      const normalized = normalizeQuestion(data.question);
      meta.currentQuestion = normalized;
      this.saveMeta(meta);
      this.emitToHosts('question_changed', { question: normalized });
      this.emitToStudents('question_changed', { question: sanitizeQuestionForStudent(normalized) });
      return this.sendAck(ws, msgId, { success: true, question: normalized });
    }

    if (event === 'host_reset_eligibility') {
      const meta = this.requireHostWs(ws);
      if (!meta) return this.sendAck(ws, msgId, { success: false });
      const participants = this.getParticipants().map((p) => ({ ...p, hasBeenPicked: false }));
      this.setParticipants(participants);
      let history = this.getHistory();
      if (data.clearHistory) {
        history = [];
        this.setHistory(history);
      }
      meta.scoredRounds = [];
      this.saveMeta(meta);
      this.emitToRoom('participants_updated', { participants, history, message: 'Status undian direset.' });
      return this.sendAck(ws, msgId, { success: true });
    }

    if (event === 'host_reset_room') {
      const meta = this.requireHostWs(ws);
      if (!meta) return this.sendAck(ws, msgId, { success: false });
      await this.ctx.storage.deleteAlarm();
      meta.pendingSpin = null;
      meta.currentQuestion = null;
      meta.currentWinner = null;
      meta.scoredRounds = [];
      this.saveMeta(meta);
      this.setParticipants([]);
      this.setHistory([]);
      this.emitToRoom('room_reset_by_host', { message: 'Sesi telah direset oleh guru.' });
      return this.sendAck(ws, msgId, { success: true });
    }

    if (event === 'host_toggle_repeat_pick') {
      const meta = this.requireHostWs(ws);
      if (!meta) return;
      meta.allowRepeatPick = Boolean(data.allowRepeatPick);
      this.saveMeta(meta);
      this.emitToRoom('settings_updated', { allowRepeatPick: meta.allowRepeatPick });
      return;
    }

    if (event === 'host_kick_participant') {
      const meta = this.requireHostWs(ws);
      if (!meta) return this.sendAck(ws, msgId, { success: false });
      const participantId = data.participantId;
      const participants = this.getParticipants();
      const idx = participants.findIndex((p) => p.id === participantId);
      if (idx === -1) {
        return this.sendAck(ws, msgId, { success: false, message: 'Peserta tidak ditemukan.' });
      }
      const [removed] = participants.splice(idx, 1);
      this.setParticipants(participants);
      if (!removed.isImported) {
        this.emitToParticipant(participantId, 'kicked', { message: 'Kamu dikeluarkan dari sesi oleh guru.' });
      }
      this.emitToRoom('participants_updated', { participants });
      this.emitToHosts('stream_frame_update', { id: participantId, frame: null });
      return this.sendAck(ws, msgId, { success: true });
    }
  }

  async alarm() {
    const meta = this.getMeta();
    if (!meta || !meta.pendingSpin) return;
    const { roundId, winnerId } = meta.pendingSpin;
    meta.pendingSpin = null;
    this.saveMeta(meta);

    const participants = this.getParticipants();
    const winner = participants.find((p) => p.id === winnerId) || meta.currentWinner;
    if (!winner) return;

    const fullQ = meta.currentQuestion || null;
    const safeQ = sanitizeQuestionForStudent(fullQ);
    const history = this.getHistory();

    if (!winner.isImported) {
      this.emitToParticipant(winner.id, 'you_are_selected', {
        roundId,
        roomCode: meta.code,
        name: winner.name,
        question: safeQ
      });
    }

    this.emitToHosts('spin_completed', {
      roundId,
      winner,
      question: fullQ,
      participants,
      history
    });
    this.emitToStudents('spin_completed', {
      roundId,
      winner,
      question: safeQ,
      participants,
      history
    });
  }

  async webSocketClose(ws) {
    this.handleDisconnect(ws);
  }

  async webSocketError(ws) {
    this.handleDisconnect(ws);
  }

  handleDisconnect(ws) {
    const att = this.getAttachment(ws);
    if (att.role !== 'student' || !att.participantId) return;
    const meta = this.getMeta();
    if (!meta) return;

    const participants = this.getParticipants();
    const p = participants.find((x) => x.id === att.participantId);
    if (!p) return;

    p.isOnline = false;
    p.cameraActive = false;
    p.faceDetected = false;
    this.setParticipants(participants);

    this.emitToRoom('participant_disconnected', {
      id: p.id,
      name: p.name,
      participants
    });
    this.emitToHosts('stream_frame_update', {
      id: p.id,
      name: p.name,
      frame: null
    });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/health') {
      return jsonResponse({
        ok: true,
        isProduction: true,
        transport: 'cloudflare-do',
        recommendedLobbyFrameMs: 2500,
        recommendedWinnerFrameMs: 450,
        hostAccessCodeRequired: Boolean(String(env.HOST_ACCESS_CODE || '').trim())
      });
    }

    if (url.pathname === '/api/network-info') {
      const publicBaseUrl = String(env.PUBLIC_URL || '').trim().replace(/\/+$/, '') || url.origin;
      return jsonResponse({
        isProduction: true,
        transport: 'cloudflare-do',
        publicBaseUrl,
        httpPort: null,
        httpsPort: null,
        ips: [],
        primaryIp: new URL(publicBaseUrl).hostname,
        httpUrl: publicBaseUrl,
        httpsUrl: publicBaseUrl
      });
    }

    if (url.pathname === '/api/qr') {
      const targetUrl = String(url.searchParams.get('url') || '').trim();
      if (!targetUrl || !validateQrUrl(targetUrl, request.url, env)) {
        return jsonResponse({ error: 'URL QR tidak valid atau tidak diizinkan.' }, 400);
      }
      try {
        const svg = await QRCode.toString(targetUrl, {
          type: 'svg',
          width: 320,
          margin: 2,
          color: { dark: '#2B2244', light: '#FFFFFF' }
        });
        const dataUrl = 'data:image/svg+xml;base64,' + btoa(svg);
        return jsonResponse({ qr: dataUrl });
      } catch (_) {
        return jsonResponse({ error: 'Gagal membuat QR Code.' }, 500);
      }
    }

    if (url.pathname === '/ws') {
      const roomCode = String(url.searchParams.get('room') || '').trim().toUpperCase();
      if (!isValidRoomCode(roomCode)) {
        return new Response('Kode room tidak valid.', { status: 400 });
      }
      const id = env.QUIZ_ROOM.idFromName(roomCode);
      const stub = env.QUIZ_ROOM.get(id);
      return stub.fetch(request);
    }

    if (url.pathname.startsWith('/api/questions/')) {
      const roomCode = String(request.headers.get('x-room-code') || '').trim().toUpperCase();
      if (!isValidRoomCode(roomCode)) {
        return jsonResponse({ error: 'Header x-room-code tidak valid.' }, 400);
      }
      const id = env.QUIZ_ROOM.idFromName(roomCode);
      const stub = env.QUIZ_ROOM.get(id);
      return stub.fetch(request);
    }

    const assetResponse = await env.ASSETS.fetch(request);
    return withSecurityHeaders(assetResponse);
  }
};
