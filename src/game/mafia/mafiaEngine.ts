import { shuffleArray } from '../roleEngine';
import {
  MafiaDawnReport,
  MafiaFaction,
  MafiaMatchState,
  MafiaNightAuditEntry,
  MafiaPlayer,
  MafiaPlayerInput,
  MafiaPublicEvent,
  MafiaRoleId,
  MafiaRolePreset,
  MafiaSettings,
  MafiaVoteRoundRecord,
  MafiaVoteTallyItem,
  MafiaWinReason,
} from './mafiaTypes';

export const MAFIA_MIN_PLAYERS = 6;
export const MAFIA_MAX_PLAYERS = 14;
export const MAFIA_MATCH_SCHEMA_VERSION = 2;

export function getDefaultMafiaSettings(playerCount: number): MafiaSettings {
  const recommendedMafia = playerCount >= 11 ? 3 : playerCount >= 8 ? 2 : 1;
  return {
    mafiaCount: recommendedMafia,
    enableDetective: true,
    enableDoctor: true,
    enableMafiaBoss: false,
    doctorAllowConsecutiveProtection: false,
    discussionDurationSeconds: 120,
    defenseDurationSeconds: 45,
    votingDurationSeconds: 60,
    enableNominationDefense: true,
    revealRoleOnExit: true,
    tieRule: 'revote',
    allowAbstention: true,
  };
}

export function validateMafiaPlayerCount(playerCount: number): {
  valid: boolean;
  reason?: string;
} {
  if (!Number.isInteger(playerCount) || playerCount < MAFIA_MIN_PLAYERS) {
    return { valid: false, reason: 'MIN_PLAYERS_REQUIRED' };
  }
  if (playerCount > MAFIA_MAX_PLAYERS) {
    return { valid: false, reason: 'MAX_PLAYERS_EXCEEDED' };
  }
  return { valid: true };
}

export function getRoleFaction(role: MafiaRoleId): MafiaFaction {
  return role === 'mafia' || role === 'mafia_boss' ? 'mafia' : 'city';
}

export function getInvestigationResult(targetRole: MafiaRoleId): MafiaFaction {
  // Mafia Boss maintains false City cover against Detective investigations
  if (targetRole === 'mafia_boss') return 'city';
  return getRoleFaction(targetRole);
}

export function getRecommendedMafiaPreset(
  playerCount: number,
  overrides: Partial<
    Pick<MafiaSettings, 'mafiaCount' | 'enableDetective' | 'enableDoctor' | 'enableMafiaBoss'>
  > = {}
): MafiaRolePreset {
  const countCheck = validateMafiaPlayerCount(playerCount);
  const base = getDefaultMafiaSettings(
    Math.max(MAFIA_MIN_PLAYERS, Math.min(MAFIA_MAX_PLAYERS, playerCount))
  );
  const enableDetective = overrides.enableDetective ?? base.enableDetective;
  const enableDoctor = overrides.enableDoctor ?? base.enableDoctor;
  const enableMafiaBoss = overrides.enableMafiaBoss ?? base.enableMafiaBoss;
  const maxSafeMafia = Math.max(1, Math.floor((playerCount - 1) / 2));
  const requestedMafia = overrides.mafiaCount ?? base.mafiaCount;
  const mafiaCount = Math.max(1, Math.min(requestedMafia, maxSafeMafia));

  const detectiveCount = enableDetective ? 1 : 0;
  const doctorCount = enableDoctor ? 1 : 0;
  const mafiaBossCount = enableMafiaBoss && mafiaCount >= 1 ? 1 : 0;
  const regularMafiaCount = Math.max(0, mafiaCount - mafiaBossCount);
  const cityCount = Math.max(0, playerCount - mafiaCount);
  const citizenCount = Math.max(0, cityCount - detectiveCount - doctorCount);

  if (!countCheck.valid) {
    return {
      playerCount,
      mafiaCount,
      mafiaBossCount,
      regularMafiaCount,
      detectiveCount,
      doctorCount,
      citizenCount,
      isValid: false,
      validationReason: countCheck.reason,
    };
  }

  const requestedCityCount = playerCount - requestedMafia;
  if (requestedMafia < 1 || requestedMafia >= requestedCityCount || mafiaCount >= cityCount) {
    return {
      playerCount,
      mafiaCount,
      mafiaBossCount,
      regularMafiaCount,
      detectiveCount,
      doctorCount,
      citizenCount,
      isValid: false,
      validationReason: 'FACTION_BALANCE_INVALID',
    };
  }

  if (detectiveCount + doctorCount > cityCount) {
    return {
      playerCount,
      mafiaCount,
      mafiaBossCount,
      regularMafiaCount,
      detectiveCount,
      doctorCount,
      citizenCount,
      isValid: false,
      validationReason: 'CITY_ROLES_EXCEED_CITY_COUNT',
    };
  }

  return {
    playerCount,
    mafiaCount,
    mafiaBossCount,
    regularMafiaCount,
    detectiveCount,
    doctorCount,
    citizenCount,
    isValid: true,
  };
}

