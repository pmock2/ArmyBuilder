import { Datasheet } from '../types/roster';

/**
 * Builds a Google Images search query for a Warhammer 40k unit,
 * including its chapter/sub-faction (e.g., "Ultramarines Captain") when applicable.
 */
export function buildUnitImageSearchQuery(
  unit: Datasheet,
  factionName?: string | null,
  subFactionName?: string | null
): string {
  const cleanUnitName = unit.name.replace(/\s*\[Legends\]\s*/gi, ' ').trim();

  // Allied units (e.g. Agents of the Imperium, Imperial Knights) should not be
  // prefixed with the host army's chapter/sub-faction name.
  const qualifier = unit.isAllied
    ? unit.factionKeywords?.[0]?.trim() || ''
    : (subFactionName || factionName || unit.factionKeywords?.[0] || '').trim();

  const normalizedUnit = cleanUnitName.toLowerCase();
  const normalizedQualifier = qualifier.toLowerCase();

  const parts: string[] = ['Warhammer 40k'];
  if (qualifier && !normalizedUnit.includes(normalizedQualifier)) {
    parts.push(qualifier);
  }
  parts.push(cleanUnitName);

  return parts.join(' ');
}

export function buildUnitGoogleImagesUrl(
  unit: Datasheet,
  factionName?: string | null,
  subFactionName?: string | null
): string {
  const query = buildUnitImageSearchQuery(unit, factionName, subFactionName);
  return `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(query)}`;
}
