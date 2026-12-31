// Host dashboard controller for projector/TV view, roulette, gesture cam, and automatic grading.

const socket = createQuizSocket();

const state = {
  roomCode: '',
  hostToken: '',
  hostAccessCodeRequired: false,
  pendingAccessCode: '',
  title: 'Kuis Interaktif Kelas',
  participants: [],
  history: [],
  questions: [],
  currentQuestion: null,
  currentWinner: null,
  currentRoundId: 0,
  roundScored: false,
  latestStudentAnswer: '',
  latestEvaluation: null,
  allowRepeatPick: false,
  isSpinning: false,
  joinUrl: '',
  networkInfo: null,
  protocol: 'https',
  videoFrames: {},
  inspectingStudentId: null,
  currentView: 'list',
  timerInterval: null,
  timerSecondsLeft: 30,
  autoSwipeTimer: null,
  currentCamSlide: 'student'
};

function loadHostTokenMap() {
  try {
    const raw = localStorage.getItem('quiz_host_tokens');
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

function getSavedHostToken(code) {
  if (!code) return '';
  const map = loadHostTokenMap();
  return String(map[String(code).toUpperCase()] || '');
}

function saveHostToken(code, token) {
  if (!code || !token) return;
  const map = loadHostTokenMap();
  map[String(code).toUpperCase()] = String(token);
  localStorage.setItem('quiz_host_tokens', JSON.stringify(map));
}

function removeHostToken(code) {
  if (!code) return;
  const map = loadHostTokenMap();
  delete map[String(code).toUpperCase()];
  localStorage.setItem('quiz_host_tokens', JSON.stringify(map));
}

const dom = {
  btnEditTitle: document.getElementById('btnEditTitle'),
  quizTitleDisplay: document.getElementById('quizTitleDisplay'),
  connectionSubStatus: document.getElementById('connectionSubStatus'),
  roomCodeDisplay: document.getElementById('roomCodeDisplay'),
  heroAvatarStack: document.getElementById('heroAvatarStack'),

  btnToggleTeacherCam: document.getElementById('btnToggleTeacherCam'),
  btnToggleAiVoice: document.getElementById('btnToggleAiVoice'),
  aiVoiceLabel: document.getElementById('aiVoiceLabel'),
  btnOpenQuestionBank: document.getElementById('btnOpenQuestionBank'),
  btnOpenTokenSettings: document.getElementById('btnOpenTokenSettings'),
  qCountBadge: document.getElementById('qCountBadge'),
  btnSoundToggle: document.getElementById('btnSoundToggle'),
  soundToggleLabel: document.getElementById('soundToggleLabel'),
  btnFullscreen: document.getElementById('btnFullscreen'),
  btnNewSession: document.getElementById('btnNewSession'),
  btnEndSession: document.getElementById('btnEndSession'),

  btnSpin: document.getElementById('btnSpin'),
  activeCount: document.getElementById('activeCount'),
  eligibleCount: document.getElementById('eligibleCount'),
  totalPickedCount: document.getElementById('totalPickedCount'),
  btnResetEligibility: document.getElementById('btnResetEligibility'),
  btnImportList: document.getElementById('btnImportList'),
  btnExportHistory: document.getElementById('btnExportHistory'),

  arenaStatusPrompt: document.getElementById('arenaStatusPrompt'),
  cameraRouletteViewport: document.getElementById('cameraRouletteViewport'),
  rouletteCameraImg: document.getElementById('rouletteCameraImg'),
  rouletteCameraFallback: document.getElementById('rouletteCameraFallback'),
  rouletteHudPill: document.getElementById('rouletteHudPill'),
  rouletteHudStatus: document.getElementById('rouletteHudStatus'),
  rouletteSlotIndex: document.getElementById('rouletteSlotIndex'),
  rouletteFeedLabel: document.getElementById('rouletteFeedLabel'),
  countdownOverlay: document.getElementById('countdownOverlay'),
  countdownNumber: document.getElementById('countdownNumber'),
  rollingNameDisplay: document.getElementById('rollingNameDisplay'),

  winnerModal: document.getElementById('winnerModal'),
  winnerAvatar: document.getElementById('winnerAvatar'),
  winnerName: document.getElementById('winnerName'),
  winnerSlideName: document.getElementById('winnerSlideName'),
  winnerLiveImg: document.getElementById('winnerLiveImg'),
  winnerNoCamFallback: document.getElementById('winnerNoCamFallback'),
  winnerLiveTagPill: document.getElementById('winnerLiveTagPill'),
  btnCloseWinnerModal: document.getElementById('btnCloseWinnerModal'),
  timerDisplay: document.getElementById('timerDisplay'),
  timerProgressBar: document.getElementById('timerProgressBar'),
  timerBarFill: document.getElementById('timerBarFill'),
  btnStartTimer: document.getElementById('btnStartTimer'),
  btnStopTimer: document.getElementById('btnStopTimer'),

  tabBtnStudentCam: document.getElementById('tabBtnStudentCam'),
  tabBtnTeacherCam: document.getElementById('tabBtnTeacherCam'),
  swipeTransitionIndicator: document.getElementById('swipeTransitionIndicator'),
  swipeTransitionText: document.getElementById('swipeTransitionText'),
  camSliderTrack: document.getElementById('camSliderTrack'),
  winnerTeacherCamVideo: document.getElementById('winnerTeacherCamVideo'),
  winnerTeacherHandCanvas: document.getElementById('winnerTeacherHandCanvas'),
  winnerTeacherCamLiveLabel: document.getElementById('winnerTeacherCamLiveLabel'),
  winnerMediaPipeBadge: document.getElementById('winnerMediaPipeBadge'),
  teacherCamFallback: document.getElementById('teacherCamFallback'),
  teacherCamFallbackMsg: document.getElementById('teacherCamFallbackMsg'),
  btnRetryWinnerCam: document.getElementById('btnRetryWinnerCam'),
  btnSwitchWinnerTeacherCam: document.getElementById('btnSwitchWinnerTeacherCam'),

  gestureIconLarge: document.getElementById('gestureIconLarge'),
  gestureNameLabel: document.getElementById('gestureNameLabel'),
  gestureChoiceLabel: document.getElementById('gestureChoiceLabel'),
  gestureLockStatus: document.getElementById('gestureLockStatus'),
  gestureLockPercent: document.getElementById('gestureLockPercent'),
  gestureLockFill: document.getElementById('gestureLockFill'),
  btnManualLockGesture: document.getElementById('btnManualLockGesture'),

  stageQuestionCard: document.getElementById('stageQuestionCard'),
  questionCategory: document.getElementById('questionCategory'),
  questionPointsBadge: document.getElementById('questionPointsBadge'),
  questionBodyText: document.getElementById('questionBodyText'),
  btnSpeakQuestion: document.getElementById('btnSpeakQuestion'),
  btnToggleKeyAnswer: document.getElementById('btnToggleKeyAnswer'),
  btnChangeQuestion: document.getElementById('btnChangeQuestion'),
  keyAnswerBox: document.getElementById('keyAnswerBox'),
  keyAnswerText: document.getElementById('keyAnswerText'),
  stageOptionsGrid: document.getElementById('stageOptionsGrid'),
  stagePillA: document.getElementById('stagePillA'),
  stagePillB: document.getElementById('stagePillB'),
  stagePillC: document.getElementById('stagePillC'),
  stagePillD: document.getElementById('stagePillD'),
  stageOptTextA: document.getElementById('stageOptTextA'),
  stageOptTextB: document.getElementById('stageOptTextB'),
  stageOptTextC: document.getElementById('stageOptTextC'),
  stageOptTextD: document.getElementById('stageOptTextD'),
  stageStateA: document.getElementById('stageStateA'),
  stageStateB: document.getElementById('stageStateB'),
  stageStateC: document.getElementById('stageStateC'),
  stageStateD: document.getElementById('stageStateD'),

  answerLiveStatus: document.getElementById('answerLiveStatus'),
  studentAnswerContent: document.getElementById('studentAnswerContent'),
  btnRunAiCheck: document.getElementById('btnRunAiCheck'),
  btnInputOralAnswer: document.getElementById('btnInputOralAnswer'),
  aiScoringLoader: document.getElementById('aiScoringLoader'),
  aiLoaderText: document.getElementById('aiLoaderText'),
  aiEvalBox: document.getElementById('aiEvalBox'),
  aiVerdictBadge: document.getElementById('aiVerdictBadge'),
  aiSourceBadge: document.getElementById('aiSourceBadge'),
  aiSpeakingWave: document.getElementById('aiSpeakingWave'),
  aiScoreNumber: document.getElementById('aiScoreNumber'),
  aiFeedbackText: document.getElementById('aiFeedbackText'),
  aiFunnyCommentBox: document.getElementById('aiFunnyCommentBox'),
  aiFunnyTitle: document.getElementById('aiFunnyTitle'),
  aiFunnyText: document.getElementById('aiFunnyText'),
  correctAnswerShowcase: document.getElementById('correctAnswerShowcase'),
  btnSpeakAiFeedback: document.getElementById('btnSpeakAiFeedback'),
  btnStopAiSpeech: document.getElementById('btnStopAiSpeech'),
  aiSuggestedPoints: document.getElementById('aiSuggestedPoints'),
  btnApplyAiScore: document.getElementById('btnApplyAiScore'),
  btnScorePlus10: document.getElementById('btnScorePlus10'),
  btnScorePlus5: document.getElementById('btnScorePlus5'),
  btnScoreWrong: document.getElementById('btnScoreWrong'),

  participantHeaderCount: document.getElementById('participantHeaderCount'),
  btnViewList: document.getElementById('btnViewList'),
  btnViewGallery: document.getElementById('btnViewGallery'),
  chkRepeatPick: document.getElementById('chkRepeatPick'),
  searchParticipant: document.getElementById('searchParticipant'),
  participantsGrid: document.getElementById('participantsGrid'),
  cameraGalleryGrid: document.getElementById('cameraGalleryGrid'),

  protoSwitchGroup: document.getElementById('protoSwitchGroup'),
  btnProtoHttps: document.getElementById('btnProtoHttps'),
  btnProtoHttp: document.getElementById('btnProtoHttp'),
  qrWrapper: document.getElementById('qrWrapper'),
  qrImage: document.getElementById('qrImage'),
  joinUrlText: document.getElementById('joinUrlText'),
  btnCopyLink: document.getElementById('btnCopyLink'),
  historyBadgeCount: document.getElementById('historyBadgeCount'),
  historyList: document.getElementById('historyList'),

  questionBankModal: document.getElementById('questionBankModal'),
  btnCloseQuestionBank: document.getElementById('btnCloseQuestionBank'),
  addQuestionForm: document.getElementById('addQuestionForm'),
  qCountModal: document.getElementById('qCountModal'),
  questionBankList: document.getElementById('questionBankList'),
  inputNewQText: document.getElementById('inputNewQText'),
  inputNewQOptA: document.getElementById('inputNewQOptA'),
  inputNewQOptB: document.getElementById('inputNewQOptB'),
  inputNewQOptC: document.getElementById('inputNewQOptC'),
  inputNewQOptD: document.getElementById('inputNewQOptD'),
  inputNewQKeySelect: document.getElementById('inputNewQKeySelect'),
  inputNewQCategory: document.getElementById('inputNewQCategory'),
  inputNewQPoints: document.getElementById('inputNewQPoints'),
  inputNewQExplanation: document.getElementById('inputNewQExplanation'),
  btnDownloadQuestionTemplate: document.getElementById('btnDownloadQuestionTemplate'),
  btnClearAllQuestions: document.getElementById('btnClearAllQuestions'),
  btnDoneQuestions: document.getElementById('btnDoneQuestions'),
  chkExportIncludeAnswers: document.getElementById('chkExportIncludeAnswers'),
  btnExportQuestionsDocx: document.getElementById('btnExportQuestionsDocx'),
  btnExportQuestionsTxt: document.getElementById('btnExportQuestionsTxt'),
  btnCopyQuestionsText: document.getElementById('btnCopyQuestionsText'),
  inputImportQuestionFile: document.getElementById('inputImportQuestionFile'),
  chkImportReplaceQuestions: document.getElementById('chkImportReplaceQuestions'),
  inputImportQuestionText: document.getElementById('inputImportQuestionText'),
  btnImportQuestionsText: document.getElementById('btnImportQuestionsText'),
  questionIoStatusText: document.getElementById('questionIoStatusText'),

  tokenSettingsModal: document.getElementById('tokenSettingsModal'),
  btnCloseTokenSettings: document.getElementById('btnCloseTokenSettings'),
  btnCancelTokenSettings: document.getElementById('btnCancelTokenSettings'),
  inputHostTokenDisplay: document.getElementById('inputHostTokenDisplay'),
  btnCopyHostToken: document.getElementById('btnCopyHostToken'),

  hostAccessModal: document.getElementById('hostAccessModal'),
  hostAccessForm: document.getElementById('hostAccessForm'),
  inputHostAccessCode: document.getElementById('inputHostAccessCode'),
  hostAccessErrorText: document.getElementById('hostAccessErrorText'),
  btnSubmitHostAccess: document.getElementById('btnSubmitHostAccess'),

  oralAnswerModal: document.getElementById('oralAnswerModal'),
  oralAnswerInput: document.getElementById('oralAnswerInput'),
  btnCancelOral: document.getElementById('btnCancelOral'),
  btnCancelOralSecondary: document.getElementById('btnCancelOralSecondary'),
  btnSubmitOral: document.getElementById('btnSubmitOral'),

  qrModal: document.getElementById('qrModal'),
  qrImageLarge: document.getElementById('qrImageLarge'),
  modalRoomCode: document.getElementById('modalRoomCode'),
  modalJoinUrl: document.getElementById('modalJoinUrl'),
  btnCloseQrModal: document.getElementById('btnCloseQrModal'),

  inspectCameraModal: document.getElementById('inspectCameraModal'),
  inspectStudentTitle: document.getElementById('inspectStudentTitle'),
  inspectCameraImg: document.getElementById('inspectCameraImg'),
  inspectNoCamMsg: document.getElementById('inspectNoCamMsg'),
  btnCloseInspectModal: document.getElementById('btnCloseInspectModal'),

  importModal: document.getElementById('importModal'),
  importTextarea: document.getElementById('importTextarea'),
  btnCloseImportModal: document.getElementById('btnCloseImportModal'),
  btnCancelImport: document.getElementById('btnCancelImport'),
  btnSubmitImport: document.getElementById('btnSubmitImport'),

  teacherCamTestModal: document.getElementById('teacherCamTestModal'),
  testCamVideo: document.getElementById('testCamVideo'),
  testHandCanvas: document.getElementById('testHandCanvas'),
  testCamStatusBadge: document.getElementById('testCamStatusBadge'),
  testCamFallbackMsg: document.getElementById('testCamFallbackMsg'),
  testCamErrorText: document.getElementById('testCamErrorText'),
  btnRetryTestCam: document.getElementById('btnRetryTestCam'),
  testGestureIcon: document.getElementById('testGestureIcon'),
  testGestureName: document.getElementById('testGestureName'),
  testGestureChoice: document.getElementById('testGestureChoice'),
  testLockStatus: document.getElementById('testLockStatus'),
  testLockPercent: document.getElementById('testLockPercent'),
  testLockFill: document.getElementById('testLockFill'),
  btnSwitchTestCam: document.getElementById('btnSwitchTestCam'),
  btnDoneTeacherTest: document.getElementById('btnDoneTeacherTest'),
  btnCloseTeacherTestModal: document.getElementById('btnCloseTeacherTestModal')
};

// Session bootstrap & reconnect
function registerHostRoom(accessCodeOverride, allowRetryFresh = true) {
  const urlParams = new URLSearchParams(window.location.search);
  const savedCode = state.roomCode || urlParams.get('room') || localStorage.getItem('quiz_picker_room') || '';
  const savedToken = state.hostToken || getSavedHostToken(savedCode);
  const savedTitle = localStorage.getItem('quiz_picker_title') || 'Kuis Interaktif Kelas';

  state.title = savedTitle;
  dom.quizTitleDisplay.textContent = state.title;

  socket.emit(
    'host_create_room',
    {
      roomCode: savedCode,
      title: state.title,
      hostToken: savedToken,
      accessCode: accessCodeOverride || state.pendingAccessCode || ''
    },
    (response) => {
      if (!response || !response.success) {
        if (response?.code === 'ACCESS_CODE_REQUIRED') {
          dom.connectionSubStatus.textContent = 'Menunggu verifikasi kode akses guru';
          dom.hostAccessErrorText.textContent = accessCodeOverride ? (response.message || 'Kode akses tidak valid.') : '';
          openModal(dom.hostAccessModal, dom.inputHostAccessCode);
          return;
        }
        if (response?.code === 'ROOM_OWNED' && allowRetryFresh) {
          removeHostToken(savedCode);
          localStorage.removeItem('quiz_picker_room');
          state.roomCode = '';
          state.hostToken = '';
          showToast('Kode room lama sedang aktif di sesi lain. Membuat sesi baru.', 'info');
          registerHostRoom(accessCodeOverride, false);
          return;
        }
        dom.connectionSubStatus.textContent = response?.message || 'Gagal mendaftarkan room';
        showToast(response?.message || 'Gagal mendaftarkan room.', 'error');
        return;
      }

      if (dom.hostAccessModal.style.display === 'flex') {
        closeModal(dom.hostAccessModal);
      }
      state.pendingAccessCode = '';
      state.roomCode = response.room.code;
      if (response.hostToken) {
        state.hostToken = response.hostToken;
        saveHostToken(state.roomCode, state.hostToken);
      } else if (savedToken) {
        state.hostToken = savedToken;
      }
      if (dom.inputHostTokenDisplay) {
        dom.inputHostTokenDisplay.value = state.hostToken || '';
      }

      state.allowRepeatPick = Boolean(response.room.allowRepeatPick);
      dom.chkRepeatPick.checked = state.allowRepeatPick;
      localStorage.setItem('quiz_picker_room', state.roomCode);

      dom.roomCodeDisplay.textContent = state.roomCode;
      dom.modalRoomCode.textContent = state.roomCode;
      dom.connectionSubStatus.textContent = state.networkInfo?.transport === 'cloudflare-do'
        ? 'Terhubung ke Cloudflare'
        : state.networkInfo?.isProduction
          ? 'Terhubung ke server cloud'
          : 'Terhubung ke server lokal';

      state.questions = response.room.questions || [];
      state.participants = response.room.participants || [];
      state.history = response.room.history || [];

      updateQuestionCount();
      updateJoinUrlAndQr();
      renderParticipants();
      renderHistory();
      updateCounters();
    }
  );
}

dom.hostAccessForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const code = dom.inputHostAccessCode.value.trim();
  if (!code) {
    dom.hostAccessErrorText.textContent = 'Masukkan kode akses guru.';
    return;
  }
  state.pendingAccessCode = code;
  dom.hostAccessErrorText.textContent = 'Memeriksa kode akses...';
  registerHostRoom(code, true);
});

