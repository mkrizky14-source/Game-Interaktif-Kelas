// Student mobile controller: camera streaming, face check, multiple choice, and voice input.

const socket = createQuizSocket();

const state = {
  roomCode: '',
  participantId: '',
  studentName: '',
  score: 0,
  transport: 'detecting',
  lobbyFrameMs: 250,
  winnerFrameMs: 150,
  isCameraActive: false,
  isFaceDetected: false,
  mediaStream: null,
  facingMode: 'user',
  detectionInterval: null,
  streamingTimer: null,
  isWinner: false,
  currentQuestion: null,
  selectedOption: null,
  speechRecognition: null,
  isRecordingVoice: false,
  offscreenCanvas: null,
  latestEvaluation: null,
  lastReportedStatus: { cameraActive: null, faceDetected: null }
};

const dom = {
  joinFormSection: document.getElementById('joinFormSection'),
  joinForm: document.getElementById('joinForm'),
  lobbySection: document.getElementById('lobbySection'),
  lobbyAvatar: document.getElementById('lobbyAvatar'),
  selectedScreen: document.getElementById('selectedScreen'),
  selectedStudentName: document.getElementById('selectedStudentName'),
  btnDismissSelected: document.getElementById('btnDismissSelected'),
  httpsWarningBanner: document.getElementById('httpsWarningBanner'),
  btnSwitchToHttps: document.getElementById('btnSwitchToHttps'),

  inputRoomCode: document.getElementById('inputRoomCode'),
  inputStudentName: document.getElementById('inputStudentName'),
  btnJoinRoom: document.getElementById('btnJoinRoom'),

  lobbyRoomBadge: document.getElementById('lobbyRoomBadge'),
  lobbyTitle: document.getElementById('lobbyTitle'),
  lobbyStudentName: document.getElementById('lobbyStudentName'),
  studentScoreDisplay: document.getElementById('studentScoreDisplay'),
  statusSocket: document.getElementById('statusSocket'),
  statusCamera: document.getElementById('statusCamera'),
  statusFace: document.getElementById('statusFace'),
  streamFpsLabel: document.getElementById('streamFpsLabel'),

  cameraPreview: document.getElementById('cameraPreview'),
  detectionCanvas: document.getElementById('detectionCanvas'),
  faceScanReticle: document.getElementById('faceScanReticle'),
  badgeCameraHud: document.getElementById('badgeCameraHud'),
  badgeFaceHud: document.getElementById('badgeFaceHud'),
  btnToggleCamera: document.getElementById('btnToggleCamera'),
  btnFlipCamera: document.getElementById('btnFlipCamera'),
  btnLeaveRoom: document.getElementById('btnLeaveRoom'),

  studentQCategory: document.getElementById('studentQCategory'),
  studentQText: document.getElementById('studentQText'),
  btnMobileSpeakQuestion: document.getElementById('btnMobileSpeakQuestion'),
  inputStudentAnswerText: document.getElementById('inputStudentAnswerText'),
  btnVoiceInput: document.getElementById('btnVoiceInput'),
  voiceBtnLabel: document.getElementById('voiceBtnLabel'),
  btnSendAnswer: document.getElementById('btnSendAnswer'),

  studentAiResultCard: document.getElementById('studentAiResultCard'),
  studentAiScoreBadge: document.getElementById('studentAiScoreBadge'),
  studentAiFeedbackMsg: document.getElementById('studentAiFeedbackMsg'),
  studentAiFunnyBox: document.getElementById('studentAiFunnyBox'),
  studentAiFunnyTitle: document.getElementById('studentAiFunnyTitle'),
  studentAiFunnyText: document.getElementById('studentAiFunnyText'),
  studentModelAnswerText: document.getElementById('studentModelAnswerText'),
  btnMobileSpeakFeedback: document.getElementById('btnMobileSpeakFeedback'),

  studentOptionsContainer: document.getElementById('studentOptionsContainer'),
  btnStudentOptA: document.getElementById('btnStudentOptA'),
  btnStudentOptB: document.getElementById('btnStudentOptB'),
  btnStudentOptC: document.getElementById('btnStudentOptC'),
  btnStudentOptD: document.getElementById('btnStudentOptD'),
  textStudentOptA: document.getElementById('textStudentOptA'),
  textStudentOptB: document.getElementById('textStudentOptB'),
  textStudentOptC: document.getElementById('textStudentOptC'),
  textStudentOptD: document.getElementById('textStudentOptD')
};

