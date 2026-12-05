import { ArmyRoster } from './roster';

export type ForceDispositionId =
  | 'TakeAndHold'
  | 'PurgeTheFoe'
  | 'Disruption'
  | 'Reconnaissance'
  | 'PriorityAssets';

export interface DispositionDef {
  id: ForceDispositionId;
  name: string;
  icon: string;
  description: string;
}

export interface PrimaryScoringControl {
  id: string;
  label: string;
  shortRule: string;
  timing: 'r1' | 'r1_r2' | 'any' | 'r2_plus' | 'r2_r3' | 'r2_r4' | 'r4_plus' | 'end_of_battle';
  whenLabel: string;
  type: 'toggle' | 'counter' | 'choice';
  vp?: number; // for toggle or per-step counter
  maxCount?: number; // for counter
  dependsOn?: string; // parent controlId for cumulative bonuses (caps counter / requires parent toggle)
  options?: { label: string; vp: number }[]; // for choice
}

export interface PrimaryMissionRuleSpec {
  id: string;
  shortSummary: string;
  specialNote?: string;
  objectiveAction?: {
    name: string;
    summary: string;
  };
  controls: PrimaryScoringControl[];
}

export interface SecondaryScoringOption {
  label: string;
  vp: number;
}

export interface SecondaryMissionRuleSpec {
  id: string;
  shortSummary: string;
  whenLabel: string;
  round1Rule?: 'mandatory-redraw' | 'optional-redraw';
  isFixedEligible?: boolean;
  conflictWith?: string | null;
  tacticalOptions: SecondaryScoringOption[];
  fixedOptions?: SecondaryScoringOption[];
}

export interface MissionDeckPrimary {
  index: number;
  id: string;
  name: string;
  playerDisposition: ForceDispositionId;
  opponentDisposition: ForceDispositionId;
  fluff: string;
  fullText: string;
  hasObjectiveAction: boolean;
}

export interface MissionDeckDeployment {
  index: number;
  id: string;
  name: string;
  image: string;
}

export interface MissionDeckLayout {
  id: string;
  number: number;
  pairKey: string;
  dispositions: [ForceDispositionId, ForceDispositionId];
  letter: 'A' | 'B' | 'C';
  name: string;
  fileName: string;
  image: string;
}

export interface MissionDeckSecondary {
  index: number;
  id: string;
  name: string;
  fluff: string;
  fullText: string;
  isFixedEligible: boolean;
  noRound1: boolean;
  conflictWith: string | null;
}

export interface MissionDeckTwist {
  index: number;
  id: string;
  name: string;
  fullText: string;
}

export interface MissionDeckData {
  edition: string;
  name: string;
  generatedAt: string;
  dispositions: DispositionDef[];
  primaryMissionMatrix: {
    playerDisposition: ForceDispositionId;
    opponentDisposition: ForceDispositionId;
    missionIndex: number;
    missionId: string;
    missionName: string;
  }[];
  primaryMissions: MissionDeckPrimary[];
  deployments: MissionDeckDeployment[];
  layouts: MissionDeckLayout[];
  secondaryMissions: MissionDeckSecondary[];
  twists: MissionDeckTwist[];
}

export type PlayerSide = 'player' | 'opponent';
export type SecondaryMode = 'tactical' | 'fixed';

export interface ActiveSecondaryEntry {
  secondaryId: string;
  scoredVp: number; // VP scored on this card in the current round (0 if not scored yet)
  achieved?: boolean; // tactical achieved & discarded
}

export interface RoundPlayerScore {
  primaryValues: Record<string, number>; // controlId -> value (0/1 for toggle, count for counter, option index for choice)
  primaryVpRaw: number;
  primaryVpCapped: number; // capped at 15 per round
  secondaryMode: SecondaryMode;
  activeSecondaries: ActiveSecondaryEntry[];
  secondaryVpRaw: number;
  secondaryVpCapped: number; // capped at 15 per round
  cpEnd: number;
}

export interface PlayerGameConfig {
  side: PlayerSide;
  name: string;
  rosterId: string | null;
  rosterName: string;
  factionName: string;
  rosterSnapshot?: ArmyRoster | null;
  partnerName?: string;
  partnerRosterId?: string | null;
  partnerRosterName?: string;
  partnerFactionName?: string;
  disposition: ForceDispositionId;
  primaryMissionId: string;
  battleReady: boolean;
  trackCp: boolean;
  secondaryMode: SecondaryMode;
  fixedSecondaryIds: string[];
  // Tactical deck state
  remainingDeckIds: string[];
  discardedIds: string[];
  currentCp: number;
}

export interface RoundPhoto {
  round: number;
  dataUrl: string;
  capturedAt: string;
}

export interface LiveGameSyncMeta {
  roomCode: string;
  role: 'host' | 'guest';
}

export interface SavedGame {
  id: string;
  status: 'in-progress' | 'completed';
  isDoubles?: boolean;
  createdAt: string;
  startedAt?: string;
  updatedAt: string;
  completedAt?: string;
  durationSeconds?: number;
  endedEarlyRound?: number;
  currentRound: number; // 1..5
  deploymentId: string;
  layoutId: string;
  twistId?: string | null;
  defender: PlayerSide;
  goesFirst: PlayerSide;
  photoReminderEnabled: boolean;
  player: PlayerGameConfig;
  opponent: PlayerGameConfig;
  rounds: Record<number, { player: RoundPlayerScore; opponent: RoundPlayerScore }>;
  photos: RoundPhoto[];
  liveSync?: LiveGameSyncMeta;
  // Cached totals for fast past-games display
  finalScores?: {
    playerPrimary: number;
    playerSecondary: number;
    playerBattleReady: number;
    playerTotal: number;
    opponentPrimary: number;
    opponentSecondary: number;
    opponentBattleReady: number;
    opponentTotal: number;
    winner: PlayerSide | 'draw';
  };
}