async function initHostSession() {
  // Remove any legacy browser-stored API key left over from older versions.
  localStorage.removeItem('quiz_gemini_api_key');
  localStorage.removeItem('quiz_gemini_model');

  try {
    const [netRes, healthRes] = await Promise.all([
      fetch('/api/network-info'),
      fetch('/api/health')
    ]);
    state.networkInfo = await netRes.json();
    const health = await healthRes.json();
    state.hostAccessCodeRequired = Boolean(health.hostAccessCodeRequired);
    if (state.networkInfo?.isProduction && dom.protoSwitchGroup) {
      dom.protoSwitchGroup.style.display = 'none';
    }
    if (state.networkInfo?.transport === 'cloudflare-do' && dom.btnOpenTokenSettings) {
      dom.btnOpenTokenSettings.style.display = 'none';
    }
  } catch (err) {
    console.warn('Info server belum tersedia:', err);
  }

  registerHostRoom();
}

socket.on('connect', () => {
  dom.connectionSubStatus.textContent = state.networkInfo?.transport === 'cloudflare-do'
    ? 'Terhubung ke Cloudflare'
    : state.networkInfo?.isProduction
      ? 'Terhubung ke server cloud'
      : 'Terhubung ke server lokal';
  if (state.roomCode) registerHostRoom();
});

socket.on('disconnect', () => {
  dom.connectionSubStatus.textContent = 'Koneksi terputus, mencoba menghubungkan ulang...';
});

socket.on('room_title_updated', (data) => {
  if (data && data.title) {
    state.title = data.title;
    dom.quizTitleDisplay.textContent = data.title;
  }
});

// QR & protocol switcher
function updateJoinUrlAndQr() {
  if (state.networkInfo?.isProduction && state.networkInfo.publicBaseUrl) {
    state.joinUrl = `${state.networkInfo.publicBaseUrl}/join.html?room=${state.roomCode}`;
  } else {
    const primaryIp = state.networkInfo?.primaryIp || window.location.hostname;
    if (state.protocol === 'https') {
      const port = state.networkInfo?.httpsPort || 3443;
      state.joinUrl = `https://${primaryIp}:${port}/join.html?room=${state.roomCode}`;
    } else {
      const port = state.networkInfo?.httpPort || 3000;
      state.joinUrl = `http://${primaryIp}:${port}/join.html?room=${state.roomCode}`;
    }
  }
  dom.joinUrlText.textContent = state.joinUrl;
  dom.modalJoinUrl.textContent = state.joinUrl;
  loadQrCode(state.joinUrl);
}

async function loadQrCode(url) {
  try {
    const res = await fetch(`/api/qr?url=${encodeURIComponent(url)}`);
    const data = await res.json();
    if (data.qr) {
      dom.qrImage.src = data.qr;
      dom.qrImageLarge.src = data.qr;
    }
  } catch (err) {
    dom.joinUrlText.textContent = url;
  }
}

dom.btnProtoHttps.addEventListener('click', () => {
  state.protocol = 'https';
  dom.btnProtoHttps.classList.add('active');
  dom.btnProtoHttp.classList.remove('active');
  updateJoinUrlAndQr();
  showToast('Tautan QR memakai HTTPS untuk kamera ponsel.', 'info');
});

dom.btnProtoHttp.addEventListener('click', () => {
  state.protocol = 'http';
  dom.btnProtoHttp.classList.add('active');
  dom.btnProtoHttps.classList.remove('active');
  updateJoinUrlAndQr();
  showToast('Tautan QR memakai HTTP.', 'info');
});

dom.btnCopyLink.addEventListener('click', async () => {
  if (!state.joinUrl) return;
  try {
    await navigator.clipboard.writeText(state.joinUrl);
    showToast('Tautan bergabung disalin.', 'success');
  } catch (_) {
    prompt('Salin tautan berikut:', state.joinUrl);
  }
});

// Header controls
dom.btnToggleAiVoice.addEventListener('click', () => {
  const enabled = AiVoice.toggleAutoNarrate();
  dom.aiVoiceLabel.textContent = enabled ? 'Narasi: Aktif' : 'Narasi: Mati';
  dom.btnToggleAiVoice.setAttribute('aria-pressed', String(enabled));
  if (!enabled) {
    AiVoice.stop();
    dom.aiSpeakingWave.style.display = 'none';
  }
});

dom.btnSoundToggle.addEventListener('click', () => {
  const muted = SoundFX.toggleMute();
  dom.soundToggleLabel.textContent = muted ? 'Efek: Mati' : 'Efek: Aktif';
  dom.btnSoundToggle.setAttribute('aria-pressed', String(!muted));
});

dom.btnFullscreen.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch((err) => {
      showToast(`Layar penuh gagal: ${err.message}`, 'error');
    });
  } else {
    document.exitFullscreen().catch(() => {});
  }
});

dom.btnEditTitle.addEventListener('click', () => {
  const next = prompt('Masukkan judul kuis atau mata kuliah:', state.title);
  if (!next || !next.trim()) return;
  state.title = next.trim().slice(0, 80);
  localStorage.setItem('quiz_picker_title', state.title);
  dom.quizTitleDisplay.textContent = state.title;
  socket.emit('host_update_title', { roomCode: state.roomCode, title: state.title });
  showToast('Judul sesi diperbarui.', 'success');
});

dom.btnNewSession.addEventListener('click', () => {
  if (!confirm('Buat kode sesi baru? Peserta perlu memindai ulang QR.')) return;
  stopWinnerStage();
  removeHostToken(state.roomCode);
  localStorage.removeItem('quiz_picker_room');
  window.location.href = '/host.html';
});

dom.btnEndSession.addEventListener('click', () => {
  if (!confirm('Akhiri sesi ini dan keluarkan semua peserta?')) return;
  stopWinnerStage();
  socket.emit('host_reset_room', { roomCode: state.roomCode }, () => {
    removeHostToken(state.roomCode);
    localStorage.removeItem('quiz_picker_room');
    window.location.href = '/host.html';
  });
});

// View toggle
dom.btnViewList.addEventListener('click', () => {
  state.currentView = 'list';
  dom.btnViewList.classList.add('active');
  dom.btnViewList.setAttribute('aria-selected', 'true');
  dom.btnViewGallery.classList.remove('active');
  dom.btnViewGallery.setAttribute('aria-selected', 'false');
  dom.participantsGrid.style.display = 'grid';
  dom.cameraGalleryGrid.style.display = 'none';
});

dom.btnViewGallery.addEventListener('click', () => {
  state.currentView = 'gallery';
  dom.btnViewGallery.classList.add('active');
  dom.btnViewGallery.setAttribute('aria-selected', 'true');
  dom.btnViewList.classList.remove('active');
  dom.btnViewList.setAttribute('aria-selected', 'false');
  dom.participantsGrid.style.display = 'none';
  dom.cameraGalleryGrid.style.display = 'grid';
  renderCameraGallery();
});