async function initStudentPage() {
  const urlParams = new URLSearchParams(window.location.search);
  const roomParam = urlParams.get('room');
  if (roomParam) dom.inputRoomCode.value = roomParam.trim().toUpperCase();

  const savedName = localStorage.getItem('quiz_student_name');
  if (savedName) dom.inputStudentName.value = savedName;

  try {
    const hRes = await fetch('/api/health', { cache: 'no-store' });
    if (hRes.ok) {
      const health = await hRes.json();
      if (health.transport) state.transport = health.transport;
      if (Number(health.recommendedLobbyFrameMs) >= 150) state.lobbyFrameMs = Number(health.recommendedLobbyFrameMs);
      if (Number(health.recommendedWinnerFrameMs) >= 120) state.winnerFrameMs = Number(health.recommendedWinnerFrameMs);
    }
  } catch (_) {}

  const isLocalhost = ['localhost', '127.0.0.1', '::1'].includes(location.hostname);
  if (!window.isSecureContext && location.protocol === 'http:' && !isLocalhost) {
    let httpsPort = 3443;
    let isProduction = false;
    try {
      const res = await fetch('/api/network-info');
      const info = await res.json();
      isProduction = Boolean(info.isProduction);
      if (info.httpsPort) httpsPort = info.httpsPort;
    } catch (_) {}

    dom.httpsWarningBanner.style.display = 'flex';
    dom.btnSwitchToHttps.onclick = () => {
      if (isProduction) {
        location.href = `https://${location.hostname}${location.pathname}${location.search}`;
      } else {
        location.href = `https://${location.hostname}:${httpsPort}${location.pathname}${location.search}`;
      }
    };
  }

  state.offscreenCanvas = document.createElement('canvas');
  state.offscreenCanvas.width = 240;
  state.offscreenCanvas.height = 180;
  initVoiceRecognition();
}

function initVoiceRecognition() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) return;
  try {
    const rec = new SpeechRec();
    rec.lang = 'id-ID';
    rec.continuous = false;
    rec.interimResults = false;
    rec.onstart = () => {
      state.isRecordingVoice = true;
      dom.btnVoiceInput.classList.add('recording');
      dom.voiceBtnLabel.textContent = 'Mendengarkan...';
    };
    rec.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      const current = dom.inputStudentAnswerText.value.trim();
      dom.inputStudentAnswerText.value = current ? `${current} ${transcript}` : transcript;
    };
    rec.onerror = stopVoiceRecognition;
    rec.onend = stopVoiceRecognition;
    state.speechRecognition = rec;
  } catch (_) {}
}

function stopVoiceRecognition() {
  state.isRecordingVoice = false;
  dom.btnVoiceInput.classList.remove('recording');
  dom.voiceBtnLabel.textContent = 'Bicara';
}

dom.btnVoiceInput.addEventListener('click', () => {
  if (!state.speechRecognition) {
    showToast('Browser ponsel ini belum mendukung dikte suara. Pilih tombol atau ketik langsung.', 'info');
    return;
  }
  if (state.isRecordingVoice) {
    state.speechRecognition.stop();
  } else {
    try {
      state.speechRecognition.start();
    } catch (_) {
      stopVoiceRecognition();
    }
  }
});

// Join session
dom.joinForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const roomCode = dom.inputRoomCode.value.trim().toUpperCase();
  const studentName = dom.inputStudentName.value.trim();

  if (!roomCode) {
    showToast('Masukkan kode room terlebih dahulu.', 'error');
    dom.inputRoomCode.focus();
    return;
  }
  if (!studentName) {
    showToast('Masukkan nama mahasiswa terlebih dahulu.', 'error');
    dom.inputStudentName.focus();
    return;
  }
  if (socket.mode === 'socket.io' && !socket.connected) {
    showToast('Belum terhubung ke server. Coba lagi sebentar.', 'error');
    return;
  }

  dom.btnJoinRoom.disabled = true;
  dom.btnJoinRoom.textContent = 'Menghubungkan...';

  await startCamera(true);

  socket.emit(
    'student_join',
    {
      roomCode,
      name: studentName,
      cameraActive: state.isCameraActive,
      faceDetected: state.isFaceDetected
    },
    (response) => {
      dom.btnJoinRoom.disabled = false;
      dom.btnJoinRoom.textContent = 'Gabung ke Sesi';

      if (!response || !response.success) {
        stopCameraTracks();
        showToast(response?.message || 'Gagal bergabung ke sesi.', 'error');
        return;
      }

      state.roomCode = roomCode;
      state.participantId = response.participant?.id || '';
      state.studentName = studentName;
      state.score = Number(response.participant?.score) || 0;
      localStorage.setItem('quiz_student_name', studentName);
      localStorage.setItem('quiz_student_room', roomCode);

      dom.joinFormSection.style.display = 'none';
      dom.httpsWarningBanner.style.display = 'none';
      dom.lobbySection.style.display = 'flex';
      dom.lobbyRoomBadge.textContent = roomCode;
      dom.lobbyTitle.textContent = response.room?.title || 'Kuis Interaktif Kelas';
      dom.lobbyStudentName.textContent = studentName;
      dom.lobbyAvatar.textContent = getInitials(studentName);
      dom.lobbyAvatar.className = `avatar avatar-lg avatar-${getAvatarTone(studentName)}`;
      dom.studentScoreDisplay.textContent = `${state.score} pts`;

      startFaceDetectionLoop();
      startVideoStreamLoop();
      showToast(`Bergabung ke room ${roomCode}.`, 'success');
    }
  );
});

