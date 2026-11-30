export type PaintStatus = 'unprimed' | 'primed' | 'based' | 'unfinished' | 'finished';

export type PaintBreakdown = Record<PaintStatus, number>;

export const PAINT_STATUS_STEPS: {
  id: PaintStatus;
  label: string;
}[] = [
  { id: 'unprimed', label: 'Unprimed' },
  { id: 'primed', label: 'Primed' },
  { id: 'based', label: 'Based' },
  { id: 'unfinished', label: 'Unfinished' },
  { id: 'finished', label: 'Finished' }
];

export const PAINT_STATUS_ORDER: PaintStatus[] = [
  'unprimed',
  'primed',
  'based',
  'unfinished',
  'finished'
];

export interface OwnedUnitEntry {
  datasheetId: string;
  name: string;
  role: string;
  modelsCount: number;
  minModels: number;
  maxModels: number;
  baseCost: number;
  paintStatus?: PaintStatus;
  paintBreakdown?: PaintBreakdown;
}

export function createEmptyPaintBreakdown(): PaintBreakdown {
  return {
    unprimed: 0,
    primed: 0,
    based: 0,
    unfinished: 0,
    finished: 0
  };
}

export function createUniformPaintBreakdown(
  status: PaintStatus,
  count: number
): PaintBreakdown {
  const breakdown = createEmptyPaintBreakdown();
  breakdown[status] = Math.max(0, Math.floor(count));
  return breakdown;
}

export function isValidPaintStatus(value: unknown): value is PaintStatus {
  return typeof value === 'string' && PAINT_STATUS_ORDER.includes(value as PaintStatus);
}

export function getUnitPaintBreakdown(unit: OwnedUnitEntry): PaintBreakdown {
  const total = Math.max(0, Math.floor(unit.modelsCount || 0));
  if (total === 0) return createEmptyPaintBreakdown();

  if (unit.paintBreakdown && typeof unit.paintBreakdown === 'object') {
    const normalized = createEmptyPaintBreakdown();
    let sum = 0;
    for (const step of PAINT_STATUS_ORDER) {
      const raw = Number(unit.paintBreakdown[step]);
      const val = Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
      normalized[step] = val;
      sum += val;
    }

    if (sum === total) {
      return normalized;
    }

    if (sum === 0 && isValidPaintStatus(unit.paintStatus)) {
      return createUniformPaintBreakdown(unit.paintStatus, total);
    }

    if (sum < total) {
      normalized.unprimed += total - sum;
      return normalized;
    }

    // sum > total: trim excess starting from unprimed -> finished
    let excess = sum - total;
    for (const step of PAINT_STATUS_ORDER) {
      if (excess <= 0) break;
      const take = Math.min(normalized[step], excess);
      normalized[step] -= take;
      excess -= take;
    }
    return normalized;
  }

  if (isValidPaintStatus(unit.paintStatus)) {
    return createUniformPaintBreakdown(unit.paintStatus, total);
  }

  return createUniformPaintBreakdown('unprimed', total);
}

export function getUnitUniformPaintStatus(
  breakdown: PaintBreakdown,
  modelsCount: number
): PaintStatus | null {
  if (modelsCount <= 0) return 'unprimed';
  const activeSteps = PAINT_STATUS_ORDER.filter((step) => breakdown[step] > 0);
  if (activeSteps.length === 1) return activeSteps[0];
  if (activeSteps.length === 0) return 'unprimed';
  return null;
}

export function setUnitUniformPaintStatus(
  unit: OwnedUnitEntry,
  status: PaintStatus
): OwnedUnitEntry {
  const count = Math.max(0, Math.floor(unit.modelsCount || 0));
  return {
    ...unit,
    paintStatus: status,
    paintBreakdown: createUniformPaintBreakdown(status, count)
  };
}