// Participants, hero avatar stack, & history
function updateCounters() {
  const online = state.participants.filter((p) => p.isOnline);
  const eligible = state.allowRepeatPick
    ? online
    : online.filter((p) => !p.hasBeenPicked);
  const picked = state.participants.filter((p) => p.hasBeenPicked).length;

  dom.activeCount.textContent = String(online.length);
  dom.eligibleCount.textContent = String(eligible.length);
  dom.totalPickedCount.textContent = String(picked);
  dom.participantHeaderCount.textContent = String(state.participants.length);
  dom.historyBadgeCount.textContent = String(state.history.length);

  renderHeroAvatarStack(online);
}

function renderHeroAvatarStack(onlineList) {
  dom.heroAvatarStack.innerHTML = '';
  const shown = onlineList.slice(0, 4);
  shown.forEach((p) => {
    const span = document.createElement('span');
    span.className = `avatar avatar-sm avatar-${getAvatarTone(p.name)}`;
    span.title = p.name;
    span.textContent = getInitials(p.name);
    dom.heroAvatarStack.appendChild(span);
  });

  const count = document.createElement('span');
  count.className = 'avatar-stack-count';
  const extra = onlineList.length - shown.length;
  count.textContent = onlineList.length === 0
    ? '0 online'
    : extra > 0
      ? `+${extra}`
      : `${onlineList.length}`;
  dom.heroAvatarStack.appendChild(count);
}

function renderParticipants() {
  const q = (dom.searchParticipant.value || '').toLowerCase().trim();
  const filtered = state.participants.filter((p) => p.name.toLowerCase().includes(q));

  dom.participantsGrid.innerHTML = '';

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.innerHTML = q
      ? `<strong>Tidak ada peserta cocok</strong>Coba kata kunci lain untuk "${escapeHtml(q)}".`
      : '<strong>Belum ada peserta di room ini</strong>Tampilkan QR Code di panel samping atau klik Impor Nama untuk memasukkan daftar kelas.';
    dom.participantsGrid.appendChild(empty);
    updateCounters();
    if (state.currentView === 'gallery') renderCameraGallery();
    return;
  }

  filtered.forEach((p) => {
    const card = document.createElement('div');
    card.className = `participant-row ${p.hasBeenPicked ? 'is-picked' : ''}`;
    card.id = `card-${p.id}`;

    const tone = getAvatarTone(p.name);
    const frame = state.videoFrames[p.id];

    const thumbBtn = document.createElement('button');
    thumbBtn.type = 'button';
    thumbBtn.className = `participant-thumb-btn avatar-${tone}`;
    thumbBtn.setAttribute('aria-label', `Periksa kamera ${p.name}`);
    thumbBtn.addEventListener('click', () => inspectStudentCamera(p.id, p.name));

    const img = document.createElement('img');
    img.id = `thumb-img-${p.id}`;
    img.alt = `Kamera ${p.name}`;
    img.width = 52;
    img.height = 52;
    if (frame) {
      img.src = frame;
    } else {
      img.style.display = 'none';
    }

    const ph = document.createElement('span');
    ph.id = `thumb-ph-${p.id}`;
    ph.style.fontFamily = 'var(--font-display)';
    ph.style.fontWeight = '900';
    ph.style.fontSize = '0.9rem';
    ph.textContent = getInitials(p.name);
    if (frame) ph.style.display = 'none';

    thumbBtn.appendChild(img);
    thumbBtn.appendChild(ph);

    const info = document.createElement('div');
    info.className = 'participant-info';

    const nameEl = document.createElement('div');
    nameEl.className = 'participant-name';
    nameEl.title = p.name;
    nameEl.textContent = p.name;

    const badges = document.createElement('div');
    badges.className = 'participant-badges';
    if (p.isImported) {
      badges.innerHTML = '<span class="badge badge-info">Daftar Impor</span>';
    } else {
      badges.innerHTML = p.isOnline
        ? '<span class="badge badge-online">Online</span>'
        : '<span class="badge badge-offline">Offline</span>';
      if (p.cameraActive) {
        badges.innerHTML += '<span class="badge badge-info">Kamera</span>';
      }
      if (p.faceDetected) {
        badges.innerHTML += '<span class="badge badge-online">Wajah</span>';
      }
    }
    if (p.hasBeenPicked) {
      badges.innerHTML += `<span class="badge badge-warning">Terpilih ${Number(p.pickedCount) || 1}x</span>`;
    }

    info.appendChild(nameEl);
    info.appendChild(badges);

    const scoreCol = document.createElement('div');
    scoreCol.className = 'participant-score-col';

    const scoreEl = document.createElement('span');
    scoreEl.className = 'participant-score';
    scoreEl.textContent = `${Number(p.score) || 0} pts`;

    const kickBtn = document.createElement('button');
    kickBtn.type = 'button';
    kickBtn.className = 'btn btn-ghost btn-icon';
    kickBtn.setAttribute('aria-label', `Keluarkan ${p.name}`);
    kickBtn.title = `Keluarkan ${p.name}`;
    kickBtn.innerHTML = Icons.close;
    kickBtn.addEventListener('click', () => kickParticipant(p.id, p.name));

    scoreCol.appendChild(scoreEl);
    scoreCol.appendChild(kickBtn);

    card.appendChild(thumbBtn);
    card.appendChild(info);
    card.appendChild(scoreCol);
    dom.participantsGrid.appendChild(card);
  });

  if (state.currentView === 'gallery') renderCameraGallery();
  updateCounters();
}

function renderCameraGallery() {
  const onlineList = state.participants.filter((p) => p.isOnline);
  dom.cameraGalleryGrid.innerHTML = '';

  if (onlineList.length === 0) {
    dom.cameraGalleryGrid.innerHTML = '<div class="empty-state"><strong>Belum ada peserta online</strong>Kamera mahasiswa tampil di sini saat mereka bergabung.</div>';
    return;
  }

  onlineList.forEach((p) => {
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'gallery-cell-btn';
    cell.setAttribute('aria-label', `Perbesar kamera ${p.name}`);
    cell.addEventListener('click', () => inspectStudentCamera(p.id, p.name));

    const frame = state.videoFrames[p.id];
    if (frame) {
      const img = document.createElement('img');
      img.id = `gallery-img-${p.id}`;
      img.src = frame;
      img.alt = `Kamera ${p.name}`;
      cell.appendChild(img);
    } else {
      const avatar = document.createElement('span');
      avatar.className = `avatar avatar-lg avatar-${getAvatarTone(p.name)}`;
      avatar.textContent = getInitials(p.name);
      cell.appendChild(avatar);
    }

    const cap = document.createElement('div');
    cap.className = 'gallery-cell-caption';
    cap.innerHTML = `<span>${escapeHtml(p.name)}</span><span>${p.cameraActive ? 'Live' : 'Off'}</span>`;
    cell.appendChild(cap);

    dom.cameraGalleryGrid.appendChild(cell);
  });
}

function renderHistory() {
  dom.historyList.innerHTML = '';
  if (state.history.length === 0) {
    dom.historyList.innerHTML = '<div class="empty-state" style="padding: 18px 8px;"><strong>Belum ada riwayat</strong>Hasil setiap putaran roulette akan tercatat di sini.</div>';
    return;
  }

  state.history.forEach((h, idx) => {
    const item = document.createElement('div');
    item.className = 'history-item';

    const rank = document.createElement('span');
    rank.className = 'history-rank';
    rank.textContent = `#${state.history.length - idx}`;

    const body = document.createElement('div');
    body.className = 'history-body';
    const nameEl = document.createElement('div');
    nameEl.className = 'history-name';
    nameEl.textContent = h.name;
    body.appendChild(nameEl);

    if (h.question) {
      const qEl = document.createElement('div');
      qEl.className = 'history-question';
      qEl.textContent = h.question;
      body.appendChild(qEl);
    }

    const meta = document.createElement('div');
    meta.className = 'history-meta';
    meta.innerHTML = `<div>${escapeHtml(formatTime(h.pickedAt))}</div><div style="color: var(--accent-apricot); font-weight: 800;">${Number(h.score) || 0} pts</div>`;

    item.appendChild(rank);
    item.appendChild(body);
    item.appendChild(meta);
    dom.historyList.appendChild(item);
  });
}

// Roulette spin & winner stage
dom.btnSpin.addEventListener('click', () => {
  if (state.isSpinning) return;
  const online = state.participants.filter((p) => p.isOnline);
  if (online.length === 0) {
    showToast('Belum ada peserta aktif untuk diundi.', 'error');
    return;
  }
  const eligible = state.allowRepeatPick ? online : online.filter((p) => !p.hasBeenPicked);
  if (eligible.length === 0) {
    showToast('Semua peserta sudah terpilih. Klik Reset Undian.', 'error');
    return;
  }

  stopWinnerStage();

  socket.emit('host_spin_request', { roomCode: state.roomCode, durationMs: 4200 }, (res) => {
    if (!res || !res.success) {
      showToast(res?.message || 'Gagal memulai undian.', 'error');
    }
  });
});

socket.on('spin_started', (data) => {
  state.isSpinning = true;
  dom.btnSpin.disabled = true;
  dom.arenaStatusPrompt.textContent = 'Mengacak kamera peserta...';
  dom.cameraRouletteViewport.classList.remove('target-locked');
  dom.cameraRouletteViewport.classList.add('is-spinning');
  dom.rouletteHudPill.classList.add('is-live');
  dom.rouletteHudStatus.textContent = 'ACAK';
  dom.rouletteSlotIndex.textContent = 'Berputar';
  dom.rouletteFeedLabel.textContent = 'Memindai peserta';

  dom.countdownOverlay.style.display = 'flex';
  let count = 3;
  dom.countdownNumber.textContent = String(count);
  SoundFX.playCountdown(count);

  const timer = setInterval(() => {
    count -= 1;
    if (count > 0) {
      dom.countdownNumber.textContent = String(count);
      SoundFX.playCountdown(count);
    } else {
      clearInterval(timer);
      dom.countdownOverlay.style.display = 'none';
      const candidates = data.candidates && data.candidates.length > 0
        ? data.candidates
        : state.participants.filter((p) => p.isOnline);
      runRouletteAnimation(candidates, data.winnerId, Math.max(1500, (data.durationMs || 4200) - 1800));
    }
  }, 600);
});

function runRouletteAnimation(candidates, winnerId, durationMs) {
  if (!candidates || candidates.length === 0) return;
  const startTime = Date.now();
  let idx = 0;

  function step() {
    const progress = Math.min((Date.now() - startTime) / durationMs, 1);
    idx = (idx + 1) % candidates.length;
    const candidate = candidates[idx];
    const frame = candidate?.id ? state.videoFrames[candidate.id] : null;

    if (frame) {
      dom.rouletteCameraImg.src = frame;
      dom.rouletteCameraImg.style.display = 'block';
      dom.rouletteCameraFallback.style.display = 'none';
    } else {
      dom.rouletteCameraImg.style.display = 'none';
      dom.rouletteCameraFallback.style.display = 'flex';
    }

    dom.rouletteSlotIndex.textContent = `Slot ${idx + 1}/${candidates.length}`;
    dom.rouletteFeedLabel.textContent = `Kamera #${idx + 1}`;
    SoundFX.playTick();

    if (progress < 1) {
      const delay = 45 + Math.pow(progress, 3) * 320;
      setTimeout(step, delay);
    } else {
      const winFrame = winnerId ? state.videoFrames[winnerId] : null;
      if (winFrame) {
        dom.rouletteCameraImg.src = winFrame;
        dom.rouletteCameraImg.style.display = 'block';
        dom.rouletteCameraFallback.style.display = 'none';
      }
      dom.cameraRouletteViewport.classList.remove('is-spinning');
      dom.cameraRouletteViewport.classList.add('target-locked');
      dom.rouletteHudPill.classList.remove('is-live');
      dom.rouletteHudStatus.textContent = 'TERKUNCI';
      dom.rouletteSlotIndex.textContent = 'Terpilih';
      dom.rouletteFeedLabel.textContent = 'Peserta terpilih';
      SoundFX.playFanfare();
      Confetti.fire(2600, 65);
    }
  }

  step();
}

function setScoreButtonsDisabled(disabled) {
  dom.btnApplyAiScore.disabled = disabled;
  dom.btnScorePlus10.disabled = disabled;
  dom.btnScorePlus5.disabled = disabled;
  dom.btnScoreWrong.disabled = disabled;
}

