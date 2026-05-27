/* eslint-disable no-console */
'use strict';

const fs = require('fs/promises');
const path = require('path');
const { PDFParse } = require('pdf-parse');

const ROOT = path.resolve(__dirname, '..');
const SOURCES = path.join(ROOT, 'sources');
const DATA = path.join(ROOT, 'data');

const NAI_PDF_URL = 'https://nationalarchives.ie/wp-content/uploads/2024/11/Ireland-Australia-transportation_DB.pdf';
const NSW_INDENTS_CSV_URL = 'https://media.githubusercontent.com/media/wragge/srnsw-indexes/master/data/convict-indents-index.csv';
const MAYBERRY_REBELS_URL = 'https://members.pcug.org.au/~ppmay/rebels.htm';
const MAYBERRY_CONVICTS_URL = 'https://members.pcug.org.au/~ppmay/convicts.htm';

const NAI_PDF = path.join(SOURCES, 'ireland-australia-transportation-db.pdf');
const NAI_TEXT = path.join(SOURCES, 'ireland-australia-transportation-db.txt');
const NSW_CSV = path.join(SOURCES, 'nsw-convict-indents-index.csv');
const MAYBERRY_REBELS = path.join(SOURCES, 'mayberry-rebels.html');
const MAYBERRY_CONVICTS = path.join(SOURCES, 'mayberry-convicts.html');

const FIELD_LABELS = [
  'Surname',
  'First name',
  'Alias',
  'Sex',
  'Age',
  'Place of trial',
  'Place of imprisonment',
  'Date of trial',
  'Date of document',
  'Description of crime',
  'Sentence',
  'Name of ship',
  'Name of petitioner',
  'Relationship of petitioner',
  'Record reference code',
  'Record reference code 2',
  'Record microfilm number',
  'Comments'
];

const REBEL_SHIPS = [
  'Friendship',
  'Minerva',
  'Anne',
  'Luz St. Anna',
  'Atlas I',
  'Atlas II',
  'Atlas',
  'Hercules',
  'Rolla',
  'Tellicherry'
];

const KEYWORDS = [
  'rebellion',
  'rebel',
  'united irish',
  'united irishman',
  'united irishmen',
  'treason',
  'treasonable',
  'sedition',
  'seditious',
  'defender',
  'defenders',
  'whiteboy',
  'whiteboys',
  'unlawful oath',
  'unlawful oaths',
  'administering unlawful',
  'state prisoner',
  'insurrection',
  'arms robbery'
];

const FIELD_MAP = new Map([
  ['Surname', 'surname'],
  ['First name', 'firstName'],
  ['Alias', 'alias'],
  ['Sex', 'sex'],
  ['Age', 'age'],
  ['Place of trial', 'trialPlace'],
  ['Place of imprisonment', 'imprisonmentPlace'],
  ['Date of trial', 'trialDate'],
  ['Date of document', 'documentDate'],
  ['Description of crime', 'crimeDescription'],
  ['Sentence', 'sentence'],
  ['Name of ship', 'ship'],
  ['Name of petitioner', 'petitioner'],
  ['Relationship of petitioner', 'petitionerRelationship'],
  ['Record reference code', 'referenceCode'],
  ['Record reference code 2', 'referenceCode2'],
  ['Record microfilm number', 'microfilmNumber'],
  ['Comments', 'comments']
]);

async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

async function exists(file) {
  try {
    await fs.access(file);
    return true;
  } catch (_) {
    return false;
  }
}

async function fetchToFile(url, file, binary = false) {
  if (await exists(file)) return;
  console.log(`Fetching ${url}`);
  const res = await fetch(url, { headers: { 'user-agent': 'SkyscapeResearchBot/1.0 local research importer' } });
  if (!res.ok) throw new Error(`Fetch failed ${res.status} for ${url}`);
  if (binary) {
    const buf = Buffer.from(await res.arrayBuffer());
    await fs.writeFile(file, buf);
  } else {
    await fs.writeFile(file, await res.text(), 'utf8');
  }
}

