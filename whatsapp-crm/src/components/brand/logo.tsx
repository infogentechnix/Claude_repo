// The ReplyBay mark: a rounded chat bubble whose tail curls into a wave,
// with a reply wave across it. Teal to green, so it sits well beside WhatsApp
// without copying its glyph (no circle, no phone handset).

type LogoProps = { size?: number; className?: string; title?: string };

export const LOGO_GRADIENT = { from: "#12c2e9", via: "#14d3a8", to: "#3ee07a" } as const;

/** Bubble with a curling wave tail, 64×64 units. Kept in step with app/icon.svg. */
export const BUBBLE_PATH =
  "M22 8h20a14 14 0 0 1 14 14v8a14 14 0 0 1-14 14h-5c.4 5.2 3.6 8.6 9 10.6-9.2 1.6-16.6-2.4-19.6-10.6H22A14 14 0 0 1 8 30v-8A14 14 0 0 1 22 8Z";
export const WAVE_PATH = "M17 27.5c3-4.6 6.6-4.6 9.6 0s6.6 4.6 9.6 0 6.6-4.6 9.6 0";

export function Logo({ size = 32, className, title }: LogoProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <defs>
        <linearGradient id="rb-logo-g" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={LOGO_GRADIENT.from} />
          <stop offset="0.55" stopColor={LOGO_GRADIENT.via} />
          <stop offset="1" stopColor={LOGO_GRADIENT.to} />
        </linearGradient>
        <linearGradient id="rb-logo-shine" x1="0" y1="8" x2="0" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity="0.45" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={BUBBLE_PATH} fill="url(#rb-logo-g)" />
      <path d="M22 10h20a12 12 0 0 1 12 12v2H10v-2a12 12 0 0 1 12-12Z" fill="url(#rb-logo-shine)" />
      <path d={WAVE_PATH} fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Logo plus the word mark. */
export function Wordmark({ size = 32, className = "" }: { size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 font-display font-semibold tracking-tight ${className}`}>
      <Logo size={size} />
      <span>
        Reply<span className="bg-gradient-to-r from-rb-teal to-rb-green bg-clip-text text-transparent">Bay</span>
      </span>
    </span>
  );
}
