// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { GamePhase } from '../types';
import {
  advanceFromDawn,
  completeOpeningNight,
  createMafiaMatch,
  getDefaultMafiaSettings,
  resolveMafiaVoting,
  startNominationDefenseOrVoting,
  submitMafiaVote,
  toggleNomination,
} from '../src/game/mafia/mafiaEngine';
import { buildMafiaCaseFile } from '../src/game/mafia/mafiaCaseFile';
import { MafiaMatchState, MafiaPlayerInput } from '../src/game/mafia/mafiaTypes';
import { saveSettings } from '../services/storageService';
import { MafiaDiscussionScreen } from '../components/mafia/MafiaDiscussionScreen';
import { MafiaDefenseScreen } from '../components/mafia/MafiaDefenseScreen';
import { MafiaVotingScreen } from '../components/mafia/MafiaVotingScreen';
import { MafiaResultScreen } from '../components/mafia/MafiaResultScreen';
import { CaseFileScreen } from '../components/CaseFileScreen';
import { useMafiaMatch } from '../hooks/useMafiaMatch';

vi.mock('../services/soundService', () => ({
  playSound: vi.fn(),
}));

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

function makeSquad(count = 6): MafiaPlayerInput[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `sq-${idx + 1}`,
    name: `Operative ${idx + 1}`,
    avatar: '',
  }));
}

function setLanguage(language: 'ar' | 'en' | 'fr') {
  saveSettings({
    language,
    soundVolume: 0,
    hapticEnabled: false,
    theme: 'dark',
    buttonColor: 'default',
    avatar: '👤',
  });
}