export function assignMafiaRoles(
  players: readonly MafiaPlayerInput[],
  settings: MafiaSettings,
  rng: () => number = Math.random
): MafiaPlayer[] {
  const preset = getRecommendedMafiaPreset(players.length, settings);
  if (!preset.isValid) {
    throw new Error(`Invalid Mafia configuration: ${preset.validationReason || 'UNKNOWN'}`);
  }

  const rolePool: MafiaRoleId[] = [];
  for (let i = 0; i < preset.mafiaBossCount; i++) rolePool.push('mafia_boss');
  for (let i = 0; i < preset.regularMafiaCount; i++) rolePool.push('mafia');
  for (let i = 0; i < preset.detectiveCount; i++) rolePool.push('detective');
  for (let i = 0; i < preset.doctorCount; i++) rolePool.push('doctor');
  while (rolePool.length < players.length) rolePool.push('citizen');

  const shuffledRoles = shuffleArray(rolePool, rng);
  return players.map((p, idx) => {
    const role = shuffledRoles[idx];
    return {
      id: p.id || `mafia-p-${idx + 1}`,
      name: p.name.trim(),
      avatar: p.avatar || '',
      role,
      faction: getRoleFaction(role),
      isAlive: true,
      eliminatedRound: null,
      eliminatedAtPhase: null,
    };
  });
}

export function getMafiaTeammatesForPlayer(
  players: readonly MafiaPlayer[],
  viewerPlayerId: string
): MafiaPlayer[] {
  const viewer = players.find((p) => p.id === viewerPlayerId);
  if (!viewer || viewer.faction !== 'mafia') {
    return [];
  }
  return players.filter((p) => p.faction === 'mafia' && p.id !== viewerPlayerId);
}

export function checkMafiaVictory(
  players: readonly MafiaPlayer[]
): { winner: MafiaFaction; reason: MafiaWinReason } | null {
  const alive = players.filter((p) => p.isAlive);
  const aliveMafia = alive.filter((p) => p.faction === 'mafia').length;
  const aliveCity = alive.filter((p) => p.faction === 'city').length;

  if (aliveMafia === 0) {
    return { winner: 'city', reason: 'all_mafia_eliminated' };
  }
  if (aliveMafia >= aliveCity) {
    return { winner: 'mafia', reason: 'mafia_parity_reached' };
  }
  return null;
}

export function createMafiaMatch(params: {
  players: readonly MafiaPlayerInput[];
  settings?: Partial<MafiaSettings>;
  startedAtMs?: number;
  matchId?: string;
  rng?: () => number;
}): MafiaMatchState {
  const countCheck = validateMafiaPlayerCount(params.players.length);
  if (!countCheck.valid) {
    throw new Error(`Invalid Mafia player count: ${countCheck.reason}`);
  }

  const baseSettings = getDefaultMafiaSettings(params.players.length);
  const mergedSettings: MafiaSettings = {
    ...baseSettings,
    ...params.settings,
  };
  const preset = getRecommendedMafiaPreset(params.players.length, mergedSettings);
  if (!preset.isValid) {
    throw new Error(`Invalid Mafia settings: ${preset.validationReason}`);
  }
  mergedSettings.mafiaCount = preset.mafiaCount;

  const assignedPlayers = assignMafiaRoles(params.players, mergedSettings, params.rng);
  const startedAtMs = params.startedAtMs ?? Date.now();

  return {
    schemaVersion: MAFIA_MATCH_SCHEMA_VERSION,
    matchId: params.matchId || `mafia-${startedAtMs}`,
    startedAtMs,
    endedAtMs: null,
    phase: 'opening_night',
    roleRevealCompleted: false,
    dayNumber: 0,
    nightNumber: 0,
    settings: mergedSettings,
    players: assignedPlayers,
    lastDoctorTargetId: null,
    currentNight: {
      nightNumber: 0,
      isOpeningNight: true,
      mafiaTargetId: null,
      mafiaConfirmedById: null,
      doctorTargetId: null,
      doctorConfirmed: false,
      detectiveTargetId: null,
      detectiveResult: null,
      detectiveConfirmed: false,
    },
    latestDawnReport: null,
    nightAuditLog: [],
    nominatedPlayerIds: [],
    defenseQueueIds: [],
    defenseCurrentIndex: 0,
    defenseSkippedIds: [],
    revoteCandidateIds: null,
    isRevote: false,
    pendingVotes: {},
    latestVoteRecord: null,
    voteHistory: [],
    publicEvents: [],
    winner: null,
    winReason: null,
  };
}

export function markMafiaRoleRevealCompleted(state: MafiaMatchState): MafiaMatchState {
  return {
    ...state,
    roleRevealCompleted: true,
  };
}

export type NightActionStepKind = 'mafia_coordination' | 'mafia' | 'doctor' | 'detective';

export function getActiveNightSteps(state: MafiaMatchState): NightActionStepKind[] {
  if (state.phase === 'opening_night') {
    return ['mafia_coordination'];
  }
  if (state.phase !== 'night') return [];

  const steps: NightActionStepKind[] = [];
  if (state.players.some((p) => p.isAlive && p.faction === 'mafia')) {
    steps.push('mafia');
  }
  if (
    state.settings.enableDoctor &&
    state.players.some((p) => p.isAlive && p.role === 'doctor')
  ) {
    steps.push('doctor');
  }
  if (
    state.settings.enableDetective &&
    state.players.some((p) => p.isAlive && p.role === 'detective')
  ) {
    steps.push('detective');
  }
  return steps;
}

export function completeOpeningNight(state: MafiaMatchState): MafiaMatchState {
  if (state.phase !== 'opening_night') {
    throw new Error('Opening night can only be completed from opening_night phase.');
  }

  const dawnReport: MafiaDawnReport = {
    nightNumber: 0,
    isOpeningNight: true,
    eliminatedPlayerId: null,
    eliminatedPlayerName: null,
    eliminatedPlayerRole: null,
    wasSavedByDoctor: false,
    peacefulNight: true,
  };

  const event: MafiaPublicEvent = {
    id: `evt-open-${state.matchId}`,
    roundNumber: 0,
    phase: 'opening_night',
    type: 'opening_coordination',
  };

  return {
    ...state,
    phase: 'dawn',
    roleRevealCompleted: true,
    latestDawnReport: dawnReport,
    publicEvents: [...state.publicEvents, event],
  };
}

