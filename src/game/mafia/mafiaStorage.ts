import {
  getDefaultMafiaSettings,
  getRoleFaction,
  MAFIA_MAX_PLAYERS,
  MAFIA_MIN_PLAYERS,
  MAFIA_MATCH_SCHEMA_VERSION,
} from './mafiaEngine';
import { MafiaMatchState, MafiaPhase, MafiaPlayer, MafiaRoleId } from './mafiaTypes';

const ACTIVE_MAFIA_MATCH_KEY = 'blacksite_mafia_active_match_v1';
export const MAFIA_SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const VALID_ROLES = new Set<MafiaRoleId>([
  'citizen',
  'detective',
  'doctor',
  'mafia',
  'mafia_boss',
]);

const RESUMABLE_PHASES = new Set<MafiaPhase>([
  'opening_night',
  'night',
  'dawn',
  'discussion',
  'defense',
  'voting',
  'vote_result',
]);

export function validateAndMigrateMafiaMatch(
  raw: unknown,
  nowMs: number = Date.now()
): MafiaMatchState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }

  const obj = raw as Record<string, unknown>;
  if (typeof obj.matchId !== 'string' || !obj.matchId.trim()) return null;
  if (typeof obj.startedAtMs !== 'number' || !Number.isFinite(obj.startedAtMs)) return null;

  // Reject expired or absurd future timestamps
  if (obj.startedAtMs > nowMs + 60_000) return null;
  if (nowMs - obj.startedAtMs > MAFIA_SESSION_MAX_AGE_MS) return null;

  // Completed matches must not be resumed as active sessions
  if (obj.phase === 'ended' || obj.winner != null || obj.endedAtMs != null) {
    return null;
  }
  if (typeof obj.phase !== 'string' || !RESUMABLE_PHASES.has(obj.phase as MafiaPhase)) {
    return null;
  }

  if (!Array.isArray(obj.players)) return null;
  if (obj.players.length < MAFIA_MIN_PLAYERS || obj.players.length > MAFIA_MAX_PLAYERS) {
    return null;
  }

  const players: MafiaPlayer[] = [];
  const playerIds = new Set<string>();
  for (const item of obj.players) {
    if (!item || typeof item !== 'object') return null;
    const p = item as Record<string, unknown>;
    if (
      typeof p.id !== 'string' ||
      !p.id.trim() ||
      playerIds.has(p.id) ||
      typeof p.name !== 'string' ||
      !p.name.trim() ||
      typeof p.role !== 'string' ||
      !VALID_ROLES.has(p.role as MafiaRoleId) ||
      typeof p.isAlive !== 'boolean'
    ) {
      return null;
    }
    playerIds.add(p.id);
    const role = p.role as MafiaRoleId;
    players.push({
      id: p.id,
      name: p.name.trim(),
      avatar: typeof p.avatar === 'string' ? p.avatar : '',
      role,
      faction: getRoleFaction(role),
      isAlive: p.isAlive,
      eliminatedRound: typeof p.eliminatedRound === 'number' ? p.eliminatedRound : null,
      eliminatedAtPhase:
        p.eliminatedAtPhase === 'night' || p.eliminatedAtPhase === 'vote'
          ? p.eliminatedAtPhase
          : null,
    });
  }

  // Must have at least 1 living player
  if (!players.some((p) => p.isAlive)) return null;

  const defaults = getDefaultMafiaSettings(players.length);
  const rawSettings =
    obj.settings && typeof obj.settings === 'object'
      ? (obj.settings as Record<string, unknown>)
      : {};

  const settings = {
    mafiaCount:
      typeof rawSettings.mafiaCount === 'number' && rawSettings.mafiaCount >= 1
        ? rawSettings.mafiaCount
        : defaults.mafiaCount,
    enableDetective:
      typeof rawSettings.enableDetective === 'boolean'
        ? rawSettings.enableDetective
        : defaults.enableDetective,
    enableDoctor:
      typeof rawSettings.enableDoctor === 'boolean'
        ? rawSettings.enableDoctor
        : defaults.enableDoctor,
    enableMafiaBoss:
      typeof rawSettings.enableMafiaBoss === 'boolean'
        ? rawSettings.enableMafiaBoss
        : defaults.enableMafiaBoss,
    doctorAllowConsecutiveProtection:
      typeof rawSettings.doctorAllowConsecutiveProtection === 'boolean'
        ? rawSettings.doctorAllowConsecutiveProtection
        : defaults.doctorAllowConsecutiveProtection,
    discussionDurationSeconds:
      typeof rawSettings.discussionDurationSeconds === 'number' &&
      rawSettings.discussionDurationSeconds >= 15
        ? rawSettings.discussionDurationSeconds
        : defaults.discussionDurationSeconds,
    defenseDurationSeconds:
      typeof rawSettings.defenseDurationSeconds === 'number' &&
      rawSettings.defenseDurationSeconds >= 10
        ? rawSettings.defenseDurationSeconds
        : defaults.defenseDurationSeconds,
    votingDurationSeconds:
      typeof rawSettings.votingDurationSeconds === 'number' &&
      rawSettings.votingDurationSeconds >= 15
        ? rawSettings.votingDurationSeconds
        : defaults.votingDurationSeconds,
    enableNominationDefense:
      typeof rawSettings.enableNominationDefense === 'boolean'
        ? rawSettings.enableNominationDefense
        : defaults.enableNominationDefense,
    revealRoleOnExit:
      typeof rawSettings.revealRoleOnExit === 'boolean'
        ? rawSettings.revealRoleOnExit
        : defaults.revealRoleOnExit,
    tieRule:
      rawSettings.tieRule === 'no_elimination' || rawSettings.tieRule === 'revote'
        ? rawSettings.tieRule
        : defaults.tieRule,
    allowAbstention:
      typeof rawSettings.allowAbstention === 'boolean'
        ? rawSettings.allowAbstention
        : defaults.allowAbstention,
  };

  const rawNight =
    obj.currentNight && typeof obj.currentNight === 'object'
      ? (obj.currentNight as Record<string, unknown>)
      : null;
  if (!rawNight) return null;

  const filterValidPlayerIds = (arr: unknown): string[] =>
    Array.isArray(arr)
      ? arr.filter((id): id is string => typeof id === 'string' && playerIds.has(id))
      : [];

  const nominatedPlayerIds = filterValidPlayerIds(obj.nominatedPlayerIds);
  const rawDefenseQueue = filterValidPlayerIds(obj.defenseQueueIds);
  const defenseQueueIds =
    rawDefenseQueue.length > 0 ? rawDefenseQueue : nominatedPlayerIds;
  const rawDefenseIdx =
    typeof obj.defenseCurrentIndex === 'number' && obj.defenseCurrentIndex >= 0
      ? Math.floor(obj.defenseCurrentIndex)
      : 0;
  const defenseCurrentIndex = Math.min(rawDefenseIdx, Math.max(0, defenseQueueIds.length));

  const dayNumber =
    typeof obj.dayNumber === 'number' && Number.isInteger(obj.dayNumber) && obj.dayNumber >= 0
      ? obj.dayNumber
      : 0;
  const nightNumber =
    typeof obj.nightNumber === 'number' &&
    Number.isInteger(obj.nightNumber) &&
    obj.nightNumber >= 0
      ? obj.nightNumber
      : 0;

  const cleanPendingVotes: Record<string, string> = {};
  if (obj.pendingVotes && typeof obj.pendingVotes === 'object' && !Array.isArray(obj.pendingVotes)) {
    Object.entries(obj.pendingVotes as Record<string, unknown>).forEach(([k, v]) => {
      if (playerIds.has(k) && typeof v === 'string' && (v === 'ABSTAIN' || playerIds.has(v))) {
        cleanPendingVotes[k] = v;
      }
    });
  }

  return {
    schemaVersion: MAFIA_MATCH_SCHEMA_VERSION,
    matchId: obj.matchId.trim(),
    startedAtMs: obj.startedAtMs,
    endedAtMs: null,
    phase: obj.phase as MafiaPhase,
    roleRevealCompleted:
      typeof obj.roleRevealCompleted === 'boolean' ? obj.roleRevealCompleted : true,
    dayNumber,
    nightNumber,
    settings,
    players,
    lastDoctorTargetId:
      typeof obj.lastDoctorTargetId === 'string' && playerIds.has(obj.lastDoctorTargetId)
        ? obj.lastDoctorTargetId
        : null,
    currentNight: {
      nightNumber:
        typeof rawNight.nightNumber === 'number' ? rawNight.nightNumber : nightNumber,
      isOpeningNight: Boolean(rawNight.isOpeningNight),
      mafiaTargetId:
        typeof rawNight.mafiaTargetId === 'string' && playerIds.has(rawNight.mafiaTargetId)
          ? rawNight.mafiaTargetId
          : null,
      mafiaConfirmedById:
        typeof rawNight.mafiaConfirmedById === 'string' &&
        playerIds.has(rawNight.mafiaConfirmedById)
          ? rawNight.mafiaConfirmedById
          : null,
      doctorTargetId:
        typeof rawNight.doctorTargetId === 'string' && playerIds.has(rawNight.doctorTargetId)
          ? rawNight.doctorTargetId
          : null,
      doctorConfirmed: Boolean(rawNight.doctorConfirmed),
      detectiveTargetId:
        typeof rawNight.detectiveTargetId === 'string' &&
        playerIds.has(rawNight.detectiveTargetId)
          ? rawNight.detectiveTargetId
          : null,
      detectiveResult:
        rawNight.detectiveResult === 'city' || rawNight.detectiveResult === 'mafia'
          ? rawNight.detectiveResult
          : null,
      detectiveConfirmed: Boolean(rawNight.detectiveConfirmed),
    },
    latestDawnReport:
      obj.latestDawnReport && typeof obj.latestDawnReport === 'object'
        ? (obj.latestDawnReport as MafiaMatchState['latestDawnReport'])
        : null,
    nightAuditLog: Array.isArray(obj.nightAuditLog) ? obj.nightAuditLog : [],
    nominatedPlayerIds,
    defenseQueueIds,
    defenseCurrentIndex,
    defenseSkippedIds: filterValidPlayerIds(obj.defenseSkippedIds),
    revoteCandidateIds: Array.isArray(obj.revoteCandidateIds)
      ? filterValidPlayerIds(obj.revoteCandidateIds)
      : null,
    isRevote: Boolean(obj.isRevote),
    pendingVotes: cleanPendingVotes,
    latestVoteRecord:
      obj.latestVoteRecord && typeof obj.latestVoteRecord === 'object'
        ? (obj.latestVoteRecord as MafiaMatchState['latestVoteRecord'])
        : null,
    voteHistory: Array.isArray(obj.voteHistory) ? obj.voteHistory : [],
    publicEvents: Array.isArray(obj.publicEvents) ? obj.publicEvents : [],
    winner: null,
    winReason: null,
  };
}

export function saveActiveMafiaMatch(state: MafiaMatchState): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (state.phase === 'ended' || state.winner != null) {
      clearActiveMafiaMatch();
      return;
    }
    const payload: MafiaMatchState = {
      ...state,
      schemaVersion: MAFIA_MATCH_SCHEMA_VERSION,
    };
    localStorage.setItem(ACTIVE_MAFIA_MATCH_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

export function loadActiveMafiaMatch(nowMs: number = Date.now()): MafiaMatchState | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(ACTIVE_MAFIA_MATCH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const validated = validateAndMigrateMafiaMatch(parsed, nowMs);
    if (!validated) {
      localStorage.removeItem(ACTIVE_MAFIA_MATCH_KEY);
      return null;
    }
    return validated;
  } catch {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(ACTIVE_MAFIA_MATCH_KEY);
      }
    } catch {
      // ignore
    }
    return null;
  }
}

export function clearActiveMafiaMatch(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(ACTIVE_MAFIA_MATCH_KEY);
  } catch {
    // ignore
  }
}
