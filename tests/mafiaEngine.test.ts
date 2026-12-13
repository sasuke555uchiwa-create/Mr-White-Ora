import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  MAFIA_MAX_PLAYERS,
  MAFIA_MIN_PLAYERS,
  advanceAfterVoteResult,
  advanceFromDawn,
  canDoctorProtectTarget,
  checkMafiaVictory,
  completeOpeningNight,
  createMafiaMatch,
  getActiveNightSteps,
  getDefaultMafiaSettings,
  getInvestigationResult,
  getMafiaTeammatesForPlayer,
  getRecommendedMafiaPreset,
  resolveMafiaNight,
  resolveMafiaVoting,
  startNominationDefenseOrVoting,
  submitDetectiveInvestigation,
  submitDoctorProtection,
  submitMafiaNightKill,
  submitMafiaVote,
  toggleNomination,
  validateMafiaPlayerCount,
} from '../src/game/mafia/mafiaEngine';
import {
  clearActiveMafiaMatch,
  loadActiveMafiaMatch,
  saveActiveMafiaMatch,
} from '../src/game/mafia/mafiaStorage';
import { buildMafiaCaseFile } from '../src/game/mafia/mafiaCaseFile';
import { MafiaPlayerInput } from '../src/game/mafia/mafiaTypes';

