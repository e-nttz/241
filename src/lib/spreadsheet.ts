import * as XLSX from 'xlsx';

/* ------------------------------------------------------------------ */
/* Lecture CSV / Excel                                                  */
/* ------------------------------------------------------------------ */
export async function readTable(file: File): Promise<string[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.txt')) {
    let text = await file.text();
    if (text.includes('�')) {
      // fichier probablement en Windows-1252 (Excel FR)
      text = new TextDecoder('windows-1252').decode(await file.arrayBuffer());
    }
    return parseCsv(text.replace(/^﻿/, ''));
  }
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' }) as unknown[][];
  return rows.map((r) => r.map((c) => (c === null || c === undefined ? '' : String(c))));
}

/** Parseur CSV tolérant : détecte « ; » ou « , », gère les guillemets. */
export function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/)[0] || '';
  const sep = (firstLine.match(/;/g) || []).length >= (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/* ------------------------------------------------------------------ */
/* Écriture                                                             */
/* ------------------------------------------------------------------ */
function download(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function toCsv(rows: Record<string, unknown>[], headers?: string[]): string {
  const cols = headers || Array.from(rows.reduce((s, r) => { Object.keys(r).forEach((k) => s.add(k)); return s; }, new Set<string>()));
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : typeof v === 'boolean' ? (v ? 'oui' : 'non') : String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(';'), ...rows.map((r) => cols.map((c) => esc(r[c])).join(';'))].join('\r\n');
}

/** CSV au format Excel FR (séparateur « ; », BOM UTF-8). */
export function downloadCsv(rows: Record<string, unknown>[], filename: string, headers?: string[]) {
  download(new Blob(['﻿' + toCsv(rows, headers)], { type: 'text/csv;charset=utf-8' }), filename);
}

export function downloadXlsx(sheets: { name: string; rows: Record<string, unknown>[]; headers?: string[] }[], filename: string) {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const rows = s.rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'boolean' ? (v ? 'oui' : 'non') : v])));
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{}], { header: s.headers });
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  XLSX.writeFile(wb, filename);
}

/* ------------------------------------------------------------------ */
/* Questions : colonnes d'import / export                               */
/* ------------------------------------------------------------------ */
export const QUESTION_HEADERS = [
  'thématique', 'niveau', 'énoncé', 'proposition 1', 'proposition 2', 'proposition 3',
  'numéro de la bonne réponse', '4e proposition', 'lien média', 'sélection du champion',
];

export const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const HEADER_ALIASES: Record<string, string[]> = {
  theme: ['thematique', 'theme', 'categorie'],
  level: ['niveau', 'level', 'difficulte'],
  prompt: ['enonce', 'question', 'intitule'],
  c1: ['proposition 1', 'reponse 1', 'choix 1', 'p1'],
  c2: ['proposition 2', 'reponse 2', 'choix 2', 'p2'],
  c3: ['proposition 3', 'reponse 3', 'choix 3', 'p3'],
  correct: ['numero de la bonne reponse', 'bonne reponse', 'numero bonne reponse', 'reponse correcte', 'correcte'],
  extra: ['4e proposition', '4eme proposition', 'proposition 4', 'quatrieme proposition', 'p4'],
  media: ['lien media', 'media', 'url media', 'lien'],
  selection: ['selection du champion', 'selection', 'question de selection'],
};

export interface ParsedQuestion {
  line: number; theme: string; level: number; prompt: string; c1: string; c2: string; c3: string;
  correct: number; extra: string | null; media_url: string | null; media_type: 'image' | 'audio' | 'video' | null;
  is_selection: boolean;
}

export function guessMediaType(url: string): 'image' | 'audio' | 'video' | null {
  const u = url.toLowerCase().split('?')[0];
  if (/\.(png|jpe?g|gif|webp|svg|avif)$/.test(u)) return 'image';
  if (/\.(mp3|wav|ogg|m4a|aac)$/.test(u)) return 'audio';
  if (/\.(mp4|webm|mov|m4v)$/.test(u) || /youtube\.com|youtu\.be|vimeo\.com/.test(u)) return 'video';
  return null;
}