// Camera handling
async function startCamera(isInitialAttempt = false) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setCameraFallback('Gunakan HTTPS agar kamera aktif');
    return false;
  }

  stopCameraTracks();

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: state.facingMode },
        width: { ideal: 480 },
        height: { ideal: 360 }
      }
    });
  } catch (err1) {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
    } catch (err2) {
      setCameraFallback(err2.name === 'NotAllowedError' ? 'Izin kamera ditolak' : 'Kamera tidak tersedia');
      if (!isInitialAttempt) {
        showToast('Kamera tidak dapat diakses. Kamu tetap bisa mengikuti kuis.', 'info');
      }
      return false;
    }
  }

  state.mediaStream = stream;
  const video = dom.cameraPreview;
  video.srcObject = stream;
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
  video.muted = true;
  await video.play().catch(() => {});

  state.isCameraActive = true;
  dom.statusCamera.className = 'badge badge-online';
  dom.statusCamera.textContent = 'Aktif';
  dom.badgeCameraHud.textContent = 'Kamera Aktif';
  dom.btnToggleCamera.textContent = 'Matikan Kamera';
  dom.streamFpsLabel.textContent = 'Mengirim video ke layar guru';
  reportStatusToServer();
  return true;
}

function stopCameraTracks() {
  if (state.mediaStream) {
    state.mediaStream.getTracks().forEach((t) => t.stop());
    state.mediaStream = null;
  }
}

function stopCamera() {
  stopCameraTracks();
  dom.cameraPreview.srcObject = null;
  state.isCameraActive = false;
  state.isFaceDetected = false;
  dom.statusCamera.className = 'badge badge-offline';
  dom.statusCamera.textContent = 'Mati';
  dom.badgeCameraHud.textContent = 'Kamera Mati';
  dom.btnToggleCamera.textContent = 'Aktifkan Kamera';
  dom.streamFpsLabel.textContent = 'Kamera tidak mengirim video';
  updateFaceStatus(false);
  reportStatusToServer();
  socket.emit('student_video_frame', { frame: null });
}

function setCameraFallback(reason) {
  state.isCameraActive = false;
  state.isFaceDetected = false;
  dom.statusCamera.className = 'badge badge-offline';
  dom.statusCamera.textContent = 'Mati';
  dom.badgeCameraHud.textContent = 'Kamera Mati';
  dom.btnToggleCamera.textContent = 'Coba Kamera';
  dom.streamFpsLabel.textContent = reason || 'Kamera mati';
  updateFaceStatus(false);
  reportStatusToServer();
  socket.emit('student_video_frame', { frame: null });
}

dom.btnToggleCamera.addEventListener('click', () => {
  if (state.isCameraActive) {
    stopCamera();
    showToast('Kamera dimatikan.', 'info');
  } else {
    startCamera().then((ok) => {
      if (ok) showToast('Kamera diaktifkan.', 'success');
    });
  }
});

dom.btnFlipCamera.addEventListener('click', () => {
  state.facingMode = state.facingMode === 'user' ? 'environment' : 'user';
  startCamera().then((ok) => {
    if (ok) showToast(state.facingMode === 'user' ? 'Kamera depan aktif.' : 'Kamera belakang aktif.', 'info');
  });
});

