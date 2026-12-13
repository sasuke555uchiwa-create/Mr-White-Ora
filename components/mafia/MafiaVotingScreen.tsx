import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock,
  MinusCircle,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  XCircle,
} from 'lucide-react';
import {
  getEligibleVoteCandidates,
  getEligibleVoters,
  getVoteRestrictionMode,
} from '../../src/game/mafia/mafiaEngine';
import { MafiaMatchState } from '../../src/game/mafia/mafiaTypes';
import { getSettings } from '../../services/storageService';
import { playSound } from '../../services/soundService';
import { Avatar } from '../Avatar';
import {
  BlacksiteIcon,
  BlacksiteScreenBackdrop,
  BottomActionBar,
  ClassifiedDossierPanel,
  ClassifiedStamp,
  DossierHeaderBand,
  IntelligencePanel,
  InteractiveCard,
  StatusIndicator,
  TacticalButton,
} from '../ui/BlacksiteUI';

interface MafiaVotingScreenProps {
  match: MafiaMatchState;
  onVotingComplete: (votesByVoterId: Record<string, string>) => void;
  onVotingTimeoutAbstain: (partialVotes: Record<string, string>) => void;
  onCancelTimedOutVoting: (partialVotes: Record<string, string>) => void;
}

export const MafiaVotingScreen: React.FC<MafiaVotingScreenProps> = ({
  match,
  onVotingComplete,
  onVotingTimeoutAbstain,
  onCancelTimedOutVoting,
}) => {
  const lang = getSettings().language || 'ar';
  const isRTL = ['ar', 'sa'].includes(lang);
  const langKey = isRTL ? 'ar' : lang === 'fr' ? 'fr' : 'en';

  const eligibleVoters = useMemo(() => getEligibleVoters(match), [match]);
  const eligibleCandidates = useMemo(() => getEligibleVoteCandidates(match), [match]);
  const restrictionMode = useMemo(() => getVoteRestrictionMode(match), [match]);

  const initialVotingSeconds = Math.max(15, match.settings.votingDurationSeconds);
  const [voterIndex, setVoterIndex] = useState(0);
  const [handoffConfirmed, setHandoffConfirmed] = useState(false);
  const [selectedTarget, setSelectedTarget] = useState<string | null>(null);
  const [votes, setVotes] = useState<Record<string, string>>(() => ({
    ...match.pendingVotes,
  }));

  const [timeLeft, setTimeLeft] = useState(initialVotingSeconds);
  const [isPaused, setIsPaused] = useState(false);

  const timeoutDispatchedRef = useRef(false);
  const votesRef = useRef(votes);
  votesRef.current = votes;
  const onTimeoutAbstainRef = useRef(onVotingTimeoutAbstain);
  onTimeoutAbstainRef.current = onVotingTimeoutAbstain;

  const votingRoundKey = `${match.dayNumber}-${match.isRevote ? 'revote' : 'primary'}`;

  useEffect(() => {
    setTimeLeft(initialVotingSeconds);
    setIsPaused(false);
    timeoutDispatchedRef.current = false;
  }, [votingRoundKey, initialVotingSeconds]);

  useEffect(() => {
    if (isPaused) return;
    if (timeLeft <= 0) {
      if (match.settings.allowAbstention && !timeoutDispatchedRef.current) {
        timeoutDispatchedRef.current = true;
        onTimeoutAbstainRef.current(votesRef.current);
      }
      return;
    }

    const timer = window.setInterval(() => {
      setTimeLeft((prev) => {
        const next = Math.max(0, prev - 1);
        if (next === 0 && prev === 1) {
          playSound('timeUp');
        } else if (next > 0 && next <= 5) {
          playSound('tick');
        }
        return next;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isPaused, timeLeft, match.settings.allowAbstention]);

  const currentVoter = eligibleVoters[voterIndex];
  const isTimedOut = timeLeft <= 0;

  if (!currentVoter) return null;

  const isLastVoter = voterIndex >= eligibleVoters.length - 1;

  const copy = {
    ar: {
      badge: match.isRevote ? 'جولة إعادة التصويت' : `تصويت اليوم ${match.dayNumber}`,
      title: match.isRevote ? 'إعادة التصويت' : 'التصويت السري',
      subtitle: 'صوت واحد سري لكل لاعب حي لتحديد من يخرج من الجولة.',
      restrictionNominated: `التصويت محصور في المرشحين (${eligibleCandidates.length})`,
      restrictionRevote: `جولة إعادة بين المتعادلين (${eligibleCandidates.length})`,
      restrictionOpen: 'تصويت مفتوح على جميع الأحياء',
      passTo: `مرر الجهاز إلى ${currentVoter.name}`,
      privacyNote: 'تأكد من سرية الشاشة قبل الإدلاء بصوتك.',
      unlockVote: `أنا ${currentVoter.name} — افتح بطاقة التصويت`,
      chooseSuspect: 'اختر اللاعب المراد إخراجه من الجولة:',
      abstain: 'امتناع عن التصويت',
      confirmVote: isLastVoter ? 'تأكيد وإظهار نتيجة التصويت' : 'تأكيد الصوت وإخفاء الشاشة',
      progress: `${voterIndex + 1} / ${eligibleVoters.length}`,
      timeoutTitle: 'انتهى وقت التصويت!',
      timeoutDescAbstainDisabled:
        'الامتناع عن التصويت معطّل في الإعدادات. لم تكتمل جميع البطاقات في الوقت المحدد.',
      timeoutCounts: `الأصوات المسجلة: ${Object.keys(votes).length} / ${eligibleVoters.length}`,
      extendBtn: 'تمديد الوقت (+30 ثانية)',
      cancelVoteBtn: 'إنهاء التصويت دون إقصاء',
    },
    fr: {
      badge: match.isRevote ? 'SECOND TOUR' : `VOTE JOUR ${match.dayNumber}`,
      title: match.isRevote ? 'Départage des ex æquo' : 'Vote Secret de la Cité',
      subtitle: 'Un bulletin secret par joueur vivant.',
      restrictionNominated: `Limité aux ${eligibleCandidates.length} nominé(s)`,
      restrictionRevote: `Second tour : ${eligibleCandidates.length} ex æquo`,
      restrictionOpen: 'Vote ouvert à toute la table',
      passTo: `Passez l’appareil à ${currentVoter.name}`,
      privacyNote: 'Vérifiez que personne ne voit votre écran avant de voter.',
      unlockVote: `Je suis ${currentVoter.name} — Voter`,
      chooseSuspect: 'Choisissez le joueur à retirer de la manche :',
      abstain: 'S’abstenir',
      confirmVote: isLastVoter ? 'Valider et afficher le résultat' : 'Valider et passer au suivant',
      progress: `${voterIndex + 1} / ${eligibleVoters.length}`,
      timeoutTitle: 'Temps de vote écoulé !',
      timeoutDescAbstainDisabled:
        'L’abstention est désactivée : tous les bulletins n’ont pas été validés à temps.',
      timeoutCounts: `Bulletins reçus : ${Object.keys(votes).length} / ${eligibleVoters.length}`,
      extendBtn: 'Prolonger (+30s)',
      cancelVoteBtn: 'Clore sans élimination',
    },
    en: {
      badge: match.isRevote ? 'TIE REVOTE' : `DAY ${match.dayNumber} BALLOT`,
      title: match.isRevote ? 'Runoff Secret Ballot' : 'Secret City Ballot',
      subtitle: 'One private ballot per eligible operative.',
      restrictionNominated: `Restricted to Nominated (${eligibleCandidates.length})`,
      restrictionRevote: `Tied Runoff Candidates (${eligibleCandidates.length})`,
      restrictionOpen: 'Open Table Ballot',
      passTo: `Pass device to ${currentVoter.name}`,
      privacyNote: 'Ensure no one else is watching before unlocking your ballot.',
      unlockVote: `I am ${currentVoter.name} — Open Ballot`,
      chooseSuspect: 'Select who should be removed from this round:',
      abstain: 'Abstain Vote',
      confirmVote: isLastVoter ? 'Seal Final Ballot & Reveal Tally' : 'Lock Ballot & Pass Next',
      progress: `${voterIndex + 1} / ${eligibleVoters.length}`,
      timeoutTitle: 'Ballot Timer Expired!',
      timeoutDescAbstainDisabled:
        'Abstention is disabled in settings, and not all ballots were completed before time ran out.',
      timeoutCounts: `Submitted Ballots: ${Object.keys(votes).length} / ${eligibleVoters.length}`,
      extendBtn: 'Extend Timer (+30s)',
      cancelVoteBtn: 'Close Vote (No Removal)',
    },
  }[langKey];

  const restrictionLabel =
    restrictionMode === 'revote'
      ? copy.restrictionRevote
      : restrictionMode === 'nominated'
      ? copy.restrictionNominated
      : copy.restrictionOpen;

  const mins = Math.floor(timeLeft / 60);
  const secs = timeLeft % 60;

  const handleConfirmBallot = () => {
    if (!selectedTarget || isTimedOut) return;
    playSound('voteConfirm');
    const updatedVotes = {
      ...votes,
      [currentVoter.id]: selectedTarget,
    };
    setVotes(updatedVotes);
    setSelectedTarget(null);
    setHandoffConfirmed(false);

    if (isLastVoter) {
      timeoutDispatchedRef.current = true;
      onVotingComplete(updatedVotes);
    } else {
      setVoterIndex((idx) => idx + 1);
    }
  };

  return (
    <div className="flex flex-col min-h-full relative px-4 sm:px-6 pt-3 pb-0 max-w-2xl mx-auto w-full">
      <BlacksiteScreenBackdrop bgKey="voting" texture="carbon" />
      <div className="relative z-10 flex flex-col flex-1 space-y-3">
        <DossierHeaderBand
          accent="crimson"
          texture="carbon"
          badge={<ClassifiedStamp tone="crimson">{copy.badge}</ClassifiedStamp>}
          title={copy.title}
          subtitle={copy.subtitle}
          icon={<BlacksiteIcon name="secretVote" size={20} />}
          action={
            <button
              type="button"
              onClick={() => setIsPaused((p) => !p)}
              aria-label={isPaused ? 'Resume voting timer' : 'Pause voting timer'}
              className={`min-w-[44px] min-h-[44px] px-3 rounded-[10px] bg-bg-card border flex items-center gap-2 font-mono-code font-bold text-sm tabular-nums ${
                timeLeft <= 10
                  ? 'border-[#963F46] text-danger-text'
                  : 'border-border-strong text-text-main'
              }`}
            >
              {isPaused ? <Play size={15} /> : <Pause size={15} />}
              <span dir="ltr">
                {mins}:{String(secs).padStart(2, '0')}
              </span>
            </button>
          }
        />

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <StatusIndicator tone={restrictionMode === 'open' ? 'neutral' : 'gold'}>
            {restrictionLabel}
          </StatusIndicator>
          <StatusIndicator tone="crimson">
            <span dir="ltr" className="tabular-nums">
              {copy.progress}
            </span>
          </StatusIndicator>
        </div>

        {isTimedOut && !match.settings.allowAbstention ? (
          <ClassifiedDossierPanel className="my-auto p-6 text-center space-y-4 border-[#963F46]/60">
            <div className="w-14 h-14 rounded-[12px] bg-[#963F46]/15 border border-[#963F46]/50 flex items-center justify-center mx-auto">
              <Clock size={26} className="text-danger-text" />
            </div>
            <h2 className="text-xl font-extrabold text-danger-text">{copy.timeoutTitle}</h2>
            <p className="text-xs sm:text-sm text-text-muted leading-relaxed">
              {copy.timeoutDescAbstainDisabled}
            </p>
            <StatusIndicator tone="neutral">
              <span className="tabular-nums">{copy.timeoutCounts}</span>
            </StatusIndicator>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <TacticalButton
                variant="primary"
                size="lg"
                fullWidth
                onClick={() => {
                  playSound('click');
                  setTimeLeft(30);
                  setIsPaused(false);
                }}
                icon={<RefreshCw size={16} />}
              >
                {copy.extendBtn}
              </TacticalButton>
              <TacticalButton
                variant="secondary"
                size="lg"
                fullWidth
                onClick={() => onCancelTimedOutVoting(votes)}
                icon={<XCircle size={16} />}
              >
                {copy.cancelVoteBtn}
              </TacticalButton>
            </div>
          </ClassifiedDossierPanel>
        ) : !handoffConfirmed ? (
          <IntelligencePanel className="my-auto p-6 sm:p-8 text-center space-y-5 border-[#963F46]/45">
            <Avatar avatar={currentVoter.avatar} name={currentVoter.name} size={78} className="mx-auto" />
            <div className="space-y-2">
              <h2 className="text-xl font-extrabold text-text-main">{copy.passTo}</h2>
              <p className="text-xs text-text-muted flex items-center justify-center gap-1.5">
                <ShieldAlert size={15} className="text-danger-text shrink-0" />
                <span>{copy.privacyNote}</span>
              </p>
            </div>
            <TacticalButton
              variant="danger"
              size="lg"
              fullWidth
              disabled={isTimedOut}
              onClick={() => {
                playSound('handoff');
                setHandoffConfirmed(true);
              }}
              icon={<Smartphone size={18} />}
            >
              {copy.unlockVote}
            </TacticalButton>
          </IntelligencePanel>
        ) : (
          <div className="flex flex-col flex-1 space-y-4">
            <IntelligencePanel className="p-4 sm:p-5 space-y-4 border-[#963F46]/45">
              <p className="text-xs font-bold text-text-muted">{copy.chooseSuspect}</p>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {eligibleCandidates
                  .filter((cand) => cand.id !== currentVoter.id)
                  .map((cand) => {
                    const selected = selectedTarget === cand.id;
                    return (
                      <InteractiveCard
                        key={cand.id}
                        selected={selected}
                        disabled={isTimedOut}
                        accent="crimson"
                        onClick={() => {
                          if (isTimedOut) return;
                          playSound('click');
                          setSelectedTarget(cand.id);
                        }}
                        className="p-3 flex flex-col items-center gap-2"
                      >
                        <Avatar avatar={cand.avatar} name={cand.name} size={44} />
                        <span className="text-xs font-bold text-text-main truncate max-w-full">
                          {cand.name}
                        </span>
                      </InteractiveCard>
                    );
                  })}
              </div>

              {match.settings.allowAbstention && (
                <InteractiveCard
                  selected={selectedTarget === 'ABSTAIN'}
                  disabled={isTimedOut}
                  accent="cyan"
                  onClick={() => {
                    if (isTimedOut) return;
                    playSound('click');
                    setSelectedTarget('ABSTAIN');
                  }}
                  className="w-full p-3 flex items-center justify-center gap-2 text-xs font-bold text-cyan-text"
                >
                  <MinusCircle size={15} />
                  <span>{copy.abstain}</span>
                </InteractiveCard>
              )}
            </IntelligencePanel>

            <BottomActionBar className="mt-auto">
              <div className="w-full max-w-md mx-auto">
                <TacticalButton
                  variant="danger"
                  size="lg"
                  fullWidth
                  disabled={!selectedTarget || isTimedOut}
                  onClick={handleConfirmBallot}
                  icon={<Check size={18} />}
                >
                  {copy.confirmVote}
                </TacticalButton>
              </div>
            </BottomActionBar>
          </div>
        )}
      </div>
    </div>
  );
};
