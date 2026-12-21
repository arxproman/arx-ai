/** Small organ pictograms (lucide has no lungs/stomach/kidney/liver icons). Stroke style matches lucide. */
export function OrganGlyph({ organ, size = 18 }: { organ: string; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (organ) {
    case 'lungs':
      return (
        <svg {...common}>
          <path d="M12 3v8" />
          <path d="M12 11c-1.2 1-2 1.2-3 1.2" />
          <path d="M12 11c1.2 1 2 1.2 3 1.2" />
          <path d="M9 6.5C6.2 7 4 10.5 4 15.2c0 2.6.9 4.3 2.6 4.3 2.2 0 3.4-1.8 3.4-4.4V8.2C10 7 9.6 6.4 9 6.5Z" />
          <path d="M15 6.5c2.8.5 5 4 5 8.7 0 2.6-.9 4.3-2.6 4.3-2.2 0-3.4-1.8-3.4-4.4V8.2c0-1.2.4-1.8 1-1.7Z" />
        </svg>
      );
    case 'heart':
      return (
        <svg {...common}>
          <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" />
          <path d="M12 7.4V4.5M9.5 4.5h5" />
        </svg>
      );
    case 'brain':
      return (
        <svg {...common}>
          <path d="M9.5 4.5A2.5 2.5 0 0 0 7 7a2.8 2.8 0 0 0-2 4.6A3 3 0 0 0 7 17a2.5 2.5 0 0 0 5 .5V6a1.5 1.5 0 0 0-2.5-1.5Z" />
          <path d="M14.5 4.5A2.5 2.5 0 0 1 17 7a2.8 2.8 0 0 1 2 4.6A3 3 0 0 1 17 17a2.5 2.5 0 0 1-5 .5" />
          <path d="M9 10.5c.8.3 1.6.1 2.2-.5M15 10.5c-.8.3-1.6.1-2.2-.5M9.5 14.5h1.5M13 14.5h1.5" />
        </svg>
      );
    case 'stomach':
      return (
        <svg {...common}>
          <path d="M9 3v4.2c0 1.4-1.2 2.1-2.4 2.9C4.9 11.2 4 13 4 15.2 4 18.4 6.6 21 9.8 21c2.6 0 4.2-1.3 5.6-3 1.7-2.1 3.1-2.3 4.6-2.8" />
          <path d="M9 7.2c2.2 0 4.2.8 5.8 2.4 1.9 1.9 2.6 4.1 2.6 5.8" />
        </svg>
      );
    case 'liver':
      return (
        <svg {...common}>
          <path d="M3.5 9.5C5 6.6 9.5 5.5 14.2 5.8c3.5.2 6.3 1.4 6.3 3.6 0 3.2-4.6 4.7-7.5 6.6-2.2 1.4-3.5 3-5.6 3-2.4 0-4.4-2.3-4.4-5.3 0-1.6.2-3 .5-4.2Z" />
          <path d="M11 6.2c-.6 2.4-.4 5.3.8 8.6" />
        </svg>
      );
    case 'kidneys':
      return (
        <svg {...common}>
          <path d="M7.5 4C5 4 3.5 6.8 3.5 10.5S5 18 7.8 18c2 0 2.6-1.8 2-3.4-.5-1.3-.5-2.4.3-3.3.9-1.1.8-3.1-.1-4.8C9.5 5.2 8.7 4 7.5 4Z" />
          <path d="M16.5 4c2.5 0 4 2.8 4 6.5S19 18 16.2 18c-2 0-2.6-1.8-2-3.4.5-1.3.5-2.4-.3-3.3-.9-1.1-.8-3.1.1-4.8.5-1.3 1.3-2.5 2.5-2.5Z" />
          <path d="M10 11.2h1.2V20M14 11.2h-1.2V20" />
        </svg>
      );
    default:
      return (
        <svg {...common}><circle cx="12" cy="12" r="7" /></svg>
      );
  }
}