function renderStageQuestion(q) {
  dom.keyAnswerBox.style.display = 'none';
  dom.btnToggleKeyAnswer.textContent = 'Lihat Kunci';

  if (!q) {
    dom.questionCategory.textContent = 'UMUM';
    dom.questionPointsBadge.textContent = 'Maks 10 pts';
    dom.questionBodyText.textContent = 'Belum ada soal aktif. Buka Bank Soal untuk mengimpor dokumen atau menambah soal, atau gunakan putaran ini untuk pertanyaan lisan.';
    dom.stageOptionsGrid.style.display = 'none';
    dom.keyAnswerText.textContent = '-';
    dom.correctAnswerShowcase.textContent = '-';
    return;
  }

  dom.questionCategory.textContent = q.category || 'UMUM';
  dom.questionPointsBadge.textContent = `Maks ${Number(q.points) || 10} pts`;
  dom.questionBodyText.textContent = q.text;

  if (q.options && (q.options.A || q.options.B || q.options.C || q.options.D)) {
    ['A', 'B', 'C', 'D'].forEach((letter) => {
      dom['stageOptText' + letter].textContent = q.options[letter] || '-';
      dom['stageState' + letter].textContent = '';
      dom['stagePill' + letter].className = `stage-option-btn opt-${letter.toLowerCase()}`;
    });
    dom.stageOptionsGrid.style.display = 'grid';
    const key = String(q.keyAnswer || '').toUpperCase();
    const keyText = q.options[key] || key;
    dom.keyAnswerText.textContent = `${key}: ${keyText}`;
    dom.correctAnswerShowcase.textContent = `${key}: ${keyText}`;
  } else {
    dom.stageOptionsGrid.style.display = 'none';
    dom.keyAnswerText.textContent = q.keyAnswer || '-';
    dom.correctAnswerShowcase.textContent = q.keyAnswer || '-';
  }
}

function highlightStageOption(optionKey) {
  const upper = String(optionKey || '').trim().toUpperCase();
  ['A', 'B', 'C', 'D'].forEach((letter) => {
    const pill = dom['stagePill' + letter];
    const lbl = dom['stageState' + letter];
    if (!pill) return;
    pill.classList.remove('is-correct', 'is-wrong');
    if (letter === upper) {
      pill.classList.add('is-selected');
      lbl.textContent = 'Dipilih';
    } else {
      pill.classList.remove('is-selected');
      lbl.textContent = '';
    }
  });
}

['A', 'B', 'C', 'D'].forEach((letter) => {
  const pill = dom['stagePill' + letter];
  pill.addEventListener('click', () => onStageOptionPillClick(letter));
});

document.querySelectorAll('[data-quick-option]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const letter = btn.getAttribute('data-quick-option');
    if (!letter) return;
    if (gestureState.targetMode === 'test' || dom.teacherCamTestModal.style.display === 'flex') {
      handleTestGesture({
        option: letter,
        fingers: { A: 1, B: 2, C: 3, D: 4 }[letter],
        name: `Pilihan ${letter}`
      });
    } else {
      onStageOptionPillClick(letter);
    }
  });
});

function onStageOptionPillClick(letter) {
  if (!state.currentQuestion) {
    showToast('Belum ada soal aktif untuk dijawab.', 'info');
    return;
  }
  highlightStageOption(letter);
  gestureState.currentOption = letter;
  gestureState.currentFingers = { A: 1, B: 2, C: 3, D: 4 }[letter] || 0;
  lockInGestureAnswer(letter, `Klik layar guru: Opsi ${letter}`);
}

socket.on('spin_completed', (data) => {
  state.isSpinning = false;
  dom.btnSpin.disabled = false;
  state.currentWinner = data.winner;
  state.currentQuestion = data.question;
  state.currentRoundId = data.roundId || state.currentRoundId + 1;
  state.roundScored = false;
  state.latestStudentAnswer = '';
  state.latestEvaluation = null;
  state.participants = data.participants || state.participants;
  state.history = data.history || state.history;

  setScoreButtonsDisabled(false);

  dom.arenaStatusPrompt.textContent = `Giliran aktif: ${data.winner.name}`;
  dom.winnerName.textContent = data.winner.name;
  dom.winnerSlideName.textContent = data.winner.name;
  dom.winnerAvatar.textContent = getInitials(data.winner.name);
  dom.winnerAvatar.className = `avatar avatar-lg avatar-${getAvatarTone(data.winner.name)}`;

  const winFrame = state.videoFrames[data.winner.id];
  if (winFrame) {
    dom.winnerLiveImg.src = winFrame;
    dom.winnerLiveImg.style.display = 'block';
    dom.winnerNoCamFallback.style.display = 'none';
    dom.winnerLiveTagPill.textContent = 'Live Kamera Ponsel';
  } else {
    dom.winnerLiveImg.style.display = 'none';
    dom.winnerNoCamFallback.style.display = 'flex';
    dom.winnerLiveTagPill.textContent = data.winner.isImported ? 'Daftar Impor' : 'Kamera Off';
  }

  renderStageQuestion(data.question);

  dom.answerLiveStatus.textContent = 'Menunggu input';
  dom.studentAnswerContent.textContent = 'Mahasiswa dapat menekan opsi A sampai D di ponsel, mengklik di layar guru, atau menunjukkan 1 sampai 4 jari.';
  dom.aiEvalBox.style.display = 'none';
  dom.aiScoringLoader.style.display = 'none';

  setCamSlide('student');
  gestureState.isLocked = false;
  handleNoGesture();

  dom.winnerModal.style.display = 'flex';
  dom.winnerModal.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  resetAnswerTimer(30);

  if (AiVoice.autoNarrate && data.question) {
    let speech = `Mahasiswa terpilih: ${data.winner.name}. Pertanyaan: ${data.question.text}.`;
    if (data.question.options) {
      speech += ` A: ${data.question.options.A}. B: ${data.question.options.B}. C: ${data.question.options.C}. D: ${data.question.options.D}.`;
    }
    AiVoice.speak(
      speech,
      () => { dom.aiSpeakingWave.style.display = 'inline-flex'; },
      () => { dom.aiSpeakingWave.style.display = 'none'; }
    );
  }

  if (state.autoSwipeTimer) clearTimeout(state.autoSwipeTimer);
  dom.swipeTransitionText.textContent = 'Beralih ke kamera guru dalam 2.8 detik';
  state.autoSwipeTimer = setTimeout(() => {
    swipeToTeacherCam();
  }, 2800);

  renderParticipants();
  renderHistory();
  updateCounters();
});

dom.btnSpeakQuestion.addEventListener('click', () => {
  if (!state.currentQuestion) return;
  let speech = `Pertanyaan: ${state.currentQuestion.text}.`;
  if (state.currentQuestion.options) {
    speech += ` A: ${state.currentQuestion.options.A}. B: ${state.currentQuestion.options.B}. C: ${state.currentQuestion.options.C}. D: ${state.currentQuestion.options.D}.`;
  }
  AiVoice.speak(
    speech,
    () => { dom.aiSpeakingWave.style.display = 'inline-flex'; },
    () => { dom.aiSpeakingWave.style.display = 'none'; }
  );
});

dom.btnToggleKeyAnswer.addEventListener('click', () => {
  const hidden = dom.keyAnswerBox.style.display === 'none';
  dom.keyAnswerBox.style.display = hidden ? 'block' : 'none';
  dom.btnToggleKeyAnswer.textContent = hidden ? 'Sembunyikan Kunci' : 'Lihat Kunci';
});

dom.btnChangeQuestion.addEventListener('click', () => {
  if (state.questions.length === 0) return;
  const idx = state.questions.findIndex((q) => q.id === state.currentQuestion?.id);
  const next = state.questions[(idx + 1) % state.questions.length];
  state.currentQuestion = next;
  state.latestStudentAnswer = '';
  state.latestEvaluation = null;
  gestureState.isLocked = false;
  handleNoGesture();
  dom.aiEvalBox.style.display = 'none';
  dom.answerLiveStatus.textContent = 'Menunggu input';
  dom.studentAnswerContent.textContent = 'Soal diganti. Silakan jawab soal baru.';

  socket.emit('host_set_active_question', { roomCode: state.roomCode, question: next });
  renderStageQuestion(next);
  showToast('Soal aktif diganti.', 'info');
});

// Evaluation
socket.on('student_answer_received', (data) => {
  state.latestStudentAnswer = data.answer;
  dom.answerLiveStatus.textContent = data.isGesture ? 'Jawaban gestur diterima' : 'Jawaban diterima';
  dom.studentAnswerContent.textContent = data.answer;
  if (data.selectedOption) highlightStageOption(data.selectedOption);
  SoundFX.playDing();
  runAiEvaluation();
});

dom.btnRunAiCheck.addEventListener('click', () => runAiEvaluation());

function runAiEvaluation() {
  const ans = state.latestStudentAnswer.trim();
  if (!ans) {
    showToast('Belum ada jawaban masuk untuk diperiksa.', 'error');
    return;
  }

  dom.btnRunAiCheck.disabled = true;
  dom.btnRunAiCheck.textContent = 'Memeriksa...';
  dom.aiScoringLoader.style.display = 'flex';
  dom.aiEvalBox.style.display = 'none';

  dom.aiLoaderText.textContent = 'Memeriksa jawaban dengan penilaian otomatis...';

  socket.emit(
    'host_evaluate_answer',
    {
      roomCode: state.roomCode,
      question: state.currentQuestion,
      keyAnswer: state.currentQuestion?.keyAnswer || '',
      studentAnswer: ans
    },
    (res) => {
      dom.btnRunAiCheck.disabled = false;
      dom.btnRunAiCheck.textContent = 'Periksa Jawaban';
      dom.aiScoringLoader.style.display = 'none';
      if (res && res.success && res.evaluation) {
        displayAiEvaluation(res.evaluation);
      } else {
        showToast('Evaluasi gagal dijalankan.', 'error');
      }
    }
  );
}

function displayAiEvaluation(evaluation) {
  state.latestEvaluation = evaluation;
  dom.aiVerdictBadge.textContent = evaluation.verdict;
  dom.aiVerdictBadge.className = `badge ${evaluation.isCorrect ? 'badge-online' : 'badge-error'}`;

  dom.aiSourceBadge.textContent = 'Penilaian Otomatis';
  dom.aiSourceBadge.className = 'badge badge-info';

  dom.aiFeedbackText.textContent = evaluation.feedback;
  dom.aiSuggestedPoints.textContent = `+${Number(evaluation.points) || 0} pts`;

  const q = state.currentQuestion;
  if (q && q.options) {
    const targetKey = String(q.keyAnswer || '').toUpperCase();
    const chosen = String(evaluation.selectedOption || '').toUpperCase();
    ['A', 'B', 'C', 'D'].forEach((letter) => {
      const pill = dom['stagePill' + letter];
      const lbl = dom['stageState' + letter];
      pill.classList.remove('is-selected', 'is-correct', 'is-wrong');
      lbl.textContent = '';
      if (letter === targetKey) {
        pill.classList.add('is-correct');
        lbl.textContent = 'Benar';
      } else if (letter === chosen && !evaluation.isCorrect) {
        pill.classList.add('is-wrong');
        lbl.textContent = 'Salah';
      }
    });
    dom.correctAnswerShowcase.textContent = `${targetKey}: ${q.options[targetKey] || targetKey}`;
  } else {
    dom.correctAnswerShowcase.textContent = q?.keyAnswer || '-';
  }

  const good = Boolean(evaluation.isCorrect || evaluation.score >= 45);
  dom.aiFunnyCommentBox.className = `eval-comment-strip ${good ? 'is-good' : 'is-warn'}`;
  dom.aiFunnyTitle.textContent = good ? 'Catatan apresiasi: ' : 'Catatan kelas: ';
  dom.aiFunnyText.textContent = evaluation.funnyComment || '';
  dom.aiFunnyCommentBox.style.display = evaluation.funnyComment ? 'block' : 'none';

  dom.aiEvalBox.style.display = 'block';
  dom.aiScoreNumber.textContent = '0';

  animateScoreRoll(dom.aiScoreNumber, Number(evaluation.score) || 0, 1000, () => {
    if (evaluation.isCorrect) {
      SoundFX.playDing();
      Confetti.fire(2200, 50);
    } else {
      SoundFX.playBuzzer();
    }
    if (AiVoice.autoNarrate) speakEvaluationSpeech();
  });
}

function speakEvaluationSpeech() {
  if (!state.latestEvaluation) return;
  const ev = state.latestEvaluation;
  const name = state.currentWinner?.name || 'Peserta';
  const key = state.currentQuestion?.keyAnswer || '';
  const speech = `Hasil untuk ${name}. Skor ${ev.score} dari 100, status ${ev.verdict}. ${ev.funnyComment || ''} ${ev.feedback} Kunci jawaban: ${key}.`;
  AiVoice.speak(
    speech,
    () => { dom.aiSpeakingWave.style.display = 'inline-flex'; },
    () => { dom.aiSpeakingWave.style.display = 'none'; }
  );
}

