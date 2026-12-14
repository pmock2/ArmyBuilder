import { loadAllRosters } from './storage';
import { computeGameTotals, loadActivePlayNowGame, loadAllSavedGames } from './playNowStorage';
import { isBackroomsTriggerName } from './backroomsCorruption';

export interface BackroomsWallMemory {
  lines: string[];
  subtext?: string;
  style: 'charcoal' | 'blood' | 'scratch';
}

function truncateLine(text: string, maxLen = 22): string {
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
 * Harvests real memories from the user's app storage (saved army lists, Warlords,
 * recent Play Now games, wins/losses, opponent names, factions, unfinished games)
 * to scrawl hauntingly on the damp yellow Backrooms walls.
 */
export function collectBackroomsMemories(maxCount = 8): BackroomsWallMemory[] {
  const personal: BackroomsWallMemory[] = [];

  try {
    // 1. Saved Army Rosters & Warlords
    const rosters = loadAllRosters().filter((r) => r.name && !isBackroomsTriggerName(r.name));
    if (rosters.length > 0) {
      const pickedRosters = shuffle(rosters).slice(0, 3);
      pickedRosters.forEach((r, idx) => {
        const name = truncateLine(r.name.toUpperCase(), 20);
        if (idx === 0) {
          personal.push({
            lines: ['WHERE IS', `"${name}"?`],
            subtext: `${r.factionName || 'lost in the dark'}`,
            style: 'charcoal'
          });
        } else if (idx === 1) {
          personal.push({
            lines: [`"${name}"`, "CAN'T SAVE YOU"],
            subtext: "it's dark in here",
            style: 'scratch'
          });
        } else {
          personal.push({
            lines: ['DO YOU REMEMBER', `"${name}"?`],
            style: 'charcoal'
          });
        }

        // Check if this roster has a Warlord unit!
        const warlord = (r.units || []).find((u) => u.isWarlord);
        if (warlord && warlord.name) {
          personal.push({
            lines: [truncateLine(warlord.name.toUpperCase(), 21), 'WAS LEFT BEHIND'],
            subtext: r.name,
            style: 'blood'
          });
        }
      });

      if (rosters.length >= 2) {
        personal.push({
          lines: [`${rosters.length} ARMIES MUSTERED`, 'NONE FOUND YOU'],
          style: 'scratch'
        });
      }
    }

    // 2. Recent Play Now Games (victories, losses, opponents, scores, factions)
    const savedGames = loadAllSavedGames();
    if (savedGames.length > 0) {
      let wins = 0;
      let losses = 0;
      let draws = 0;

      for (const g of savedGames) {
        const totals = g.finalScores || computeGameTotals(g);
        if (totals.winner === 'player') wins++;
        else if (totals.winner === 'opponent') losses++;
        else draws++;
      }

      // Personalize from the 3 most recent games
      for (const g of savedGames.slice(0, 3)) {
        const totals = g.finalScores || computeGameTotals(g);
        const oppName = truncateLine((g.opponent?.name || 'OPPONENT').toUpperCase(), 16);
        const oppFaction = truncateLine((g.opponent?.factionName || '').toUpperCase(), 20);
        const scoreStr = `${totals.playerTotal} - ${totals.opponentTotal}`;

        if (totals.winner === 'opponent') {
          personal.push({
            lines: [`YOU LOST TO ${oppName}`, `${scoreStr}... STILL HURTS`],
            subtext: oppFaction ? `vs ${oppFaction}` : 'it remembers',
            style: 'blood'
          });
        } else if (totals.winner === 'player') {
          personal.push({
            lines: [`YOU BEAT ${oppName}`, 'DID IT MATTER?'],
            subtext: `victory (${scoreStr})`,
            style: 'charcoal'
          });
        } else {
          personal.push({
            lines: [`DRAW VS ${oppName}`, `${scoreStr} — NEVER ENDED`],
            style: 'scratch'
          });
        }

        if (oppFaction && oppFaction !== 'UNKNOWN') {
          personal.push({
            lines: [oppFaction, 'IS IN THE NEXT HALL'],
            subtext: `played against ${oppName}`,
            style: 'scratch'
          });
        }

        const pName = (g.player?.name || '').trim();
        if (pName && !/^(player|player 1|you|me)$/i.test(pName)) {
          personal.push({
            lines: [`${truncateLine(pName.toUpperCase(), 18)}...`, 'TURN AROUND'],
            style: 'blood'
          });
        }
      }

      if (savedGames.length >= 2) {
        personal.push({
          lines: [`${wins} WINS. ${losses} LOSSES.`, draws > 0 ? `${draws} DRAWS. STILL DARK.` : 'STILL IN THE DARK.'],
          style: 'charcoal'
        });
      }
    }

    // 3. Unfinished active Play Now game
    const activeGame = loadActivePlayNowGame();
    if (activeGame && activeGame.opponent) {
      const opp = truncateLine((activeGame.opponent.name || 'THEM').toUpperCase(), 16);
      personal.push({
        lines: [`ROUND ${activeGame.currentRound || 1} VS ${opp}`, 'NEVER FINISHED'],
        subtext: 'they are still waiting',
        style: 'blood'
      });
    }
  } catch {
    // Ignore storage parse failures gracefully
  }

  // Always include 2-3 eerie Backrooms & diegetic audio clues mixed with personal memories
  const classic: BackroomsWallMemory[] = [
    {
      lines: ["IT'S DARK IN HERE", "it's dark in here"],
      subtext: 'follow the sound',
      style: 'blood'
    },
    {
      lines: ['IF IT GOES QUIET', 'TURN AROUND'],
      subtext: 'wrong way',
      style: 'scratch'
    },
    {
      lines: ['LISTEN TO THE', 'WHISPERS'],
      subtext: 'they know the way out',
      style: 'charcoal'
    },
    {
      lines: ["DON'T LOOK BACK", 'KEEP WALKING'],
      style: 'scratch'
    }
  ];

  // Deduplicate by primary line and build final diverse pool
  const seen = new Set<string>();
  const uniquePersonal = shuffle(personal).filter((m) => {
    const key = m.lines.join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // Prioritize personal memories (up to maxCount - 2) + 2 classic clues so the player always sees their own history AND the audio clue
  const targetPersonal = Math.min(uniquePersonal.length, Math.max(0, maxCount - 2));
  const picked = [
    ...uniquePersonal.slice(0, targetPersonal),
    ...classic.slice(0, Math.max(2, maxCount - targetPersonal))
  ];

  return shuffle(picked).slice(0, maxCount);
}
