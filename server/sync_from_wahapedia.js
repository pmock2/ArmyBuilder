/**
 * Syncs all 36 app faction JSONs (across server/data/factions,
 * client/public/data/factions, and client/src/data/factions) from the
 * local Wahapedia 11th Edition CSVs in data_repo/wahapedia/.
 *
 * Updates:
 *   1. Detachments: dpCost, Force Disposition tags (+ 3DP DETACHMENT tag), and rule descriptions
 *   2. Enhancements: pts, descriptions (when core rule text changed), and profiles[0].description sync
 *   3. Units: isCharacter, isSupport, unique-name weapon profiles (and wargearGroups),
 *      datasheet ability descriptions (and wargearGroups), and baseCost / costTiers
 *   4. Pass 2: Allied unit sync from canonical home units
 *
 * Usage:
 *   node server/sync_from_wahapedia.js
 *   node server/sync_from_wahapedia.js --dry-run
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const WAHA_DIR = path.join(ROOT, 'data_repo', 'wahapedia');
const FACTION_DIRS = [
  path.join(ROOT, 'server', 'data', 'factions'),
  path.join(ROOT, 'client', 'public', 'data', 'factions'),
  path.join(ROOT, 'client', 'src', 'data', 'factions')
];

const DISPOSITION_TAGS = new Set([
  'PRIORITY ASSETS',
  'PURGE THE FOE',
  'TAKE AND HOLD',
  'RECONNAISSANCE',
  'DISRUPTION'
]);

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
    .replace(/&rsquo;/g, '’')
    .replace(/&lsquo;/g, '‘')
    .replace(/&ldquo;/g, '“')
    .replace(/&rdquo;/g, '”')
    .replace(/&ndash;/g, '–')
    .replace(/&mdash;/g, '—')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function convertHtmlDescription(html) {
  if (!html) return '';
  let text = String(html);

  let prev;
  do {
    prev = text;
    text = text.replace(
      /<span[^>]*class="[^"]*\bkwb\b[^"]*"[^>]*>(.*?)<\/span>(\s+|\/)<span[^>]*class="[^"]*\bkwb\b[^"]*"[^>]*>(.*?)<\/span>/gi,
      (_, a, sep, b) => `<span class="kwb">${a}${sep}${b}</span>`
    );
  } while (text !== prev);

  text = text.replace(/<span[^>]*class="[^"]*\bkwb\b[^"]*"[^>]*>(.*?)<\/span>/gi, (_, inner) => {
    const clean = inner.replace(/<[^>]+>/g, '').trim();
    return clean ? `^^**${clean}**^^` : '';
  });

  text = text
    .replace(/<div[^>]*class="[^"]*str11Line[^"]*"[^>]*><\/div>/gi, '\n')
    .replace(/<br\s*\/?>\s*<br\s*\/?>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/li>\s*<li[^>]*>/gi, '\n• ')
    .replace(/<ul[^>]*>\s*<li[^>]*>/gi, '\n• ')
    .replace(/<\/li>\s*<\/ul>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<\/li>/gi, '')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<b[^>]*>(.*?)<\/b>/gi, (_, inner) => `**${inner.trim()}**`)
    .replace(/<strong[^>]*>(.*?)<\/strong>/gi, (_, inner) => `**${inner.trim()}**`)
    .replace(/<i[^>]*>(.*?)<\/i>/gi, (_, inner) => `*${inner.trim()}*`)
    .replace(/<em[^>]*>(.*?)<\/em>/gi, (_, inner) => `*${inner.trim()}*`)
    .replace(/<[^>]+>/g, '');

  return decodeHtmlEntities(text)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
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
  return convertHtmlDescription(str)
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

function stripModelOnlyPrefix(str) {
  return normCompareText(str).replace(/^[^.]{1,90}\b(?:model|unit)s?\s+only\.\s*/i, '');
}

