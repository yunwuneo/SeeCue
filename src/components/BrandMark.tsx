import { useId } from "react";
import { SeeCueCatHead } from "@/components/SeeCueCat";

export interface BrandMarkProps {
  variant?: "badge" | "glyph";
  size?: number;
  className?: string;
  /** Playfully wink when hovering the parent `.group/brand` trigger (glyph variant). */
  interactive?: boolean;
}

export function BrandMark({
  variant = "badge",
  size = 24,
  className,
  interactive = false,
}: BrandMarkProps) {
  const uid = useId().replace(/:/g, "");

  if (variant === "glyph") {
    return (
      <SeeCueCatHead
        mood="observe"
        size={size}
        minimal
        hoverWink={interactive}
        className={className}
      />
    );
  }

  const clipId = `seecue-badge-clip-${uid}`;
  const eyeGradL = `seecue-badge-eye-l-${uid}`;
  const eyeGradR = `seecue-badge-eye-r-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <rect width="64" height="64" rx="15" />
        </clipPath>
        <radialGradient id={eyeGradL} cx="0.48" cy="0.7" r="0.74">
          <stop offset="0%" stopColor="#F4A95D" />
          <stop offset="55%" stopColor="#E88B4B" />
          <stop offset="100%" stopColor="#B85032" />
        </radialGradient>
        <radialGradient id={eyeGradR} cx="0.52" cy="0.7" r="0.74">
          <stop offset="0%" stopColor="#F4A95D" />
          <stop offset="55%" stopColor="#E88B4B" />
          <stop offset="100%" stopColor="#B85032" />
        </radialGradient>
      </defs>

      <rect width="64" height="64" rx="15" fill="#FAF8F5" />

      <g clipPath={`url(#${clipId})`}>
        {/* Tilted Chat Bubble */}
        <g transform="translate(2.5 0) rotate(-11 26 42)">
          <path
            d="M 16.5 27 H 42 A 8.5 8.5 0 0 1 50.5 35.5 V 43.5 A 8.5 8.5 0 0 1 42 52 H 40.5 C 40.8 54.4, 42.0 56.4, 43.8 57.6 C 39.8 57.8, 36.4 55.9, 34.4 52 H 16.5 A 8.5 8.5 0 0 1 8 43.5 V 35.5 A 8.5 8.5 0 0 1 16.5 27 Z"
            fill="#FFFFFF"
            stroke="#3A342F"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <circle cx="17" cy="44.2" r="2.3" fill="#CFC7BD" />
          <circle cx="23.6" cy="44.2" r="2.3" fill="#CFC7BD" />
          <circle cx="30.2" cy="44.2" r="2.3" fill="#C4562F" />
        </g>

        {/* Peeking Black Cat Head at Top-Right */}
        <g transform="translate(31 -2) rotate(-6 22 24)">
          <path
            d="M 22 10.6 C 18.4 10.6, 15.2 11.4, 13.5 12.1 C 11.3 9.2, 8.9 5.9, 7.6 4.9 C 6.7 4.2, 5.7 4.8, 5.6 6.0 C 5.4 9.0, 5.3 14.8, 5.6 18.6 C 3.5 22.9, 3.8 29.0, 7.8 33.4 C 11.4 37.4, 16.7 39.0, 22 39.0 C 27.3 39.0, 32.6 37.4, 36.2 33.4 C 40.2 29.0, 40.5 22.9, 38.4 18.6 C 38.7 14.8, 38.6 9.0, 38.4 6.0 C 38.3 4.8, 37.3 4.2, 36.4 4.9 C 35.1 5.9, 32.7 9.2, 30.5 12.1 C 28.8 11.4, 25.6 10.6, 22 10.6 Z"
            fill="#24211F"
          />
          {/* Left Eye */}
          <path
            d="M 8.6 22.6 C 10.1 19.7, 15.6 20.4, 19.1 25.1 C 17.9 28.7, 12.3 29.1, 9.2 25.9 C 8.3 25.0, 8.0 23.6, 8.6 22.6 Z"
            fill={`url(#${eyeGradL})`}
          />
          <ellipse
            cx="15.1"
            cy="24.6"
            rx="1.85"
            ry="3.45"
            fill="#161412"
            transform="rotate(-8 15.1 24.6)"
          />
          {/* Right Eye */}
          <path
            d="M 35.4 22.6 C 33.9 19.7, 28.4 20.4, 24.9 25.1 C 26.1 28.7, 31.7 29.1, 34.8 25.9 C 35.7 25.0, 36.0 23.6, 35.4 22.6 Z"
            fill={`url(#${eyeGradR})`}
          />
          <ellipse
            cx="30.6"
            cy="24.6"
            rx="1.85"
            ry="3.45"
            fill="#161412"
            transform="rotate(8 30.6 24.6)"
          />
          {/* Nose */}
          <ellipse cx="22.1" cy="29.4" rx="1.25" ry="0.9" fill="#C4562F" />
        </g>
      </g>

      {/* Subtle Warm Border */}
      <rect
        x="0.75"
        y="0.75"
        width="62.5"
        height="62.5"
        rx="14.25"
        stroke="rgb(42 35 28 / 0.14)"
        strokeWidth="1.5"
      />
    </svg>
  );
}
