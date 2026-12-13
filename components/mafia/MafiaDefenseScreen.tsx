import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FastForward, Mic, Pause, Play, Scale, SkipForward } from 'lucide-react';
import { getCurrentDefenseSpeaker } from '../../src/game/mafia/mafiaEngine';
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
  StatusIndicator,
  TacticalButton,
} from '../ui/BlacksiteUI';

interface MafiaDefenseScreenProps {
  match: MafiaMatchState;
  onAdvanceDefense: (skipped?: boolean) => void;
}

export const MafiaDefenseScreen: React.FC<MafiaDefenseScreenProps> = ({
  match,
  onAdvanceDefense,
}) => {
  const lang = getSettings().language || 'ar';
  const isRTL = ['ar', 'sa'].includes(lang);
  const langKey = isRTL ? 'ar' : lang === 'fr' ? 'fr' : 'en';

  const livingQueue = useMemo(() => {
    const ids =
      match.defenseQueueIds.length > 0 ? match.defenseQueueIds : match.nominatedPlayerIds;
    return ids
      .map((id) => match.players.find((p) => p.id === id && p.isAlive))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));
  }, [match.defenseQueueIds, match.nominatedPlayerIds, match.players]);

  const currentSpeaker = getCurrentDefenseSpeaker(match) || livingQueue[0] || null;
  const activeSpeakerPos = currentSpeaker
    ? Math.max(
        0,
        livingQueue.findIndex((p) => p.id === currentSpeaker.id)
      )
    : 0;
  const isLastSpeaker = activeSpeakerPos >= livingQueue.length - 1;
  const defenseSeconds = Math.max(10, match.settings.defenseDurationSeconds ?? 45);

  const [timeLeft, setTimeLeft] = useState(defenseSeconds);
  const [isPaused, setIsPaused] = useState(false);
  const advancedForTurnRef = useRef<string | null>(null);
  const onAdvanceRef = useRef(onAdvanceDefense);
  onAdvanceRef.current = onAdvanceDefense;

  const turnKey = `${match.dayNumber}-${currentSpeaker?.id || 'none'}-${activeSpeakerPos}`;

  useEffect(() => {
    setTimeLeft(defenseSeconds);
    setIsPaused(false);
    advancedForTurnRef.current = null;
  }, [turnKey, defenseSeconds]);

  useEffect(() => {
    if (!currentSpeaker || isPaused) return;
    if (timeLeft <= 0) {
      if (advancedForTurnRef.current !== turnKey) {
        advancedForTurnRef.current = turnKey;
        onAdvanceRef.current(false);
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
  }, [currentSpeaker, isPaused, timeLeft, turnKey]);

  if (!currentSpeaker) return null;

  const copy = {
    ar: {
      badge: `اليوم ${match.dayNumber} · منصة الدفاع`,
      title: 'دفاع المرشحين',
      subtitle: 'دفاع شفهي فردي أمام الطاولة قبل فتح التصويت المقيد.',
      mustSpeak: 'يتحدث الآن للدفاع عن نفسه:',
      verbalNote: 'قدّم مرافعتك شفهياً للمجموعة قبل انتهاء الوقت.',
      queueLabel: 'قائمة المرشحين للدفاع',
      progress: `${activeSpeakerPos + 1} / ${livingQueue.length}`,
      speaking: 'يتحدث الآن',
      waiting: 'في الانتظار',
      done: 'أتمّ الدفاع',
      skipped: 'تخطّى الدور',
      skipTurn: 'تخطي الدور',
      nextBtn: isLastSpeaker ? 'إنهاء الدفاع وفتح التصويت' : 'المتحدث التالي',
      ballotNote: `التصويت القادم محصور في المرشحين (${livingQueue.length}) فقط.`,
    },
    fr: {
      badge: `JOUR ${match.dayNumber} · DÉFENSE`,
      title: 'Défense des Nominés',
      subtitle: 'Chaque accusé plaide oralement avant le vote restreint.',
      mustSpeak: 'Prend la parole maintenant :',
      verbalNote: 'Exprimez votre défense à voix haute avant la fin du chrono.',
      queueLabel: 'Ordre de passage',
      progress: `${activeSpeakerPos + 1} / ${livingQueue.length}`,
      speaking: 'En cours',
      waiting: 'En attente',
      done: 'Terminé',
      skipped: 'Passé',
      skipTurn: 'Passer son tour',
      nextBtn: isLastSpeaker ? 'Ouvrir le vote secret' : 'Orateur suivant',
      ballotNote: `Le vote suivant sera limité aux ${livingQueue.length} nominé(s).`,
    },
    en: {
      badge: `DAY ${match.dayNumber} · DEFENSE`,
      title: 'Defense Floor',
      subtitle: 'Each nominee speaks verbally before the restricted ballot opens.',
      mustSpeak: 'Must speak now:',
      verbalNote: 'Deliver your verbal defense to the group before the timer runs out.',
      queueLabel: 'Defense Speaking Queue',
      progress: `${activeSpeakerPos + 1} / ${livingQueue.length}`,
      speaking: 'Speaking',
      waiting: 'Queued',
      done: 'Spoke',
      skipped: 'Skipped',
      skipTurn: 'Skip Turn',
      nextBtn: isLastSpeaker ? 'Finish Defense & Open Vote' : 'Next Speaker',
      ballotNote: `Next ballot is restricted exclusively to these ${livingQueue.length} nominee(s).`,
    },
  }[langKey];

  const mins = Math.floor(timeLeft / 60);
  const secs = timeLeft % 60;

  return (
    <div className="flex flex-col min-h-full relative px-4 sm:px-6 pt-3 pb-0 max-w-2xl mx-auto w-full">
      <BlacksiteScreenBackdrop bgKey="discussion" texture="paper" />
      <div className="relative z-10 flex flex-col flex-1 space-y-4">
        <DossierHeaderBand
          accent="gold"
          texture="paper"
          badge={<ClassifiedStamp tone="gold">{copy.badge}</ClassifiedStamp>}
          title={copy.title}
          subtitle={copy.subtitle}
          icon={<Scale size={20} className="text-primary-text" />}
          action={
            <button
              type="button"
              onClick={() => setIsPaused((p) => !p)}
              aria-label={isPaused ? 'Resume defense timer' : 'Pause defense timer'}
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

        {/* Active Nominee Spotlight */}
        <ClassifiedDossierPanel className="p-5 sm:p-6 text-center space-y-4 border-[#B49A62]/55">
          <div className="flex items-center justify-between gap-2">
            <StatusIndicator tone="gold" icon={<Mic size={12} />}>
              {copy.mustSpeak}
            </StatusIndicator>
            <StatusIndicator tone="cyan">
              <span dir="ltr" className="tabular-nums">
                {copy.progress}
              </span>
            </StatusIndicator>
          </div>

          <div className="flex flex-col items-center gap-3 py-2">
            <div className="p-1.5 rounded-[20px] border-2 border-[#B49A62]/70 bg-[#080B10]">
              <Avatar avatar={currentSpeaker.avatar} name={currentSpeaker.name} size={88} />
            </div>
            <h2 className="text-2xl font-extrabold text-text-main">{currentSpeaker.name}</h2>
            <p className="text-xs sm:text-sm text-text-muted max-w-md leading-relaxed">
              {copy.verbalNote}
            </p>
          </div>

          <div className="h-1.5 w-full bg-bg-card rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                timeLeft <= 10 ? 'bg-[#963F46]' : 'bg-[#B49A62]'
              }`}
              style={{ width: `${Math.max(0, Math.min(100, (timeLeft / defenseSeconds) * 100))}%` }}
            />
          </div>
        </ClassifiedDossierPanel>

        {/* Queue Progress List */}
        <IntelligencePanel className="p-4 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <p className="text-xs font-bold text-text-muted">{copy.queueLabel}</p>
            <span className="text-[11px] font-semibold text-cyan-text">{copy.ballotNote}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {livingQueue.map((nominee, idx) => {
              const isActive = nominee.id === currentSpeaker.id;
              const wasSkipped = match.defenseSkippedIds.includes(nominee.id);
              const isCompleted = idx < activeSpeakerPos;
              return (
                <div
                  key={nominee.id}
                  className={`p-2.5 rounded-[10px] border flex items-center justify-between gap-2 ${
                    isActive
                      ? 'bg-[#B49A62]/14 border-[#B49A62]/60'
                      : 'bg-bg-card border-border opacity-80'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Avatar avatar={nominee.avatar} name={nominee.name} size={30} />
                    <span className="text-xs font-bold text-text-main truncate">{nominee.name}</span>
                  </div>
                  <StatusIndicator
                    tone={isActive ? 'gold' : isCompleted ? 'emerald' : 'neutral'}
                  >
                    {isActive
                      ? copy.speaking
                      : wasSkipped
                      ? copy.skipped
                      : isCompleted
                      ? copy.done
                      : copy.waiting}
                  </StatusIndicator>
                </div>
              );
            })}
          </div>
        </IntelligencePanel>

        <BottomActionBar className="mt-auto">
          <div className="w-full max-w-xl mx-auto flex gap-2.5">
            <TacticalButton
              variant="secondary"
              size="lg"
              onClick={() => {
                if (advancedForTurnRef.current === turnKey) return;
                advancedForTurnRef.current = turnKey;
                onAdvanceDefense(true);
              }}
              icon={<SkipForward size={16} />}
            >
              {copy.skipTurn}
            </TacticalButton>
            <TacticalButton
              variant={isLastSpeaker ? 'danger' : 'primary'}
              size="lg"
              fullWidth
              onClick={() => {
                if (advancedForTurnRef.current === turnKey) return;
                advancedForTurnRef.current = turnKey;
                onAdvanceDefense(false);
              }}
              icon={
                isLastSpeaker ? (
                  <BlacksiteIcon name="secretVote" size={18} />
                ) : (
                  <FastForward size={17} />
                )
              }
            >
              {copy.nextBtn}
            </TacticalButton>
          </div>
        </BottomActionBar>
      </div>
    </div>
  );
};