async function ensureNaiText() {
  if (await exists(NAI_TEXT)) return;
  await fetchToFile(NAI_PDF_URL, NAI_PDF, true);
  const data = await fs.readFile(NAI_PDF);
  const parser = new PDFParse({ data });
  const parsed = await parser.getText();
  await parser.destroy();
  await fs.writeFile(NAI_TEXT, parsed.text, 'utf8');
}

function clean(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .replace(/\s+;/g, ';')
    .trim()
    .replace(/;+$/, '')
    .trim();
}

function normalizeName(value) {
  return String(value || '')
    .toUpperCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeShip(value) {
  return String(value || '')
    .toUpperCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\bAKA\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function csvEscape(value) {
  const s = String(value ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (quoted) {
      if (ch === '"' && next === '"') {
        value += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        value += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(value);
      value = '';
    } else if (ch === '\n') {
      row.push(value.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      value = '';
    } else {
      value += ch;
    }
  }
  if (value || row.length) {
    row.push(value);
    rows.push(row);
  }
  return rows;
}

function parseNaiRecord(raw, index) {
  const flat = clean(raw)
    .replace(/Ireland-Australia Transportation Records © National Archives, Ireland/g, '')
    .replace(/NATIONAL ARCHIVES IRELAND/g, '');

  const labelPattern = new RegExp(`(${FIELD_LABELS.map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}):`, 'g');
  const matches = Array.from(flat.matchAll(labelPattern));
  if (!matches.length) return null;

  const record = {
    id: `nai-${String(index + 1).padStart(5, '0')}`,
    source: 'National Archives of Ireland',
    rawText: flat
  };

  for (let i = 0; i < matches.length; i += 1) {
    const label = matches[i][1];
    const start = matches[i].index + matches[i][0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : flat.length;
    const key = FIELD_MAP.get(label);
    if (!key) continue;
    const value = clean(flat.slice(start, end).replace(/;$/, ''));
    if (!record[key]) record[key] = value;
    else record[key] = `${record[key]}; ${value}`;
  }

  record.surname = clean(record.surname);
  record.firstName = clean(record.firstName);
  record.fullName = clean(`${record.firstName || ''} ${record.surname || ''}`);
  if (!normalizeName(record.fullName) || normalizeName(record.fullName) === '') return null;
  if (/^-+\s*-+$/.test(record.fullName)) return null;
  if (!record.fullName) return null;
  record.normalizedName = normalizeName(record.fullName);

  const combined = [
    record.referenceCode,
    record.referenceCode2,
    record.crimeDescription,
    record.sentence,
    record.imprisonmentPlace,
    record.trialPlace,
    record.comments,
    record.ship
  ].filter(Boolean).join(' | ');
  const combinedLower = combined.toLowerCase();
  record.isSpp = /\bSPP\b/i.test(`${record.referenceCode || ''} ${record.referenceCode2 || ''}`);
  record.rebelKeywords = KEYWORDS.filter(k => combinedLower.includes(k));
  record.isRebellionCandidate = record.isSpp || record.rebelKeywords.length > 0;
  record.transportationStatus = inferTransportationStatus(record);
  record.custodyCategory = inferCustodyCategory(record.imprisonmentPlace);
  record.custodyVessel = inferCustodyVessel(record.imprisonmentPlace);
  record.arrestPlace = extractPlace(record.comments, /\barrested in ([^.;]+)/i);
  record.nativePlace = extractPlace(record.comments, /\bnative of ([^.;]+)/i) ||
    extractPlace(record.comments, /\boriginally from ([^.;]+)/i) ||
    extractPlace(record.comments, /\bfrom the parish of ([^.;]+)/i);
  record.sourceUrl = NAI_PDF_URL;
  record.reviewNeeded = !record.ship || record.transportationStatus !== 'probable transported';
  return record;
}

function inferTransportationStatus(record) {
  const text = `${record.sentence || ''} ${record.ship || ''} ${record.comments || ''}`.toLowerCase();
  if (/\bdischarged\b|\breleased\b|emigrate to america|going to america|foreign military service/.test(text)) {
    return record.ship || /transport/.test(text) ? 'conflicting/needs review' : 'not transported or alternative outcome indicated';
  }
  if (record.ship) return 'probable transported';
  if (/transportation|transported|transport/.test(text)) return 'transportation sentence or petition';
  return 'unknown';
}

function inferCustodyCategory(place) {
  const p = String(place || '').toLowerCase();
  if (!p) return '';
  if (/ship|hulk|tender|guardship|on board|harbour|surprize|surprise|essex|alexander|mary|lively/.test(p)) return 'prison ship / hulk';
  if (/barrack|new geneva/.test(p)) return 'barracks / military prison';
  if (/gaol|jail|prison|kilmainham|newgate|provost|smithfield|grange gorman/.test(p)) return 'gaol / prison';
  return 'other custody place';
}

function inferCustodyVessel(place) {
  const p = clean(place);
  if (!p || inferCustodyCategory(p) !== 'prison ship / hulk') return '';
  const known = ['Alexander', 'Alender', 'Mary', 'Lively', 'Essex', 'Surprize', 'Surprise'];
  const found = known.find(name => new RegExp(`\\b${name}\\b`, 'i').test(p));
  if (found) return found === 'Alender' ? 'Alexander (spelling in source: Alender)' : found;
  return p;
}

function extractPlace(text, regex) {
  const m = String(text || '').match(regex);
  return m ? clean(m[1]) : '';
}

function parseNaiText(text) {
  const body = text.slice(text.indexOf('Surname:'));
  const chunks = body.split(/\n\s*(?=Surname:\s*)/g);
  return chunks
    .map(parseNaiRecord)
    .filter(Boolean);
}

function parseNswIndents(text) {
  const rows = parseCsv(text);
  const [header, ...data] = rows;
  const h = header.map(v => v.trim());
  const idxTitle = h.indexOf('Title');
  const idxShip = h.indexOf('Ship');
  const idxDetails = h.indexOf('Details');
  return data
    .filter(row => row.length >= 2)
    .map((row, i) => {
      const title = clean(row[idxTitle]);
      const nameMatch = title.match(/^([A-Z][A-Z' -]+)\s+(.+)$/);
      return {
        id: `nsw-${String(i + 1).padStart(5, '0')}`,
        title,
        name: nameMatch ? clean(`${nameMatch[2]} ${nameMatch[1]}`) : title,
        normalizedName: nameMatch ? normalizeName(`${nameMatch[2]} ${nameMatch[1]}`) : normalizeName(title),
        ship: clean(row[idxShip]),
        normalizedShip: normalizeShip(row[idxShip]),
        detailsUrl: clean(row[idxDetails]),
        source: 'State Records NSW convict indents index'
      };
    });
}

function crossReference(records, nswRows) {
  const byName = new Map();
  for (const row of nswRows) {
    if (!row.normalizedName) continue;
    if (!byName.has(row.normalizedName)) byName.set(row.normalizedName, []);
    byName.get(row.normalizedName).push(row);
  }
  const rebelShipPattern = new RegExp(REBEL_SHIPS.map(normalizeShip).join('|'), 'i');

  for (const record of records) {
    const possible = byName.get(record.normalizedName) || [];
    const sourceShip = normalizeShip(record.ship);
    const matches = [];
    for (const row of possible) {
      let confidence = 0;
      const reasons = [];
      if (row.normalizedName === record.normalizedName) {
        confidence += 0.45;
        reasons.push('same normalized name');
      }
      if (sourceShip && row.normalizedShip.includes(sourceShip)) {
        confidence += 0.40;
        reasons.push('same ship as NAI record');
      }
      if (rebelShipPattern.test(row.normalizedShip)) {
        confidence += 0.20;
        reasons.push('ship appears in Irish rebel transport list');
      }
      if (confidence >= 0.55) {
        matches.push({
          source: row.source,
          title: row.title,
          ship: row.ship,
          detailsUrl: row.detailsUrl,
          confidence: Number(Math.min(confidence, 0.98).toFixed(2)),
          reasons
        });
      }
    }
    matches.sort((a, b) => b.confidence - a.confidence);
    record.australianMatches = matches.slice(0, 5);
    record.bestAustralianMatch = record.australianMatches[0] || null;
    if (record.bestAustralianMatch && !/^probable transported/.test(record.transportationStatus)) {
      record.transportationStatus = 'probable transported (Australian match)';
    }
    if (!record.bestAustralianMatch) record.reviewNeeded = true;
  }
}

function toCsv(records) {
  const cols = [
    'id', 'fullName', 'surname', 'firstName', 'alias', 'sex', 'age',
    'trialPlace', 'trialDate', 'documentDate', 'crimeDescription', 'sentence',
    'imprisonmentPlace', 'custodyCategory', 'custodyVessel', 'ship',
    'nativePlace', 'arrestPlace', 'petitioner', 'petitionerRelationship',
    'referenceCode', 'referenceCode2', 'transportationStatus', 'rebelKeywords',
    'bestAustralianShip', 'bestAustralianConfidence', 'bestAustralianUrl',
    'comments', 'sourceUrl'
  ];
  const lines = [cols.join(',')];
  for (const r of records) {
    const best = r.bestAustralianMatch || {};
    const row = cols.map(col => {
      if (col === 'rebelKeywords') return csvEscape((r.rebelKeywords || []).join('; '));
      if (col === 'bestAustralianShip') return csvEscape(best.ship || '');
      if (col === 'bestAustralianConfidence') return csvEscape(best.confidence || '');
      if (col === 'bestAustralianUrl') return csvEscape(best.detailsUrl || '');
      return csvEscape(r[col] || '');
    });
    lines.push(row.join(','));
  }
  return lines.join('\n');
}

function summarize(records, allRecords, nswRows) {
  const countBy = (field) => {
    const counts = new Map();
    for (const r of records) {
      const key = r[field] || '(blank)';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return Array.from(counts, ([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 50);
  };
  return {
    generatedAt: new Date().toISOString(),
    sourceNotes: {
      nationalArchives: NAI_PDF_URL,
      mayberryRebels: MAYBERRY_REBELS_URL,
      mayberryConvicts: MAYBERRY_CONVICTS_URL,
      nswIndents: NSW_INDENTS_CSV_URL
    },
    totals: {
      naiParsedRecords: allRecords.length,
      rebellionCandidateRecords: records.length,
      sppRecords: records.filter(r => r.isSpp).length,
      probableTransported: records.filter(r => /^probable transported/.test(r.transportationStatus)).length,
      withAustralianMatch: records.filter(r => r.bestAustralianMatch).length,
      nswIndentRows: nswRows.length
    },
    byCustodyCategory: countBy('custodyCategory'),
    byImprisonmentPlace: countBy('imprisonmentPlace'),
    byShip: countBy('ship'),
    byTrialPlace: countBy('trialPlace'),
    byTransportationStatus: countBy('transportationStatus')
  };
}

async function main() {
  await ensureDir(SOURCES);
  await ensureDir(DATA);
  await ensureNaiText();
  await fetchToFile(NSW_INDENTS_CSV_URL, NSW_CSV);
  await fetchToFile(MAYBERRY_REBELS_URL, MAYBERRY_REBELS);
  await fetchToFile(MAYBERRY_CONVICTS_URL, MAYBERRY_CONVICTS);

  const naiText = await fs.readFile(NAI_TEXT, 'utf8');
  const allRecords = parseNaiText(naiText);
  const records = allRecords
    .filter(r => r.isRebellionCandidate)
    .sort((a, b) => a.surname.localeCompare(b.surname) || a.firstName.localeCompare(b.firstName));

  const nswRows = parseNswIndents(await fs.readFile(NSW_CSV, 'utf8'));
  crossReference(records, nswRows);

  const summary = summarize(records, allRecords, nswRows);
  await fs.writeFile(path.join(DATA, 'records.json'), JSON.stringify({ summary, records }, null, 2), 'utf8');
  await fs.writeFile(path.join(DATA, 'records.csv'), toCsv(records), 'utf8');
  await fs.writeFile(path.join(DATA, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');

  console.log(JSON.stringify(summary.totals, null, 2));
  console.log(`Wrote ${records.length} rebellion candidate records to data/records.json`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