dom.btnSpeakAiFeedback.addEventListener('click', speakEvaluationSpeech);
dom.btnStopAiSpeech.addEventListener('click', () => {
  AiVoice.stop();
  dom.aiSpeakingWave.style.display = 'none';
});

function finalizeRoundScore(delta, eventName, label) {
  if (!state.currentWinner) return;
  if (state.roundScored) {
    showToast('Poin putaran ini sudah diterapkan.', 'info');
    return;
  }
  state.roundScored = true;
  setScoreButtonsDisabled(true);

  const payload = eventName === 'host_apply_ai_score'
    ? { roomCode: state.roomCode, participantId: state.currentWinner.id, points: delta, roundId: state.currentRoundId }
    : { roomCode: state.roomCode, participantId: state.currentWinner.id, delta, roundId: state.currentRoundId };

  socket.emit(eventName, payload, (res) => {
    if (res && res.success) {
      if (delta > 0) SoundFX.playDing();
      else SoundFX.playBuzzer();
      showToast(`${label} untuk ${state.currentWinner.name}.`, delta > 0 ? 'success' : 'info');
    } else {
      state.roundScored = false;
      setScoreButtonsDisabled(false);
    }
    stopWinnerStage();
  });
}

dom.btnApplyAiScore.addEventListener('click', () => {
  if (!state.latestEvaluation) return;
  const pts = Number(state.latestEvaluation.points) || 0;
  finalizeRoundScore(pts, 'host_apply_ai_score', `Nilai +${pts} poin`);
});
dom.btnScorePlus10.addEventListener('click', () => finalizeRoundScore(10, 'host_update_score', 'Tambah +10 poin'));
dom.btnScorePlus5.addEventListener('click', () => finalizeRoundScore(5, 'host_update_score', 'Tambah +5 poin'));
dom.btnScoreWrong.addEventListener('click', () => finalizeRoundScore(0, 'host_update_score', 'Skor 0 poin'));

function stopWinnerStage() {
  if (state.autoSwipeTimer) {
    clearTimeout(state.autoSwipeTimer);
    state.autoSwipeTimer = null;
  }
  stopWinnerTeacherCamera();
  AiVoice.stop();
  dom.aiSpeakingWave.style.display = 'none';
  dom.winnerModal.style.display = 'none';
  stopAnswerTimer();
}

dom.btnCloseWinnerModal.addEventListener('click', () => {
  stopWinnerStage();
  dom.arenaStatusPrompt.textContent = 'Siap mengacak kamera peserta berikutnya';
});

// Oral answer modal
dom.btnInputOralAnswer.addEventListener('click', () => {
  dom.oralAnswerInput.value = '';
  openModal(dom.oralAnswerModal, dom.oralAnswerInput);
});
dom.btnCancelOral.addEventListener('click', () => closeModal(dom.oralAnswerModal));
dom.btnCancelOralSecondary.addEventListener('click', () => closeModal(dom.oralAnswerModal));
dom.btnSubmitOral.addEventListener('click', () => {
  const val = dom.oralAnswerInput.value.trim();
  if (!val) {
    showToast('Ketik jawaban lisan mahasiswa dulu.', 'error');
    dom.oralAnswerInput.focus();
    return;
  }
  state.latestStudentAnswer = val;
  dom.answerLiveStatus.textContent = 'Jawaban lisan dicatat';
  dom.studentAnswerContent.textContent = val;
  closeModal(dom.oralAnswerModal);
  runAiEvaluation();
});

// Question bank (dokumen, teks, manual)
function updateQuestionCount() {
  dom.qCountBadge.textContent = String(state.questions.length);
  dom.qCountModal.textContent = String(state.questions.length);
}

dom.btnOpenQuestionBank.addEventListener('click', () => {
  setQuestionIoStatus('');
  renderQuestionBankList();
  openModal(dom.questionBankModal, dom.inputImportQuestionText);
});
dom.btnCloseQuestionBank.addEventListener('click', () => closeModal(dom.questionBankModal));
dom.btnDoneQuestions.addEventListener('click', () => closeModal(dom.questionBankModal));

function renderQuestionBankList() {
  updateQuestionCount();
  dom.questionBankList.innerHTML = '';

  if (state.questions.length === 0) {
    dom.questionBankList.innerHTML = '<div class="empty-state"><strong>Bank soal masih kosong</strong>Unggah file .docx/.txt, tempel teks soal, unduh template, atau tambahkan soal manual di atas.</div>';
    return;
  }

  state.questions.forEach((q, idx) => {
    const item = document.createElement('div');
    item.className = 'q-bank-item';

    const head = document.createElement('div');
    head.style.display = 'flex';
    head.style.justifyContent = 'space-between';
    head.style.alignItems = 'center';
    head.style.gap = '8px';

    const meta = document.createElement('span');
    meta.style.fontSize = '0.78rem';
    meta.style.fontWeight = '800';
    meta.style.color = 'var(--accent-apricot)';
    meta.textContent = `Soal #${idx + 1} · ${q.category || 'Umum'} · ${Number(q.points) || 10} pts`;

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger btn-sm';
    delBtn.textContent = 'Hapus';
    delBtn.addEventListener('click', () => deleteQuestion(q.id));

    head.appendChild(meta);
    head.appendChild(delBtn);

    const textEl = document.createElement('div');
    textEl.style.fontWeight = '700';
    textEl.style.fontSize = '0.94rem';
    textEl.textContent = q.text;

    item.appendChild(head);
    item.appendChild(textEl);

    if (q.options) {
      const optsGrid = document.createElement('div');
      optsGrid.className = 'q-bank-item-opts';
      ['A', 'B', 'C', 'D'].forEach((letter) => {
        const optDiv = document.createElement('div');
        if (String(q.keyAnswer || '').toUpperCase() === letter) optDiv.className = 'is-key';
        optDiv.textContent = `${letter}: ${q.options[letter] || '-'}`;
        optsGrid.appendChild(optDiv);
      });
      item.appendChild(optsGrid);
    }

    const keyNote = document.createElement('div');
    keyNote.style.fontSize = '0.8rem';
    keyNote.style.color = 'var(--text-info)';
    keyNote.textContent = `Kunci: ${q.keyAnswer}${q.explanation ? ' · ' + q.explanation : ''}`;
    item.appendChild(keyNote);

    dom.questionBankList.appendChild(item);
  });
}

dom.addQuestionForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = dom.inputNewQText.value.trim();
  const optA = dom.inputNewQOptA.value.trim();
  const optB = dom.inputNewQOptB.value.trim();
  if (!text || !optA || !optB) {
    showToast('Pertanyaan serta Opsi A dan B wajib diisi.', 'error');
    return;
  }

  const newQ = {
    id: `q_custom_${Date.now()}`,
    text,
    options: {
      A: optA,
      B: optB,
      C: dom.inputNewQOptC.value.trim() || '-',
      D: dom.inputNewQOptD.value.trim() || '-'
    },
    keyAnswer: dom.inputNewQKeySelect.value || 'A',
    category: dom.inputNewQCategory.value.trim() || 'Umum',
    points: Math.min(100, Math.max(1, Number(dom.inputNewQPoints.value) || 10)),
    explanation: dom.inputNewQExplanation.value.trim()
  };

  state.questions.push(newQ);
  socket.emit('host_update_questions', { roomCode: state.roomCode, questions: state.questions });
  dom.addQuestionForm.reset();
  dom.inputNewQPoints.value = '10';
  dom.inputNewQKeySelect.value = 'B';
  renderQuestionBankList();
  showToast('Soal ditambahkan ke bank soal.', 'success');
});

function deleteQuestion(id) {
  state.questions = state.questions.filter((q) => q.id !== id);
  socket.emit('host_update_questions', { roomCode: state.roomCode, questions: state.questions });
  renderQuestionBankList();
  showToast('Soal dihapus.', 'info');
}

