import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  AlignmentType,
  BorderStyle
} from 'docx';
import mammoth from 'mammoth';

export const MAX_IMPORT_QUESTIONS = 100;
export const MAX_QUESTIONS_PER_ROOM = 200;
export const MAX_PARTICIPANTS_PER_ROOM = 200;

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

export function normalizeQuestion(raw, fallbackId) {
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

export function sanitizeQuestionForStudent(q) {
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

export function detectSelectedOption(answerStr, options) {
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

export function evaluateAnswerOffline(questionObj, keyAnswer, studentAnswer) {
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

export function formatQuestionsAsText(questions, options = {}) {
  const title = String(options.title || 'Bank Soal Quiz Picker').trim();
  const includeAnswers = options.includeAnswers !== false;
  const list = Array.isArray(questions) ? questions : [];

  if (list.length === 0) {
    return `${title}\n\n(Belum ada soal pada bank soal.)\n`;
  }

  const lines = [title];
  lines.push(
    includeAnswers
      ? 'Format: Pilihan Ganda dengan Kunci Jawaban dan Penjelasan'
      : 'Format: Lembar Soal (Tanpa Kunci Jawaban)'
  );
  lines.push('');

  list.forEach((q, idx) => {
    lines.push(`${idx + 1}. ${q.text}`);
    if (q.options && typeof q.options === 'object') {
      ['A', 'B', 'C', 'D'].forEach((letter) => {
        const optText = q.options[letter];
        lines.push(`${letter}. ${optText && optText !== '-' ? optText : '-'}`);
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

export function parseQuestionsFromText(rawText, maxCount = MAX_IMPORT_QUESTIONS) {
  const input = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!input) {
    return { questions: [], skippedCount: 0, errors: ['Teks soal masih kosong.'] };
  }

  const lines = input.split('\n');
  const blocks = [];
  let current = [];
  const isQuestionStart = (line) => /^(?:soal\s*)?\d+\s*[\.\)\:\-]\s+\S+/i.test(line.trim());
  const hasNumberedStarts = lines.some((l) => isQuestionStart(l));

  if (hasNumberedStarts) {
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        if (current.length > 0) current.push('');
        continue;
      }
      if (isQuestionStart(trimmed) && current.some((l) => l.trim().length > 0)) {
        blocks.push(current);
        current = [trimmed];
      } else {
        current.push(trimmed);
      }
    }
    if (current.some((l) => l.trim().length > 0)) blocks.push(current);
  } else {
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        if (current.length > 0) {
          blocks.push(current);
          current = [];
        }
      } else {
        current.push(trimmed);
      }
    }
    if (current.length > 0) blocks.push(current);
  }

  const questions = [];
  const errors = [];
  let skippedCount = 0;

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    if (questions.length >= maxCount) {
      skippedCount += blocks.length - bIdx;
      errors.push(`Batas maksimal ${maxCount} soal per impor tercapai.`);
      break;
    }

    const blockLines = blocks[bIdx].map((l) => l.trim()).filter(Boolean);
    if (blockLines.length === 0) continue;

    const textLines = [];
    const options = { A: '', B: '', C: '', D: '' };
    let hasAnyOption = false;
    let keyAnswer = '';
    let category = 'Impor';
    let points = 10;
    let explanation = '';
    let inOptionsOrMeta = false;

    for (const line of blockLines) {
      const keyMatch = line.match(/^(?:kunci\s*jawaban|kunci|jawaban|answer|key)\s*[:=\-]\s*([A-D])\b/i);
      if (keyMatch) {
        keyAnswer = keyMatch[1].toUpperCase();
        inOptionsOrMeta = true;
        continue;
      }

      const catMatch = line.match(/^(?:kategori|category|topik|mapel)\s*[:=\-]\s*(.+)$/i);
      if (catMatch) {
        category = catMatch[1].trim();
        inOptionsOrMeta = true;
        continue;
      }

      const ptsMatch = line.match(/^(?:poin|points|bobot|skor)\s*[:=\-]\s*(\d+)/i);
      if (ptsMatch) {
        points = Number(ptsMatch[1]) || 10;
        inOptionsOrMeta = true;
        continue;
      }

      const expMatch = line.match(/^(?:penjelasan|pembahasan|explanation|catatan)\s*[:=\-]\s*(.+)$/i);
      if (expMatch) {
        explanation = expMatch[1].trim();
        inOptionsOrMeta = true;
        continue;
      }

      const optMatch = line.match(/^(?:[\(\[]?([A-D])[\)\]\.\:\-]|([A-D])\s+)\s*(.+)$/i);
      if (optMatch) {
        const letter = (optMatch[1] || optMatch[2]).toUpperCase();
        let val = optMatch[3].trim();
        if (val.endsWith('*') || val.startsWith('*')) {
          keyAnswer = letter;
          val = val.replace(/^\*\s*|\s*\*$/g, '').trim();
        }
        options[letter] = val;
        hasAnyOption = true;
        inOptionsOrMeta = true;
        continue;
      }

      if (!inOptionsOrMeta) {
        const stripped = line.replace(/^(?:soal\s*)?\d+\s*[\.\)\:\-]\s+/i, '').trim();
        if (stripped) textLines.push(stripped);
      } else if (explanation) {
        explanation += ' ' + line;
      }
    }

    const qText = textLines.join(' ').trim();
    if (!qText || !hasAnyOption || !options.A || !options.B) {
      if (bIdx === 0 && !hasAnyOption) continue;
      skippedCount += 1;
      errors.push(`Blok #${bIdx + 1} dilewati (minimal butuh pertanyaan serta Opsi A dan B).`);
      continue;
    }

    const normalized = normalizeQuestion({
      id: `q_imp_${Date.now().toString(36)}_${questions.length}_${Math.random().toString(36).slice(2, 5)}`,
      text: qText,
      options: {
        A: options.A || '-',
        B: options.B || '-',
        C: options.C || '-',
        D: options.D || '-'
      },
      keyAnswer: ['A', 'B', 'C', 'D'].includes(keyAnswer) ? keyAnswer : 'A',
      category,
      points,
      explanation
    });

    if (normalized) questions.push(normalized);
    else skippedCount += 1;
  }

  return { questions, skippedCount, errors: errors.slice(0, 6) };
}

export async function extractTextFromDocxArrayBuffer(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error('Format file bukan dokumen .docx yang valid.');
  }
  const result = await mammoth.extractRawText({ arrayBuffer });
  return String(result.value || '').trim();
}

export async function buildQuestionsDocxBytes(questions, options = {}) {
  const title = String(options.title || 'Bank Soal Quiz Picker').trim();
  const roomCode = String(options.roomCode || '').trim();
  const includeAnswers = options.includeAnswers !== false;
  const list = Array.isArray(questions) ? questions : [];

  const children = [
    new Paragraph({
      text: title,
      heading: HeadingLevel.HEADING_1,
      alignment: AlignmentType.LEFT,
      spacing: { after: 100 }
    }),
    new Paragraph({
      spacing: { after: 240 },
      border: {
        bottom: { color: '3D335B', size: 12, space: 8, style: BorderStyle.SINGLE }
      },
      children: [
        new TextRun({
          text: `${roomCode ? `Room: ${roomCode} | ` : ''}Total Soal: ${list.length} | ${includeAnswers ? 'Dengan Kunci & Pembahasan' : 'Lembar Soal Siswa (Tanpa Kunci)'}`,
          size: 20,
          color: '4A3E68'
        })
      ]
    })
  ];

  if (list.length === 0) {
    children.push(
      new Paragraph({
        text: 'Belum ada soal di dalam bank soal.',
        spacing: { before: 120 }
      })
    );
  }

  list.forEach((q, idx) => {
    children.push(
      new Paragraph({
        spacing: { before: 200, after: 80 },
        children: [
          new TextRun({
            text: `${idx + 1}. ${q.text}`,
            bold: true,
            size: 23,
            color: '2B2244'
          }),
          new TextRun({
            text: `  (${q.category || 'Umum'} | ${Number(q.points) || 10} pts)`,
            size: 18,
            color: '6B5E8C'
          })
        ]
      })
    );

    if (q.options && typeof q.options === 'object') {
      ['A', 'B', 'C', 'D'].forEach((letter) => {
        const val = q.options[letter] || '-';
        const isKey = includeAnswers && String(q.keyAnswer || '').toUpperCase() === letter;
        children.push(
          new Paragraph({
            indent: { left: 360 },
            spacing: { after: 45 },
            children: [
              new TextRun({
                text: `${letter}. ${val}`,
                bold: isKey,
                size: 21,
                color: isKey ? '145E4A' : '1F2937'
              })
            ]
          })
        );
      });
    }

    if (includeAnswers) {
      children.push(
        new Paragraph({
          indent: { left: 360 },
          spacing: { before: 40, after: q.explanation ? 30 : 120 },
          children: [
            new TextRun({ text: 'Kunci: ', bold: true, size: 20, color: '2B2244' }),
            new TextRun({ text: String(q.keyAnswer || 'A').toUpperCase(), bold: true, size: 20, color: '145E4A' }),
            new TextRun({ text: `   Kategori: ${q.category || 'Umum'}   Poin: ${Number(q.points) || 10}`, size: 19, color: '5A4E78' })
          ]
        })
      );
      if (q.explanation) {
        children.push(
          new Paragraph({
            indent: { left: 360 },
            spacing: { after: 140 },
            children: [
              new TextRun({ text: 'Penjelasan: ', bold: true, size: 19, color: '4A3E68' }),
              new TextRun({ text: String(q.explanation), size: 19, color: '374151' })
            ]
          })
        );
      }
    }
  });

  const doc = new Document({
    creator: 'Quiz Picker',
    title,
    description: 'Bank soal pilihan ganda diekspor dari Quiz Picker',
    sections: [{ children }]
  });

  return new Uint8Array(await Packer.toBuffer(doc));
}
