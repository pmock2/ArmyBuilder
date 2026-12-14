import { loadAllRosters } from './storage';
import { computeGameTotals, loadActivePlayNowGame, loadAllSavedGames } from './playNowStorage';
import { isBackroomsTriggerName } from './backroomsCorruption';

export interface BackroomsWallMemory {
  lines: string[];
  /** Dead-end messages are placed specifically on dead-end terminal walls */
  isDeadEnd?: boolean;
  style: 'pencil' | 'charcoal' | 'stain';
}

function cleanShort(text: string, maxLen = 20): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trim()}…`;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Crafts subtle, unsettling, oblique wall notes derived from the app's local memory
 * (without clumsily announcing them). Separates dead-end messages from rare corridor whispers.
 */
export function collectBackroomsMemories(): {
  deadEndMessages: BackroomsWallMemory[];
  corridorMessages: BackroomsWallMemory[];
} {
  const deadEndPersonal: BackroomsWallMemory[] = [];
  const corridorPersonal: BackroomsWallMemory[] = [];

  try {
    const rosters = loadAllRosters().filter((r) => r.name && !isBackroomsTriggerName(r.name));
    const savedGames = loadAllSavedGames();
    const activeGame = loadActivePlayNowGame();

    // Subtle references to saved lists & warlords
    if (rosters.length > 0) {
      const picked = shuffle(rosters).slice(0, 2);
      const first = picked[0];
      if (first) {
        const listName = cleanShort(first.name, 22).toLowerCase();
        corridorPersonal.push({
          lines: [`did you leave "${listName}"`, 'on the table?'],
          style: 'pencil'
        });

        const warlord = (first.units || []).find((u) => u.isWarlord);
        if (warlord?.name) {
          const wl = cleanShort(warlord.name, 22).toLowerCase();
          corridorPersonal.push({
            lines: [`${wl} went left.`, 'don’t follow.'],
            style: 'charcoal'
          });
        }
      }

      if (rosters.length >= 3) {
        deadEndPersonal.push({
          lines: [`${rosters.length} lists.`, 'none of them lead out.'],
          isDeadEnd: true,
          style: 'pencil'
        });
      }
    }

    // Subtle references to recent games, scores, opponents, and wins/losses
    if (savedGames.length > 0) {
      let losses = 0;
      let wins = 0;
      for (const g of savedGames) {
        const t = g.finalScores || computeGameTotals(g);
        if (t.winner === 'player') wins++;
        else if (t.winner === 'opponent') losses++;
      }

      const latest = savedGames[0];
      const latestTotals = latest.finalScores || computeGameTotals(latest);
      const rawOpp = (latest.opponent?.name || '').trim();
      const hasRealOpp = rawOpp && !/^(opponent|player 2|enemy)$/i.test(rawOpp);
      const opp = cleanShort(rawOpp, 16).toLowerCase();
      const oppFaction = cleanShort((latest.opponent?.factionName || '').trim(), 20).toLowerCase();

      if (latestTotals.winner === 'opponent') {
        // Just the raw score — super subtle and creepy!
        corridorPersonal.push({
          lines: [`${latestTotals.playerTotal} to ${latestTotals.opponentTotal}.`, 'you still think about it.'],
          style: 'stain'
        });
        if (hasRealOpp) {
          deadEndPersonal.push({
            lines: [`${opp} already left.`, 'why are you still here?'],
            isDeadEnd: true,
            style: 'charcoal'
          });
        }
      } else if (latestTotals.winner === 'player') {
        if (hasRealOpp) {
          corridorPersonal.push({
            lines: [`you beat ${opp}.`, 'the lights still went out.'],
            style: 'pencil'
          });
        } else {
          corridorPersonal.push({
            lines: [`${latestTotals.playerTotal} points.`, 'it didn’t help.'],
            style: 'pencil'
          });
        }
      }

      if (oppFaction && oppFaction !== 'unknown') {
        corridorPersonal.push({
          lines: [`something from ${oppFaction}`, 'is in the next room.'],
          style: 'charcoal'
        });
      }

      const rawPlayer = (latest.player?.name || '').trim();
      if (rawPlayer && !/^(player|player 1|you|me)$/i.test(rawPlayer)) {
        deadEndPersonal.push({
          lines: [`wrong way, ${cleanShort(rawPlayer, 14).toLowerCase()}.`],
          isDeadEnd: true,
          style: 'stain'
        });
      }

      if (wins + losses >= 2) {
        deadEndPersonal.push({
          lines: [`${wins} won. ${losses} lost.`, 'still walking in circles.'],
          isDeadEnd: true,
          style: 'pencil'
        });
      }
    }

    if (activeGame?.opponent) {
      const round = activeGame.currentRound || 1;
      deadEndPersonal.push({
        lines: [`round ${round} never ended.`],
        isDeadEnd: true,
        style: 'stain'
      });
    }
  } catch {
    // ignore storage errors
  }

  // Clever, quiet dead-end fallbacks
  const deadEndClassic: BackroomsWallMemory[] = [
    { lines: ['it went quiet.', 'you know why.'], isDeadEnd: true, style: 'pencil' },
    { lines: ['you already checked', 'this corner.'], isDeadEnd: true, style: 'charcoal' },
    { lines: ['nothing here.', 'don’t turn around too fast.'], isDeadEnd: true, style: 'stain' }
  ];

  // Rare, subtle corridor whispers
  const corridorClassic: BackroomsWallMemory[] = [
    { lines: ['listen.', 'not to the lights.'], style: 'pencil' },
    { lines: ["it's dark in here"], style: 'stain' },
    { lines: ['keep walking.', 'it’s closer.'], style: 'charcoal' }
  ];

  const deadEndMessages = [...shuffle(deadEndPersonal).slice(0, 2), ...shuffle(deadEndClassic)].slice(0, 3);
  const corridorMessages = [...shuffle(corridorPersonal).slice(0, 2), ...shuffle(corridorClassic)].slice(0, 3);

  return { deadEndMessages, corridorMessages };
}
