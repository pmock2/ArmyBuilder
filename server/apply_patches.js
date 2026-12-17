/**
 * Declarative 11th Edition Patch Applier
 *
 * Reads all *.json patch files from data_repo/patches/ (sorted alphabetically)
 * and applies them consistently across:
 *   - server/data/factions/*.json
 *   - client/public/data/factions/*.json
 *   - client/src/data/factions/*.json
 *
 * Usage:
 *   node server/apply_patches.js
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PATCHES_DIR = path.join(ROOT, 'data_repo', 'patches');
const FACTION_DIRS = [
  path.join(ROOT, 'server', 'data', 'factions'),
  path.join(ROOT, 'client', 'public', 'data', 'factions'),
  path.join(ROOT, 'client', 'src', 'data', 'factions')
];
const STRATAGEMS_FILE = path.join(ROOT, 'client', 'src', 'data', 'stratagems_data.json');

function norm(str) {
  return String(str || '')
    .replace(/[\u2018\u2019`]/g, "'")
    .replace(/^➤\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function matchesFactionSelector(factionMeta, selector) {
  if (!selector || selector === 'ALL') return true;
  if (Array.isArray(selector)) {
    return selector.some((s) => matchesFactionSelector(factionMeta, s));
  }
  const sel = String(selector);
  if (sel.startsWith('parent:')) {
    const targetParent = sel.slice('parent:'.length).trim();
    return factionMeta.id === targetParent || factionMeta.parentFaction === targetParent;
  }
  if (sel.startsWith('super:')) {
    const targetSuper = sel.slice('super:'.length).trim().toLowerCase();
    return (factionMeta.superFaction || '').toLowerCase() === targetSuper;
  }
  return factionMeta.id === sel || norm(factionMeta.name) === norm(sel);
}

function applyWeaponUpdate(weaponObj, patchFields) {
  let changed = false;
  for (const key of ['range', 'A', 'BS', 'WS', 'S', 'AP', 'D', 'keywords']) {
    if (patchFields[key] !== undefined && weaponObj[key] !== patchFields[key]) {
      weaponObj[key] = patchFields[key];
      changed = true;
    }
  }
  return changed;
}

function applyUnitPatch(unit, patch, logChanges) {
  let modified = false;

  if (patch.baseCost !== undefined && unit.baseCost !== patch.baseCost) {
    logChanges.push(`${unit.name}: baseCost ${unit.baseCost} -> ${patch.baseCost}`);
    unit.baseCost = patch.baseCost;
    modified = true;
  }

  if (Array.isArray(patch.costTiers)) {
    const prev = JSON.stringify(unit.costTiers);
    const next = JSON.stringify(patch.costTiers);
    if (prev !== next) {
      logChanges.push(`${unit.name}: costTiers updated -> ${patch.costTiers.map((t) => `${t.models}m:${t.cost}pts`).join(', ')}`);
      unit.costTiers = patch.costTiers;
      if (patch.baseCost === undefined && patch.costTiers.length > 0) {
        unit.baseCost = patch.costTiers[0].cost;
      }
      modified = true;
    }
  }

  if (Array.isArray(patch.duplicatePenalties)) {
    const prev = JSON.stringify(unit.duplicatePenalties || []);
    const next = JSON.stringify(patch.duplicatePenalties);
    if (prev !== next) {
      logChanges.push(
        `${unit.name}: duplicatePenalties -> ${
          patch.duplicatePenalties.length
            ? patch.duplicatePenalties.map((d) => `>${d.afterCount}:+${d.penalty}`).join(', ')
            : 'none'
        }`
      );
      if (patch.duplicatePenalties.length > 0) {
        unit.duplicatePenalties = patch.duplicatePenalties;
      } else {
        delete unit.duplicatePenalties;
      }
      modified = true;
    }
  }

  if (patch.stats && unit.stats) {
    for (const [statKey, val] of Object.entries(patch.stats)) {
      if (unit.stats[statKey] !== val) {
        logChanges.push(`${unit.name}: ${statKey} ${unit.stats[statKey]} -> ${val}`);
        unit.stats[statKey] = val;
        modified = true;
      }
    }
  }

  if (Array.isArray(patch.addKeywords)) {
    unit.keywords = unit.keywords || [];
    unit.categories = unit.categories || [];
    for (const kw of patch.addKeywords) {
      if (!unit.keywords.some((k) => norm(k) === norm(kw))) {
        unit.keywords.push(kw);
        modified = true;
      }
      if (!unit.categories.some((k) => norm(k) === norm(kw))) {
        unit.categories.push(kw);
        modified = true;
      }
    }
  }

  if (Array.isArray(patch.removeKeywords)) {
    const rmSet = new Set(patch.removeKeywords.map(norm));
    const beforeLen = (unit.keywords || []).length;
    unit.keywords = (unit.keywords || []).filter((k) => !rmSet.has(norm(k)));
    unit.categories = (unit.categories || []).filter((k) => !rmSet.has(norm(k)));
    if (unit.keywords.length !== beforeLen) modified = true;
  }

  if (Array.isArray(patch.abilities)) {
    unit.abilities = unit.abilities || [];
    for (const abPatch of patch.abilities) {
      if (abPatch.remove) {
        const before = unit.abilities.length;
        unit.abilities = unit.abilities.filter((a) => norm(a.name) !== norm(abPatch.name));
        if (unit.abilities.length !== before) {
          logChanges.push(`${unit.name}: removed ability "${abPatch.name}"`);
          modified = true;
        }
        continue;
      }
      const existing = unit.abilities.find(
        (a) => norm(a.name) === norm(abPatch.name) || (abPatch.newName && norm(a.name) === norm(abPatch.newName))
      );
      if (existing) {
        if (abPatch.newName && existing.name !== abPatch.newName) {
          existing.name = abPatch.newName;
          modified = true;
        }
        if (abPatch.description !== undefined && existing.description !== abPatch.description) {
          existing.description = abPatch.description;
          logChanges.push(`${unit.name}: updated ability "${existing.name}"`);
          modified = true;
        }
      } else if (abPatch.description !== undefined) {
        unit.abilities.push({ name: abPatch.newName || abPatch.name, description: abPatch.description });
        logChanges.push(`${unit.name}: added ability "${abPatch.newName || abPatch.name}"`);
        modified = true;
      }
      // Also sync matching ability profiles inside wargearGroups
      for (const grp of unit.wargearGroups || []) {
        for (const opt of grp.options || []) {
          for (const p of opt.profiles || []) {
            if (p.type === 'ability' && norm(p.name) === norm(abPatch.name) && abPatch.description !== undefined) {
              p.description = abPatch.description;
              modified = true;
            }
          }
        }
      }
    }
  }

  const patchWeaponList = (arrKey, profileType, wPatches) => {
    if (!Array.isArray(wPatches)) return;
    unit[arrKey] = unit[arrKey] || [];
    for (const wp of wPatches) {
      const targetNorm = norm(wp.name);
      const matches = unit[arrKey].filter((w) => norm(w.name) === targetNorm);
      for (const w of matches) {
        if (applyWeaponUpdate(w, wp)) {
          logChanges.push(`${unit.name}: updated ${profileType} "${w.name}"`);
          modified = true;
        }
      }
      // Also update matching profiles inside wargearGroups so equippedStats.ts & BattleSim stay in sync!
      for (const grp of unit.wargearGroups || []) {
        for (const opt of grp.options || []) {
          for (const p of opt.profiles || []) {
            if (p.type === profileType && norm(p.name) === targetNorm) {
              if (applyWeaponUpdate(p, wp)) modified = true;
            }
          }
        }
      }
      if (matches.length === 0 && wp.addIfMissing) {
        const newW = {
          name: wp.name,
          range: wp.range || (profileType === 'melee' ? 'Melee' : '24"'),
          A: wp.A || '1',
          ...(profileType === 'melee' ? { WS: wp.WS || '3+' } : { BS: wp.BS || '3+' }),
          S: wp.S || '4',
          AP: wp.AP || '0',
          D: wp.D || '1',
          keywords: wp.keywords || ''
        };
        unit[arrKey].push(newW);
        logChanges.push(`${unit.name}: added ${profileType} "${wp.name}"`);
        modified = true;
      }
    }
  };

  patchWeaponList('rangedWeapons', 'ranged', patch.rangedWeapons);
  patchWeaponList('meleeWeapons', 'melee', patch.meleeWeapons);

  if (Array.isArray(patch.wargearOptionPts)) {
    for (const optPatch of patch.wargearOptionPts) {
      for (const grp of unit.wargearGroups || []) {
        for (const opt of grp.options || []) {
          if (norm(opt.name) === norm(optPatch.optionName) && opt.pts !== optPatch.pts) {
            logChanges.push(`${unit.name}: wargear "${opt.name}" pts ${opt.pts || 0} -> ${optPatch.pts}`);
            opt.pts = optPatch.pts;
            modified = true;
          }
        }
      }
    }
  }

  return modified;
}

function applyAllPatches() {
  if (!fs.existsSync(PATCHES_DIR)) {
    return { patchFiles: 0, filesUpdated: 0, changes: [] };
  }

  const patchFiles = fs
    .readdirSync(PATCHES_DIR)
    .filter((f) => f.endsWith('.json') && !f.endsWith('.disabled.json'))
    .sort();

  if (patchFiles.length === 0) {
    return { patchFiles: 0, filesUpdated: 0, changes: [] };
  }

  const patches = patchFiles.map((f) => ({
    file: f,
    data: JSON.parse(fs.readFileSync(path.join(PATCHES_DIR, f), 'utf8'))
  }));

  const primaryDir = FACTION_DIRS.find((d) => fs.existsSync(d));
  if (!primaryDir) {
    throw new Error('No indexed faction directories found. Run npm run index-data first.');
  }

  const factionFiles = fs.readdirSync(primaryDir).filter((f) => f.endsWith('.json'));
  let filesUpdated = 0;
  const allChanges = [];

  // Collect canonical armyRule descriptions from all patches so unit-embedded copies stay in sync globally
  const globalArmyRuleDescriptions = new Map();
  for (const { data: patchDoc } of patches) {
    for (const rule of patchDoc.armyRules || []) {
      if (rule.description !== undefined && norm(rule.name) !== 'strategic commander') {
        globalArmyRuleDescriptions.set(norm(rule.name), rule.description);
      }
    }
  }

  const loadedFactions = [];

  for (const fFile of factionFiles) {
    const raw = fs.readFileSync(path.join(primaryDir, fFile), 'utf8');
    const factionJson = JSON.parse(raw);
    const fMeta = factionJson.faction || { id: fFile.replace(/\.json$/, ''), name: fFile };
    let factionModified = false;

    // Sync updated army rules into unit-embedded abilities across all factions (including allied units)
    if (globalArmyRuleDescriptions.size > 0) {
      for (const u of factionJson.units || []) {
        for (const ab of u.abilities || []) {
          const canonical = globalArmyRuleDescriptions.get(norm(ab.name));
          if (canonical !== undefined && ab.description !== canonical) {
            ab.description = canonical;
            factionModified = true;
          }
        }
      }
    }

    for (const { data: patchDoc } of patches) {
      for (const rule of patchDoc.armyRules || []) {
        if (!matchesFactionSelector(fMeta, rule.factions)) continue;
        factionJson.armyRules = factionJson.armyRules || [];
        const target = factionJson.armyRules.find((r) => norm(r.name) === norm(rule.name));
        if (target && rule.description !== undefined && target.description !== rule.description) {
          target.description = rule.description;
          allChanges.push(`[${fMeta.id}] Army Rule "${target.name}" updated`);
          factionModified = true;
        } else if (!target && rule.addIfMissing && rule.description !== undefined) {
          factionJson.armyRules.push({ name: rule.name, description: rule.description });
          allChanges.push(`[${fMeta.id}] Army Rule "${rule.name}" added`);
          factionModified = true;
        }
      }

      for (const detPatch of patchDoc.detachments || []) {
        if (!matchesFactionSelector(fMeta, detPatch.factions)) continue;
        const det = (factionJson.detachments || []).find((d) => norm(d.name) === norm(detPatch.name));
        if (!det) continue;
        if (detPatch.dpCost !== undefined && det.dpCost !== detPatch.dpCost) {
          allChanges.push(`[${fMeta.id}] Detachment "${det.name}" DP ${det.dpCost} -> ${detPatch.dpCost}`);
          det.dpCost = detPatch.dpCost;
          factionModified = true;
        }
        for (const rPatch of detPatch.rules || []) {
          const dr = (det.rules || []).find((r) => norm(r.name) === norm(rPatch.name));
          if (dr) {
            if (rPatch.newName && dr.name !== rPatch.newName) {
              allChanges.push(`[${fMeta.id}] Detachment "${det.name}" rule renamed "${dr.name}" -> "${rPatch.newName}"`);
              dr.name = rPatch.newName;
              factionModified = true;
            }
            if (rPatch.description !== undefined && dr.description !== rPatch.description) {
              dr.description = rPatch.description;
              allChanges.push(`[${fMeta.id}] Detachment "${det.name}" rule "${dr.name}" updated`);
              factionModified = true;
            }
          } else if (rPatch.addIfMissing && rPatch.description !== undefined) {
            det.rules = det.rules || [];
            det.rules.push({ name: rPatch.newName || rPatch.name, description: rPatch.description });
            allChanges.push(`[${fMeta.id}] Detachment "${det.name}" rule "${rPatch.newName || rPatch.name}" added`);
            factionModified = true;
          }
        }
      }

      for (const enhPatch of patchDoc.enhancements || []) {
        if (!matchesFactionSelector(fMeta, enhPatch.factions)) continue;
        const enh = (factionJson.enhancements || []).find(
          (e) =>
            (norm(e.name) === norm(enhPatch.name) || (enhPatch.newName && norm(e.name) === norm(enhPatch.newName))) &&
            (!enhPatch.detachment || !e.detachment || norm(e.detachment) === norm(enhPatch.detachment))
        );
        if (!enh) continue;
        if (enhPatch.newName && enh.name !== enhPatch.newName) {
          allChanges.push(`[${fMeta.id}] Enhancement "${enh.name}"${enh.detachment ? ` (${enh.detachment})` : ''} renamed -> "${enhPatch.newName}"`);
          enh.name = enhPatch.newName;
          if (enh.profiles?.[0]) enh.profiles[0].name = enhPatch.newName;
          factionModified = true;
        }
        if (enhPatch.pts !== undefined && enh.pts !== enhPatch.pts) {
          allChanges.push(`[${fMeta.id}] Enhancement "${enh.name}"${enh.detachment ? ` (${enh.detachment})` : ''} ${enh.pts} -> ${enhPatch.pts} pts`);
          enh.pts = enhPatch.pts;
          factionModified = true;
        }
        if (enhPatch.description !== undefined && enh.description !== enhPatch.description) {
          enh.description = enhPatch.description;
          allChanges.push(`[${fMeta.id}] Enhancement "${enh.name}" description updated`);
          factionModified = true;
        }
        if (enh.profiles?.[0] && enh.description !== undefined && enh.profiles[0].description !== enh.description) {
          enh.profiles[0].description = enh.description;
          factionModified = true;
        }
      }

      for (const uPatch of patchDoc.units || []) {
        if (!matchesFactionSelector(fMeta, uPatch.factions)) continue;
        const matchingUnits = (factionJson.units || []).filter((u) => norm(u.name) === norm(uPatch.name));
        for (const u of matchingUnits) {
          const unitLogs = [];
          if (applyUnitPatch(u, uPatch, unitLogs)) {
            factionModified = true;
            for (const msg of unitLogs) allChanges.push(`[${fMeta.id}] ${msg}`);
          }
        }
      }
    }

    loadedFactions.push({ fFile, fMeta, factionJson, factionModified });
  }

  // Pass 2: Sync all allied unit copies (u.isAllied === true) from their canonical home datasheet by ID
  const canonicalById = new Map();
  for (const { factionJson } of loadedFactions) {
    for (const u of factionJson.units || []) {
      if (!u.isAllied && u.id && !canonicalById.has(u.id)) {
        canonicalById.set(u.id, u);
      }
    }
  }

  const ALLIED_SYNC_FIELDS = [
    'baseCost',
    'costTiers',
    'duplicatePenalties',
    'stats',
    'keywords',
    'categories',
    'abilities',
    'rangedWeapons',
    'meleeWeapons',
    'wargearGroups'
  ];

  for (const entry of loadedFactions) {
    let alliedSyncedCount = 0;
    for (const u of entry.factionJson.units || []) {
      if (!u.isAllied || !u.id) continue;
      const canon = canonicalById.get(u.id);
      if (!canon) continue;
      let uChanged = false;
      for (const field of ALLIED_SYNC_FIELDS) {
        const nextVal = canon[field];
        if (nextVal === undefined) {
          if (u[field] !== undefined) {
            delete u[field];
            uChanged = true;
          }
        } else if (JSON.stringify(u[field]) !== JSON.stringify(nextVal)) {
          u[field] = JSON.parse(JSON.stringify(nextVal));
          uChanged = true;
        }
      }
      if (uChanged) {
        entry.factionModified = true;
        alliedSyncedCount++;
      }
    }
    if (alliedSyncedCount > 0) {
      allChanges.push(`[${entry.fMeta.id}] Synced ${alliedSyncedCount} allied unit datasheet(s) from canonical home faction`);
    }

    if (entry.factionModified) {
      const outStr = JSON.stringify(entry.factionJson, null, 2);
      for (const dir of FACTION_DIRS) {
        if (fs.existsSync(dir)) {
          fs.writeFileSync(path.join(dir, entry.fFile), outStr, 'utf8');
        }
      }
      filesUpdated++;
    }
  }

  // Apply stratagem patches to client/src/data/stratagems_data.json
  if (fs.existsSync(STRATAGEMS_FILE)) {
    const stratData = JSON.parse(fs.readFileSync(STRATAGEMS_FILE, 'utf8'));
    let stratModified = false;

    for (const { data: patchDoc } of patches) {
      for (const sp of patchDoc.stratagems || []) {
        const isCore = sp.scope === 'core' || !sp.detachment;
        let list;
        let detKey = null;
        if (isCore) {
          stratData.coreStratagems = stratData.coreStratagems || [];
          list = stratData.coreStratagems;
        } else {
          stratData.detachmentStratagems = stratData.detachmentStratagems || {};
          detKey = norm(sp.detachment);
          if (!stratData.detachmentStratagems[detKey]) {
            if (!sp.addIfMissing) continue;
            stratData.detachmentStratagems[detKey] = [];
          }
          list = stratData.detachmentStratagems[detKey];
        }

        const existing = list.find(
          (s) => norm(s.name) === norm(sp.name) || (sp.newName && norm(s.name) === norm(sp.newName))
        );

        if (existing) {
          let changed = false;
          if (sp.newName && existing.name !== sp.newName) {
            allChanges.push(`[stratagems:${detKey || 'core'}] Renamed "${existing.name}" -> "${sp.newName}"`);
            existing.name = sp.newName;
            changed = true;
          }
          for (const field of ['cp', 'turn', 'phase', 'category', 'description', 'detachment']) {
            if (sp[field] !== undefined && existing[field] !== sp[field]) {
              existing[field] = sp[field];
              changed = true;
            }
          }
          if (changed) {
            allChanges.push(`[stratagems:${detKey || 'core'}] Updated "${existing.name}" (${existing.cp}CP)`);
            stratModified = true;
          }
        } else if (sp.addIfMissing) {
          const newEntry = {
            id: sp.id || `patch-${detKey || 'core'}-${norm(sp.newName || sp.name).replace(/[^a-z0-9]+/g, '-')}`,
            name: sp.newName || sp.name,
            cp: sp.cp !== undefined ? sp.cp : 1,
            turn: sp.turn || 'your',
            phase: sp.phase || 'Any',
            category: sp.category || sp.detachment || 'Detachment',
            description: sp.description || '',
            ...(detKey ? { detachment: sp.detachment } : {})
          };
          list.push(newEntry);
          allChanges.push(`[stratagems:${detKey || 'core'}] Added "${newEntry.name}" (${newEntry.cp}CP)`);
          stratModified = true;
        }
      }
    }

    if (stratModified) {
      fs.writeFileSync(STRATAGEMS_FILE, JSON.stringify(stratData, null, 2), 'utf8');
      filesUpdated++;
    }
  }

  return { patchFiles: patchFiles.length, filesUpdated, changes: allChanges };
}

if (require.main === module) {
  const res = applyAllPatches();
  console.log(`Applied ${res.patchFiles} patch file(s) across ${res.filesUpdated} faction file(s) (${res.changes.length} change(s)).`);
  if (res.changes.length > 0) {
    console.log(res.changes.slice(0, 60).join('\n'));
    if (res.changes.length > 60) console.log(`... and ${res.changes.length - 60} more.`);
  }
}

module.exports = { applyAllPatches };