dom.btnDownloadQuestionTemplate.addEventListener('click', () => {
  const sample = [
    'Template Bank Soal Quiz Picker',
    'Edit soal di bawah ini lalu simpan sebagai .TXT atau .DOCX, kemudian unggah kembali di menu Bank Soal.',
    '',
    '1. Ibu kota Provinsi Jawa Barat adalah?',
    'A. Bandung',
    'B. Surabaya',
    'C. Medan',
    'D. Makassar',
    'Kunci: A',
    'Kategori: Umum',
    'Poin: 10',
    'Penjelasan: Bandung adalah ibu kota Provinsi Jawa Barat.',
    '',
    '2. Planet terdekat dari Matahari adalah?',
    'A. Venus',
    'B. Merkurius',
    'C. Mars',
    'D. Bumi',
    'Kunci: B',
    'Kategori: Sains',
    'Poin: 10',
    'Penjelasan: Merkurius berada pada urutan pertama dari Matahari.',
    ''
  ].join('\n');
  const blob = new Blob(['\uFEFF' + sample], { type: 'text/plain;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Template_Bank_Soal.txt';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  setQuestionIoStatus('Template soal .TXT berhasil diunduh.', 'success');
  showToast('Template_Bank_Soal.txt diunduh.', 'success');
});

dom.btnClearAllQuestions.addEventListener('click', () => {
  if (state.questions.length === 0) {
    showToast('Bank soal sudah kosong.', 'info');
    return;
  }
  if (!confirm(`Hapus semua (${state.questions.length}) soal dari sesi ini?`)) return;
  socket.emit('host_clear_questions', { roomCode: state.roomCode }, (res) => {
    if (res && res.success) {
      state.questions = [];
      state.currentQuestion = null;
      renderQuestionBankList();
      setQuestionIoStatus('Semua soal telah dikosongkan.', 'muted');
      showToast('Bank soal dikosongkan.', 'info');
    }
  });
});

// Question Document / Text Export & Import
function buildQuestionsPlainText(questions, includeAnswers) {
  const title = state.title || 'Bank Soal Quiz Picker';
  if (!Array.isArray(questions) || questions.length === 0) {
    return `${title}\n\n(Belum ada soal pada bank soal.)\n`;
  }
  const lines = [
    title,
    includeAnswers ? 'Format: Pilihan Ganda dengan Kunci Jawaban dan Penjelasan' : 'Format: Lembar Soal (Tanpa Kunci Jawaban)',
    ''
  ];
  questions.forEach((q, idx) => {
    lines.push(`${idx + 1}. ${q.text}`);
    if (q.options) {
      ['A', 'B', 'C', 'D'].forEach((letter) => {
        lines.push(`${letter}. ${q.options[letter] || '-'}`);
      });
    }
    if (includeAnswers) lines.push(`Kunci: ${String(q.keyAnswer || 'A').toUpperCase()}`);
    if (q.category) lines.push(`Kategori: ${q.category}`);
    lines.push(`Poin: ${Number(q.points) || 10}`);
    if (includeAnswers && q.explanation) lines.push(`Penjelasan: ${q.explanation}`);
    lines.push('');
  });
  return lines.join('\n').trim() + '\n';
}

function setQuestionIoStatus(message, tone = 'muted') {
  dom.questionIoStatusText.textContent = message;
  if (tone === 'success') dom.questionIoStatusText.style.color = 'var(--text-success)';
  else if (tone === 'error') dom.questionIoStatusText.style.color = 'var(--text-danger)';
  else dom.questionIoStatusText.style.color = 'var(--text-well-muted)';
}

async function downloadQuestionDocument(format) {
  if (state.questions.length === 0) {
    setQuestionIoStatus('Bank soal masih kosong, belum ada yang bisa diekspor.', 'error');
    return;
  }
  if (!state.roomCode || !state.hostToken) {
    setQuestionIoStatus('Token host belum siap. Muat ulang halaman lalu coba lagi.', 'error');
    return;
  }
  const includeAnswers = dom.chkExportIncludeAnswers.checked;
  const endpoint = format === 'docx' ? '/api/questions/export-docx' : '/api/questions/export-txt';
  const btn = format === 'docx' ? dom.btnExportQuestionsDocx : dom.btnExportQuestionsTxt;
  const prevLabel = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Menyiapkan...';

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-room-code': state.roomCode,
        'x-host-token': state.hostToken
      },
      body: JSON.stringify({ includeAnswers, title: state.title })
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'Gagal mengekspor soal.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const suffix = includeAnswers ? 'Lengkap' : 'Siswa';
    a.download = `Bank_Soal_${state.roomCode}_${suffix}.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setQuestionIoStatus(`Berhasil mengunduh ${state.questions.length} soal dalam format .${format.toUpperCase()}.`, 'success');
    showToast(`File .${format.toUpperCase()} soal berhasil diunduh.`, 'success');
  } catch (err) {
    setQuestionIoStatus(err.message || 'Ekspor soal gagal.', 'error');
    showToast(err.message || 'Ekspor soal gagal.', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = prevLabel;
  }
}

dom.btnExportQuestionsDocx.addEventListener('click', () => downloadQuestionDocument('docx'));
dom.btnExportQuestionsTxt.addEventListener('click', () => downloadQuestionDocument('txt'));

dom.btnCopyQuestionsText.addEventListener('click', async () => {
  if (state.questions.length === 0) {
    setQuestionIoStatus('Bank soal masih kosong.', 'error');
    return;
  }
  const text = buildQuestionsPlainText(state.questions, dom.chkExportIncludeAnswers.checked);
  try {
    await navigator.clipboard.writeText(text);
    setQuestionIoStatus(`${state.questions.length} soal disalin ke clipboard sebagai teks.`, 'success');
    showToast('Teks soal disalin ke clipboard.', 'success');
  } catch (_) {
    dom.inputImportQuestionText.value = text;
    dom.inputImportQuestionText.select();
    setQuestionIoStatus('Clipboard diblokir browser. Teks ditaruh di kotak di bawah agar mudah disalin.', 'muted');
  }
});

dom.inputImportQuestionFile.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.docx') && !lower.endsWith('.txt') && !lower.endsWith('.md')) {
    setQuestionIoStatus('Gunakan file berformat .docx, .txt, atau .md.', 'error');
    e.target.value = '';
    return;
  }
  if (file.size > 2 * 1024 * 1024) {
    setQuestionIoStatus('Ukuran file maksimal 2 MB.', 'error');
    e.target.value = '';
    return;
  }

  setQuestionIoStatus(`Membaca ${file.name}...`, 'muted');
  try {
    const buffer = await file.arrayBuffer();
    const res = await fetch('/api/questions/import-doc', {
      method: 'POST',
      headers: {
        'Content-Type': file.type || 'application/octet-stream',
        'x-room-code': state.roomCode,
        'x-host-token': state.hostToken,
        'x-filename': encodeURIComponent(file.name),
        'x-replace': dom.chkImportReplaceQuestions.checked ? '1' : '0'
      },
      body: buffer
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Gagal mengimpor dokumen.');
    }
    state.questions = data.questions;
    renderQuestionBankList();
    const skipNote = data.skippedCount > 0 ? ` (${data.skippedCount} blok dilewati)` : '';
    setQuestionIoStatus(`Berhasil mengimpor ${data.addedCount} soal dari ${file.name}${skipNote}.`, 'success');
    showToast(`${data.addedCount} soal diimpor dari dokumen.`, 'success');
  } catch (err) {
    setQuestionIoStatus(err.message || 'Gagal mengimpor dokumen.', 'error');
    showToast(err.message || 'Gagal mengimpor dokumen.', 'error');
  } finally {
    e.target.value = '';
  }
});

dom.btnImportQuestionsText.addEventListener('click', () => {
  const rawText = dom.inputImportQuestionText.value.trim();
  if (!rawText) {
    setQuestionIoStatus('Tempel teks soal terlebih dahulu.', 'error');
    dom.inputImportQuestionText.focus();
    return;
  }
  dom.btnImportQuestionsText.disabled = true;
  socket.emit(
    'host_import_questions_text',
    {
      roomCode: state.roomCode,
      text: rawText,
      replace: dom.chkImportReplaceQuestions.checked
    },
    (res) => {
      dom.btnImportQuestionsText.disabled = false;
      if (res && res.success) {
        state.questions = res.questions;
        renderQuestionBankList();
        dom.inputImportQuestionText.value = '';
        const skipNote = res.skippedCount > 0 ? ` (${res.skippedCount} blok dilewati)` : '';
        setQuestionIoStatus(`Berhasil mengimpor ${res.addedCount} soal dari teks${skipNote}.`, 'success');
        showToast(`${res.addedCount} soal berhasil diimpor.`, 'success');
      } else {
        setQuestionIoStatus(res?.message || 'Gagal membaca teks soal.', 'error');
        showToast(res?.message || 'Gagal mengimpor teks soal.', 'error');
      }
    }
  );
});

dom.btnCopyHostToken.addEventListener('click', async () => {
  if (!state.hostToken) {
    showToast('Token host belum tersedia.', 'error');
    return;
  }
  try {
    await navigator.clipboard.writeText(state.hostToken);
    showToast('Token host disalin. Jangan bagikan ke mahasiswa.', 'success');
  } catch (_) {
    prompt('Salin token host berikut:', state.hostToken);
  }
});

socket.on('questions_updated', (data) => {
  if (Array.isArray(data?.questions)) {
    state.questions = data.questions;
    updateQuestionCount();
  }
});

// Python gesture controller token modal
dom.btnOpenTokenSettings.addEventListener('click', () => {
  if (dom.inputHostTokenDisplay) dom.inputHostTokenDisplay.value = state.hostToken || '';
  openModal(dom.tokenSettingsModal, dom.btnCopyHostToken);
});
dom.btnCloseTokenSettings.addEventListener('click', () => closeModal(dom.tokenSettingsModal));
dom.btnCancelTokenSettings.addEventListener('click', () => closeModal(dom.tokenSettingsModal));

// Stream frame updates & camera inspection
socket.on('stream_frame_update', (data) => {
  const { id, frame } = data;
  if (frame) {
    state.videoFrames[id] = frame;
    if (state.currentWinner && state.currentWinner.id === id) {
      dom.winnerLiveImg.src = frame;
      dom.winnerLiveImg.style.display = 'block';
      dom.winnerNoCamFallback.style.display = 'none';
      dom.winnerLiveTagPill.textContent = 'Live Kamera Ponsel';
    }
    const thumbImg = document.getElementById(`thumb-img-${id}`);
    const thumbPh = document.getElementById(`thumb-ph-${id}`);
    if (thumbImg) {
      thumbImg.src = frame;
      thumbImg.style.display = 'block';
      if (thumbPh) thumbPh.style.display = 'none';
    }
    const galleryImg = document.getElementById(`gallery-img-${id}`);
    if (galleryImg) galleryImg.src = frame;
    if (state.inspectingStudentId === id) {
      dom.inspectCameraImg.src = frame;
      dom.inspectCameraImg.style.display = 'block';
      dom.inspectNoCamMsg.style.display = 'none';
    }
  } else {
    delete state.videoFrames[id];
    const thumbImg = document.getElementById(`thumb-img-${id}`);
    const thumbPh = document.getElementById(`thumb-ph-${id}`);
    if (thumbImg) thumbImg.style.display = 'none';
    if (thumbPh) thumbPh.style.display = '';
    if (state.currentWinner && state.currentWinner.id === id) {
      dom.winnerLiveImg.style.display = 'none';
      dom.winnerNoCamFallback.style.display = 'flex';
    }
    if (state.inspectingStudentId === id) {
      dom.inspectCameraImg.style.display = 'none';
      dom.inspectNoCamMsg.style.display = 'flex';
    }
  }
});

function inspectStudentCamera(id, name) {
  state.inspectingStudentId = id;
  dom.inspectStudentTitle.textContent = `Kamera: ${name}`;
  const frame = state.videoFrames[id];
  if (frame) {
    dom.inspectCameraImg.src = frame;
    dom.inspectCameraImg.style.display = 'block';
    dom.inspectNoCamMsg.style.display = 'none';
  } else {
    dom.inspectCameraImg.style.display = 'none';
    dom.inspectNoCamMsg.style.display = 'flex';
  }
  openModal(dom.inspectCameraModal, dom.btnCloseInspectModal);
}

dom.btnCloseInspectModal.addEventListener('click', () => {
  state.inspectingStudentId = null;
  closeModal(dom.inspectCameraModal);
});

// Timer
function resetAnswerTimer(seconds = 30) {
  stopAnswerTimer();
  state.timerSecondsLeft = seconds;
  updateTimerUI();
}

function updateTimerUI() {
  const mins = Math.floor(state.timerSecondsLeft / 60);
  const secs = state.timerSecondsLeft % 60;
  dom.timerDisplay.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  const pct = (state.timerSecondsLeft / 30) * 100;
  dom.timerBarFill.style.width = `${Math.max(0, pct)}%`;
  dom.timerProgressBar.setAttribute('aria-valuenow', String(state.timerSecondsLeft));
}

function startAnswerTimer() {
  if (state.timerInterval) return;
  state.timerInterval = setInterval(() => {
    if (state.timerSecondsLeft > 0) {
      state.timerSecondsLeft -= 1;
      updateTimerUI();
      if (state.timerSecondsLeft <= 5 && state.timerSecondsLeft > 0) SoundFX.playCountdown(1);
    } else {
      stopAnswerTimer();
      SoundFX.playBuzzer();
      showToast('Waktu menjawab habis.', 'error');
    }
  }, 1000);
}

function stopAnswerTimer() {
  if (state.timerInterval) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
  }
}

dom.btnStartTimer.addEventListener('click', startAnswerTimer);
dom.btnStopTimer.addEventListener('click', stopAnswerTimer);

// Participant events & controls
socket.on('participants_updated', (data) => {
  if (data.participants) state.participants = data.participants;
  if (data.history) {
    state.history = data.history;
    renderHistory();
  }
  if (data.recentJoined) showToast(`${data.recentJoined.name} bergabung.`, 'info');
  renderParticipants();
});

socket.on('participant_status_changed', (data) => {
  const p = state.participants.find((x) => x.id === data.id);
  if (p) {
    p.cameraActive = data.cameraActive;
    p.faceDetected = data.faceDetected;
    renderParticipants();
  }
});

socket.on('participant_disconnected', (data) => {
  showToast(`${data.name} terputus.`, 'info');
  delete state.videoFrames[data.id];
  if (data.participants) {
    state.participants = data.participants;
    renderParticipants();
  }
});

socket.on('settings_updated', (data) => {
  state.allowRepeatPick = Boolean(data.allowRepeatPick);
  dom.chkRepeatPick.checked = state.allowRepeatPick;
  updateCounters();
});

dom.btnResetEligibility.addEventListener('click', () => {
  if (!confirm('Kembalikan semua peserta agar dapat diundi kembali?')) return;
  socket.emit('host_reset_eligibility', { roomCode: state.roomCode, clearHistory: false });
  showToast('Status undian direset.', 'success');
});

dom.chkRepeatPick.addEventListener('change', (e) => {
  state.allowRepeatPick = e.target.checked;
  socket.emit('host_toggle_repeat_pick', {
    roomCode: state.roomCode,
    allowRepeatPick: state.allowRepeatPick
  });
});

dom.searchParticipant.addEventListener('input', renderParticipants);

function kickParticipant(id, name) {
  if (!confirm(`Keluarkan ${name} dari sesi?`)) return;
  socket.emit('host_kick_participant', { roomCode: state.roomCode, participantId: id }, () => {
    showToast(`${name} dikeluarkan.`, 'info');
  });
}

// QR modal
dom.qrWrapper.addEventListener('click', () => openModal(dom.qrModal, dom.btnCloseQrModal));
dom.btnCloseQrModal.addEventListener('click', () => closeModal(dom.qrModal));

// Import modal (now synced to server!)
dom.btnImportList.addEventListener('click', () => openModal(dom.importModal, dom.importTextarea));
dom.btnCloseImportModal.addEventListener('click', () => closeModal(dom.importModal));
dom.btnCancelImport.addEventListener('click', () => closeModal(dom.importModal));
dom.btnSubmitImport.addEventListener('click', () => {
  const raw = dom.importTextarea.value.trim();
  if (!raw) {
    showToast('Masukkan minimal satu nama mahasiswa.', 'error');
    return;
  }
  const names = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  socket.emit('host_import_participants', { roomCode: state.roomCode, names }, (res) => {
    if (res && res.success) {
      state.participants = res.participants;
      renderParticipants();
      dom.importTextarea.value = '';
      closeModal(dom.importModal);
      showToast(`${res.added} peserta ditambahkan ke sesi.`, 'success');
    } else {
      showToast(res?.message || 'Gagal mengimpor nama.', 'error');
    }
  });
});

// CSV export (UTF-8 BOM + formula-injection safe)
dom.btnExportHistory.addEventListener('click', () => {
  if (state.participants.length === 0 && state.history.length === 0) {
    showToast('Belum ada data untuk diekspor.', 'error');
    return;
  }
  const rows = [
    ['No', 'Nama Mahasiswa', 'Sumber', 'Status Undian', 'Kali Terpilih', 'Skor Akhir'].map(escapeCsvCell).join(',')
  ];
  state.participants.forEach((p, idx) => {
    rows.push([
      idx + 1,
      p.name,
      p.isImported ? 'Impor' : 'Ponsel',
      p.hasBeenPicked ? 'Pernah Terpilih' : 'Belum',
      p.pickedCount || 0,
      p.score || 0
    ].map(escapeCsvCell).join(','));
  });
  const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Hasil_Kuis_${state.roomCode}_${Date.now()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  showToast('File CSV berhasil diunduh.', 'success');
});

// ===================================================================
// Teacher Webcam & Hand Gesture Tracking (Lazy MediaPipe loader)
// ===================================================================

const gestureState = {
  targetMode: null, // 'winner' | 'test' | null
  active: false,
  stream: null,
  landmarker: null,
  delegate: '',
  mediaPipeLoading: false,
  mediaPipeFailed: false,
  videoDevices: [],
  deviceIndex: 0,
  animFrameId: null,
  lastVideoTime: -1,
  lastTimestampMs: 0,
  consecutiveErrors: 0,
  recentOptions: [],
  lastSeenOptionAt: 0,
  testLastSeenOptionAt: 0,
  currentOption: null,
  currentFingers: 0,
  holdStartTime: null,
  holdDurationMs: 1500,
  isLocked: false,
  testOption: null,
  testFingers: 0,
  testHoldStartTime: null,
  testLocked: false
};

function checkCameraSupport() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    const msg = isLocal
      ? 'Browser tidak menyediakan akses webcam. Periksa izin situs.'
      : 'Browser memblokir webcam pada HTTP IP. Buka http://localhost:3000/host.html atau gunakan HTTPS port 3443.';
    showToast(msg, 'error');
    return { ok: false, message: msg };
  }
  return { ok: true, message: '' };
}

function getWebcamErrorMessage(err) {
  if (!err) return 'Tidak dapat membuka webcam.';
  const name = err.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Izin webcam ditolak. Izinkan akses kamera pada ikon sebelah kiri URL lalu coba lagi.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Webcam sedang dipakai aplikasi lain (Zoom, Teams, atau Kamera Windows). Tutup aplikasi tersebut.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Tidak ada webcam yang terdeteksi pada perangkat ini.';
  }
  return `Gagal membuka webcam: ${err.message || name}`;
}

async function requestWebcamStream(targetDeviceId) {
  const videoConstraints = { width: { ideal: 640 }, height: { ideal: 480 } };
  if (targetDeviceId && typeof targetDeviceId === 'string' && targetDeviceId.trim().length > 3) {
    videoConstraints.deviceId = { ideal: targetDeviceId.trim() };
  } else {
    videoConstraints.facingMode = { ideal: 'user' };
  }

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false });
  } catch (_) {
    stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  }

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cams = devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
    if (cams.length > 0) gestureState.videoDevices = cams;
  } catch (_) {}

  return stream;
}

async function attachStreamToVideo(videoEl, stream) {
  if (!videoEl) return;
  videoEl.srcObject = stream;
  videoEl.muted = true;
  videoEl.playsInline = true;
  videoEl.autoplay = true;

  await new Promise((resolve) => {
    const done = () => resolve();
    videoEl.onloadedmetadata = () => {
      videoEl.play().catch(() => {}).finally(done);
    };
    if (videoEl.readyState >= 1) {
      videoEl.play().catch(() => {}).finally(done);
      return;
    }
    setTimeout(done, 800);
  });
}

function setCamSlide(mode) {
  state.currentCamSlide = mode;
  const isTeacher = mode === 'teacher';
  dom.camSliderTrack.classList.toggle('swipe-to-teacher', isTeacher);
  dom.tabBtnTeacherCam.classList.toggle('active', isTeacher);
  dom.tabBtnTeacherCam.setAttribute('aria-selected', String(isTeacher));
  dom.tabBtnStudentCam.classList.toggle('active', !isTeacher);
  dom.tabBtnStudentCam.setAttribute('aria-selected', String(!isTeacher));

  if (isTeacher) {
    dom.swipeTransitionIndicator.className = 'badge badge-online';
    dom.swipeTransitionText.textContent = 'Kamera guru aktif';
  } else {
    dom.swipeTransitionIndicator.className = 'badge badge-info';
    dom.swipeTransitionText.textContent = 'Kamera mahasiswa tampil';
  }
}

async function swipeToTeacherCam() {
  if (dom.winnerModal.style.display === 'none') return;
  setCamSlide('teacher');
  await startWinnerTeacherCamera();
}

dom.tabBtnStudentCam.addEventListener('click', () => {
  if (state.autoSwipeTimer) {
    clearTimeout(state.autoSwipeTimer);
    state.autoSwipeTimer = null;
  }
  setCamSlide('student');
});

dom.tabBtnTeacherCam.addEventListener('click', async () => {
  if (state.autoSwipeTimer) {
    clearTimeout(state.autoSwipeTimer);
    state.autoSwipeTimer = null;
  }
  setCamSlide('teacher');
  await startWinnerTeacherCamera();
});

async function startWinnerTeacherCamera() {
  const support = checkCameraSupport();
  if (!support.ok) {
    dom.teacherCamFallback.style.display = 'flex';
    dom.teacherCamFallbackMsg.textContent = support.message;
    return false;
  }

  dom.teacherCamFallback.style.display = 'flex';
  dom.teacherCamFallbackMsg.textContent = 'Menghubungkan ke webcam laptop guru...';
  dom.btnRetryWinnerCam.style.display = 'none';

  // Warm up HandLandmarker in parallel while waiting for camera permission.
  initMediaPipeHands();

  try {
    stopActiveCamera();
    const devId = gestureState.videoDevices[gestureState.deviceIndex]?.deviceId;
    gestureState.stream = await requestWebcamStream(devId);
    gestureState.active = true;
    gestureState.targetMode = 'winner';
    gestureState.isLocked = false;
    await attachStreamToVideo(dom.winnerTeacherCamVideo, gestureState.stream);
    dom.teacherCamFallback.style.display = 'none';
    dom.winnerTeacherCamLiveLabel.textContent = 'Kamera Guru';
    if (gestureState.landmarker) {
      setGestureStatusBadge(`Deteksi Jari Aktif (${gestureState.delegate || 'OK'})`, 'badge-online');
      startCameraProcessingLoop();
    }
    return true;
  } catch (err) {
    const msg = getWebcamErrorMessage(err);
    dom.teacherCamFallback.style.display = 'flex';
    dom.teacherCamFallbackMsg.textContent = msg;
    dom.btnRetryWinnerCam.style.display = 'inline-flex';
    return false;
  }
}

function stopWinnerTeacherCamera() {
  if (gestureState.targetMode === 'winner') stopActiveCamera();
}

dom.btnRetryWinnerCam.addEventListener('click', startWinnerTeacherCamera);

dom.btnSwitchWinnerTeacherCam.addEventListener('click', async () => {
  if (gestureState.videoDevices.length <= 1) {
    showToast('Hanya satu webcam yang terdeteksi.', 'info');
    return;
  }
  gestureState.deviceIndex = (gestureState.deviceIndex + 1) % gestureState.videoDevices.length;
  await startWinnerTeacherCamera();
});

// Teacher cam test modal
dom.btnToggleTeacherCam.addEventListener('click', openTeacherCamTestModal);
dom.btnCloseTeacherTestModal.addEventListener('click', closeTeacherCamTestModal);
dom.btnDoneTeacherTest.addEventListener('click', closeTeacherCamTestModal);
dom.btnRetryTestCam.addEventListener('click', startTestCameraStream);

dom.btnSwitchTestCam.addEventListener('click', async () => {
  if (gestureState.videoDevices.length <= 1) {
    showToast('Hanya satu webcam yang terdeteksi.', 'info');
    return;
  }
  gestureState.deviceIndex = (gestureState.deviceIndex + 1) % gestureState.videoDevices.length;
  await startTestCameraStream();
});

async function openTeacherCamTestModal() {
  gestureState.testLocked = false;
  gestureState.testHoldStartTime = null;
  handleNoTestGesture();
  openModal(dom.teacherCamTestModal, dom.btnDoneTeacherTest);
  await startTestCameraStream();
}

async function startTestCameraStream() {
  const support = checkCameraSupport();
  if (!support.ok) {
    dom.testCamFallbackMsg.style.display = 'flex';
    dom.testCamErrorText.textContent = support.message;
    dom.testCamStatusBadge.textContent = 'Tidak Tersedia';
    dom.testCamStatusBadge.className = 'badge badge-error';
    return;
  }

  dom.testCamFallbackMsg.style.display = 'flex';
  dom.testCamErrorText.textContent = 'Membuka webcam laptop...';
  dom.btnRetryTestCam.style.display = 'none';
  dom.testCamStatusBadge.textContent = 'Menghubungkan';
  dom.testCamStatusBadge.className = 'badge badge-info';

  // Warm up HandLandmarker in parallel while waiting for camera permission.
  initMediaPipeHands();

  try {
    stopActiveCamera();
    const devId = gestureState.videoDevices[gestureState.deviceIndex]?.deviceId;
    gestureState.stream = await requestWebcamStream(devId);
    gestureState.active = true;
    gestureState.targetMode = 'test';
    await attachStreamToVideo(dom.testCamVideo, gestureState.stream);
    dom.testCamFallbackMsg.style.display = 'none';
    if (gestureState.landmarker) {
      setGestureStatusBadge(`Deteksi Jari Aktif (${gestureState.delegate || 'OK'})`, 'badge-online');
      startCameraProcessingLoop();
    } else if (gestureState.mediaPipeLoading) {
      setGestureStatusBadge('Memuat model jari...', 'badge-info');
    } else {
      dom.testCamStatusBadge.textContent = 'Webcam Aktif';
      dom.testCamStatusBadge.className = 'badge badge-online';
    }
  } catch (err) {
    const msg = getWebcamErrorMessage(err);
    dom.testCamFallbackMsg.style.display = 'flex';
    dom.testCamErrorText.textContent = msg;
    dom.btnRetryTestCam.style.display = 'inline-flex';
    dom.testCamStatusBadge.textContent = 'Kamera sibuk / gagal';
    dom.testCamStatusBadge.className = 'badge badge-error';
  }
}

function closeTeacherCamTestModal() {
  if (gestureState.targetMode === 'test') stopActiveCamera();
  closeModal(dom.teacherCamTestModal);
}

function stopActiveCamera() {
  if (gestureState.animFrameId) {
    cancelAnimationFrame(gestureState.animFrameId);
    gestureState.animFrameId = null;
  }
  if (gestureState.stream) {
    gestureState.stream.getTracks().forEach((t) => t.stop());
    gestureState.stream = null;
  }
  dom.winnerTeacherCamVideo.srcObject = null;
  dom.testCamVideo.srcObject = null;
  [dom.winnerTeacherHandCanvas, dom.testHandCanvas].forEach((canvas) => {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  });
  gestureState.active = false;
  gestureState.targetMode = null;
  gestureState.lastVideoTime = -1;
  gestureState.recentOptions = [];
  gestureState.consecutiveErrors = 0;
}

const MEDIAPIPE_VISION_VERSION = '1.5.0';
const MEDIAPIPE_BUNDLE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VISION_VERSION}/vision_bundle.mjs`;
const MEDIAPIPE_WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VISION_VERSION}/wasm`;
const MEDIAPIPE_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

function setGestureStatusBadge(text, badgeClass = 'badge-info') {
  if (dom.winnerMediaPipeBadge) {
    dom.winnerMediaPipeBadge.textContent = text;
  }
  if (gestureState.targetMode === 'test' && dom.testCamStatusBadge) {
    dom.testCamStatusBadge.textContent = text;
    dom.testCamStatusBadge.className = `badge ${badgeClass}`;
  }
}

async function createHandLandmarkerInstance() {
  const visionModule = await import(MEDIAPIPE_BUNDLE_URL);
  const { FilesetResolver, HandLandmarker } = visionModule;
  const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);

  // Prefer GPU acceleration; fall back to CPU automatically for older classroom GPUs / WebGL restrictions.
  for (const delegate of ['GPU', 'CPU']) {
    try {
      const instance = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: MEDIAPIPE_MODEL_URL,
          delegate
        },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.5
      });
      gestureState.delegate = delegate;
      return instance;
    } catch (delegateErr) {
      console.warn(`[HandLandmarker] Delegate ${delegate} gagal:`, delegateErr?.message || delegateErr);
      if (delegate === 'CPU') throw delegateErr;
    }
  }
  throw new Error('Tidak ada delegate HandLandmarker yang berhasil.');
}

// Lazy load @mediapipe/tasks-vision HandLandmarker only when teacher camera opens.
async function initMediaPipeHands() {
  if (gestureState.landmarker) {
    setGestureStatusBadge(`Deteksi Jari Aktif (${gestureState.delegate || 'OK'})`, 'badge-online');
    startCameraProcessingLoop();
    return;
  }
  if (gestureState.mediaPipeLoading) {
    setGestureStatusBadge('Memuat model jari...', 'badge-info');
    return;
  }

  gestureState.mediaPipeLoading = true;
  gestureState.mediaPipeFailed = false;
  setGestureStatusBadge('Memuat model jari...', 'badge-info');

  try {
    gestureState.landmarker = await createHandLandmarkerInstance();
    gestureState.consecutiveErrors = 0;
    gestureState.lastVideoTime = -1;
    if (gestureState.active && gestureState.targetMode) {
      setGestureStatusBadge(`Deteksi Jari Aktif (${gestureState.delegate})`, 'badge-online');
      startCameraProcessingLoop();
    }
  } catch (err) {
    gestureState.mediaPipeFailed = true;
    setGestureStatusBadge('Model gagal dimuat', 'badge-error');
    console.error('Gagal memuat HandLandmarker:', err);
    showToast('Model deteksi jari gagal dimuat. Periksa koneksi internet atau gunakan tombol opsi A sampai D.', 'error');
  } finally {
    gestureState.mediaPipeLoading = false;
  }
}

function startCameraProcessingLoop() {
  if (gestureState.animFrameId) cancelAnimationFrame(gestureState.animFrameId);
  gestureState.lastVideoTime = -1;

  function processFrame() {
    if (!gestureState.active || !gestureState.targetMode || !gestureState.landmarker) return;

    const video = gestureState.targetMode === 'test' ? dom.testCamVideo : dom.winnerTeacherCamVideo;
    if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
      if (video.currentTime !== gestureState.lastVideoTime) {
        gestureState.lastVideoTime = video.currentTime;
        const now = performance.now();
        const ts = now > gestureState.lastTimestampMs ? now : gestureState.lastTimestampMs + 1;
        gestureState.lastTimestampMs = ts;

        try {
          const results = gestureState.landmarker.detectForVideo(video, ts);
          gestureState.consecutiveErrors = 0;
          onHandResults(results);
        } catch (err) {
          gestureState.consecutiveErrors += 1;
          console.warn('[HandLandmarker] Gagal memproses frame:', err?.message || err);
          if (gestureState.consecutiveErrors >= 10) {
            setGestureStatusBadge('Deteksi berhenti (pakai tombol)', 'badge-error');
            showToast('Deteksi jari terhenti. Gunakan klik opsi A sampai D atau tombol 1 sampai 4.', 'error');
            return;
          }
        }
      }
    }

    gestureState.animFrameId = requestAnimationFrame(processFrame);
  }

  gestureState.animFrameId = requestAnimationFrame(processFrame);
}

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17]
];

function smoothGesture(rawInfo) {
  const buf = gestureState.recentOptions;
  buf.push(rawInfo.option || '');
  if (buf.length > 5) buf.shift();

  const counts = {};
  for (const item of buf) {
    if (!item) continue;
    counts[item] = (counts[item] || 0) + 1;
  }

  let bestOpt = null;
  let bestCount = 0;
  for (const [opt, cnt] of Object.entries(counts)) {
    if (cnt > bestCount) {
      bestOpt = opt;
      bestCount = cnt;
    }
  }

  if (bestOpt && bestCount >= 3) {
    const names = { A: '1 jari (telunjuk)', B: '2 jari', C: '3 jari', D: rawInfo.fingers === 5 ? 'Telapak terbuka' : '4 jari' };
    const fingers = { A: 1, B: 2, C: 3, D: rawInfo.fingers === 5 ? 5 : 4 };
    return { option: bestOpt, fingers: fingers[bestOpt], name: names[bestOpt] };
  }
  return { option: null, fingers: rawInfo.fingers, name: rawInfo.name };
}

function onHandResults(results) {
  if (!gestureState.active || !gestureState.targetMode) return;
  const isTest = gestureState.targetMode === 'test';
  const canvas = isTest ? dom.testHandCanvas : dom.winnerTeacherHandCanvas;
  const video = isTest ? dom.testCamVideo : dom.winnerTeacherCamVideo;
  if (!canvas || !video || !video.videoWidth) return;

  if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
  }
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const landmarksList = results?.landmarks || results?.multiHandLandmarks;
  if (landmarksList && landmarksList.length > 0) {
    const lm = landmarksList[0];
    drawHandSkeleton(ctx, lm, canvas.width, canvas.height);
    const info = smoothGesture(classifyFingers(lm));
    if (isTest) handleTestGesture(info);
    else handleWinnerGesture(info);
  } else {
    gestureState.recentOptions = [];
    const now = Date.now();
    if (isTest) {
      if (gestureState.testOption && now - gestureState.testLastSeenOptionAt < 350) return;
      handleNoTestGesture();
    } else if (!gestureState.isLocked) {
      if (gestureState.currentOption && now - gestureState.lastSeenOptionAt < 350) return;
      handleNoGesture();
    }
  }
}

function drawHandSkeleton(ctx, lm, w, h) {
  ctx.save();
  ctx.strokeStyle = '#98CDF8';
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  HAND_CONNECTIONS.forEach(([i, j]) => {
    ctx.beginPath();
    ctx.moveTo(lm[i].x * w, lm[i].y * h);
    ctx.lineTo(lm[j].x * w, lm[j].y * h);
    ctx.stroke();
  });
  lm.forEach((pt, idx) => {
    const isTip = [4, 8, 12, 16, 20].includes(idx);
    ctx.beginPath();
    ctx.arc(pt.x * w, pt.y * h, isTip ? 7 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = isTip ? '#F3C895' : '#8EE0C2';
    ctx.fill();
  });
  ctx.restore();
}

function isFingerExtended(lm, tipIdx, pipIdx, mcpIdx) {
  const wrist = lm[0];
  const dTip = Math.hypot(lm[tipIdx].x - wrist.x, lm[tipIdx].y - wrist.y);
  const dPip = Math.hypot(lm[pipIdx].x - wrist.x, lm[pipIdx].y - wrist.y);
  const dMcp = Math.hypot(lm[mcpIdx].x - wrist.x, lm[mcpIdx].y - wrist.y);
  return dTip > dPip * 1.05 && dTip > dMcp * 1.15;
}

function classifyFingers(lm) {
  const indexUp = isFingerExtended(lm, 8, 6, 5);
  const middleUp = isFingerExtended(lm, 12, 10, 9);
  const ringUp = isFingerExtended(lm, 16, 14, 13);
  const pinkyUp = isFingerExtended(lm, 20, 18, 17);

  const thumbDist = Math.hypot(lm[4].x - lm[17].x, lm[4].y - lm[17].y);
  const thumbBase = Math.hypot(lm[2].x - lm[17].x, lm[2].y - lm[17].y);
  const thumbUp = thumbDist > thumbBase * 1.25;

  const count = [indexUp, middleUp, ringUp, pinkyUp].filter(Boolean).length;

  if (count === 1 && indexUp) return { option: 'A', fingers: 1, name: '1 jari (telunjuk)' };
  if (count === 2 && indexUp && middleUp) return { option: 'B', fingers: 2, name: '2 jari' };
  if (count === 3) return { option: 'C', fingers: 3, name: '3 jari' };
  if (count === 4 && thumbUp) return { option: 'D', fingers: 5, name: 'Telapak terbuka' };
  if (count === 4) return { option: 'D', fingers: 4, name: '4 jari' };
  return { option: null, fingers: count, name: 'Belum terdeteksi' };
}

function handleWinnerGesture(gesture) {
  if (gestureState.isLocked) return;
  if (!gesture.option) {
    if (gestureState.currentOption && Date.now() - gestureState.lastSeenOptionAt < 350) return;
    handleNoGesture();
    return;
  }

  gestureState.lastSeenOptionAt = Date.now();
  gestureState.currentFingers = gesture.fingers;
  dom.gestureIconLarge.textContent = gesture.option;
  dom.gestureNameLabel.textContent = `${gesture.name} terdeteksi`;
  const optText = state.currentQuestion?.options?.[gesture.option] || '';
  dom.gestureChoiceLabel.textContent = `Opsi ${gesture.option}${optText ? ': ' + optText : ''}`;
  dom.btnManualLockGesture.disabled = false;
  highlightStageOption(gesture.option);

  if (gestureState.currentOption === gesture.option) {
    if (!gestureState.holdStartTime) gestureState.holdStartTime = Date.now();
    const progress = Math.min(100, ((Date.now() - gestureState.holdStartTime) / gestureState.holdDurationMs) * 100);
    dom.gestureLockFill.style.width = `${progress}%`;
    dom.gestureLockPercent.textContent = `${Math.round(progress)}%`;
    if (progress >= 100) {
      lockInGestureAnswer(gesture.option, `Gestur tangan: Opsi ${gesture.option}`);
    }
  } else {
    gestureState.currentOption = gesture.option;
    gestureState.holdStartTime = Date.now();
    dom.gestureLockFill.style.width = '0%';
    dom.gestureLockPercent.textContent = '0%';
    dom.gestureLockStatus.textContent = `Tahan untuk mengunci Opsi ${gesture.option}...`;
  }
}

function handleNoGesture() {
  gestureState.currentOption = null;
  gestureState.holdStartTime = null;
  dom.gestureIconLarge.textContent = '0';
  dom.gestureLockFill.style.width = '0%';
  dom.gestureLockPercent.textContent = '0%';
  dom.gestureNameLabel.textContent = 'Pelacakan Gestur Tangan';
  dom.gestureChoiceLabel.textContent = 'Arahkan 1 sampai 4 jari ke kamera guru';
  dom.gestureLockStatus.textContent = 'Tahan gestur selama 1.5 detik untuk mengunci:';
  dom.btnManualLockGesture.disabled = true;
}

function lockInGestureAnswer(optionKey, gestureLabel) {
  if (gestureState.isLocked) return;
  gestureState.isLocked = true;
  dom.gestureIconLarge.textContent = optionKey;
  dom.gestureLockFill.style.width = '100%';
  dom.gestureLockPercent.textContent = '100%';
  dom.gestureLockStatus.textContent = `Terkunci: Opsi ${optionKey}`;
  dom.btnManualLockGesture.disabled = true;

  // Server broadcasts student_answer_received which triggers runAiEvaluation() once.
  socket.emit('host_submit_gesture_answer', {
    roomCode: state.roomCode,
    option: optionKey,
    fingers: gestureState.currentFingers,
    gestureLabel: gestureLabel || `Gestur tangan: Opsi ${optionKey}`
  });
}

dom.btnManualLockGesture.addEventListener('click', () => {
  if (gestureState.currentOption && !gestureState.isLocked) {
    lockInGestureAnswer(gestureState.currentOption, `Kunci manual: Opsi ${gestureState.currentOption}`);
  }
});

function handleTestGesture(gesture) {
  if (!gesture.option) {
    if (gestureState.testOption && Date.now() - gestureState.testLastSeenOptionAt < 350) return;
    handleNoTestGesture();
    return;
  }
  gestureState.testLastSeenOptionAt = Date.now();
  gestureState.testFingers = gesture.fingers;
  dom.testGestureIcon.textContent = gesture.option;
  dom.testGestureName.textContent = `${gesture.name} terdeteksi`;
  dom.testGestureChoice.textContent = `Opsi ${gesture.option}`;

  if (gestureState.testOption === gesture.option) {
    if (!gestureState.testHoldStartTime) gestureState.testHoldStartTime = Date.now();
    const progress = Math.min(100, ((Date.now() - gestureState.testHoldStartTime) / gestureState.holdDurationMs) * 100);
    dom.testLockFill.style.width = `${progress}%`;
    dom.testLockPercent.textContent = `${Math.round(progress)}%`;
    if (progress >= 100 && !gestureState.testLocked) {
      gestureState.testLocked = true;
      SoundFX.playDing();
      dom.testLockStatus.textContent = `Uji berhasil: Opsi ${gesture.option} terkunci.`;
    }
  } else {
    gestureState.testOption = gesture.option;
    gestureState.testHoldStartTime = Date.now();
    gestureState.testLocked = false;
    dom.testLockFill.style.width = '0%';
    dom.testLockPercent.textContent = '0%';
    dom.testLockStatus.textContent = `Tahan untuk mengunci Opsi ${gesture.option}...`;
  }
}

function handleNoTestGesture() {
  gestureState.testOption = null;
  gestureState.testHoldStartTime = null;
  gestureState.testLocked = false;
  dom.testGestureIcon.textContent = '0';
  dom.testLockFill.style.width = '0%';
  dom.testLockPercent.textContent = '0%';
  dom.testGestureName.textContent = 'Deteksi Jari';
  dom.testGestureChoice.textContent = 'Arahkan tangan ke webcam';
  dom.testLockStatus.textContent = 'Tahan gestur 1.5 detik untuk mengunci:';
}

// Escape closes open dialogs and stops test webcam cleanly
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (dom.teacherCamTestModal.style.display === 'flex') {
    closeTeacherCamTestModal();
  } else if (dom.oralAnswerModal.style.display === 'flex') {
    closeModal(dom.oralAnswerModal);
  } else if (dom.questionBankModal.style.display === 'flex') {
    closeModal(dom.questionBankModal);
  } else if (dom.tokenSettingsModal.style.display === 'flex') {
    closeModal(dom.tokenSettingsModal);
  } else if (dom.qrModal.style.display === 'flex') {
    closeModal(dom.qrModal);
  } else if (dom.inspectCameraModal.style.display === 'flex') {
    state.inspectingStudentId = null;
    closeModal(dom.inspectCameraModal);
  } else if (dom.importModal.style.display === 'flex') {
    closeModal(dom.importModal);
  }
});

initHostSession();