describe('Mafia: Shadow City UI, Timers, Hook Rematch & RTL/LTR Suite', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    setLanguage('en');
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('auto-advances Discussion timer on expiry and supports pause/resume', () => {
    vi.useFakeTimers();
    let match = createMafiaMatch({
      players: makeSquad(6),
      settings: {
        ...getDefaultMafiaSettings(6),
        discussionDurationSeconds: 15,
      },
      rng: () => 0.3,
    });
    match = completeOpeningNight(match);
    match = advanceFromDawn(match);

    const onProceed = vi.fn();
    render(
      <MafiaDiscussionScreen
        match={match}
        onToggleNomination={vi.fn()}
        onProceedToDefenseOrVoting={onProceed}
      />
    );

    expect(screen.getByText('0:15')).toBeTruthy();

    // Pause for 3 seconds -> timer stays at 0:15
    fireEvent.click(screen.getByRole('button', { name: /pause discussion timer/i }));
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByText('0:15')).toBeTruthy();
    expect(onProceed).not.toHaveBeenCalled();

    // Resume and tick down 15s -> auto-advances cleanly once
    fireEvent.click(screen.getByRole('button', { name: /resume discussion timer/i }));
    act(() => {
      vi.advanceTimersByTime(15000);
    });
    expect(onProceed).toHaveBeenCalledTimes(1);
  });

  it('runs Individual Defense queue with skip turn & countdown expiry auto-advance', () => {
    vi.useFakeTimers();
    let match = createMafiaMatch({
      players: makeSquad(6),
      settings: {
        ...getDefaultMafiaSettings(6),
        enableNominationDefense: true,
        defenseDurationSeconds: 10,
      },
      rng: () => 0.3,
    });
    match = completeOpeningNight(match);
    match = advanceFromDawn(match);
    match = toggleNomination(match, match.players[0].id);
    match = toggleNomination(match, match.players[1].id);
    match = startNominationDefenseOrVoting(match);

    const onAdvance = vi.fn();
    render(<MafiaDefenseScreen match={match} onAdvanceDefense={onAdvance} />);

    expect(screen.getByText('1 / 2')).toBeTruthy();
    expect(screen.getByText('0:10')).toBeTruthy();

    // Skip button records skipped=true
    fireEvent.click(screen.getByRole('button', { name: /skip turn/i }));
    expect(onAdvance).toHaveBeenCalledWith(true);

    // Re-render for fresh turn and test auto-advance on 0:00
    cleanup();
    const onAdvanceExpiry = vi.fn();
    render(<MafiaDefenseScreen match={match} onAdvanceDefense={onAdvanceExpiry} />);
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(onAdvanceExpiry).toHaveBeenCalledWith(false);
  });

  it('enforces Secret Voting timeout auto-abstention when enabled and Extend / Close Vote controls when abstention is disabled', () => {
    vi.useFakeTimers();

    // Case A: allowAbstention = true -> auto-submits timeout abstentions
    let matchAbstain = createMafiaMatch({
      players: makeSquad(6),
      settings: {
        ...getDefaultMafiaSettings(6),
        enableNominationDefense: true,
        allowAbstention: true,
        votingDurationSeconds: 15,
      },
      rng: () => 0.3,
    });
    matchAbstain = completeOpeningNight(matchAbstain);
    matchAbstain = advanceFromDawn(matchAbstain);
    matchAbstain = toggleNomination(matchAbstain, matchAbstain.players[0].id);
    matchAbstain = toggleNomination(matchAbstain, matchAbstain.players[1].id);
    matchAbstain = startNominationDefenseOrVoting(matchAbstain);
    matchAbstain = { ...matchAbstain, phase: 'voting' };

    const onTimeoutAbstain = vi.fn();
    render(
      <MafiaVotingScreen
        match={matchAbstain}
        onVotingComplete={vi.fn()}
        onVotingTimeoutAbstain={onTimeoutAbstain}
        onCancelTimedOutVoting={vi.fn()}
      />
    );
    expect(screen.getByText(/restricted to nominated \(2\)/i)).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(15000);
    });
    expect(onTimeoutAbstain).toHaveBeenCalledTimes(1);

    // Case B: allowAbstention = false -> shows Extend (+30s) & Close Vote without fabricating abstentions
    cleanup();
    const matchNoAbstain: MafiaMatchState = {
      ...matchAbstain,
      settings: { ...matchAbstain.settings, allowAbstention: false },
    };
    const onCancel = vi.fn();
    const onNoFabAbstain = vi.fn();
    render(
      <MafiaVotingScreen
        match={matchNoAbstain}
        onVotingComplete={vi.fn()}
        onVotingTimeoutAbstain={onNoFabAbstain}
        onCancelTimedOutVoting={onCancel}
      />
    );
    act(() => {
      vi.advanceTimersByTime(15000);
    });
    expect(onNoFabAbstain).not.toHaveBeenCalled();
    expect(screen.getByText(/ballot timer expired/i)).toBeTruthy();

    // Extend resets timer cleanly
    fireEvent.click(screen.getByRole('button', { name: /extend timer/i }));
    expect(screen.getByText('0:30')).toBeTruthy();

    // Fast-forward again -> click Close Vote
    act(() => {
      vi.advanceTimersByTime(30000);
    });
    fireEvent.click(screen.getByRole('button', { name: /close vote/i }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('displays daytime deciding elimination on MafiaResultScreen and renders both v2 & v1 Mafia Case Files accurately in Arabic RTL and English LTR', () => {
    // Trigger daytime Mafia parity win
    let match = createMafiaMatch({
      players: makeSquad(6),
      settings: {
        ...getDefaultMafiaSettings(6),
        mafiaCount: 2,
        enableDetective: false,
        enableDoctor: false,
      },
      rng: () => 0.2,
    });
    const cityPlayers = match.players.filter((p) => p.faction === 'city');
    const mafiaPlayers = match.players.filter((p) => p.faction === 'mafia');

    // Eliminate 1 city earlier, then vote out 2nd city on Day 2 -> parity (2 vs 2)
    match = {
      ...match,
      dayNumber: 2,
      phase: 'voting',
      players: match.players.map((p) =>
        p.id === cityPlayers[0].id
          ? { ...p, isAlive: false, eliminatedRound: 1, eliminatedAtPhase: 'night' }
          : p
      ),
    };
    const votedCity = cityPlayers[1];
    match.players
      .filter((p) => p.isAlive)
      .forEach((voter) => {
        match = submitMafiaVote(
          match,
          voter.id,
          voter.id === votedCity.id ? mafiaPlayers[0].id : votedCity.id
        );
      });
    match = resolveMafiaVoting(match, 300000);
    const cfV2 = buildMafiaCaseFile({ state: match, language: 'en' });

    // Result screen must display Deciding Vote Outcome (not Night)
    render(
      <MafiaResultScreen
        match={match}
        caseFile={cfV2}
        onOpenCaseFile={vi.fn()}
        onPlayAgain={vi.fn()}
        onGoHome={vi.fn()}
      />
    );
    expect(
      screen.getByText(new RegExp(`Deciding Vote Outcome: ${votedCity.name} removed`, 'i'))
    ).toBeTruthy();

    // Switch to Arabic RTL and render CaseFileScreen (v2)
    cleanup();
    setLanguage('ar');
    const { container: rtlContainer } = render(
      <CaseFileScreen caseFile={cfV2} onBack={vi.fn()} />
    );
    expect(rtlContainer.firstElementChild?.getAttribute('dir')).toBe('rtl');
    expect(screen.getByText('السجل الزمني العام للعملية')).toBeTruthy();

    // Also render legacy v1 Mafia Case File cleanly in English LTR
    cleanup();
    setLanguage('en');
    const legacyV1 = {
      ...cfV2,
      schemaVersion: undefined,
      winningFaction: 'undercover_solo' as const,
      winReason: 'citizens_wrong_vote' as const,
    };
    const { container: ltrContainer } = render(
      <CaseFileScreen caseFile={legacyV1} onBack={vi.fn()} />
    );
    expect(ltrContainer.firstElementChild?.getAttribute('dir')).toBe('ltr');
    expect(screen.getByRole('heading', { name: 'MAFIA SYNDICATE VICTORY' })).toBeTruthy();
  });

  it('resets prior match logs, eliminations, and nominations cleanly on Play Again (useMafiaMatch)', () => {
    const navigate = vi.fn();
    const { result } = renderHook(() => useMafiaMatch({ navigate }));

    act(() => {
      result.current.startNewMafiaMatch(
        { ...getDefaultMafiaSettings(6), enableNominationDefense: true },
        makeSquad(6)
      );
    });
    expect(navigate).toHaveBeenLastCalledWith(GamePhase.MAFIA_REVEAL);
    expect(result.current.savedSavedSession).not.toBeNull();

    act(() => {
      result.current.finishRoleReveal();
    });
    expect(navigate).toHaveBeenLastCalledWith(GamePhase.MAFIA_NIGHT);

    act(() => {
      result.current.completeNightPhase();
    });
    expect(navigate).toHaveBeenLastCalledWith(GamePhase.MAFIA_DAWN);

    act(() => {
      result.current.continueFromDawn();
    });
    expect(navigate).toHaveBeenLastCalledWith(GamePhase.MAFIA_DISCUSSION);

    act(() => {
      result.current.toggleDiscussionNomination('sq-1');
    });
    expect(result.current.matchState?.nominatedPlayerIds).toContain('sq-1');

    // Play Again with same squad must clear all logs/nominations and return to MAFIA_REVEAL
    const firstMatchId = result.current.matchState?.matchId;
    act(() => {
      result.current.playAgainSameSquad();
    });

    expect(result.current.matchState?.matchId).not.toBe(firstMatchId);
    expect(result.current.matchState?.dayNumber).toBe(0);
    expect(result.current.matchState?.nightNumber).toBe(0);
    expect(result.current.matchState?.nominatedPlayerIds).toEqual([]);
    expect(result.current.matchState?.defenseQueueIds).toEqual([]);
    expect(result.current.matchState?.publicEvents).toEqual([]);
    expect(result.current.matchState?.players.every((p) => p.isAlive)).toBe(true);
    expect(result.current.matchState?.roleRevealCompleted).toBe(false);
    expect(navigate).toHaveBeenLastCalledWith(GamePhase.MAFIA_REVEAL);
  });
});