function startVideoStreamLoop() {
  if (state.streamingTimer) clearTimeout(state.streamingTimer);
  function schedule() {
    state.streamingTimer = setTimeout(() => {
      sendFrameToHost();
      schedule();
    }, state.isWinner ? state.winnerFrameMs : state.lobbyFrameMs);
  }
  schedule();
}

function sendFrameToHost() {
  if (!state.isCameraActive || !dom.cameraPreview.videoWidth) return;
  const ctx = state.offscreenCanvas.getContext('2d');
  ctx.drawImage(dom.cameraPreview, 0, 0, state.offscreenCanvas.width, state.offscreenCanvas.height);
  try {
    socket.emit('student_video_frame', { frame: state.offscreenCanvas.toDataURL('image/jpeg', 0.42) });
  } catch (_) {}
}

// Local face presence check
let nativeFaceDetector = null;
if ('FaceDetector' in window) {
  try {
    nativeFaceDetector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 });
  } catch (_) {}
}

function startFaceDetectionLoop() {
  if (state.detectionInterval) clearInterval(state.detectionInterval);
  state.detectionInterval = setInterval(async () => {
    if (!state.isCameraActive || !dom.cameraPreview.videoWidth) {
      if (state.isFaceDetected) updateFaceStatus(false);
      return;
    }
    let found = false;
    if (nativeFaceDetector) {
      try {
        const faces = await nativeFaceDetector.detect(dom.cameraPreview);
        found = faces && faces.length > 0;
      } catch (_) {
        found = detectFaceCanvasFallback();
      }
    } else {
      found = detectFaceCanvasFallback();
    }
    updateFaceStatus(found);
  }, 600);
}

function detectFaceCanvasFallback() {
  const video = dom.cameraPreview;
  if (!video.videoWidth || !video.videoHeight) return false;
  const canvas = dom.detectionCanvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const w = 120;
  const h = 90;
  canvas.width = w;
  canvas.height = h;
  ctx.drawImage(video, 0, 0, w, h);

  const cx = Math.floor(w * 0.25);
  const cy = Math.floor(h * 0.2);
  const cw = Math.floor(w * 0.5);
  const ch = Math.floor(h * 0.6);

  try {
    const data = ctx.getImageData(cx, cy, cw, ch).data;
    let skin = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const y = 0.299 * r + 0.587 * g + 0.114 * b;
      const cb = -0.1687 * r - 0.3313 * g + 0.5 * b + 128;
      const cr = 0.5 * r - 0.4187 * g - 0.0813 * b + 128;
      if (y > 35 && cb >= 77 && cb <= 135 && cr >= 130 && cr <= 178) skin++;
    }
    return skin / (cw * ch) >= 0.16;
  } catch (_) {
    return false;
  }
}

function updateFaceStatus(detected) {
  if (state.isFaceDetected === detected) return;
  state.isFaceDetected = detected;
  dom.faceScanReticle.classList.toggle('detected', detected);
  dom.statusFace.className = `badge ${detected ? 'badge-online' : 'badge-warning'}`;
  dom.statusFace.textContent = detected ? 'Terdeteksi' : 'Menunggu';
  dom.badgeFaceHud.textContent = detected ? 'Wajah Terdeteksi' : 'Posisikan Wajah';
  reportStatusToServer();
}

function reportStatusToServer() {
  if (
    state.lastReportedStatus.cameraActive === state.isCameraActive &&
    state.lastReportedStatus.faceDetected === state.isFaceDetected
  ) return;
  state.lastReportedStatus.cameraActive = state.isCameraActive;
  state.lastReportedStatus.faceDetected = state.isFaceDetected;
  socket.emit('student_status_update', {
    cameraActive: state.isCameraActive,
    faceDetected: state.isFaceDetected
  });
}

// Selected student question & answering
function resetOptionButtons() {
  ['A', 'B', 'C', 'D'].forEach((letter) => {
    const btn = dom['btnStudentOpt' + letter];
    if (!btn) return;
    btn.className = `btn-student-option opt-${letter.toLowerCase()}`;
    btn.disabled = false;
  });
}

function renderStudentQuestion(question) {
  state.currentQuestion = question || null;
  state.selectedOption = null;
  resetOptionButtons();

  if (question) {
    dom.studentQCategory.textContent = question.category || 'SOAL KUIS';
    dom.studentQText.textContent = question.text;
    if (question.options && (question.options.A || question.options.B)) {
      dom.textStudentOptA.textContent = question.options.A || '-';
      dom.textStudentOptB.textContent = question.options.B || '-';
      dom.textStudentOptC.textContent = question.options.C || '-';
      dom.textStudentOptD.textContent = question.options.D || '-';
      dom.studentOptionsContainer.style.display = 'grid';
    } else {
      dom.studentOptionsContainer.style.display = 'none';
    }
  } else {
    dom.studentQCategory.textContent = 'SOAL KUIS';
    dom.studentQText.textContent = 'Dengarkan pertanyaan yang dibacakan guru di depan kelas.';
    dom.studentOptionsContainer.style.display = 'none';
  }
}