export function submitMafiaNightKill(
  state: MafiaMatchState,
  actorId: string,
  targetId: string
): MafiaMatchState {
  if (state.phase !== 'night' || state.currentNight.isOpeningNight) {
    throw new Error('Mafia night kill is not allowed during opening night or outside night phase.');
  }
  const actor = state.players.find((p) => p.id === actorId);
  if (!actor || !actor.isAlive || actor.faction !== 'mafia') {
    throw new Error('Only a living Mafia player may select a night target.');
  }
  const target = state.players.find((p) => p.id === targetId);
  if (!target || !target.isAlive || target.faction === 'mafia') {
    throw new Error('Mafia night target must be a living City player.');
  }

  return {
    ...state,
    currentNight: {
      ...state.currentNight,
      mafiaTargetId: target.id,
      mafiaConfirmedById: actor.id,
    },
  };
}

export function canDoctorProtectTarget(
  state: MafiaMatchState,
  targetId: string
): { allowed: boolean; reason?: 'TARGET_NOT_ALIVE' | 'CONSECUTIVE_PROTECTION_BLOCKED' } {
  const target = state.players.find((p) => p.id === targetId);
  if (!target || !target.isAlive) {
    return { allowed: false, reason: 'TARGET_NOT_ALIVE' };
  }
  if (!state.settings.doctorAllowConsecutiveProtection && state.lastDoctorTargetId === targetId) {
    return { allowed: false, reason: 'CONSECUTIVE_PROTECTION_BLOCKED' };
  }
  return { allowed: true };
}

export function submitDoctorProtection(
  state: MafiaMatchState,
  actorId: string,
  targetId: string
): MafiaMatchState {
  if (state.phase !== 'night' || state.currentNight.isOpeningNight) {
    throw new Error('Doctor protection is only allowed during active night phases.');
  }
  if (!state.settings.enableDoctor) {
    throw new Error('Doctor role is disabled in match settings.');
  }
  const actor = state.players.find((p) => p.id === actorId);
  if (!actor || !actor.isAlive || actor.role !== 'doctor') {
    throw new Error('Only the living Doctor may protect a player.');
  }

  const check = canDoctorProtectTarget(state, targetId);
  if (!check.allowed) {
    throw new Error(check.reason || 'DOCTOR_PROTECTION_INVALID');
  }

  return {
    ...state,
    currentNight: {
      ...state.currentNight,
      doctorTargetId: targetId,
      doctorConfirmed: true,
    },
  };
}

export function submitDetectiveInvestigation(
  state: MafiaMatchState,
  actorId: string,
  targetId: string
): { state: MafiaMatchState; result: MafiaFaction } {
  if (state.phase !== 'night' || state.currentNight.isOpeningNight) {
    throw new Error('Detective investigation is only allowed during active night phases.');
  }
  if (!state.settings.enableDetective) {
    throw new Error('Detective role is disabled in match settings.');
  }
  const actor = state.players.find((p) => p.id === actorId);
  if (!actor || !actor.isAlive || actor.role !== 'detective') {
    throw new Error('Only the living Detective may investigate.');
  }
  const target = state.players.find((p) => p.id === targetId);
  if (!target || !target.isAlive || target.id === actor.id) {
    throw new Error('Detective must choose another living player.');
  }

  const result = getInvestigationResult(target.role);

  return {
    result,
    state: {
      ...state,
      currentNight: {
        ...state.currentNight,
        detectiveTargetId: target.id,
        detectiveResult: result,
        detectiveConfirmed: true,
      },
    },
  };
}

export function clearConfidentialNightFeedback(state: MafiaMatchState): MafiaMatchState {
  return {
    ...state,
    currentNight: {
      ...state.currentNight,
      detectiveResult: null,
    },
  };
}

function validateRequiredNightActions(state: MafiaMatchState): void {
  const activeSteps = getActiveNightSteps(state);
  const {
    mafiaTargetId,
    mafiaConfirmedById,
    doctorTargetId,
    doctorConfirmed,
    detectiveTargetId,
    detectiveConfirmed,
  } = state.currentNight;

  if (activeSteps.includes('mafia')) {
    const mafiaActor = mafiaConfirmedById
      ? state.players.find((p) => p.id === mafiaConfirmedById)
      : null;
    const mafiaTarget = mafiaTargetId
      ? state.players.find((p) => p.id === mafiaTargetId)
      : null;
    if (
      !mafiaActor ||
      !mafiaActor.isAlive ||
      mafiaActor.faction !== 'mafia' ||
      !mafiaTarget ||
      !mafiaTarget.isAlive ||
      mafiaTarget.faction === 'mafia'
    ) {
      throw new Error('INCOMPLETE_NIGHT_ACTIONS: Mafia night target selection is required.');
    }
  }

  if (activeSteps.includes('doctor')) {
    const livingDoctor = state.players.find((p) => p.isAlive && p.role === 'doctor');
    if (!livingDoctor || !doctorConfirmed || !doctorTargetId) {
      throw new Error('INCOMPLETE_NIGHT_ACTIONS: Living Doctor protection action is required.');
    }
    const check = canDoctorProtectTarget(state, doctorTargetId);
    if (!check.allowed) {
      throw new Error(`INCOMPLETE_NIGHT_ACTIONS: ${check.reason || 'DOCTOR_PROTECTION_INVALID'}`);
    }
  }

  if (activeSteps.includes('detective')) {
    const livingDetective = state.players.find((p) => p.isAlive && p.role === 'detective');
    const detectiveTarget = detectiveTargetId
      ? state.players.find((p) => p.id === detectiveTargetId)
      : null;
    if (
      !livingDetective ||
      !detectiveConfirmed ||
      !detectiveTarget ||
      !detectiveTarget.isAlive ||
      detectiveTarget.id === livingDetective.id
    ) {
      throw new Error('INCOMPLETE_NIGHT_ACTIONS: Living Detective investigation action is required.');
    }
  }
}

