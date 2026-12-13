import { useEffect, useState } from 'react';

interface AdVideoModalProps {
  isOpen: boolean;
  outcome: 'VICTORY' | 'DEFEAT';
  durationSeconds: number;
  onCompleteAd: () => void;
  onGoPremium: () => void;
}

export const AdVideoModal = ({
  isOpen,
  outcome,
  durationSeconds,
  onCompleteAd,
  onGoPremium,
}: AdVideoModalProps) => {
  if (!isOpen) return null;

  return (
    <AdVideoModalBody
      key={`${outcome}-${durationSeconds}`}
      outcome={outcome}
      durationSeconds={durationSeconds}
      onCompleteAd={onCompleteAd}
      onGoPremium={onGoPremium}
    />
  );
};

const AdVideoModalBody = ({
  outcome,
  durationSeconds,
  onCompleteAd,
  onGoPremium,
}: Omit<AdVideoModalProps, 'isOpen'>) => {
  const [secondsLeft, setSecondsLeft] = useState(durationSeconds);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [durationSeconds]);

  return (
    <div className="endgame-backdrop">
      <div className="endgame-card">
        <span className="app-header__badge">
          {outcome === 'VICTORY'
            ? `Video post-victoria (${durationSeconds}s)`
            : `Video para continuar (${durationSeconds}s)`}
        </span>

        <h2 className="endgame-title">Publicidad</h2>
        <p className="endgame-desc">
          {secondsLeft > 0
            ? `Reproduciendo video publicitario... Podrás continuar en ${secondsLeft}s.`
            : 'Video finalizado. Ya puedes continuar.'}
        </p>

        <div className="endgame-actions">
          <button
            type="button"
            disabled={secondsLeft > 0}
            onClick={onCompleteAd}
            className="endgame-btn endgame-btn--primary"
          >
            {secondsLeft > 0 ? `Continuar en ${secondsLeft}s` : 'Continuar'}
          </button>

          <button
            type="button"
            onClick={onGoPremium}
            className="endgame-btn endgame-btn--secondary"
          >
            Quitar anuncios (Premium)
          </button>
        </div>
      </div>
    </div>
  );
};