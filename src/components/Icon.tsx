import type { ReactNode } from "react";

/** The frame that every line icon of the design shares. Always decorative: the text next to it says the same. */
export function Icon({ size, strokeWidth = 1.75, children }: { size: number; strokeWidth?: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flex: "none" }}
    >
      {children}
    </svg>
  );
}

export const CHECK = <path d="M20 6 9 17l-5-5" />;
export const CROSS = <path d="M18 6 6 18M6 6l12 12" />;
export const DOTS = <path d="M5 12h.01M12 12h.01M19 12h.01" />;
export const ALERT = <path d="M12 8v4.5M12 16h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0" />;