export function resolveMafiaNight(
  state: MafiaMatchState,
  nowMs: number = Date.now()
): MafiaMatchState {
  if (state.phase === 'opening_night') {
    return completeOpeningNight(state);
  }
  if (state.phase !== 'night') {
    throw new Error('resolveMafiaNight must be called during night phase.');
  }

  validateRequiredNightActions(state);

  const { mafiaTargetId, doctorTargetId, detectiveTargetId } = state.currentNight;
  const mafiaTarget = mafiaTargetId ? state.players.find((p) => p.id === mafiaTargetId) : null;
  const doctorTarget = doctorTargetId ? state.players.find((p) => p.id === doctorTargetId) : null;
  const detectiveTarget = detectiveTargetId
    ? state.players.find((p) => p.id === detectiveTargetId)
    : null;

  const doctorSaved = Boolean(mafiaTarget && mafiaTarget.isAlive && doctorTargetId === mafiaTarget.id);
  const removedPlayer = !doctorSaved && mafiaTarget && mafiaTarget.isAlive ? mafiaTarget : null;

  const updatedPlayers = removedPlayer
    ? state.players.map((p) =>
        p.id === removedPlayer.id
          ? {
              ...p,
              isAlive: false,
              eliminatedRound: state.nightNumber,
              eliminatedAtPhase: 'night' as const,
            }
          : p
      )
    : state.players;

  const dawnReport: MafiaDawnReport = {
    nightNumber: state.nightNumber,
    isOpeningNight: false,
    eliminatedPlayerId: removedPlayer ? removedPlayer.id : null,
    eliminatedPlayerName: removedPlayer ? removedPlayer.name : null,
    eliminatedPlayerRole:
      removedPlayer && state.settings.revealRoleOnExit ? removedPlayer.role : null,
    wasSavedByDoctor: doctorSaved,
    peacefulNight: !removedPlayer,
  };

  const auditEntry: MafiaNightAuditEntry = {
    nightNumber: state.nightNumber,
    mafiaTargetId: mafiaTarget?.id ?? null,
    mafiaTargetName: mafiaTarget?.name ?? null,
    doctorTargetId: doctorTarget?.id ?? null,
    doctorTargetName: doctorTarget?.name ?? null,
    wasSavedByDoctor: doctorSaved,
    eliminatedPlayerId: removedPlayer?.id ?? null,
    eliminatedPlayerName: removedPlayer?.name ?? null,
    detectiveTargetId: detectiveTarget?.id ?? null,
    detectiveTargetName: detectiveTarget?.name ?? null,
    detectiveReportedFaction: detectiveTarget
      ? getInvestigationResult(detectiveTarget.role)
      : null,
  };

  const publicEvent: MafiaPublicEvent = removedPlayer
    ? {
        id: `evt-night-${state.nightNumber}`,
        roundNumber: state.nightNumber,
        phase: 'dawn',
        type: 'night_removal',
        subjectName: removedPlayer.name,
        roleRevealed: state.settings.revealRoleOnExit ? removedPlayer.role : null,
      }
    : {
        id: `evt-night-${state.nightNumber}`,
        roundNumber: state.nightNumber,
        phase: 'dawn',
        type: doctorSaved ? 'doctor_save' : 'peaceful_night',
      };

  const victory = checkMafiaVictory(updatedPlayers);
  const nextEvents = [...state.publicEvents, publicEvent];
  if (victory) {
    nextEvents.push({
      id: `evt-win-night-${state.nightNumber}`,
      roundNumber: state.nightNumber,
      phase: 'dawn',
      type: 'victory',
      subjectName: victory.winner,
    });
  }

  return {
    ...state,
    phase: victory ? 'ended' : 'dawn',
    endedAtMs: victory ? nowMs : null,
    players: updatedPlayers,
    lastDoctorTargetId: doctorTargetId ?? state.lastDoctorTargetId,
    currentNight: {
      ...state.currentNight,
      detectiveResult: null,
    },
    latestDawnReport: dawnReport,
    nightAuditLog: [...state.nightAuditLog, auditEntry],
    publicEvents: nextEvents,
    winner: victory ? victory.winner : null,
    winReason: victory ? victory.reason : null,
  };
}

export function advanceFromDawn(state: MafiaMatchState): MafiaMatchState {
  if (state.winner) {
    return { ...state, phase: 'ended' };
  }
  if (state.phase !== 'dawn') {
    throw new Error('advanceFromDawn requires dawn phase.');
  }

  return {
    ...state,
    phase: 'discussion',
    dayNumber: state.dayNumber + 1,
    nominatedPlayerIds: [],
    defenseQueueIds: [],
    defenseCurrentIndex: 0,
    defenseSkippedIds: [],
    revoteCandidateIds: null,
    isRevote: false,
    pendingVotes: {},
    latestVoteRecord: null,
  };
}

