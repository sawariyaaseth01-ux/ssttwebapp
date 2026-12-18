import { useEffect, useMemo, useState } from 'react';

const INTRO_SEEN_KEY = 'sstt_intro_seen';
const ROYAL_TIME_MS = 4600;

export default function RoyalIntro() {
  const [visible, setVisible] = useState(() => {
    try {
      return !sessionStorage.getItem(INTRO_SEEN_KEY);
    } catch {
      return true;
    }
  });

  const dustParticles = useMemo(
    () =>
      Array.from({ length: 24 }, (_, idx) => {
        const left = ((idx * 37 + 11) % 94) + 3;
        const top = ((idx * 53 + 17) % 90) + 5;
        const size = (idx % 3) + 2;
        const drift = ((idx % 5) - 2) * 22;
        const rise = -((idx % 4) + 2) * 26;
        const spark = (0.35 + (idx % 4) * 0.18).toFixed(2);
        return { id: idx, left, top, size, drift, rise, spark };
      }),
    []
  );

  const dismiss = () => {
    try {
      sessionStorage.setItem(INTRO_SEEN_KEY, '1');
    } catch {
      // Ignore storage errors
    }
    setVisible(false);
  };

  useEffect(() => {
    if (!visible) return undefined;
    const timer = setTimeout(() => {
      dismiss();
    }, ROYAL_TIME_MS);
    return () => clearTimeout(timer);
  }, [visible]);

  if (!visible) return null;

  return (
    <button
      type="button"
      className="intro"
      style={{ '--royal-time': `${ROYAL_TIME_MS}ms` }}
      onClick={dismiss}
      aria-label="Skip intro animation"
    >
      <span className="royal-scene">
        <span className="royal-aura" />

        <span className="royal-dust" aria-hidden="true">
          {dustParticles.map((p) => (
            <i
              key={p.id}
              style={{
                left: `${p.left}%`,
                top: `${p.top}%`,
                width: `${p.size}px`,
                height: `${p.size}px`,
                '--drift': `${p.drift}px`,
                '--rise': `${p.rise}px`,
                '--spark': p.spark,
              }}
            />
          ))}
        </span>

        <span className="royal-flare" aria-hidden="true" />

        <svg className="royal-streams" viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="royalGoldStream" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#ffdfa0" stopOpacity="0.15" />
              <stop offset="50%" stopColor="#ffdfa0" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#edcd85" stopOpacity="0.2" />
            </linearGradient>
          </defs>
          <path
            className="royal-thread"
            pathLength="100"
            d="M 0 38 C 24 18, 42 44, 50 30 C 58 16, 76 42, 100 22"
            fill="none"
            stroke="url(#royalGoldStream)"
            strokeWidth="0.7"
          />
          <path
            className="royal-tip"
            pathLength="100"
            d="M 0 38 C 24 18, 42 44, 50 30 C 58 16, 76 42, 100 22"
            fill="none"
            stroke="#fff9de"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <path
            className="royal-thread"
            pathLength="100"
            d="M 0 22 C 25 42, 42 16, 50 30 C 58 44, 75 18, 100 38"
            fill="none"
            stroke="url(#royalGoldStream)"
            strokeWidth="0.55"
          />
          <path
            className="royal-tip"
            pathLength="100"
            d="M 0 22 C 25 42, 42 16, 50 30 C 58 44, 75 18, 100 38"
            fill="none"
            stroke="#fff9de"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>

        <span className="royal-stage">
          <svg className="royal-halo" viewBox="0 0 100 100" aria-hidden="true">
            <circle
              cx="50"
              cy="50"
              r="42"
              fill="none"
              stroke="rgba(255, 223, 160, 0.45)"
              strokeWidth="0.45"
            />
            <circle
              cx="50"
              cy="50"
              r="46"
              fill="none"
              stroke="rgba(237, 205, 133, 0.2)"
              strokeWidth="0.3"
              strokeDasharray="2 2"
            />
          </svg>

          <span className="royal-mark">
            <span className="royal-plate">
              <img src="/sstt-logo.jpg" alt="SSTT" />
            </span>
            <span className="royal-sheen" aria-hidden="true" />
            <span className="royal-crown" aria-hidden="true" />
          </span>
        </span>
      </span>

      <span className="royal-skip">
        Skip
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </span>
    </button>
  );
}