export function parseQuestions(table: string[][], maxLevel: number) {
  const errors: { line: number; message: string }[] = [];
  const rows: ParsedQuestion[] = [];
  if (table.length < 2) return { rows, errors: [{ line: 1, message: 'Le fichier ne contient aucune ligne de données.' }] };
  const header = table[0].map(norm);
  const idx: Record<string, number> = {};
  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
    idx[key] = header.findIndex((h) => aliases.includes(h));
  }
  const required = ['theme', 'level', 'prompt', 'c1', 'c2', 'c3', 'correct'];
  const missing = required.filter((k) => idx[k] < 0);
  if (missing.length) {
    return { rows, errors: [{ line: 1, message: `Colonnes manquantes : ${missing.map((m) => QUESTION_HEADERS[required.indexOf(m)]).join(', ')}` }] };
  }
  const get = (r: string[], k: string) => (idx[k] >= 0 ? (r[idx[k]] ?? '').toString().trim() : '');
  table.slice(1).forEach((r, i) => {
    const line = i + 2;
    const errs: string[] = [];
    const theme = get(r, 'theme');
    const level = Number(get(r, 'level'));
    const prompt = get(r, 'prompt');
    const c1 = get(r, 'c1'), c2 = get(r, 'c2'), c3 = get(r, 'c3');
    const correct = Number(get(r, 'correct'));
    const extra = get(r, 'extra') || null;
    const media = get(r, 'media') || null;
    const sel = norm(get(r, 'selection'));
    if (!theme) errs.push('thématique vide');
    if (!Number.isInteger(level) || level < 1 || level > maxLevel) errs.push(`niveau invalide (1 à ${maxLevel})`);
    if (!prompt) errs.push('énoncé vide');
    if (!c1 || !c2 || !c3) errs.push('les 3 propositions sont obligatoires');
    if (![1, 2, 3].includes(correct)) errs.push('numéro de bonne réponse invalide (1, 2 ou 3)');
    if (extra && [c1, c2, c3][correct - 1] && norm(extra) === norm([c1, c2, c3][correct - 1])) errs.push('la 4e proposition doit être fausse');
    let media_type: ParsedQuestion['media_type'] = null;
    if (media) {
      if (!/^https?:\/\//i.test(media)) errs.push('lien média invalide (doit commencer par http)');
      else media_type = guessMediaType(media);
      if (media && !media_type) errs.push('type de média non reconnu (image, audio ou vidéo)');
    }
    if (errs.length) errors.push({ line, message: errs.join(' ; ') });
    else rows.push({ line, theme, level, prompt, c1, c2, c3, correct: correct - 1, extra, media_url: media, media_type,
                     is_selection: ['oui', 'yes', 'x', '1', 'vrai', 'true'].includes(sel) });
  });
  return { rows, errors };
}

export function downloadQuestionTemplate(format: 'csv' | 'xlsx') {
  const sample = [
    { 'thématique': 'Histoire', 'niveau': 1, 'énoncé': 'En quelle année a eu lieu la bataille de Waterloo ?',
      'proposition 1': '1815', 'proposition 2': '1830', 'proposition 3': '1789', 'numéro de la bonne réponse': 1,
      '4e proposition': '1914', 'lien média': '', 'sélection du champion': 'non' },
    { 'thématique': 'Sciences', 'niveau': 2, 'énoncé': 'Quel est le symbole chimique de l\'or ?',
      'proposition 1': 'Ag', 'proposition 2': 'Au', 'proposition 3': 'Or', 'numéro de la bonne réponse': 2,
      '4e proposition': 'Go', 'lien média': '', 'sélection du champion': 'non' },
  ];
  if (format === 'csv') downloadCsv(sample, 'modele-questions.csv', QUESTION_HEADERS);
  else downloadXlsx([{ name: 'Questions', rows: sample, headers: QUESTION_HEADERS }], 'modele-questions.xlsx');
}