function makeRoster(count: number): MafiaPlayerInput[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p${idx + 1}`,
    name: `Agent ${idx + 1}`,
    avatar: '',
  }));
}

const createMemoryStorage = () => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => (key in store ? store[key] : null),
    setItem: (key: string, value: string) => {
      store[key] = String(value);
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
};

describe('Mafia: Shadow City Engine & Case File Suite', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  it('validates 6–14 player bounds and faction balance presets strictly', () => {
    expect(validateMafiaPlayerCount(MAFIA_MIN_PLAYERS - 1)).toEqual({
      valid: false,
      reason: 'MIN_PLAYERS_REQUIRED',
    });
    expect(validateMafiaPlayerCount(MAFIA_MAX_PLAYERS + 1)).toEqual({
      valid: false,
      reason: 'MAX_PLAYERS_EXCEEDED',
    });

    for (let n = MAFIA_MIN_PLAYERS; n <= MAFIA_MAX_PLAYERS; n++) {
      expect(validateMafiaPlayerCount(n).valid).toBe(true);
      const preset = getRecommendedMafiaPreset(n);
      expect(preset.isValid).toBe(true);
      expect(preset.mafiaCount).toBeLessThan(n - preset.mafiaCount);
    }

    // Mafia count >= City count is rejected
    const invalidBalance = getRecommendedMafiaPreset(6, { mafiaCount: 3 });
    expect(invalidBalance.isValid).toBe(false);
    expect(invalidBalance.validationReason).toBe('FACTION_BALANCE_INVALID');
  });

  it('assigns roles cleanly and isolates Mafia teammate visibility from City roles', () => {
    const match = createMafiaMatch({
      players: makeRoster(8),
      settings: {
        mafiaCount: 2,
        enableDetective: true,
        enableDoctor: true,
        enableMafiaBoss: true,
      },
      rng: () => 0.42,
    });

    const mafiaPlayers = match.players.filter((p) => p.faction === 'mafia');
    const boss = match.players.find((p) => p.role === 'mafia_boss');
    const detective = match.players.find((p) => p.role === 'detective');
    const doctor = match.players.find((p) => p.role === 'doctor');

    expect(mafiaPlayers).toHaveLength(2);
    expect(boss).toBeDefined();
    expect(detective).toBeDefined();
    expect(doctor).toBeDefined();

    // Mafia operative sees their partner, excluding self; City roles see zero teammates
    const matesForBoss = getMafiaTeammatesForPlayer(match.players, boss!.id);
    expect(matesForBoss).toHaveLength(1);
    expect(matesForBoss[0].id).not.toBe(boss!.id);
    expect(getMafiaTeammatesForPlayer(match.players, detective!.id)).toEqual([]);
  });

  it('runs Opening Night with zero eliminations and transitions cleanly to Night 1 actions', () => {
    let match = createMafiaMatch({
      players: makeRoster(6),
      settings: getDefaultMafiaSettings(6),
      rng: () => 0.5,
    });

    expect(match.phase).toBe('opening_night');
    expect(getActiveNightSteps(match)).toEqual(['mafia_coordination']);

    match = completeOpeningNight(match);
    expect(match.phase).toBe('dawn');
    expect(match.latestDawnReport?.isOpeningNight).toBe(true);
    expect(match.latestDawnReport?.eliminatedPlayerId).toBeNull();
    expect(match.players.every((p) => p.isAlive)).toBe(true);

    match = advanceFromDawn(match);
    expect(match.phase).toBe('discussion');
    expect(match.dayNumber).toBe(1);

    // Optional nomination & defense flow
    const citizen = match.players.find((p) => p.faction === 'city')!;
    match = toggleNomination(match, citizen.id);
    expect(match.nominatedPlayerIds).toContain(citizen.id);

    match = startNominationDefenseOrVoting(match);
    expect(match.phase).toBe('defense');
    match = startNominationDefenseOrVoting(match);
    expect(match.phase).toBe('voting');
  });

  it('enforces Doctor consecutive-night protection rules, Doctor saves, and Mafia Boss investigation masking', () => {
    let match = createMafiaMatch({
      players: makeRoster(8),
      settings: {
        mafiaCount: 2,
        enableDetective: true,
        enableDoctor: true,
        enableMafiaBoss: true,
        doctorAllowConsecutiveProtection: false,
      },
      rng: () => 0.17,
    });

    // Advance from opening night -> day 1 -> vote all abstain -> night 1
    match = completeOpeningNight(match);
    match = advanceFromDawn(match);
    match = { ...match, phase: 'voting' };
    match.players.forEach((p) => {
      match = submitMafiaVote(match, p.id, 'ABSTAIN');
    });
    match = resolveMafiaVoting(match);
    expect(match.latestVoteRecord?.outcome).toBe('all_abstain');
    match = advanceAfterVoteResult(match);
    expect(match.phase).toBe('night');
    expect(match.nightNumber).toBe(1);

    const mafiaActor = match.players.find((p) => p.role === 'mafia')!;
    const boss = match.players.find((p) => p.role === 'mafia_boss')!;
    const doctor = match.players.find((p) => p.role === 'doctor')!;
    const detective = match.players.find((p) => p.role === 'detective')!;
    const citizen = match.players.find((p) => p.role === 'citizen')!;

    // Mafia targets citizen, Doctor protects citizen -> citizen survives!
    match = submitMafiaNightKill(match, mafiaActor.id, citizen.id);
    match = submitDoctorProtection(match, doctor.id, citizen.id);

    // Detective scans Mafia Boss -> must report 'city' (Boss cover); regular Mafia reports 'mafia'
    expect(getInvestigationResult(boss.role)).toBe('city');
    expect(getInvestigationResult(mafiaActor.role)).toBe('mafia');
    const scanRes = submitDetectiveInvestigation(match, detective.id, boss.id);
    expect(scanRes.result).toBe('city');
    match = scanRes.state;

    match = resolveMafiaNight(match);
    expect(match.phase).toBe('dawn');
    expect(match.latestDawnReport?.wasSavedByDoctor).toBe(true);
    expect(match.latestDawnReport?.eliminatedPlayerId).toBeNull();
    expect(match.players.find((p) => p.id === citizen.id)?.isAlive).toBe(true);

    // Advance to Night 2 and verify consecutive protection on same target is blocked
    match = advanceFromDawn(match);
    match = { ...match, phase: 'voting' };
    match.players.forEach((p) => {
      match = submitMafiaVote(match, p.id, 'ABSTAIN');
    });
    match = resolveMafiaVoting(match);
    match = advanceAfterVoteResult(match);

    expect(canDoctorProtectTarget(match, citizen.id)).toEqual({
      allowed: false,
      reason: 'CONSECUTIVE_PROTECTION_BLOCKED',
    });
    expect(() => submitDoctorProtection(match, doctor.id, citizen.id)).toThrow();
  });

  it('handles Secret Voting ties (revote -> no_elimination), duplicate vote rejection, and victory parity/elimination checks', () => {
    let match = createMafiaMatch({
      players: makeRoster(6),
      settings: {
        mafiaCount: 1,
        enableDetective: true,
        enableDoctor: true,
        enableMafiaBoss: false,
        tieRule: 'revote',
        allowAbstention: true,
      },
      rng: () => 0.3,
    });

    match = completeOpeningNight(match);
    match = advanceFromDawn(match);
    match = { ...match, phase: 'voting' };

    const p = match.players;
    // 2 votes for p[0], 2 votes for p[1], 2 abstains -> tie_revote
    match = submitMafiaVote(match, p[0].id, p[1].id);
    match = submitMafiaVote(match, p[2].id, p[1].id);
    match = submitMafiaVote(match, p[1].id, p[0].id);
    match = submitMafiaVote(match, p[3].id, p[0].id);
    match = submitMafiaVote(match, p[4].id, 'ABSTAIN');
    match = submitMafiaVote(match, p[5].id, 'ABSTAIN');

    // Duplicate vote rejected
    expect(() => submitMafiaVote(match, p[0].id, p[1].id)).toThrow();

    match = resolveMafiaVoting(match);
    expect(match.latestVoteRecord?.outcome).toBe('tie_revote');
    expect(match.revoteCandidateIds).toEqual(expect.arrayContaining([p[0].id, p[1].id]));

    match = advanceAfterVoteResult(match);
    expect(match.phase).toBe('voting');
    expect(match.isRevote).toBe(true);

    // Non-tied target disallowed on revote
    expect(() => submitMafiaVote(match, p[0].id, p[2].id)).toThrow();

    // Vote out the Mafia player to trigger City Victory immediately after vote resolution
    const mafiaPlayer = match.players.find((pl) => pl.faction === 'mafia')!;
    const cityPlayers = match.players.filter((pl) => pl.faction === 'city');

    // Case File cannot be created before match ends
    expect(() => buildMafiaCaseFile({ state: match, language: 'en' })).toThrow();

    // Force revoteCandidateIds clear scenario for clean elimination test on fresh day
    match = { ...match, revoteCandidateIds: null, isRevote: false, pendingVotes: {} };
    cityPlayers.forEach((voter) => {
      match = submitMafiaVote(match, voter.id, mafiaPlayer.id);
    });
    match = submitMafiaVote(match, mafiaPlayer.id, cityPlayers[0].id);

    match = resolveMafiaVoting(match, 200000);
    expect(match.phase).toBe('ended');
    expect(match.winner).toBe('city');
    expect(match.winReason).toBe('all_mafia_eliminated');

    const cf = buildMafiaCaseFile({ state: match, language: 'en' });
    expect(cf.gameType).toBe('mafia_shadow_city');
    expect(cf.mafiaSummary?.winningFaction).toBe('city');
    expect(cf.mafiaSummary?.playerRoles?.[mafiaPlayer.id]).toBe(mafiaPlayer.role);
  });

  it('triggers Mafia parity victory immediately after night elimination and persists active match locally', () => {
    let match = createMafiaMatch({
      players: makeRoster(6),
      settings: { mafiaCount: 2, enableDetective: true, enableDoctor: false },
      rng: () => 0.1,
    });

    // Save/load active local session
    saveActiveMafiaMatch(match);
    const loaded = loadActiveMafiaMatch();
    expect(loaded?.matchId).toBe(match.matchId);
    clearActiveMafiaMatch();
    expect(loadActiveMafiaMatch()).toBeNull();

    // Simulate 2 Mafia vs 3 City entering Night 1 -> Mafia eliminates 1 City -> 2 vs 2 parity -> Mafia wins immediately!
    const firstCity = match.players.find((p) => p.faction === 'city')!;
    const mafiaActor = match.players.find((p) => p.faction === 'mafia')!;
    const detectiveActor = match.players.find((p) => p.role === 'detective')!;
    match = {
      ...match,
      phase: 'night',
      nightNumber: 1,
      currentNight: { ...match.currentNight, isOpeningNight: false, nightNumber: 1 },
      players: match.players.map((p) =>
        p.id === firstCity.id ? { ...p, isAlive: false, eliminatedRound: 1, eliminatedAtPhase: 'vote' } : p
      ),
    };

    const nextCity = match.players.find(
      (p) => p.faction === 'city' && p.id !== firstCity.id && p.id !== detectiveActor.id
    )!;
    // Also verify Detective must act if alive & enabled before resolving night
    match = submitMafiaNightKill(match, mafiaActor.id, nextCity.id);
    if (detectiveActor.id !== firstCity.id) {
      expect(() => resolveMafiaNight(match, 999999)).toThrow('INCOMPLETE_NIGHT_ACTIONS');
      match = submitDetectiveInvestigation(match, detectiveActor.id, mafiaActor.id).state;
    }
    match = resolveMafiaNight(match, 999999);

    expect(checkMafiaVictory(match.players)).toEqual({
      winner: 'mafia',
      reason: 'mafia_parity_reached',
    });
    expect(match.phase).toBe('ended');
    expect(match.winner).toBe('mafia');
    expect(match.winReason).toBe('mafia_parity_reached');
  });

  it('enforces candidate-only voting after nomination defense and skips defense cleanly for open voting when no one is nominated or feature is disabled', async () => {
    const engine = await import('../src/game/mafia/mafiaEngine');
    let match = createMafiaMatch({
      players: makeRoster(6),
      settings: {
        ...getDefaultMafiaSettings(6),
        enableNominationDefense: true,
        allowAbstention: true,
      },
      rng: () => 0.4,
    });

    match = completeOpeningNight(match);
    match = advanceFromDawn(match);

    const nom1 = match.players[0];
    const nom2 = match.players[1];
    const nonNominated = match.players[2];

    match = toggleNomination(match, nom1.id);
    match = toggleNomination(match, nom2.id);

    // Enters defense first
    match = startNominationDefenseOrVoting(match);
    expect(match.phase).toBe('defense');
    expect(match.defenseQueueIds).toEqual([nom1.id, nom2.id]);
    expect(engine.getCurrentDefenseSpeaker(match)?.id).toBe(nom1.id);

    // Advance turn 1 -> speaker 2
    match = engine.advanceDefenseTurn(match, { skipped: false });
    expect(match.phase).toBe('defense');
    expect(engine.getCurrentDefenseSpeaker(match)?.id).toBe(nom2.id);

    // Skip speaker 2 -> transitions to voting restricted to [nom1, nom2]
    match = engine.advanceDefenseTurn(match, { skipped: true });
    expect(match.phase).toBe('voting');
    expect(match.defenseSkippedIds).toEqual([nom2.id]);
    expect(engine.getVoteRestrictionMode(match)).toBe('nominated');
    expect(engine.getEligibleVoteCandidates(match).map((c) => c.id)).toEqual([nom1.id, nom2.id]);

    // Non-nominated target is strictly rejected
    expect(() => submitMafiaVote(match, match.players[3].id, nonNominated.id)).toThrow(
      'NOMINATION_TARGET_RESTRICTED'
    );
    expect(() =>
      resolveMafiaVoting({
        ...match,
        pendingVotes: {
          [match.players[0].id]: nom2.id,
          [match.players[1].id]: nom1.id,
          [match.players[2].id]: nom1.id,
          [match.players[3].id]: nonNominated.id,
          [match.players[4].id]: 'ABSTAIN',
          [match.players[5].id]: 'ABSTAIN',
        },
      })
    ).toThrow('Invalid or restricted ballot target entry');

    // Open voting when no players are nominated
    let openMatch = createMafiaMatch({
      players: makeRoster(6),
      settings: { ...getDefaultMafiaSettings(6), enableNominationDefense: true },
      rng: () => 0.4,
    });
    openMatch = completeOpeningNight(openMatch);
    openMatch = advanceFromDawn(openMatch);
    openMatch = startNominationDefenseOrVoting(openMatch);
    expect(openMatch.phase).toBe('voting');
    expect(engine.getVoteRestrictionMode(openMatch)).toBe('open');
    expect(engine.getEligibleVoteCandidates(openMatch)).toHaveLength(6);

    // Disabled nominations reject toggleNomination and go straight to open voting
    let noNomMatch = createMafiaMatch({
      players: makeRoster(6),
      settings: { ...getDefaultMafiaSettings(6), enableNominationDefense: false },
      rng: () => 0.4,
    });
    noNomMatch = completeOpeningNight(noNomMatch);
    noNomMatch = advanceFromDawn(noNomMatch);
    expect(() => toggleNomination(noNomMatch, noNomMatch.players[0].id)).toThrow(
      'Nomination & Defense is disabled in match settings.'
    );
    noNomMatch = startNominationDefenseOrVoting(noNomMatch);
    expect(noNomMatch.phase).toBe('voting');
    expect(engine.getVoteRestrictionMode(noNomMatch)).toBe('open');
  });

  it('rejects partial/tampered ballots, self-votes, dead voters/targets, and handles sole-nominee & abstention timeout policies', async () => {
    const engine = await import('../src/game/mafia/mafiaEngine');
    let match = createMafiaMatch({
      players: makeRoster(6),
      settings: {
        ...getDefaultMafiaSettings(6),
        mafiaCount: 1,
        enableNominationDefense: true,
        allowAbstention: false,
      },
      rng: () => 0.25,
    });

    match = completeOpeningNight(match);
    match = advanceFromDawn(match);

    // Simulate player 5 eliminated earlier
    const deadPlayer = match.players[5];
    match = {
      ...match,
      players: match.players.map((p) => (p.id === deadPlayer.id ? { ...p, isAlive: false } : p)),
    };

    // Sole nominee with abstention disabled: nominee cannot self-vote or abstain, so getEligibleVoters excludes sole nominee to avoid deadlock
    const soleNominee = match.players[0];
    match = toggleNomination(match, soleNominee.id);
    match = startNominationDefenseOrVoting(match);
    match = engine.advanceDefenseTurn(match);
    expect(match.phase).toBe('voting');

    const eligibleVoters = engine.getEligibleVoters(match);
    expect(eligibleVoters.map((v) => v.id)).not.toContain(soleNominee.id);
    expect(eligibleVoters).toHaveLength(4);

    // Partial ballot strictly rejected
    const partial = submitMafiaVote(match, match.players[1].id, soleNominee.id);
    expect(() => resolveMafiaVoting(partial)).toThrow('INCOMPLETE_BALLOT');

    // Self-vote, dead voter, dead target, abstain when disabled all strictly rejected
    expect(() => submitMafiaVote(match, soleNominee.id, soleNominee.id)).toThrow();
    expect(() => submitMafiaVote(match, deadPlayer.id, soleNominee.id)).toThrow('VOTER_NOT_ELIGIBLE');
    expect(() => submitMafiaVote(match, match.players[1].id, deadPlayer.id)).toThrow('TARGET_NOT_ALIVE');
    expect(() => submitMafiaVote(match, match.players[1].id, 'ABSTAIN')).toThrow('ABSTENTION_DISABLED');

    // Abstention timeout helper rejected when allowAbstention is false
    expect(() => engine.applyVotingTimeoutAbstentions(partial)).toThrow('ABSTENTION_DISABLED');

    // Cancel voting on timeout preserves partial counts without elimination and continues cleanly to Night 1
    const cancelled = engine.cancelVotingOnTimeout(partial);
    expect(cancelled.phase).toBe('vote_result');
    expect(cancelled.latestVoteRecord?.outcome).toBe('timeout_no_elimination');
    expect(cancelled.latestVoteRecord?.timedOut).toBe(true);
    expect(cancelled.latestVoteRecord?.eliminatedPlayerId).toBeNull();
    expect(cancelled.publicEvents.some((e) => e.type === 'vote_timeout_none')).toBe(true);

    const nextNight = advanceAfterVoteResult(cancelled);
    expect(nextNight.phase).toBe('night');
    expect(nextNight.nightNumber).toBe(1);

    // When allowAbstention is true, missing voters auto-abstain cleanly on timeout
    let abstMatch = createMafiaMatch({
      players: makeRoster(6),
      settings: { ...getDefaultMafiaSettings(6), allowAbstention: true },
      rng: () => 0.25,
    });
    abstMatch = completeOpeningNight(abstMatch);
    abstMatch = advanceFromDawn(abstMatch);
    abstMatch = startNominationDefenseOrVoting(abstMatch);
    abstMatch = submitMafiaVote(abstMatch, abstMatch.players[0].id, abstMatch.players[1].id);
    abstMatch = engine.applyVotingTimeoutAbstentions(abstMatch);
    expect(Object.keys(abstMatch.pendingVotes)).toHaveLength(6);
    expect(abstMatch.pendingVotes[abstMatch.players[5].id]).toBe('ABSTAIN');
    const resolvedTimedOut = resolveMafiaVoting(abstMatch, 50000, { timedOut: true });
    expect(resolvedTimedOut.latestVoteRecord?.timedOut).toBe(true);
    expect(resolvedTimedOut.latestVoteRecord?.eliminatedPlayerId).toBe(abstMatch.players[1].id);
  });

  it('rejects incomplete night actions, dead-role actions, and leaks zero Detective info into dawn/public events', () => {
    let match = createMafiaMatch({
      players: makeRoster(8),
      settings: {
        mafiaCount: 2,
        enableDetective: true,
        enableDoctor: true,
        enableMafiaBoss: true,
      },
      rng: () => 0.35,
    });

    const mafia = match.players.find((p) => p.role === 'mafia')!;
    const doctor = match.players.find((p) => p.role === 'doctor')!;
    const detective = match.players.find((p) => p.role === 'detective')!;
    const citizen = match.players.find((p) => p.role === 'citizen')!;

    match = completeOpeningNight(match);
    match = advanceFromDawn(match);
    match = startNominationDefenseOrVoting(match);
    match.players.forEach((p) => {
      match = submitMafiaVote(match, p.id, 'ABSTAIN');
    });
    match = resolveMafiaVoting(match);
    match = advanceAfterVoteResult(match);

    // Missing all night actions -> INCOMPLETE_NIGHT_ACTIONS
    expect(() => resolveMafiaNight(match)).toThrow('INCOMPLETE_NIGHT_ACTIONS');

    // Only Mafia acted (Doctor + Detective missing) -> INCOMPLETE_NIGHT_ACTIONS
    const step1 = submitMafiaNightKill(match, mafia.id, citizen.id);
    expect(() => resolveMafiaNight(step1)).toThrow('INCOMPLETE_NIGHT_ACTIONS');

    // Mafia + Doctor acted (Detective missing) -> INCOMPLETE_NIGHT_ACTIONS
    const step2 = submitDoctorProtection(step1, doctor.id, doctor.id);
    expect(() => resolveMafiaNight(step2)).toThrow('INCOMPLETE_NIGHT_ACTIONS');

    // All three acted -> succeeds cleanly, and public Dawn report / events contain ZERO Detective info
    const scanOut = submitDetectiveInvestigation(step2, detective.id, mafia.id);
    expect(scanOut.result).toBe('mafia');
    const dawnState = resolveMafiaNight(scanOut.state);
    expect(dawnState.phase).toBe('dawn');
    expect(JSON.stringify(dawnState.latestDawnReport)).not.toContain('detective');
    expect(
      dawnState.publicEvents.every(
        (ev) => !JSON.stringify(ev).toLowerCase().includes('detective')
      )
    ).toBe(true);

    // Dead Doctor / dead Detective / dead Mafia are absent from active night steps & throw if called
    const deadRolesNight: typeof dawnState = {
      ...dawnState,
      phase: 'night',
      nightNumber: 2,
      currentNight: {
        nightNumber: 2,
        isOpeningNight: false,
        mafiaTargetId: null,
        mafiaConfirmedById: null,
        doctorTargetId: null,
        doctorConfirmed: false,
        detectiveTargetId: null,
        detectiveResult: null,
        detectiveConfirmed: false,
      },
      players: dawnState.players.map((p) =>
        p.id === doctor.id || p.id === detective.id ? { ...p, isAlive: false } : p
      ),
    };
    expect(getActiveNightSteps(deadRolesNight)).toEqual(['mafia']);
    expect(() => submitDoctorProtection(deadRolesNight, doctor.id, citizen.id)).toThrow(
      'Only the living Doctor may protect a player.'
    );
    expect(() => submitDetectiveInvestigation(deadRolesNight, detective.id, mafia.id)).toThrow(
      'Only the living Detective may investigate.'
    );
    const deadMafiaNight = {
      ...deadRolesNight,
      players: deadRolesNight.players.map((p) => (p.id === mafia.id ? { ...p, isAlive: false } : p)),
    };
    expect(() => submitMafiaNightKill(deadMafiaNight, mafia.id, citizen.id)).toThrow(
      'Only a living Mafia player may select a night target.'
    );
  });

  it('produces accurate Mafia Case Files (zero invented XP/points, no victory misclassified as elimination, abstain-safe accuracy) & validates saved match migration/expiry', async () => {
    const storage = await import('../src/game/mafia/mafiaStorage');
    let match = createMafiaMatch({
      players: makeRoster(6),
      settings: {
        mafiaCount: 1,
        enableDetective: false,
        enableDoctor: false,
        allowAbstention: true,
      },
      rng: () => 0.15,
    });

    const mafiaPlayer = match.players.find((p) => p.faction === 'mafia')!;
    const cityPlayers = match.players.filter((p) => p.faction === 'city');

    // Day 1: 4 city players vote mafia out, 1 city player abstains, mafia votes city[0]
    match = completeOpeningNight(match);
    match = advanceFromDawn(match);
    match = startNominationDefenseOrVoting(match);
    cityPlayers.forEach((voter, idx) => {
      match = submitMafiaVote(match, voter.id, idx === 0 ? 'ABSTAIN' : mafiaPlayer.id);
    });
    match = submitMafiaVote(match, mafiaPlayer.id, cityPlayers[1].id);
    match = resolveMafiaVoting(match, 250000);

    expect(match.phase).toBe('ended');
    const cf = buildMafiaCaseFile({ state: match, language: 'en' });

    expect(cf.schemaVersion).toBe(2);
    expect(cf.winningFaction).toBe('city_faction');
    expect(cf.winReason).toBe('all_mafia_eliminated');

    // Zero invented points or XP
    cf.players.forEach((dp) => {
      expect(dp.pointsEarned).toBe(0);
      expect(dp.xpEarned).toBeUndefined();
    });

    // Abstaining-only player cast 1 ballot but 0 verifiable targeting ballots -> insufficient_data
    const abstainerDossier = cf.players.find((dp) => dp.playerId === cityPlayers[0].id)!;
    expect(abstainerDossier.totalVotesCast).toBe(1);
    expect(abstainerDossier.voteAccuracyStatus).toBe('insufficient_data');
    expect(abstainerDossier.voteAccuracyPct).toBeNull();

    // Victory event MUST NOT be mapped to player_eliminated
    const elimEvents = cf.specialEvents.filter((ev) => ev.type === 'player_eliminated');
    expect(elimEvents).toHaveLength(1);
    expect(elimEvents[0].targetName).toBe(mafiaPlayer.name);

    // Storage migration/validation tests:
    // 1. Legacy v1 payload migrates safely
    const fresh = createMafiaMatch({
      players: makeRoster(6),
      settings: getDefaultMafiaSettings(6),
      rng: () => 0.2,
    });
    const legacyV1 = { ...fresh } as Record<string, unknown>;
    delete legacyV1.schemaVersion;
    delete legacyV1.defenseQueueIds;
    delete legacyV1.defenseCurrentIndex;
    delete legacyV1.defenseSkippedIds;
    delete legacyV1.roleRevealCompleted;

    const migrated = storage.validateAndMigrateMafiaMatch(legacyV1);
    expect(migrated).not.toBeNull();
    expect(migrated?.defenseQueueIds).toEqual([]);
    expect(migrated?.defenseCurrentIndex).toBe(0);
    expect(migrated?.roleRevealCompleted).toBe(true);

    // 2. Expired session (> 7 days) is rejected & cleared
    localStorage.setItem(
      'blacksite_mafia_active_match_v1',
      JSON.stringify({ ...fresh, startedAtMs: Date.now() - 8 * 24 * 60 * 60 * 1000 })
    );
    expect(loadActiveMafiaMatch()).toBeNull();
    expect(localStorage.getItem('blacksite_mafia_active_match_v1')).toBeNull();

    // 3. Ended or corrupted payload is rejected & cleared
    localStorage.setItem('blacksite_mafia_active_match_v1', '{broken-json');
    expect(loadActiveMafiaMatch()).toBeNull();
    expect(localStorage.getItem('blacksite_mafia_active_match_v1')).toBeNull();
    localStorage.setItem(
      'blacksite_mafia_active_match_v1',
      JSON.stringify({ ...fresh, phase: 'ended', winner: 'city' })
    );
    expect(loadActiveMafiaMatch()).toBeNull();
    expect(localStorage.getItem('blacksite_mafia_active_match_v1')).toBeNull();
  });
});
