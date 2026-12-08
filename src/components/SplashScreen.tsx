import { useEffect, useState } from 'react';

interface SplashScreenProps {
  authorName?: string;
  durationMs?: number;
  onFinish: () => void;
}

export const SplashScreen = ({
  authorName = 'Brian Brown Coopman',
  durationMs = 1800,
  onFinish,
}: SplashScreenProps) => {
  const [progressPercent, setProgressPercent] = useState(8);
  const [isFadingOut, setIsFadingOut] = useState(false);

  useEffect(() => {
    const startTime = performance.now();
    const fadeStartAt = Math.max(400, durationMs - 320);

    const progressTimer = window.setInterval(() => {
      const elapsed = performance.now() - startTime;
      const ratio = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - ratio, 2.2);
      setProgressPercent(Math.min(100, Math.max(8, Math.round(eased * 100))));
    }, 30);

    const fadeTimer = window.setTimeout(() => {
      setIsFadingOut(true);
    }, fadeStartAt);

    const finishTimer = window.setTimeout(() => {
      setProgressPercent(100);
      onFinish();
    }, durationMs);

    return () => {
      window.clearInterval(progressTimer);
      window.clearTimeout(fadeTimer);
      window.clearTimeout(finishTimer);
    };
  }, [durationMs, onFinish]);

  return (
    <div
      className={`splash-screen ${isFadingOut ? 'splash-screen--fade-out' : ''}`}
      role="status"
      aria-live="polite"
    >
      <div className="splash-card">
        <div className="splash-emblem" aria-hidden="true">
          <svg
            viewBox="0 0 64 64"
            className="splash-emblem__svg"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polygon points="32 6 54 17 54 36 32 58 10 36 10 17 32 6" />
            <path d="M22 28h20" />
            <path d="M32 18v24" />
            <circle cx="32" cy="28" r="5" />
          </svg>
        </div>

        <div className="splash-brand">
          <span className="splash-tag">ESTRATEGIA TÁCTICA</span>
          <h1 className="splash-title">CONQUISTA</h1>
          <p className="splash-author">Desarrollado por {authorName}</p>
        </div>

        <div className="splash-loader">
          <div className="splash-loader__track">
            <div
              className="splash-loader__fill"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <span className="splash-loader__label">Cargando sistema... {progressPercent}%</span>
        </div>
      </div>
    </div>
  );
};