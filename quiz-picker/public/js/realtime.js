// Universal realtime client: uses native WebSocket on Cloudflare Durable Objects
// and automatically falls back to Socket.IO when running on the local Node.js server.

(function () {
  function generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    let suffix = '';
    for (let i = 0; i < 4; i++) suffix += chars[bytes[i] % chars.length];
    return 'QUIZ-' + suffix;
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('Gagal memuat ' + src));
      document.head.appendChild(s);
    });
  }

  window.createQuizSocket = function createQuizSocket() {
    const listeners = new Map();
    const pendingAcks = new Map();
    let mode = 'detecting'; // 'detecting' | 'cloudflare-do' | 'socket.io'
    let sio = null;
    let ws = null;
    let wsRoom = '';
    let wsReady = false;
    let wsId = null;
    let msgCounter = 0;
    let manualClose = false;
    let reconnectTimer = null;
    let reconnectAttempt = 0;
    const queuedEmits = [];
    let connectWaiters = [];

    function dispatch(event, data) {
      const fns = listeners.get(event);
      if (!fns) return;
      fns.forEach((fn) => {
        try {
          fn(data);
        } catch (err) {
          console.error('[realtime listener error]', event, err);
        }
      });
    }

    function resolveWaiters(ok, err) {
      const list = connectWaiters;
      connectWaiters = [];
      list.forEach((w) => (ok ? w.resolve() : w.reject(err)));
    }

    function clearPendingAcks(message) {
      for (const [, entry] of pendingAcks.entries()) {
        clearTimeout(entry.timer);
        if (typeof entry.cb === 'function') {
          entry.cb({ success: false, message: message || 'Koneksi terputus.' });
        }
      }
      pendingAcks.clear();
    }

    function openRoomWebSocket(roomCode) {
      const cleanRoom = String(roomCode || '').trim().toUpperCase();
      if (!cleanRoom) return Promise.reject(new Error('Kode room tidak valid.'));

      if (ws && wsRoom === cleanRoom && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        if (wsReady) return Promise.resolve();
        return new Promise((resolve, reject) => connectWaiters.push({ resolve, reject }));
      }

      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (ws) {
        manualClose = true;
        try { ws.close(); } catch (_) {}
        manualClose = false;
        ws = null;
        wsReady = false;
      }

      wsRoom = cleanRoom;
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${location.host}/ws?room=${encodeURIComponent(cleanRoom)}`;

      return new Promise((resolve, reject) => {
        connectWaiters.push({ resolve, reject });
        try {
          ws = new WebSocket(url);
        } catch (err) {
          dispatch('connect_error', err);
          resolveWaiters(false, err);
          return;
        }

        ws.addEventListener('message', (evt) => {
          let msg;
          try {
            msg = JSON.parse(evt.data);
          } catch (_) {
            return;
          }

          if (msg.t === 'welcome') {
            wsId = msg.id || null;
            wsReady = true;
            reconnectAttempt = 0;
            dispatch('connect');
            resolveWaiters(true);
            flushQueuedEmits();
            return;
          }

          if (msg.t === 'ack') {
            const entry = pendingAcks.get(msg.id);
            if (entry) {
              clearTimeout(entry.timer);
              pendingAcks.delete(msg.id);
              if (typeof entry.cb === 'function') entry.cb(msg.d);
            }
            return;
          }

          if (msg.t === 'ev' && msg.e) {
            dispatch(msg.e, msg.d);
          }
        });

        ws.addEventListener('error', (err) => {
          dispatch('connect_error', err);
        });

        ws.addEventListener('close', () => {
          const wasReady = wsReady;
          wsReady = false;
          ws = null;
          clearPendingAcks('Koneksi ke server terputus.');
          if (wasReady) dispatch('disconnect');
          resolveWaiters(false, new Error('Koneksi WebSocket gagal dibuka.'));

          if (!manualClose && wsRoom) {
            const delay = Math.min(8000, 1200 * Math.pow(1.4, reconnectAttempt));
            reconnectAttempt += 1;
            reconnectTimer = setTimeout(() => {
              if (mode === 'cloudflare-do' && wsRoom) {
                openRoomWebSocket(wsRoom).catch(() => {});
              }
            }, delay);
          }
        });
      });
    }

    function sendWsEvent(event, payload, ackFn) {
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        if (typeof ackFn === 'function') ackFn({ success: false, message: 'Belum terhubung ke server.' });
        return;
      }
      const id = ++msgCounter;
      if (typeof ackFn === 'function') {
        const timer = setTimeout(() => {
          pendingAcks.delete(id);
          ackFn({ success: false, message: 'Waktu tunggu server habis.' });
        }, 12000);
        pendingAcks.set(id, { cb: ackFn, timer });
      }
      ws.send(JSON.stringify({ t: 'ev', id, e: event, d: payload }));
    }

    function flushQueuedEmits() {
      while (queuedEmits.length > 0) {
        const item = queuedEmits.shift();
        performEmit(item.event, item.payload, item.ackFn);
      }
    }

    function performEmit(event, payload, ackFn) {
      if (mode === 'socket.io' && sio) {
        if (typeof ackFn === 'function') sio.emit(event, payload, ackFn);
        else sio.emit(event, payload);
        return;
      }

      if (mode === 'detecting') {
        queuedEmits.push({ event, payload, ackFn });
        return;
      }

      if (event === 'host_create_room') {
        const data = Object.assign({}, payload || {});
        if (!data.roomCode) data.roomCode = generateRoomCode();
        openRoomWebSocket(data.roomCode)
          .then(() => sendWsEvent(event, data, ackFn))
          .catch((err) => {
            if (typeof ackFn === 'function') ackFn({ success: false, message: err.message });
          });
        return;
      }

      if (event === 'student_join') {
        const data = Object.assign({}, payload || {});
        const code = String(data.roomCode || '').trim().toUpperCase();
        if (!code) {
          if (typeof ackFn === 'function') ackFn({ success: false, message: 'Kode room wajib diisi.' });
          return;
        }
        data.roomCode = code;
        openRoomWebSocket(code)
          .then(() => sendWsEvent(event, data, ackFn))
          .catch((err) => {
            if (typeof ackFn === 'function') ackFn({ success: false, message: err.message });
          });
        return;
      }

      if (ws && ws.readyState === WebSocket.OPEN && wsReady) {
        sendWsEvent(event, payload, ackFn);
      } else if (wsRoom) {
        openRoomWebSocket(wsRoom)
          .then(() => sendWsEvent(event, payload, ackFn))
          .catch((err) => {
            if (typeof ackFn === 'function') ackFn({ success: false, message: err.message });
          });
      } else if (typeof ackFn === 'function') {
        ackFn({ success: false, message: 'Belum terhubung ke room.' });
      }
    }

    async function initTransport() {
      let transport = 'socket.io';
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (res.ok) {
          const health = await res.json();
          if (health.transport === 'cloudflare-do') transport = 'cloudflare-do';
        }
      } catch (_) {}

      if (transport === 'cloudflare-do') {
        mode = 'cloudflare-do';
        // Signal ready for pages waiting on initial socket bootstrap (host.html creates room on load).
        dispatch('transport_ready', { transport: mode });
        flushQueuedEmits();
        return;
      }

      mode = 'socket.io';
      try {
        if (typeof window.io !== 'function') {
          await loadScript('/socket.io/socket.io.js');
        }
        sio = window.io();
        for (const [event, fns] of listeners.entries()) {
          if (event === 'transport_ready') continue;
          fns.forEach((fn) => sio.on(event, fn));
        }
        dispatch('transport_ready', { transport: mode });
        flushQueuedEmits();
      } catch (err) {
        dispatch('connect_error', err);
      }
    }

    initTransport();

    return {
      get mode() {
        return mode;
      },
      get connected() {
        if (mode === 'socket.io') return Boolean(sio && sio.connected);
        return Boolean(ws && ws.readyState === WebSocket.OPEN && wsReady);
      },
      get id() {
        if (mode === 'socket.io') return sio ? sio.id : null;
        return wsId;
      },
      on(event, fn) {
        if (!listeners.has(event)) listeners.set(event, []);
        listeners.get(event).push(fn);
        if (mode === 'socket.io' && sio && event !== 'transport_ready') {
          sio.on(event, fn);
        }
      },
      emit(event, payload, ackFn) {
        if (typeof payload === 'function') {
          ackFn = payload;
          payload = undefined;
        }
        performEmit(event, payload, ackFn);
      }
    };
  };
})();