export function adjustUnitModelCountWithPaint(
  unit: OwnedUnitEntry,
  nextCount: number
): OwnedUnitEntry {
  const clamped = Math.max(0, Math.floor(nextCount));
  const prevCount = Math.max(0, Math.floor(unit.modelsCount || 0));
  const current = getUnitPaintBreakdown(unit);
  const uniform = getUnitUniformPaintStatus(current, prevCount);

  if (clamped === 0) {
    return {
      ...unit,
      modelsCount: 0,
      paintStatus: uniform || (isValidPaintStatus(unit.paintStatus) ? unit.paintStatus : 'unprimed'),
      paintBreakdown: createEmptyPaintBreakdown()
    };
  }

  if (uniform !== null && prevCount > 0) {
    return {
      ...unit,
      modelsCount: clamped,
      paintStatus: uniform,
      paintBreakdown: createUniformPaintBreakdown(uniform, clamped)
    };
  }

  const nextBreakdown: PaintBreakdown = { ...current };
  if (clamped > prevCount) {
    nextBreakdown.unprimed += clamped - prevCount;
  } else if (clamped < prevCount) {
    let toRemove = prevCount - clamped;
    for (const step of PAINT_STATUS_ORDER) {
      if (toRemove <= 0) break;
      const take = Math.min(nextBreakdown[step], toRemove);
      nextBreakdown[step] -= take;
      toRemove -= take;
    }
  }

  const nextUniform = getUnitUniformPaintStatus(nextBreakdown, clamped);
  return {
    ...unit,
    modelsCount: clamped,
    paintStatus: nextUniform || (isValidPaintStatus(unit.paintStatus) ? unit.paintStatus : 'unprimed'),
    paintBreakdown: nextBreakdown
  };
}

export function adjustUnitPaintStepCount(
  unit: OwnedUnitEntry,
  step: PaintStatus,
  delta: 1 | -1
): OwnedUnitEntry {
  const total = Math.max(0, Math.floor(unit.modelsCount || 0));
  if (total === 0) return unit;

  const breakdown: PaintBreakdown = { ...getUnitPaintBreakdown(unit) };
  const stepIdx = PAINT_STATUS_ORDER.indexOf(step);

  if (delta === 1) {
    if (breakdown[step] >= total) return unit;
    let donor: PaintStatus | null = null;
    // Prefer taking from the nearest earlier stage
    for (let i = stepIdx - 1; i >= 0; i--) {
      const candidate = PAINT_STATUS_ORDER[i];
      if (breakdown[candidate] > 0) {
        donor = candidate;
        break;
      }
    }
    // Otherwise take from the nearest later stage
    if (!donor) {
      for (let i = stepIdx + 1; i < PAINT_STATUS_ORDER.length; i++) {
        const candidate = PAINT_STATUS_ORDER[i];
        if (breakdown[candidate] > 0) {
          donor = candidate;
          break;
        }
      }
    }
    if (!donor) return unit;
    breakdown[donor] -= 1;
    breakdown[step] += 1;
  } else {
    if (stepIdx <= 0 || breakdown[step] <= 0) return unit;
    const prevStep = PAINT_STATUS_ORDER[stepIdx - 1];
    breakdown[step] -= 1;
    breakdown[prevStep] += 1;
  }

  const uniform = getUnitUniformPaintStatus(breakdown, total);
  return {
    ...unit,
    paintStatus: uniform || (isValidPaintStatus(unit.paintStatus) ? unit.paintStatus : step),
    paintBreakdown: breakdown
  };
}

export interface OwnedFactionInventory {
  factionId: string;
  factionName: string;
  units: OwnedUnitEntry[];
  updatedAt: string;
}

const OWNED_MODELS_KEY = 'wh40k_11e_owned_models';

export function loadAllOwnedModels(): Record<string, OwnedFactionInventory> {
  try {
    const raw = localStorage.getItem(OWNED_MODELS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    console.error('Failed to load owned models from localStorage:', err);
    return {};
  }
}

export function saveOwnedFaction(
  inventory: OwnedFactionInventory
): Record<string, OwnedFactionInventory> {
  const all = loadAllOwnedModels();
  const next = {
    ...all,
    [inventory.factionId]: {
      ...inventory,
      updatedAt: new Date().toISOString()
    }
  };
  try {
    localStorage.setItem(OWNED_MODELS_KEY, JSON.stringify(next));
  } catch (err) {
    console.error('Failed to save owned models to localStorage:', err);
  }
  return next;
}

export function deleteOwnedFaction(
  factionId: string
): Record<string, OwnedFactionInventory> {
  const all = loadAllOwnedModels();
  const next = { ...all };
  delete next[factionId];
  try {
    localStorage.setItem(OWNED_MODELS_KEY, JSON.stringify(next));
  } catch (err) {
    console.error('Failed to delete owned faction from localStorage:', err);
  }
  return next;
}

export function getOwnedModelsForFaction(factionId: string): OwnedUnitEntry[] {
  const all = loadAllOwnedModels();
  return all[factionId]?.units || [];
}

export function getTotalOwnedModelsCount(
  all?: Record<string, OwnedFactionInventory>
): number {
  const data = all || loadAllOwnedModels();
  return Object.values(data).reduce(
    (sum, fac) => sum + fac.units.reduce((uSum, u) => uSum + (u.modelsCount || 0), 0),
    0
  );
}

export function hasAnyOwnedModels(): boolean {
  return getTotalOwnedModelsCount() > 0;
}