socket.on('you_are_selected', (data) => {
  state.isWinner = true;
  state.latestEvaluation = null;
  dom.selectedStudentName.textContent = data.name || state.studentName;
  renderStudentQuestion(data.question);

  dom.inputStudentAnswerText.value = '';
  dom.btnSendAnswer.disabled = false;
  dom.btnSendAnswer.textContent = 'Kirim Jawaban ke Layar Guru';
  dom.studentAiResultCard.style.display = 'none';
  dom.selectedScreen.style.display = 'flex';
  dom.selectedScreen.scrollTop = 0;

  SoundFX.playSelected();
  triggerVibrate([300, 120, 300]);
  Confetti.fire(2200, 50);
});

socket.on('question_changed', (data) => {
  if (!state.isWinner) return;
  renderStudentQuestion(data?.question);
  dom.inputStudentAnswerText.value = '';
  dom.btnSendAnswer.disabled = false;
  dom.btnSendAnswer.textContent = 'Kirim Jawaban ke Layar Guru';
  dom.studentAiResultCard.style.display = 'none';
});

['A', 'B', 'C', 'D'].forEach((letter) => {
  dom['btnStudentOpt' + letter].addEventListener('click', () => selectStudentOption(letter));
});

function selectStudentOption(letter) {
  state.selectedOption = letter;
  ['A', 'B', 'C', 'D'].forEach((l) => {
    dom['btnStudentOpt' + l].classList.toggle('is-selected', l === letter);
  });
  const optVal = state.currentQuestion?.options?.[letter] || '';
  dom.inputStudentAnswerText.value = optVal ? `Pilihan ${letter}: ${optVal}` : `Pilihan ${letter}`;
  SoundFX.playPop();
  triggerVibrate([60]);
  submitAnswerToServer(letter);
}

dom.btnMobileSpeakQuestion.addEventListener('click', () => {
  if (!state.currentQuestion) return;
  let text = `Pertanyaan: ${state.currentQuestion.text}.`;
  if (state.currentQuestion.options) {
    text += ` A: ${state.currentQuestion.options.A}. B: ${state.currentQuestion.options.B}. C: ${state.currentQuestion.options.C}. D: ${state.currentQuestion.options.D}.`;
  }
  AiVoice.speak(text);
});

dom.btnSendAnswer.addEventListener('click', () => submitAnswerToServer(state.selectedOption));

function submitAnswerToServer(chosenOption) {
  const answerText = dom.inputStudentAnswerText.value.trim();
  if (!answerText && !chosenOption) {
    showToast('Pilih opsi A sampai D atau ketik jawaban dulu.', 'error');
    return;
  }

  dom.btnSendAnswer.disabled = true;
  dom.btnSendAnswer.textContent = 'Mengirim jawaban...';

  socket.emit(
    'student_submit_answer',
    {
      roomCode: state.roomCode,
      studentName: state.studentName,
      answer: answerText || `Pilihan ${chosenOption}`,
      selectedOption: chosenOption || state.selectedOption || null
    },
    (res) => {
      if (res && res.success) {
        dom.btnSendAnswer.textContent = 'Menunggu evaluasi...';
        showToast('Jawaban terkirim ke layar guru.', 'success');
      } else {
        dom.btnSendAnswer.disabled = false;
        dom.btnSendAnswer.textContent = 'Kirim Jawaban ke Layar Guru';
        showToast(res?.message || 'Gagal mengirim jawaban.', 'error');
      }
    }
  );
}

