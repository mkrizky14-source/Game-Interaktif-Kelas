const {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  AlignmentType,
  BorderStyle
} = require('docx');
const mammoth = require('mammoth');

const MAX_IMPORT_QUESTIONS = 100;

function formatQuestionsAsText(questions, options = {}) {
  const title = String(options.title || 'Bank Soal Quiz Picker').trim();
  const includeAnswers = options.includeAnswers !== false;
  const list = Array.isArray(questions) ? questions : [];

  if (list.length === 0) {
    return `${title}\n\n(Belum ada soal pada bank soal.)\n`;
  }

  const lines = [title];
  if (includeAnswers) {
    lines.push('Format: Pilihan Ganda dengan Kunci Jawaban dan Penjelasan');
  } else {
    lines.push('Format: Lembar Soal (Tanpa Kunci Jawaban)');
  }
  lines.push('');

  list.forEach((q, idx) => {
    lines.push(`${idx + 1}. ${q.text}`);
    if (q.options && typeof q.options === 'object') {
      ['A', 'B', 'C', 'D'].forEach((letter) => {
        const optText = q.options[letter];
        if (optText && optText !== '-') {
          lines.push(`${letter}. ${optText}`);
        } else {
          lines.push(`${letter}. -`);
        }
      });
    }
    if (includeAnswers) {
      lines.push(`Kunci: ${String(q.keyAnswer || 'A').toUpperCase()}`);
    }
    if (q.category) {
      lines.push(`Kategori: ${q.category}`);
    }
    lines.push(`Poin: ${Number(q.points) || 10}`);
    if (includeAnswers && q.explanation) {
      lines.push(`Penjelasan: ${q.explanation}`);
    }
    lines.push('');
  });

  return lines.join('\n').trim() + '\n';
}

function parseQuestionsFromText(rawText, normalizeQuestion, maxCount = MAX_IMPORT_QUESTIONS) {
  const input = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!input) {
    return { questions: [], skippedCount: 0, errors: ['Teks soal masih kosong.'] };
  }

  // Split by numbered question starts when present, otherwise by blank lines.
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

    // Ignore document header lines before the first option or numbered item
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
      // Skip non-question header paragraphs quietly only if they have no options and are the very first block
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

    if (normalized) {
      questions.push(normalized);
    } else {
      skippedCount += 1;
    }
  }

  return { questions, skippedCount, errors: errors.slice(0, 6) };
}

async function extractTextFromDocxBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    throw new Error('File DOCX tidak valid atau kosong.');
  }
  // ZIP magic bytes ("PK")
  if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new Error('Format file bukan dokumen .docx yang valid.');
  }
  const result = await mammoth.extractRawText({ buffer });
  return String(result.value || '').trim();
}

async function buildQuestionsDocxBuffer(questions, options = {}) {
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

  return Packer.toBuffer(doc);
}

module.exports = {
  MAX_IMPORT_QUESTIONS,
  formatQuestionsAsText,
  parseQuestionsFromText,
  extractTextFromDocxBuffer,
  buildQuestionsDocxBuffer
};
