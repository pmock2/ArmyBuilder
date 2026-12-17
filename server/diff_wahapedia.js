/**
 * Wahapedia 11th Edition Spec-Driven Downloader & Semantic Comparator
 *
 * Reads the CSV table list directly from data_repo/Export Data Specs.xlsx,
 * fetches the latest pipe-delimited CSVs from https://wahapedia.ru/wh40k11ed/,
 * diffs them against local data_repo/wahapedia/*.csv (Stage A), and runs a
 * normalized semantic comparison against our app's faction JSONs and
 * stratagems_data.json (Stage B).
 *
 * Usage:
 *   node server/diff_wahapedia.js --fetch
 *   node server/diff_wahapedia.js --fetch --faction=chaos-chaos-knights
 *   node server/diff_wahapedia.js --faction=chaos-chaos-knights   (uses cached wahapedia_latest/ or wahapedia/)
 *   node server/diff_wahapedia.js --promote                       (copies wahapedia_latest/ -> wahapedia/)
 *   node server/diff_wahapedia.js --report=wahapedia_diff.md
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const SPEC_XLSX_PATH = path.join(ROOT, 'data_repo', 'Export Data Specs.xlsx');
const WAHA_BASE = 'https://wahapedia.ru/wh40k11ed';
const WAHA_LOCAL_DIR = path.join(ROOT, 'data_repo', 'wahapedia');
const WAHA_LATEST_DIR = path.join(ROOT, 'data_repo', 'wahapedia_latest');
const FACTIONS_INDEX_PATH = path.join(ROOT, 'client', 'public', 'data', 'factions_index.json');
const FACTIONS_DIR = path.join(ROOT, 'client', 'public', 'data', 'factions');
const STRATAGEMS_PATH = path.join(ROOT, 'client', 'src', 'data', 'stratagems_data.json');

// ---------------------------------------------------------------------------
// 1. Minimal pure-Node ZIP & XLSX reader (reads Export Data Specs.xlsx)
// ---------------------------------------------------------------------------
function readZipEntry(zipBuf, entryName) {
  // Locate End of Central Directory (signature 0x06054b50)
  let eocdOffset = -1;
  for (let i = zipBuf.length - 22; i >= Math.max(0, zipBuf.length - 65557); i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('Invalid ZIP file (EOCD not found)');

  const cdCount = zipBuf.readUInt16LE(eocdOffset + 10);
  let pos = zipBuf.readUInt32LE(eocdOffset + 16);

  for (let i = 0; i < cdCount; i++) {
    if (zipBuf.readUInt32LE(pos) !== 0x02014b50) break;
    const compMethod = zipBuf.readUInt16LE(pos + 10);
    const compSize = zipBuf.readUInt32LE(pos + 20);
    const nameLen = zipBuf.readUInt16LE(pos + 28);
    const extraLen = zipBuf.readUInt16LE(pos + 30);
    const commentLen = zipBuf.readUInt16LE(pos + 32);
    const localOffset = zipBuf.readUInt32LE(pos + 42);
    const name = zipBuf.slice(pos + 46, pos + 46 + nameLen).toString('utf8');

    if (name === entryName) {
      const lNameLen = zipBuf.readUInt16LE(localOffset + 26);
      const lExtraLen = zipBuf.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const slice = zipBuf.slice(dataStart, dataStart + compSize);
      if (compMethod === 0) return slice.toString('utf8');
      if (compMethod === 8) return zlib.inflateRawSync(slice).toString('utf8');
      throw new Error(`Unsupported ZIP compression method ${compMethod} for ${entryName}`);
    }
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function parseExportSpecsXlsx(xlsxPath) {
  const buf = fs.readFileSync(xlsxPath);
  const sharedStringsXml = readZipEntry(buf, 'xl/sharedStrings.xml');
  const sharedStrings = [];
  if (sharedStringsXml) {
    const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = siRegex.exec(sharedStringsXml)) !== null) {
      const texts = [];
      const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
      let tm;
      while ((tm = tRegex.exec(m[1])) !== null) texts.push(decodeXmlEntities(tm[1]));
      sharedStrings.push(texts.join(''));
    }
  }

  const sheetXml = readZipEntry(buf, 'xl/worksheets/sheet1.xml');
  if (!sheetXml) throw new Error('Could not find xl/worksheets/sheet1.xml in spec xlsx');

  const rows = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rm;
  while ((rm = rowRegex.exec(sheetXml)) !== null) {
    const vals = [];
    const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cm;
    while ((cm = cellRegex.exec(rm[1])) !== null) {
      const attrs = cm[1];
      const body = cm[2];
      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : '';
      if (cellType === 's') {
        const vm = body.match(/<v>(\d+)<\/v>/);
        if (vm) vals.push(sharedStrings[Number(vm[1])] || '');
      } else {
        const texts = [];
        const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tm;
        while ((tm = tRegex.exec(body)) !== null) texts.push(decodeXmlEntities(tm[1]));
        if (texts.length > 0) {
          vals.push(texts.join(''));
        } else {
          const vm = body.match(/<v>([\s\S]*?)<\/v>/);
          if (vm) vals.push(decodeXmlEntities(vm[1]));
        }
      }
    }
    if (vals.some((v) => v.trim().length > 0)) rows.push(vals);
  }

  const tables = [];
  let current = null;
  for (const r of rows) {
    if (r.length === 1 && /\.csv$/i.test(r[0].trim())) {
      current = { csv: r[0].trim(), description: '', fields: [] };
      tables.push(current);
    } else if (current) {
      if (r.length === 1 && !current.description) {
        current.description = r[0].trim();
      } else if (r.length >= 2 && r[0].trim() !== 'Field') {
        current.fields.push(r[0].trim());
      }
    }
  }
  return tables;
}

// ---------------------------------------------------------------------------
// 2. Pipe-CSV parser & HTML -> normalized text helpers
// ---------------------------------------------------------------------------
function parsePipeCsv(raw) {
  const cleaned = String(raw || '').replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const headers = lines[0].split('|').map((h) => h.trim());
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split('|');
    const obj = {};
    for (let j = 0; j < headers.length; j++) {
      if (headers[j]) obj[headers[j]] = (cols[j] || '').trim();
    }
    rows.push(obj);
  }
  return rows;
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&rsquo;/g, "'")
    .replace(/&lsquo;/g, "'")
    .replace(/&ldquo;/g, '"')
    .replace(/&rdquo;/g, '"')
    .replace(/&ndash;/g, '-')
    .replace(/&mdash;/g, '-')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function htmlToPlainText(html) {
  if (!html) return '';
  let text = String(html)
    .replace(/<div[^>]*class="[^"]*str11Line[^"]*"[^>]*><\/div>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/li>\s*<li[^>]*>/gi, '\n- ')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  text = decodeHtmlEntities(text);
  return text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function normKey(str) {
  return String(str || '')
    .replace(/[\u2018\u2019`]/g, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/^➤\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function normCompareText(str) {
  return htmlToPlainText(str)
    .replace(/\^\^/g, '')
    .replace(/\*\*/g, '')
    .replace(/\*/g, '')
    .replace(/[\u2018\u2019`]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2011\u2013\u2014]/g, '-')
    .replace(/[•▪▫■]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function parseKeywordsFromWargearDesc(desc) {
  const plain = htmlToPlainText(desc || '');
  const parts = [];
  const bracketRe = /\[([^\]]+)\]/g;
  let m;
  while ((m = bracketRe.exec(plain)) !== null) {
    for (const kw of m[1].split(',')) {
      const c = kw.trim();
      if (c) parts.push(c);
    }
  }
  if (parts.length === 0 && plain && !plain.includes('.')) {
    for (const kw of plain.split(',')) {
      const c = kw.trim();
      if (c) parts.push(c);
    }
  }
  return parts.map(normKey).sort().join(', ');
}

function normWeaponKeywords(kwStr) {
  return String(kwStr || '')
    .split(',')
    .map(normKey)
    .filter(Boolean)
    .sort()
    .join(', ');
}

function normWeaponRange(val) {
  return normKey(String(val || '').replace(/["″”']/g, ''));
}

function normWeaponSkill(val) {
  const k = normKey(String(val || '').replace(/\+/g, ''));
  return !k || k === 'n/a' || k === '-' || k === '—' ? '-' : k;
}

function parseWahaDate(str) {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(String(str || '').trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

// ---------------------------------------------------------------------------
// 3. Stage A: Fetch & CSV-vs-CSV diff
// ---------------------------------------------------------------------------
function getRowKey(csvName, row, idx) {
  switch (csvName) {
    case 'Factions.csv':
    case 'Source.csv':
    case 'Datasheets.csv':
    case 'Abilities.csv':
    case 'Enhancements.csv':
    case 'Detachments.csv':
    case 'Detachment_abilities.csv':
    case 'Stratagems.csv':
      return row.id || `row:${idx}`;
    case 'Datasheets_abilities.csv':
    case 'Datasheets_models.csv':
    case 'Datasheets_options.csv':
    case 'Datasheets_unit_composition.csv':
    case 'Datasheets_models_cost.csv':
      return `${row.datasheet_id}|${row.line}`;
    case 'Datasheets_wargear.csv':
      return `${row.datasheet_id}|${row.line}|${row.line_in_wargear}|${row.name}`;
    case 'Datasheets_keywords.csv':
      return `${row.datasheet_id}|${row.model || ''}|${row.keyword}`;
    case 'Datasheets_stratagems.csv':
      return `${row.datasheet_id}|${row.stratagem_id}`;
    case 'Datasheets_enhancements.csv':
      return `${row.datasheet_id}|${row.enhancement_id}`;
    case 'Datasheets_detachment_abilities.csv':
      return `${row.datasheet_id}|${row.detachment_ability_id}`;
    case 'Datasheets_leader.csv':
      return `${row.leader_id}|${row.attached_id}`;
    case 'Enhancements_wargear.csv':
      return `${row.enhancement_id}|${row.line}|${row.line_in_wargear}|${row.name}`;
    case 'Detachments_chapter_dp.csv':
      return `${row.detachment_id}|${row.keyword}`;
    case 'Last_update.csv':
      return 'last_update';
    default:
      return row.id || `row:${idx}`;
  }
}

async function fetchAllCsvs(tables, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const results = [];
  for (const t of tables) {
    const url = `${WAHA_BASE}/${t.csv}`;
    const res = await fetch(url);
    if (!res.ok) {
      results.push({ csv: t.csv, ok: false, status: res.status });
      continue;
    }
    const text = await res.text();
    fs.writeFileSync(path.join(outDir, t.csv), text, 'utf8');
    results.push({ csv: t.csv, ok: true, bytes: Buffer.byteLength(text, 'utf8') });
  }
  return results;
}

function diffCsvDirs(tables, oldDir, newDir) {
  const summary = [];
  for (const t of tables) {
    const oldPath = path.join(oldDir, t.csv);
    const newPath = path.join(newDir, t.csv);
    if (!fs.existsSync(newPath)) continue;
    const newRows = parsePipeCsv(fs.readFileSync(newPath, 'utf8'));
    if (!fs.existsSync(oldPath)) {
      summary.push({ csv: t.csv, status: 'new_file', total: newRows.length, added: newRows.length, modified: 0, removed: 0 });
      continue;
    }
    const oldRows = parsePipeCsv(fs.readFileSync(oldPath, 'utf8'));
    const oldMap = new Map();
    oldRows.forEach((r, i) => oldMap.set(getRowKey(t.csv, r, i), JSON.stringify(r)));
    const newMap = new Map();
    newRows.forEach((r, i) => newMap.set(getRowKey(t.csv, r, i), JSON.stringify(r)));

    let added = 0;
    let modified = 0;
    let removed = 0;
    for (const [k, v] of newMap.entries()) {
      if (!oldMap.has(k)) added++;
      else if (oldMap.get(k) !== v) modified++;
    }
    for (const k of oldMap.keys()) {
      if (!newMap.has(k)) removed++;
    }
    summary.push({ csv: t.csv, status: added + modified + removed > 0 ? 'changed' : 'unchanged', total: newRows.length, added, modified, removed });
  }
  return summary;
}

// ---------------------------------------------------------------------------
// 4. Stage B: Semantic comparison against app faction JSONs & stratagems
// ---------------------------------------------------------------------------
function mapWahaFactionToAppId(wahaName, factionsIndex) {
  const n = normKey(wahaName);
  const direct = factionsIndex.find((f) => normKey(f.name) === n);
  if (direct) return direct.id;
  const aliases = {
    'space marines': 'imperium-space-marines',
    'adeptus astartes': 'imperium-space-marines',
    'chaos space marines': 'chaos-chaos-space-marines',
    'imperial agents': 'imperium-agents-of-the-imperium',
    'agents of the imperium': 'imperium-agents-of-the-imperium',
    'aeldari': 'aeldari-craftworlds',
    'drukhari': 'aeldari-drukhari',
    "t'au empire": 't-au-empire',
    'tau empire': 't-au-empire',
    'adepta sororitas': 'imperium-adepta-sororitas',
    'adeptus custodes': 'imperium-adeptus-custodes',
    'adeptus mechanicus': 'imperium-adeptus-mechanicus',
    'astra militarum': 'imperium-astra-militarum',
    'grey knights': 'imperium-grey-knights',
    'imperial knights': 'imperium-imperial-knights',
    'chaos knights': 'chaos-chaos-knights',
    'chaos daemons': 'chaos-chaos-daemons',
    'death guard': 'chaos-death-guard',
    'thousand sons': 'chaos-thousand-sons',
    'world eaters': 'chaos-world-eaters',
    "emperor's children": 'chaos-emperor-s-children',
    'genestealer cults': 'genestealer-cults',
    'leagues of votann': 'leagues-of-votann',
    'necrons': 'necrons',
    'orks': 'orks',
    'tyranids': 'tyranids'
  };
  return aliases[n] || null;
}

function loadWahaTables(dir) {
  const read = (name) => {
    const p = path.join(dir, name);
    return fs.existsSync(p) ? parsePipeCsv(fs.readFileSync(p, 'utf8')) : [];
  };
  return {
    factions: read('Factions.csv'),
    sources: read('Source.csv'),
    datasheets: read('Datasheets.csv'),
    dsAbilities: read('Datasheets_abilities.csv'),
    dsKeywords: read('Datasheets_keywords.csv'),
    dsModels: read('Datasheets_models.csv'),
    dsWargear: read('Datasheets_wargear.csv'),
    dsCosts: read('Datasheets_models_cost.csv'),
    abilities: read('Abilities.csv'),
    detachments: read('Detachments.csv'),
    detAbilities: read('Detachment_abilities.csv'),
    enhancements: read('Enhancements.csv'),
    stratagems: read('Stratagems.csv'),
    lastUpdate: read('Last_update.csv')
  };
}

function compareFaction(appFactionId, wahaFactionId, waha, stratData) {
  const jsonPath = path.join(FACTIONS_DIR, `${appFactionId}.json`);
  if (!fs.existsSync(jsonPath)) return null;
  const app = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

  const diffs = {
    factionId: appFactionId,
    factionName: app.faction?.name || appFactionId,
    armyRules: [],
    detachments: [],
    enhancements: [],
    stratagems: [],
    units: []
  };

  // --- A. Army Rules (Abilities.csv for this faction) ---
  const wahaArmyRules = waha.abilities.filter((a) => a.faction_id === wahaFactionId);
  for (const war of wahaArmyRules) {
    const appRule = (app.armyRules || []).find((r) => normKey(r.name) === normKey(war.name));
    const wDesc = htmlToPlainText(war.description);
    if (!appRule) {
      diffs.armyRules.push({ type: 'missing_in_app', name: war.name, wahaText: wDesc.slice(0, 220) });
    } else if (normCompareText(appRule.description) !== normCompareText(wDesc)) {
      diffs.armyRules.push({
        type: 'text_diff',
        name: war.name,
        appText: htmlToPlainText(appRule.description).slice(0, 220),
        wahaText: wDesc.slice(0, 220)
      });
    }
  }

  // --- B. Detachments & Detachment Abilities ---
  const wahaDets = waha.detachments.filter(
    (d) => d.faction_id === wahaFactionId && !/boarding|combat patrol/i.test(d.type || '')
  );
  for (const wd of wahaDets) {
    const appDet = (app.detachments || []).find((d) => normKey(d.name) === normKey(wd.name));
    if (!appDet) {
      diffs.detachments.push({ type: 'missing_in_app', name: wd.name, dp: wd.dp, disposition: wd.force_disposition });
      continue;
    }
    const wdDp = Number(wd.dp);
    if (!Number.isNaN(wdDp) && wdDp > 0 && Number(appDet.dpCost) !== wdDp) {
      diffs.detachments.push({ type: 'dp_diff', name: wd.name, appDp: appDet.dpCost, wahaDp: wdDp });
    }
    const wRules = waha.detAbilities.filter((da) => da.detachment_id === wd.id);
    for (const wr of wRules) {
      const appRule = (appDet.rules || []).find((r) => normKey(r.name) === normKey(wr.name));
      const wDesc = htmlToPlainText(wr.description);
      if (!appRule) {
        diffs.detachments.push({ type: 'missing_rule', detachment: wd.name, rule: wr.name, wahaText: wDesc.slice(0, 200) });
      } else if (normCompareText(appRule.description) !== normCompareText(wDesc)) {
        diffs.detachments.push({
          type: 'rule_text_diff',
          detachment: wd.name,
          rule: wr.name,
          appText: htmlToPlainText(appRule.description).slice(0, 200),
          wahaText: wDesc.slice(0, 200)
        });
      }
    }
  }

  // --- C. Enhancements ---
  const wahaEnhs = waha.enhancements.filter((e) => e.faction_id === wahaFactionId);
  for (const we of wahaEnhs) {
    const appEnh = (app.enhancements || []).find(
      (e) => normKey(e.name) === normKey(we.name) && (!we.detachment || !e.detachment || normKey(e.detachment) === normKey(we.detachment))
    );
    if (!appEnh) {
      diffs.enhancements.push({ type: 'missing_in_app', name: we.name, detachment: we.detachment, cost: we.cost });
      continue;
    }
    const wCost = Number(we.cost);
    if (!Number.isNaN(wCost) && Number(appEnh.pts) !== wCost) {
      diffs.enhancements.push({ type: 'pts_diff', name: we.name, detachment: we.detachment, appPts: appEnh.pts, wahaPts: wCost });
    }
    const wDesc = htmlToPlainText(we.description);
    const appProfDesc = appEnh.profiles?.[0]?.description;
    if (normCompareText(appEnh.description) !== normCompareText(wDesc)) {
      diffs.enhancements.push({
        type: 'desc_diff',
        name: we.name,
        detachment: we.detachment,
        appText: htmlToPlainText(appEnh.description).slice(0, 180),
        wahaText: wDesc.slice(0, 180)
      });
    } else if (appProfDesc && normCompareText(appProfDesc) !== normCompareText(wDesc)) {
      diffs.enhancements.push({
        type: 'stale_profile_desc',
        name: we.name,
        detachment: we.detachment,
        appProfileText: htmlToPlainText(appProfDesc).slice(0, 180),
        wahaText: wDesc.slice(0, 180)
      });
    }
  }

  // --- D. Stratagems ---
  const wahaStrats = waha.stratagems.filter(
    (s) => s.faction_id === wahaFactionId && s.detachment && !/boarding|combat patrol/i.test(s.type || '')
  );
  for (const ws of wahaStrats) {
    const detKey = normKey(ws.detachment);
    const appList = (stratData.detachmentStratagems || {})[detKey] || [];
    const appStrat = appList.find((s) => normKey(s.name) === normKey(ws.name));
    if (!appStrat) {
      diffs.stratagems.push({ type: 'missing_in_app', detachment: ws.detachment, name: ws.name, cp: ws.cp_cost });
      continue;
    }
    if (String(appStrat.cp) !== String(ws.cp_cost)) {
      diffs.stratagems.push({ type: 'cp_diff', detachment: ws.detachment, name: ws.name, appCp: appStrat.cp, wahaCp: ws.cp_cost });
    }
    if (normCompareText(appStrat.description) !== normCompareText(ws.description)) {
      diffs.stratagems.push({
        type: 'text_diff',
        detachment: ws.detachment,
        name: ws.name,
        appText: htmlToPlainText(appStrat.description).slice(0, 180),
        wahaText: htmlToPlainText(ws.description).slice(0, 180)
      });
    }
  }

  // --- E. Units (non-virtual, non-Legends, non-Boarding/Combat Patrol) ---
  const excludedSourceIds = new Set(
    waha.sources
      .filter((s) => /legends|combat patrol|boarding/i.test(`${s.name} ${s.type}`))
      .map((s) => s.id)
  );
  const wahaUnits = waha.datasheets.filter(
    (ds) => ds.faction_id === wahaFactionId && ds.virtual !== 'true' && !excludedSourceIds.has(ds.source_id)
  );

  // Pre-index child tables by datasheet_id
  const costsByDs = new Map();
  for (const c of waha.dsCosts) {
    if (!costsByDs.has(c.datasheet_id)) costsByDs.set(c.datasheet_id, []);
    costsByDs.get(c.datasheet_id).push(c);
  }
  const modelsByDs = new Map();
  for (const m of waha.dsModels) {
    if (!modelsByDs.has(m.datasheet_id)) modelsByDs.set(m.datasheet_id, []);
    modelsByDs.get(m.datasheet_id).push(m);
  }
  const wargearByDs = new Map();
  for (const w of waha.dsWargear) {
    if (!wargearByDs.has(w.datasheet_id)) wargearByDs.set(w.datasheet_id, []);
    wargearByDs.get(w.datasheet_id).push(w);
  }
  const keywordsByDs = new Map();
  for (const k of waha.dsKeywords) {
    if (!keywordsByDs.has(k.datasheet_id)) keywordsByDs.set(k.datasheet_id, []);
    keywordsByDs.get(k.datasheet_id).push(k);
  }
  const abilitiesByDs = new Map();
  for (const a of waha.dsAbilities) {
    if (!abilitiesByDs.has(a.datasheet_id)) abilitiesByDs.set(a.datasheet_id, []);
    abilitiesByDs.get(a.datasheet_id).push(a);
  }

  for (const wu of wahaUnits) {
    const appUnit = (app.units || []).find((u) => !u.isAllied && normKey(u.name) === normKey(wu.name));
    if (!appUnit) {
      diffs.units.push({ unit: wu.name, issues: ['Missing in app faction JSON'] });
      continue;
    }

    const issues = [];

    // 1. Base cost check
    const wCosts = (costsByDs.get(wu.id) || [])
      .map((c) => ({ desc: c.description, cost: Number(c.cost) }))
      .filter((c) => Number.isFinite(c.cost) && c.cost > 0);
    if (wCosts.length > 0 && appUnit.baseCost !== wCosts[0].cost) {
      issues.push(`Base cost: app=${appUnit.baseCost} pts vs waha=${wCosts[0].cost} pts (${wCosts[0].desc})`);
    }

    // 2. Character / Support flags
    const wKws = (keywordsByDs.get(wu.id) || []).map((k) => normKey(k.keyword));
    const wIsChar = wKws.includes('character');
    if (wIsChar !== Boolean(appUnit.isCharacter)) {
      issues.push(`isCharacter: app=${Boolean(appUnit.isCharacter)} vs waha=${wIsChar}`);
    }
    const wIsSupport = wu.is_support === 'true';
    if (wIsSupport !== Boolean(appUnit.isSupport)) {
      issues.push(`isSupport: app=${Boolean(appUnit.isSupport)} vs waha=${wIsSupport}`);
    }

    // 3. Primary model stat line
    const wModels = modelsByDs.get(wu.id) || [];
    if (wModels.length > 0 && appUnit.stats) {
      const wm = wModels[0];
      const statChecks = [
        ['M', appUnit.stats.M, wm.M],
        ['T', appUnit.stats.T, wm.T],
        ['Sv', appUnit.stats.Sv, wm.Sv],
        ['W', appUnit.stats.W, wm.W],
        ['Ld', appUnit.stats.Ld, wm.Ld],
        ['OC', appUnit.stats.OC, wm.OC]
      ];
      for (const [label, aVal, wVal] of statChecks) {
        if (wVal && normKey(aVal) !== normKey(wVal)) {
          issues.push(`Stat ${label}: app=${aVal} vs waha=${wVal}`);
        }
      }
    }

    // 4. Weapon stat profiles
    const wWeapons = (wargearByDs.get(wu.id) || []).filter((w) => w.name && (w.type === 'Ranged' || w.type === 'Melee'));
    for (const ww of wWeapons) {
      const pool = ww.type === 'Ranged' ? (appUnit.rangedWeapons || []) : (appUnit.meleeWeapons || []);
      const aw = pool.find((x) => normKey(x.name) === normKey(ww.name));
      if (!aw) continue; // skip unmatched alias variants to avoid noise
      const wSkill = ww.BS_WS;
      const aSkill = ww.type === 'Ranged' ? aw.BS : aw.WS;
      const wKwNorm = parseKeywordsFromWargearDesc(ww.description);
      const aKwNorm = normWeaponKeywords(aw.keywords);
      const changedCols = [];
      if (ww.type === 'Ranged' && ww.range && normWeaponRange(aw.range) !== normWeaponRange(ww.range)) changedCols.push(`Rng ${aw.range}->${ww.range}`);
      if (ww.A && normKey(aw.A) !== normKey(ww.A)) changedCols.push(`A ${aw.A}->${ww.A}`);
      if (wSkill && normWeaponSkill(aSkill) !== normWeaponSkill(wSkill)) changedCols.push(`Skill ${aSkill}->${wSkill}`);
      if (ww.S && normKey(aw.S) !== normKey(ww.S)) changedCols.push(`S ${aw.S}->${ww.S}`);
      if (ww.AP && normKey(aw.AP) !== normKey(ww.AP)) changedCols.push(`AP ${aw.AP}->${ww.AP}`);
      if (ww.D && normKey(aw.D) !== normKey(ww.D)) changedCols.push(`D ${aw.D}->${ww.D}`);
      if (wKwNorm && aKwNorm !== wKwNorm) changedCols.push(`KW [${aKwNorm}]->[${wKwNorm}]`);
      if (changedCols.length > 0) {
        issues.push(`Weapon "${ww.name}": ${changedCols.join(', ')}`);
      }
    }

    // 5. Datasheet abilities
    const wAbs = (abilitiesByDs.get(wu.id) || []).filter((a) => a.type === 'Datasheet' && a.name && a.description);
    for (const wa of wAbs) {
      const aa = (appUnit.abilities || []).find((x) => normKey(x.name) === normKey(wa.name));
      if (!aa) {
        issues.push(`Missing ability "${wa.name}": ${htmlToPlainText(wa.description).slice(0, 120)}`);
      } else if (normCompareText(aa.description) !== normCompareText(wa.description)) {
        issues.push(`Ability "${wa.name}" text differs`);
      }
    }

    if (issues.length > 0) {
      diffs.units.push({ unit: wu.name, issues });
    }
  }

  return diffs;
}

// ---------------------------------------------------------------------------
// 5. Main CLI runner
// ---------------------------------------------------------------------------
async function main() {
  const args = process.argv.slice(2);
  const doFetch = args.includes('--fetch');
  const doPromote = args.includes('--promote');
  const factionArg = (args.find((a) => a.startsWith('--faction=')) || '').slice('--faction='.length).trim();
  const reportArg = (args.find((a) => a.startsWith('--report=')) || '').slice('--report='.length).trim();

  const tables = parseExportSpecsXlsx(SPEC_XLSX_PATH);
  console.log(`Parsed ${tables.length} CSV tables from Export Data Specs.xlsx`);

  if (doPromote) {
    if (!fs.existsSync(WAHA_LATEST_DIR)) {
      console.error('No wahapedia_latest directory found. Run with --fetch first.');
      process.exit(1);
    }
    fs.mkdirSync(WAHA_LOCAL_DIR, { recursive: true });
    let copied = 0;
    for (const f of fs.readdirSync(WAHA_LATEST_DIR).filter((x) => x.endsWith('.csv'))) {
      fs.copyFileSync(path.join(WAHA_LATEST_DIR, f), path.join(WAHA_LOCAL_DIR, f));
      copied++;
    }
    console.log(`Promoted ${copied} CSV file(s) from data_repo/wahapedia_latest -> data_repo/wahapedia.`);
    return;
  }

  const targetDir = doFetch || fs.existsSync(WAHA_LATEST_DIR) ? WAHA_LATEST_DIR : WAHA_LOCAL_DIR;

  if (doFetch) {
    console.log(`Fetching ${tables.length} CSVs from ${WAHA_BASE} into ${path.relative(ROOT, WAHA_LATEST_DIR)}...`);
    const fetched = await fetchAllCsvs(tables, WAHA_LATEST_DIR);
    const okCount = fetched.filter((r) => r.ok).length;
    const failed = fetched.filter((r) => !r.ok);
    console.log(`Fetched ${okCount}/${tables.length} CSVs.`);
    if (failed.length > 0) {
      console.log('Failed downloads:', failed);
    }
  }

  // Stage A: CSV-vs-CSV diff
  const oldLu = fs.existsSync(path.join(WAHA_LOCAL_DIR, 'Last_update.csv'))
    ? parsePipeCsv(fs.readFileSync(path.join(WAHA_LOCAL_DIR, 'Last_update.csv'), 'utf8'))[0]?.last_update
    : 'none';
  const newLu = fs.existsSync(path.join(targetDir, 'Last_update.csv'))
    ? parsePipeCsv(fs.readFileSync(path.join(targetDir, 'Last_update.csv'), 'utf8'))[0]?.last_update
    : 'none';

  console.log(`\n=== STAGE A: Wahapedia Timestamp & CSV Diff ===`);
  console.log(`Local wahapedia/Last_update.csv : ${oldLu}`);
  console.log(`Target (${path.basename(targetDir)}) Last_update.csv: ${newLu}`);

  if (targetDir !== WAHA_LOCAL_DIR) {
    const csvDiffs = diffCsvDirs(tables, WAHA_LOCAL_DIR, targetDir);
    for (const d of csvDiffs) {
      console.log(`  ${d.csv.padEnd(36)} ${d.status.padEnd(10)} total=${d.total} (+${d.added} ~${d.modified} -${d.removed})`);
    }
  }

  // Stage B: Semantic diff vs app JSONs
  const waha = loadWahaTables(targetDir);
  const recentSources = waha.sources
    .map((s) => ({ ...s, isoDate: parseWahaDate(s.errata_date) }))
    .filter((s) => s.isoDate >= '2026-12-01')
    .sort((a, b) => b.isoDate.localeCompare(a.isoDate));
  console.log(`\nRecent Wahapedia Sources (errata_date >= 2026-12-01): ${recentSources.length}`);
  for (const s of recentSources.slice(0, 30)) {
    console.log(`  - [${s.isoDate}] ${s.name} (v${s.version || '?'})`);
  }

  const factionsIndex = JSON.parse(fs.readFileSync(FACTIONS_INDEX_PATH, 'utf8'));
  const stratData = JSON.parse(fs.readFileSync(STRATAGEMS_PATH, 'utf8'));

  const reportLines = [
    `# Wahapedia 11e vs App Semantic Diff`,
    `Wahapedia Last Update: \`${newLu}\` (Local baseline: \`${oldLu}\`)`,
    ''
  ];

  console.log(`\n=== STAGE B: Semantic Diff vs App Faction JSONs ===`);
  for (const wf of waha.factions) {
    const appId = mapWahaFactionToAppId(wf.name, factionsIndex);
    if (!appId) continue;
    if (factionArg && normKey(factionArg) !== normKey(appId) && normKey(factionArg) !== normKey(wf.name)) {
      continue;
    }
    const d = compareFaction(appId, wf.id, waha, stratData);
    if (!d) continue;

    const counts = {
      armyRules: d.armyRules.length,
      detachments: d.detachments.length,
      enhancements: d.enhancements.length,
      stratagems: d.stratagems.length,
      units: d.units.length
    };
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    console.log(
      `${d.factionName.padEnd(26)} (${appId}) -> armyRules:${counts.armyRules} dets:${counts.detachments} enh:${counts.enhancements} strats:${counts.stratagems} units:${counts.units}`
    );

    reportLines.push(`## ${d.factionName} (\`${appId}\`) — ${total} diff(s)`);
    if (d.armyRules.length) {
      reportLines.push('### Army Rules');
      for (const x of d.armyRules) reportLines.push(`- **${x.name}** (${x.type}): ${x.wahaText || ''}`);
    }
    if (d.detachments.length) {
      reportLines.push('### Detachments');
      for (const x of d.detachments) {
        reportLines.push(`- **${x.detachment || x.name}** ${x.rule ? `— ${x.rule}` : ''} (${x.type})${x.appDp !== undefined ? ` app=${x.appDp}DP waha=${x.wahaDp}DP` : ''}`);
      }
    }
    if (d.enhancements.length) {
      reportLines.push('### Enhancements');
      for (const x of d.enhancements) {
        reportLines.push(`- **${x.name}** [${x.detachment || ''}] (${x.type})${x.appPts !== undefined ? ` app=${x.appPts}pts waha=${x.wahaPts}pts` : ''}`);
      }
    }
    if (d.stratagems.length) {
      reportLines.push('### Stratagems');
      for (const x of d.stratagems) {
        reportLines.push(`- **${x.name}** [${x.detachment}] (${x.type})${x.appCp !== undefined ? ` app=${x.appCp}CP waha=${x.wahaCp}CP` : ''}`);
      }
    }
    if (d.units.length) {
      reportLines.push('### Units');
      for (const u of d.units) {
        reportLines.push(`- **${u.unit}**: ${u.issues.join(' | ')}`);
      }
    }
    reportLines.push('');

    if (factionArg) {
      console.log(JSON.stringify(d, null, 2));
    }
  }

  if (reportArg) {
    const outPath = path.resolve(ROOT, reportArg);
    fs.writeFileSync(outPath, reportLines.join('\n'), 'utf8');
    console.log(`\nWrote full Markdown report to ${outPath}`);
  }
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