socket.on('ai_evaluation_result', (data) => {
  // Only react if this student is the active winner for the round.
  if (!state.isWinner && data?.studentId !== state.participantId && data?.studentId !== socket.id) return;
  const evaluation = data?.evaluation;
  if (!evaluation) return;

  const revealedKey = String(data?.correctKey || state.currentQuestion?.keyAnswer || '').toUpperCase();
  const revealedText = data?.correctOptionText || (revealedKey && state.currentQuestion?.options?.[revealedKey]) || revealedKey || '-';
  state.latestEvaluation = { ...evaluation, correctKey: revealedKey };
  const good = Boolean(evaluation.isCorrect || evaluation.score >= 45);
  dom.studentAiScoreBadge.textContent = `${Number(evaluation.score) || 0}/100 (+${Number(evaluation.points) || 0} pts)`;
  dom.studentAiScoreBadge.className = `badge ${good ? 'badge-online' : 'badge-error'}`;
  dom.studentAiFeedbackMsg.textContent = `${evaluation.verdict}: ${evaluation.feedback}`;
  dom.studentModelAnswerText.textContent = revealedKey ? `${revealedKey}: ${revealedText}` : revealedText;

  dom.studentAiFunnyBox.className = `eval-comment-strip ${good ? 'is-good' : 'is-warn'}`;
  dom.studentAiFunnyTitle.textContent = good ? 'Catatan apresiasi: ' : 'Catatan kelas: ';
  dom.studentAiFunnyText.textContent = evaluation.funnyComment || '';
  dom.studentAiFunnyBox.style.display = evaluation.funnyComment ? 'block' : 'none';

  dom.studentAiResultCard.style.display = 'block';
  dom.btnSendAnswer.textContent = 'Jawaban sudah dinilai';

  if (state.currentQuestion?.options) {
    const targetKey = revealedKey;
    const chosen = String(evaluation.selectedOption || state.selectedOption || '').toUpperCase();
    ['A', 'B', 'C', 'D'].forEach((letter) => {
      const btn = dom['btnStudentOpt' + letter];
      btn.classList.remove('is-selected', 'is-correct', 'is-wrong');
      if (letter === targetKey) btn.classList.add('is-correct');
      else if (letter === chosen && !evaluation.isCorrect) btn.classList.add('is-wrong');
    });
  }

  if (good) {
    SoundFX.playDing();
    triggerVibrate([180, 90, 180]);
  } else {
    SoundFX.playBuzzer();
    triggerVibrate([120, 60, 120]);
  }
});

dom.btnMobileSpeakFeedback.addEventListener('click', () => {
  if (!state.latestEvaluation) return;
  const ev = state.latestEvaluation;
  const key = state.latestEvaluation?.correctKey || state.currentQuestion?.keyAnswer || '';
  AiVoice.speak(`Skor kamu ${ev.score} dari 100, status ${ev.verdict}. ${ev.funnyComment || ''} ${ev.feedback}${key ? ' Kunci jawaban: ' + key + '.' : ''}`);
});

function dismissSelectedScreen() {
  state.isWinner = false;
  AiVoice.stop();
  dom.selectedScreen.style.display = 'none';
}

dom.btnDismissSelected.addEventListener('click', dismissSelectedScreen);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && dom.selectedScreen.style.display === 'flex') {
    dismissSelectedScreen();
  }
});

// Socket lifecycle
socket.on('room_title_updated', (data) => {
  if (data && data.title) dom.lobbyTitle.textContent = data.title;
});

socket.on('score_updated', (data) => {
  state.score = Number(data.newScore) || 0;
  dom.studentScoreDisplay.textContent = `${state.score} pts`;
  SoundFX.playDing();
  showToast(`Total skor kamu sekarang ${state.score} pts.`, 'success');
});

socket.on('kicked', (data) => {
  alert(data.message || 'Kamu dikeluarkan dari sesi oleh guru.');
  stopCamera();
  location.reload();
});

socket.on('room_reset_by_host', (data) => {
  alert(data.message || 'Sesi telah direset oleh guru.');
  stopCamera();
  location.reload();
});

dom.btnLeaveRoom.addEventListener('click', () => {
  if (!confirm('Keluar dari sesi kuis ini?')) return;
  stopCamera();
  localStorage.removeItem('quiz_student_room');
  location.reload();
});

socket.on('connect', () => {
  dom.statusSocket.className = 'badge badge-online';
  dom.statusSocket.textContent = 'Terhubung';
  if (state.roomCode && state.studentName) {
    socket.emit('student_join', {
      roomCode: state.roomCode,
      name: state.studentName,
      cameraActive: state.isCameraActive,
      faceDetected: state.isFaceDetected
    });
  }
});

socket.on('disconnect', () => {
  dom.statusSocket.className = 'badge badge-error';
  dom.statusSocket.textContent = 'Terputus';
});

socket.on('connect_error', () => {
  dom.statusSocket.className = 'badge badge-error';
  dom.statusSocket.textContent = 'Gagal konek';
});

initStudentPage();