function normRange(val) {
  return normKey(String(val || '').replace(/["″”']/g, ''));
}

function normSkill(val) {
  const k = normKey(String(val || '').replace(/\+/g, ''));
  return !k || k === 'n/a' || k === '-' || k === '—' ? '-' : k;
}

function formatRange(wRange, type) {
  if (type === 'Melee') return 'Melee';
  const r = String(wRange || '').trim();
  if (!r || r === '-' || /melee/i.test(r)) return r || 'Melee';
  return r.endsWith('"') ? r : `${r}"`;
}

function formatSkill(wSkill) {
  const s = String(wSkill || '').trim();
  if (!s || s === '-' || s === '—' || /^n\/a$/i.test(s)) return 'N/A';
  return /^\d+$/.test(s) ? `${s}+` : s;
}

function parseKeywordsFromWargearDesc(desc) {
  const plain = convertHtmlDescription(desc || '').replace(/\^\^|\*\*/g, '');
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
  return parts;
}

function normWeaponKwSet(kwStr) {
  return String(kwStr || '')
    .split(',')
    .map(normKey)
    .filter(Boolean)
    .sort()
    .join(', ');
}

function parsePrimaryCostTiers(costRows) {
  // Take only the first section (before any "YOUR 3RD+ UNIT COSTS" / "Assigned Agent" header)
  const tiers = [];
  let seenCost = false;
  for (const row of costRows) {
    const desc = (row.description || '').trim();
    const costNum = Number(row.cost);
    if (!Number.isFinite(costNum) || costNum <= 0) {
      if (seenCost && /3rd\+|2nd\+|assigned agent|subsequent/i.test(desc)) break;
      continue;
    }
    seenCost = true;
    const m = /^(\d+)\s+models?\b/i.exec(desc);
    const models = m ? Number(m[1]) : null;
    tiers.push({ models, cost: costNum, desc });
  }
  return tiers;
}

function main() {
  const dryRun = process.argv.includes('--dry-run');

  const readCsv = (name) => {
    const p = path.join(WAHA_DIR, name);
    if (!fs.existsSync(p)) throw new Error(`Missing ${p}. Run diff_wahapedia.js --fetch and --promote first.`);
    return parsePipeCsv(fs.readFileSync(p, 'utf8'));
  };

  const sources = readCsv('Source.csv');
  const exclSrc = new Set(
    sources.filter((s) => /legends|combat patrol|boarding/i.test(`${s.name} ${s.type}`)).map((s) => s.id)
  );

  const detachments = readCsv('Detachments.csv').filter((d) => !/boarding|combat patrol/i.test(d.type || ''));
  const detAbilities = readCsv('Detachment_abilities.csv');
  const enhancements = readCsv('Enhancements.csv');
  const datasheets = readCsv('Datasheets.csv').filter((u) => u.virtual !== 'true' && !exclSrc.has(u.source_id));
  const dsKeywords = readCsv('Datasheets_keywords.csv');
  const dsWargear = readCsv('Datasheets_wargear.csv');
  const dsAbilities = readCsv('Datasheets_abilities.csv');
  const dsCosts = readCsv('Datasheets_models_cost.csv');

  // Index Wahapedia tables
  const detByName = new Map();
  for (const d of detachments) detByName.set(normKey(d.name), d);

  const detRulesByDetId = new Map();
  for (const da of detAbilities) {
    if (!detRulesByDetId.has(da.detachment_id)) detRulesByDetId.set(da.detachment_id, []);
    detRulesByDetId.get(da.detachment_id).push(da);
  }

  const enhByDetAndName = new Map();
  for (const e of enhancements) {
    const k1 = `${normKey(e.detachment)}|${normKey(e.name)}`;
    const k2 = `${normKey(e.detachment)}|${normKey(e.name).replace(/\s*\(aura\)$/, '')}`;
    enhByDetAndName.set(k1, e);
    if (!enhByDetAndName.has(k2)) enhByDetAndName.set(k2, e);
  }

  const dsByName = new Map();
  for (const u of datasheets) {
    const k = normKey(u.name);
    if (!dsByName.has(k)) dsByName.set(k, []);
    dsByName.get(k).push(u);
  }

  const kwByDs = new Map();
  for (const k of dsKeywords) {
    if (!kwByDs.has(k.datasheet_id)) kwByDs.set(k.datasheet_id, new Set());
    kwByDs.get(k.datasheet_id).add(normKey(k.keyword));
  }

  const wargearByDs = new Map();
  for (const w of dsWargear) {
    if (!wargearByDs.has(w.datasheet_id)) wargearByDs.set(w.datasheet_id, []);
    wargearByDs.get(w.datasheet_id).push(w);
  }

  const abilitiesByDs = new Map();
  for (const a of dsAbilities) {
    if (a.type !== 'Datasheet' || !a.name || !a.description) continue;
    if (!abilitiesByDs.has(a.datasheet_id)) abilitiesByDs.set(a.datasheet_id, []);
    abilitiesByDs.get(a.datasheet_id).push(a);
  }

  const costsByDs = new Map();
  for (const c of dsCosts) {
    if (!costsByDs.has(c.datasheet_id)) costsByDs.set(c.datasheet_id, []);
    costsByDs.get(c.datasheet_id).push(c);
  }

  const primaryDir = FACTION_DIRS.find((d) => fs.existsSync(d));
  const factionFiles = fs.readdirSync(primaryDir).filter((f) => f.endsWith('.json')).sort();

  const stats = {
    filesModified: 0,
    detDpUpdated: 0,
    detTagsUpdated: 0,
    detRulesUpdated: 0,
    enhPtsUpdated: 0,
    enhDescUpdated: 0,
    enhProfileSynced: 0,
    unitIsCharUpdated: 0,
    unitIsSuppUpdated: 0,
    unitCostUpdated: 0,
    unitWeaponUpdated: 0,
    unitAbilityUpdated: 0,
    alliedSynced: 0
  };

  const loadedFactions = [];

  for (const fFile of factionFiles) {
    const json = JSON.parse(fs.readFileSync(path.join(primaryDir, fFile), 'utf8'));
    let modified = false;

    // 1. Detachments
    for (const det of json.detachments || []) {
      const wd = detByName.get(normKey(det.name));
      if (!wd) continue;

      const wDp = Number(wd.dp);
      if (Number.isFinite(wDp) && wDp > 0 && Number(det.dpCost) !== wDp) {
        det.dpCost = wDp;
        stats.detDpUpdated++;
        modified = true;
      }

      const wDisps = (wd.force_disposition || '')
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter((s) => DISPOSITION_TAGS.has(s));
      if (wDisps.length > 0) {
        const currentTags = Array.isArray(det.tags) ? det.tags : [];
        const customTags = currentTags.filter((t) => !DISPOSITION_TAGS.has(String(t).toUpperCase()) && String(t).toUpperCase() !== '3DP DETACHMENT');
        const nextTags = [...customTags, ...wDisps];
        if (Number(det.dpCost) === 3) nextTags.push('3DP DETACHMENT');
        const curSet = new Set(currentTags.map((t) => String(t).toUpperCase()));
        const nextSet = new Set(nextTags.map((t) => String(t).toUpperCase()));
        if (curSet.size !== nextSet.size || [...nextSet].some((t) => !curSet.has(t))) {
          det.tags = nextTags;
          stats.detTagsUpdated++;
          modified = true;
        }
      }

      const wRules = detRulesByDetId.get(wd.id) || [];
      for (const wr of wRules) {
        const appRule = (det.rules || []).find((r) => normKey(r.name) === normKey(wr.name));
        if (!appRule) continue;
        const wConverted = convertHtmlDescription(wr.description);
        if (wConverted && normCompareText(appRule.description) !== normCompareText(wConverted)) {
          appRule.description = wConverted;
          stats.detRulesUpdated++;
          modified = true;
        }
      }
    }

    // 2. Enhancements
    for (const enh of json.enhancements || []) {
      const k1 = `${normKey(enh.detachment)}|${normKey(enh.name)}`;
      const k2 = `${normKey(enh.detachment)}|${normKey(enh.name).replace(/\s*\(aura\)$/, '')}`;
      const we = enhByDetAndName.get(k1) || enhByDetAndName.get(k2);
      if (we) {
        const wPts = Number(we.cost);
        if (Number.isFinite(wPts) && Number(enh.pts) !== wPts) {
          enh.pts = wPts;
          stats.enhPtsUpdated++;
          modified = true;
        }
        const wConverted = convertHtmlDescription(we.description);
        const aCore = stripModelOnlyPrefix(enh.description).replace(/[^a-z0-9]/g, '');
        const wCore = stripModelOnlyPrefix(wConverted).replace(/[^a-z0-9]/g, '');
        if (wConverted && aCore && wCore && aCore !== wCore) {
          enh.description = wConverted;
          stats.enhDescUpdated++;
          modified = true;
        }
      }
      // Always keep profiles[0].description in sync with enh.description
      if (Array.isArray(enh.profiles) && enh.profiles[0] && enh.description) {
        if (enh.profiles[0].description !== enh.description) {
          enh.profiles[0].description = enh.description;
          stats.enhProfileSynced++;
          modified = true;
        }
      }
    }

    // 3. Units
    for (const unit of json.units || []) {
      if (unit.isAllied) continue;
      const cands = dsByName.get(normKey(unit.name)) || [];
      if (cands.length !== 1) continue;
      const wu = cands[0];

      // isCharacter
      const wKws = kwByDs.get(wu.id) || new Set();
      if (wKws.has('character') && !unit.isCharacter) {
        unit.isCharacter = true;
        unit.keywords = unit.keywords || [];
        unit.categories = unit.categories || [];
        if (!unit.keywords.some((k) => normKey(k) === 'character')) unit.keywords.push('Character');
        if (!unit.categories.some((k) => normKey(k) === 'character')) unit.categories.push('Character');
        stats.unitIsCharUpdated++;
        modified = true;
      }

      // isSupport
      const wIsSupp = wu.is_support === 'true';
      if (wIsSupp !== Boolean(unit.isSupport)) {
        unit.isSupport = wIsSupp;
        stats.unitIsSuppUpdated++;
        modified = true;
      }

      // baseCost & costTiers
      const wTiers = parsePrimaryCostTiers(costsByDs.get(wu.id) || []);
      if (wTiers.length > 0 && unit.baseCost !== wTiers[0].cost) {
        unit.baseCost = wTiers[0].cost;
        if (Array.isArray(unit.costTiers) && unit.costTiers.length > 0) {
          for (const ct of unit.costTiers) {
            const match = wTiers.find((wt) => wt.models === ct.models);
            if (match) ct.cost = match.cost;
          }
          if (unit.costTiers.length === 1 && wTiers.length === 1) {
            unit.costTiers[0].cost = wTiers[0].cost;
          }
        }
        stats.unitCostUpdated++;
        modified = true;
      }

      // Unique-name weapons
      const wWeapons = (wargearByDs.get(wu.id) || []).filter((w) => w.name && (w.type === 'Ranged' || w.type === 'Melee'));
      const wCountByKey = new Map();
      for (const ww of wWeapons) {
        const k = `${ww.type}|${normKey(ww.name)}`;
        wCountByKey.set(k, (wCountByKey.get(k) || 0) + 1);
      }
      for (const ww of wWeapons) {
        const wKey = `${ww.type}|${normKey(ww.name)}`;
        if (wCountByKey.get(wKey) !== 1) continue;
        const pool = ww.type === 'Ranged' ? (unit.rangedWeapons || []) : (unit.meleeWeapons || []);
        const matches = pool.filter((aw) => normKey(aw.name) === normKey(ww.name));
        if (matches.length !== 1) continue;
        const aw = matches[0];

        const updates = {};
        if (ww.type === 'Ranged' && ww.range && normRange(aw.range) !== normRange(ww.range)) {
          updates.range = formatRange(ww.range, 'Ranged');
        }
        if (ww.A && normKey(aw.A) !== normKey(ww.A)) updates.A = ww.A;
        const skillField = ww.type === 'Ranged' ? 'BS' : 'WS';
        if (ww.BS_WS && normSkill(aw[skillField]) !== normSkill(ww.BS_WS)) {
          updates[skillField] = formatSkill(ww.BS_WS);
        }
        if (ww.S && normKey(aw.S) !== normKey(ww.S)) updates.S = ww.S;
        if (ww.AP && normKey(aw.AP) !== normKey(ww.AP)) updates.AP = ww.AP;
        if (ww.D && normKey(aw.D) !== normKey(ww.D)) updates.D = ww.D;
        const wKwList = parseKeywordsFromWargearDesc(ww.description);
        if (wKwList.length > 0 && normWeaponKwSet(aw.keywords) !== normWeaponKwSet(wKwList.join(', '))) {
          updates.keywords = wKwList.join(', ');
        }

        if (Object.keys(updates).length > 0) {
          Object.assign(aw, updates);
          const pType = ww.type === 'Ranged' ? 'ranged' : 'melee';
          for (const grp of unit.wargearGroups || []) {
            for (const opt of grp.options || []) {
              for (const p of opt.profiles || []) {
                if (p.type === pType && normKey(p.name) === normKey(ww.name)) {
                  Object.assign(p, updates);
                }
              }
            }
          }
          stats.unitWeaponUpdated++;
          modified = true;
        }
      }

      // Datasheet abilities
      const wAbs = abilitiesByDs.get(wu.id) || [];
      for (const wa of wAbs) {
        const aa = (unit.abilities || []).find((x) => normKey(x.name) === normKey(wa.name));
        if (!aa) continue;
        const wConverted = convertHtmlDescription(wa.description);
        if (wConverted && normCompareText(aa.description) !== normCompareText(wConverted)) {
          aa.description = wConverted;
          for (const grp of unit.wargearGroups || []) {
            for (const opt of grp.options || []) {
              for (const p of opt.profiles || []) {
                if (p.type === 'ability' && normKey(p.name) === normKey(wa.name)) {
                  p.description = wConverted;
                }
              }
            }
          }
          stats.unitAbilityUpdated++;
          modified = true;
        }
      }
    }

    loadedFactions.push({ fFile, json, modified });
  }

  // Pass 2: Sync allied unit copies from their canonical home datasheet
  const canonicalById = new Map();
  for (const { json } of loadedFactions) {
    for (const u of json.units || []) {
      if (!u.isAllied && u.id && !canonicalById.has(u.id)) {
        canonicalById.set(u.id, u);
      }
    }
  }
  const ALLIED_FIELDS = [
    'baseCost',
    'costTiers',
    'isCharacter',
    'isSupport',
    'keywords',
    'categories',
    'abilities',
    'rangedWeapons',
    'meleeWeapons',
    'wargearGroups'
  ];
  for (const entry of loadedFactions) {
    for (const u of entry.json.units || []) {
      if (!u.isAllied || !u.id) continue;
      const canon = canonicalById.get(u.id);
      if (!canon) continue;
      let uChanged = false;
      for (const field of ALLIED_FIELDS) {
        if (canon[field] === undefined) continue;
        if (JSON.stringify(u[field]) !== JSON.stringify(canon[field])) {
          u[field] = JSON.parse(JSON.stringify(canon[field]));
          uChanged = true;
        }
      }
      if (uChanged) {
        stats.alliedSynced++;
        entry.modified = true;
      }
    }
  }

  // Write to all 3 faction directories
  for (const { fFile, json, modified } of loadedFactions) {
    if (!modified) continue;
    stats.filesModified++;
    if (!dryRun) {
      const serialized = JSON.stringify(json, null, 2);
      for (const dir of FACTION_DIRS) {
        if (fs.existsSync(dir)) {
          fs.writeFileSync(path.join(dir, fFile), serialized, 'utf8');
        }
      }
    }
  }

  console.log(dryRun ? '=== DRY RUN SUMMARY ===' : '=== WAHAPEDIA SYNC SUMMARY ===');
  console.log(JSON.stringify(stats, null, 2));
}

main();