export function toggleNomination(state: MafiaMatchState, targetId: string): MafiaMatchState {
  if (state.phase !== 'discussion') {
    throw new Error('Nominations can only be toggled during discussion phase.');
  }
  if (!state.settings.enableNominationDefense) {
    throw new Error('Nomination & Defense is disabled in match settings.');
  }
  const target = state.players.find((p) => p.id === targetId);
  if (!target || !target.isAlive) {
    throw new Error('Only living players can be nominated.');
  }
  const exists = state.nominatedPlayerIds.includes(targetId);
  const nextIds = exists
    ? state.nominatedPlayerIds.filter((id) => id !== targetId)
    : [...state.nominatedPlayerIds, targetId];
  return {
    ...state,
    nominatedPlayerIds: nextIds,
  };
}

function getLivingNomineeIds(state: MafiaMatchState, rawIds: readonly string[]): string[] {
  const livingSet = new Set(state.players.filter((p) => p.isAlive).map((p) => p.id));
  const seen = new Set<string>();
  const result: string[] = [];
  rawIds.forEach((id) => {
    if (livingSet.has(id) && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  });
  return result;
}

export function startNominationDefenseOrVoting(state: MafiaMatchState): MafiaMatchState {
  if (state.phase !== 'discussion' && state.phase !== 'defense') {
    throw new Error('Can only transition to defense or voting from discussion/defense.');
  }

  if (state.phase === 'defense') {
    const livingQueue = getLivingNomineeIds(
      state,
      state.defenseQueueIds.length > 0 ? state.defenseQueueIds : state.nominatedPlayerIds
    );
    return {
      ...state,
      phase: 'voting',
      nominatedPlayerIds: livingQueue,
      defenseQueueIds: livingQueue,
      pendingVotes: {},
      revoteCandidateIds: null,
      isRevote: false,
    };
  }

  const livingNominees = state.settings.enableNominationDefense
    ? getLivingNomineeIds(state, state.nominatedPlayerIds)
    : [];

  if (state.settings.enableNominationDefense && livingNominees.length > 0) {
    return {
      ...state,
      phase: 'defense',
      nominatedPlayerIds: livingNominees,
      defenseQueueIds: livingNominees,
      defenseCurrentIndex: 0,
      defenseSkippedIds: [],
    };
  }

  return {
    ...state,
    phase: 'voting',
    nominatedPlayerIds: [],
    defenseQueueIds: [],
    defenseCurrentIndex: 0,
    defenseSkippedIds: [],
    pendingVotes: {},
    revoteCandidateIds: null,
    isRevote: false,
  };
}

export function getCurrentDefenseSpeaker(state: MafiaMatchState): MafiaPlayer | null {
  if (state.phase !== 'defense') return null;
  const queue = state.defenseQueueIds.length > 0 ? state.defenseQueueIds : state.nominatedPlayerIds;
  for (let i = Math.max(0, state.defenseCurrentIndex); i < queue.length; i++) {
    const player = state.players.find((p) => p.id === queue[i] && p.isAlive);
    if (player) return player;
  }
  return null;
}

export function advanceDefenseTurn(
  state: MafiaMatchState,
  opts: { skipped?: boolean } = {}
): MafiaMatchState {
  if (state.phase !== 'defense') {
    throw new Error('advanceDefenseTurn can only be called during defense phase.');
  }

  const queue = getLivingNomineeIds(
    state,
    state.defenseQueueIds.length > 0 ? state.defenseQueueIds : state.nominatedPlayerIds
  );

  if (queue.length === 0) {
    return {
      ...state,
      phase: 'voting',
      nominatedPlayerIds: [],
      defenseQueueIds: [],
      defenseCurrentIndex: 0,
      pendingVotes: {},
      revoteCandidateIds: null,
      isRevote: false,
    };
  }

  const rawQueue = state.defenseQueueIds.length > 0 ? state.defenseQueueIds : state.nominatedPlayerIds;
  const activeSpeakerId = rawQueue[state.defenseCurrentIndex] || null;
  const nextSkipped =
    opts.skipped && activeSpeakerId && !state.defenseSkippedIds.includes(activeSpeakerId)
      ? [...state.defenseSkippedIds, activeSpeakerId]
      : state.defenseSkippedIds;

  // Find next living nominee in queue after current index
  const livingIdx = activeSpeakerId ? queue.indexOf(activeSpeakerId) : -1;
  const nextLivingPos = livingIdx >= 0 ? livingIdx + 1 : state.defenseCurrentIndex + 1;

  if (nextLivingPos < queue.length) {
    return {
      ...state,
      nominatedPlayerIds: queue,
      defenseQueueIds: queue,
      defenseCurrentIndex: nextLivingPos,
      defenseSkippedIds: nextSkipped,
    };
  }

  // Final nominee completed -> transition to candidate-restricted secret voting
  return {
    ...state,
    phase: 'voting',
    nominatedPlayerIds: queue,
    defenseQueueIds: queue,
    defenseCurrentIndex: queue.length,
    defenseSkippedIds: nextSkipped,
    pendingVotes: {},
    revoteCandidateIds: null,
    isRevote: false,
  };
}

export function getVoteRestrictionMode(
  state: MafiaMatchState
): 'revote' | 'nominated' | 'open' {
  if (state.revoteCandidateIds && state.revoteCandidateIds.length > 0) {
    return 'revote';
  }
  if (state.settings.enableNominationDefense && state.nominatedPlayerIds.length > 0) {
    return 'nominated';
  }
  return 'open';
}

export function getEligibleVoteCandidates(state: MafiaMatchState): MafiaPlayer[] {
  const livingPlayers = state.players.filter((p) => p.isAlive);
  if (state.revoteCandidateIds && state.revoteCandidateIds.length > 0) {
    const revoteSet = new Set(state.revoteCandidateIds);
    return livingPlayers.filter((p) => revoteSet.has(p.id));
  }
  if (state.settings.enableNominationDefense && state.nominatedPlayerIds.length > 0) {
    const nomSet = new Set(state.nominatedPlayerIds);
    const nominatedLiving = livingPlayers.filter((p) => nomSet.has(p.id));
    if (nominatedLiving.length > 0) {
      return nominatedLiving;
    }
  }
  return livingPlayers;
}

export function getEligibleVoters(state: MafiaMatchState): MafiaPlayer[] {
  const livingPlayers = state.players.filter((p) => p.isAlive);
  const candidates = getEligibleVoteCandidates(state);
  if (state.settings.allowAbstention) {
    return livingPlayers;
  }
  // Self-voting is strictly forbidden: if there is only 1 candidate and abstention is disabled,
  // that sole nominee has no non-self target, while all other living players remain eligible voters.
  if (candidates.length === 1) {
    const soleCandidateId = candidates[0].id;
    return livingPlayers.filter((p) => p.id !== soleCandidateId);
  }
  return livingPlayers;
}

export function canPlayerVoteForTarget(
  state: MafiaMatchState,
  voterId: string,
  targetId: string
): { allowed: boolean; reason?: string } {
  if (state.phase !== 'voting') {
    return { allowed: false, reason: 'NOT_VOTING_PHASE' };
  }
  const eligibleVoters = getEligibleVoters(state);
  if (!eligibleVoters.some((v) => v.id === voterId)) {
    return { allowed: false, reason: 'VOTER_NOT_ELIGIBLE' };
  }
  if (state.pendingVotes[voterId] !== undefined) {
    return { allowed: false, reason: 'DUPLICATE_VOTE' };
  }
  if (targetId === 'ABSTAIN') {
    if (!state.settings.allowAbstention) {
      return { allowed: false, reason: 'ABSTENTION_DISABLED' };
    }
    return { allowed: true };
  }
  if (targetId === voterId) {
    return { allowed: false, reason: 'SELF_VOTE_FORBIDDEN' };
  }
  const target = state.players.find((p) => p.id === targetId);
  if (!target || !target.isAlive) {
    return { allowed: false, reason: 'TARGET_NOT_ALIVE' };
  }
  const eligibleCandidates = getEligibleVoteCandidates(state);
  if (!eligibleCandidates.some((c) => c.id === targetId)) {
    return {
      allowed: false,
      reason:
        state.revoteCandidateIds && state.revoteCandidateIds.length > 0
          ? 'REVOTE_TARGET_RESTRICTED'
          : 'NOMINATION_TARGET_RESTRICTED',
    };
  }
  return { allowed: true };
}

export function submitMafiaVote(
  state: MafiaMatchState,
  voterId: string,
  targetId: string
): MafiaMatchState {
  const check = canPlayerVoteForTarget(state, voterId, targetId);
  if (!check.allowed) {
    throw new Error(`Invalid vote (${check.reason || 'REJECTED'})`);
  }

  return {
    ...state,
    pendingVotes: {
      ...state.pendingVotes,
      [voterId]: targetId,
    },
  };
}

export function applyVotingTimeoutAbstentions(state: MafiaMatchState): MafiaMatchState {
  if (state.phase !== 'voting') {
    throw new Error('applyVotingTimeoutAbstentions must be called during voting phase.');
  }
  if (!state.settings.allowAbstention) {
    throw new Error('ABSTENTION_DISABLED_ON_TIMEOUT');
  }

  const eligibleVoters = getEligibleVoters(state);
  const nextPending: Record<string, string> = { ...state.pendingVotes };
  eligibleVoters.forEach((voter) => {
    if (nextPending[voter.id] === undefined) {
      nextPending[voter.id] = 'ABSTAIN';
    }
  });

  return {
    ...state,
    pendingVotes: nextPending,
  };
}

function validatePendingVotesMap(
  state: MafiaMatchState,
  requireComplete: boolean
): void {
  const eligibleVoters = getEligibleVoters(state);
  const eligibleVoterIds = new Set(eligibleVoters.map((v) => v.id));
  const eligibleCandidates = getEligibleVoteCandidates(state);
  const eligibleCandidateIds = new Set(eligibleCandidates.map((c) => c.id));

  Object.entries(state.pendingVotes).forEach(([voterId, targetId]) => {
    if (!eligibleVoterIds.has(voterId)) {
      throw new Error(`Invalid ballot voter entry: ${voterId}`);
    }
    if (targetId === 'ABSTAIN') {
      if (!state.settings.allowAbstention) {
        throw new Error('Abstention ballot entry is invalid when abstention is disabled.');
      }
      return;
    }
    if (targetId === voterId) {
      throw new Error(`Self-voting ballot entry is forbidden for voter: ${voterId}`);
    }
    if (!eligibleCandidateIds.has(targetId)) {
      throw new Error(`Invalid or restricted ballot target entry: ${targetId}`);
    }
  });

  if (requireComplete) {
    const missing = eligibleVoters.filter((v) => state.pendingVotes[v.id] === undefined);
    if (missing.length > 0) {
      throw new Error(
        `INCOMPLETE_BALLOT: Missing ${missing.length} eligible vote(s). Complete all ballots or resolve timeout.`
      );
    }
  }
}

export function cancelVotingOnTimeout(state: MafiaMatchState): MafiaMatchState {
  if (state.phase !== 'voting') {
    throw new Error('cancelVotingOnTimeout must be called during voting phase.');
  }
  validatePendingVotesMap(state, false);

  const nameById = new Map(state.players.map((p) => [p.id, p.name]));
  const eligibleCandidates = getEligibleVoteCandidates(state);
  const restriction = getVoteRestrictionMode(state);

  const counts = new Map<string, number>();
  let abstainCount = 0;
  Object.values(state.pendingVotes).forEach((targetId) => {
    if (targetId === 'ABSTAIN') {
      abstainCount += 1;
    } else {
      counts.set(targetId, (counts.get(targetId) || 0) + 1);
    }
  });

  const tally: MafiaVoteTallyItem[] = Array.from(counts.entries())
    .map(([targetId, count]) => ({
      targetId,
      targetName: nameById.get(targetId) || targetId,
      count,
    }))
    .sort((a, b) => b.count - a.count || a.targetName.localeCompare(b.targetName));

  const record: MafiaVoteRoundRecord = {
    dayNumber: state.dayNumber,
    isRevote: state.isRevote,
    timedOut: true,
    candidateRestriction: restriction,
    eligibleCandidateIds: eligibleCandidates.map((c) => c.id),
    votesByVoterId: { ...state.pendingVotes },
    tally,
    abstainCount,
    eliminatedPlayerId: null,
    eliminatedPlayerName: null,
    eliminatedPlayerRole: null,
    outcome: 'timeout_no_elimination',
  };

  const event: MafiaPublicEvent = {
    id: `evt-vote-timeout-${state.dayNumber}-${state.isRevote ? 2 : 1}`,
    roundNumber: state.dayNumber,
    phase: 'vote',
    type: 'vote_timeout_none',
  };

  return {
    ...state,
    phase: 'vote_result',
    nominatedPlayerIds: [],
    defenseQueueIds: [],
    defenseCurrentIndex: 0,
    revoteCandidateIds: null,
    isRevote: false,
    latestVoteRecord: record,
    voteHistory: [...state.voteHistory, record],
    publicEvents: [...state.publicEvents, event],
  };
}

export function resolveMafiaVoting(
  state: MafiaMatchState,
  nowMs: number = Date.now(),
  opts: { timedOut?: boolean } = {}
): MafiaMatchState {
  if (state.phase !== 'voting') {
    throw new Error('resolveMafiaVoting must be called during voting phase.');
  }

  validatePendingVotesMap(state, true);

  const nameById = new Map(state.players.map((p) => [p.id, p.name]));
  const eligibleCandidates = getEligibleVoteCandidates(state);
  const restriction = getVoteRestrictionMode(state);
  const counts = new Map<string, number>();
  let abstainCount = 0;

  Object.entries(state.pendingVotes).forEach(([, targetId]) => {
    if (targetId === 'ABSTAIN') {
      abstainCount += 1;
      return;
    }
    counts.set(targetId, (counts.get(targetId) || 0) + 1);
  });

  const tally: MafiaVoteTallyItem[] = Array.from(counts.entries())
    .map(([targetId, count]) => ({
      targetId,
      targetName: nameById.get(targetId) || targetId,
      count,
    }))
    .sort((a, b) => b.count - a.count || a.targetName.localeCompare(b.targetName));

  if (tally.length === 0) {
    const record: MafiaVoteRoundRecord = {
      dayNumber: state.dayNumber,
      isRevote: state.isRevote,
      timedOut: Boolean(opts.timedOut),
      candidateRestriction: restriction,
      eligibleCandidateIds: eligibleCandidates.map((c) => c.id),
      votesByVoterId: { ...state.pendingVotes },
      tally: [],
      abstainCount,
      eliminatedPlayerId: null,
      eliminatedPlayerName: null,
      eliminatedPlayerRole: null,
      outcome: 'all_abstain',
    };

    const event: MafiaPublicEvent = {
      id: `evt-vote-abstain-${state.dayNumber}-${state.isRevote ? 2 : 1}`,
      roundNumber: state.dayNumber,
      phase: 'vote',
      type: 'tie_no_removal',
    };

    return {
      ...state,
      phase: 'vote_result',
      latestVoteRecord: record,
      voteHistory: [...state.voteHistory, record],
      publicEvents: [...state.publicEvents, event],
      nominatedPlayerIds: [],
      defenseQueueIds: [],
      defenseCurrentIndex: 0,
      revoteCandidateIds: null,
      isRevote: false,
    };
  }

  const maxCount = tally[0].count;
  const topCandidates = tally.filter((t) => t.count === maxCount);

  if (topCandidates.length > 1) {
    if (state.settings.tieRule === 'revote' && !state.isRevote) {
      const tiedIds = topCandidates.map((c) => c.targetId);
      const record: MafiaVoteRoundRecord = {
        dayNumber: state.dayNumber,
        isRevote: false,
        timedOut: Boolean(opts.timedOut),
        candidateRestriction: restriction,
        eligibleCandidateIds: eligibleCandidates.map((c) => c.id),
        votesByVoterId: { ...state.pendingVotes },
        tally,
        abstainCount,
        eliminatedPlayerId: null,
        eliminatedPlayerName: null,
        eliminatedPlayerRole: null,
        outcome: 'tie_revote',
      };
      const event: MafiaPublicEvent = {
        id: `evt-vote-tie-revote-${state.dayNumber}`,
        roundNumber: state.dayNumber,
        phase: 'vote',
        type: 'tie_revote',
      };

      return {
        ...state,
        phase: 'vote_result',
        revoteCandidateIds: tiedIds,
        latestVoteRecord: record,
        voteHistory: [...state.voteHistory, record],
        publicEvents: [...state.publicEvents, event],
      };
    }

    const record: MafiaVoteRoundRecord = {
      dayNumber: state.dayNumber,
      isRevote: state.isRevote,
      timedOut: Boolean(opts.timedOut),
      candidateRestriction: restriction,
      eligibleCandidateIds: eligibleCandidates.map((c) => c.id),
      votesByVoterId: { ...state.pendingVotes },
      tally,
      abstainCount,
      eliminatedPlayerId: null,
      eliminatedPlayerName: null,
      eliminatedPlayerRole: null,
      outcome: 'tie_no_elimination',
    };
    const event: MafiaPublicEvent = {
      id: `evt-vote-tie-none-${state.dayNumber}-${state.isRevote ? 2 : 1}`,
      roundNumber: state.dayNumber,
      phase: 'vote',
      type: 'tie_no_removal',
    };

    return {
      ...state,
      phase: 'vote_result',
      nominatedPlayerIds: [],
      defenseQueueIds: [],
      defenseCurrentIndex: 0,
      revoteCandidateIds: null,
      isRevote: false,
      latestVoteRecord: record,
      voteHistory: [...state.voteHistory, record],
      publicEvents: [...state.publicEvents, event],
    };
  }

  // Unique top candidate eliminated
  const eliminatedId = topCandidates[0].targetId;
  const eliminatedPlayer = state.players.find((p) => p.id === eliminatedId) || null;
  const updatedPlayers = eliminatedPlayer
    ? state.players.map((p) =>
        p.id === eliminatedPlayer.id
          ? {
              ...p,
              isAlive: false,
              eliminatedRound: state.dayNumber,
              eliminatedAtPhase: 'vote' as const,
            }
          : p
      )
    : state.players;

  const revealedRole =
    eliminatedPlayer && state.settings.revealRoleOnExit ? eliminatedPlayer.role : null;

  const record: MafiaVoteRoundRecord = {
    dayNumber: state.dayNumber,
    isRevote: state.isRevote,
    timedOut: Boolean(opts.timedOut),
    candidateRestriction: restriction,
    eligibleCandidateIds: eligibleCandidates.map((c) => c.id),
    votesByVoterId: { ...state.pendingVotes },
    tally,
    abstainCount,
    eliminatedPlayerId: eliminatedPlayer?.id ?? null,
    eliminatedPlayerName: eliminatedPlayer?.name ?? null,
    eliminatedPlayerRole: revealedRole,
    outcome: 'eliminated',
  };

  const nextEvents: MafiaPublicEvent[] = [
    ...state.publicEvents,
    {
      id: `evt-vote-elim-${state.dayNumber}-${state.isRevote ? 2 : 1}`,
      roundNumber: state.dayNumber,
      phase: 'vote',
      type: 'vote_removal',
      subjectName: eliminatedPlayer?.name ?? null,
      roleRevealed: revealedRole,
    },
  ];

  const victory = checkMafiaVictory(updatedPlayers);
  if (victory) {
    nextEvents.push({
      id: `evt-win-vote-${state.dayNumber}`,
      roundNumber: state.dayNumber,
      phase: 'vote',
      type: 'victory',
      subjectName: victory.winner,
    });
  }

  return {
    ...state,
    phase: victory ? 'ended' : 'vote_result',
    endedAtMs: victory ? nowMs : null,
    players: updatedPlayers,
    nominatedPlayerIds: [],
    defenseQueueIds: [],
    defenseCurrentIndex: 0,
    revoteCandidateIds: null,
    isRevote: false,
    latestVoteRecord: record,
    voteHistory: [...state.voteHistory, record],
    publicEvents: nextEvents,
    winner: victory ? victory.winner : null,
    winReason: victory ? victory.reason : null,
  };
}

export function advanceAfterVoteResult(state: MafiaMatchState): MafiaMatchState {
  if (state.winner) {
    return { ...state, phase: 'ended' };
  }
  if (state.phase !== 'vote_result') {
    throw new Error('advanceAfterVoteResult must be called during vote_result phase.');
  }

  // Trigger revote if tie_revote was just recorded
  if (state.latestVoteRecord?.outcome === 'tie_revote' && state.revoteCandidateIds?.length) {
    return {
      ...state,
      phase: 'voting',
      isRevote: true,
      pendingVotes: {},
    };
  }

  // Advance to next Night
  const nextNightNumber = state.nightNumber + 1;
  return {
    ...state,
    phase: 'night',
    nightNumber: nextNightNumber,
    nominatedPlayerIds: [],
    defenseQueueIds: [],
    defenseCurrentIndex: 0,
    revoteCandidateIds: null,
    isRevote: false,
    pendingVotes: {},
    currentNight: {
      nightNumber: nextNightNumber,
      isOpeningNight: false,
      mafiaTargetId: null,
      mafiaConfirmedById: null,
      doctorTargetId: null,
      doctorConfirmed: false,
      detectiveTargetId: null,
      detectiveResult: null,
      detectiveConfirmed: false,
    },
  };
}
