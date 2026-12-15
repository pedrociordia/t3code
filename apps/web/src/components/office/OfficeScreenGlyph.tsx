/** What a desk's monitor shows: the state of the thread, drawn big enough to read at a glance. */
export type OfficeScreen = "off" | "idle" | "working" | "waiting" | "needsYou" | "failed" | "done";

const SCREENS: Record<OfficeScreen, { readonly className: string; readonly glyph: string | null }> =
  {
    off: { className: "fill-office-glass", glyph: null },
    idle: { className: "fill-office-glass", glyph: "M18 14h8v2h-8z" },
    working: {
      className: "fill-info",
      glyph: "M8 8h12v2H8zM8 12h20v2H8zM12 16h16v2H12zM8 20h10v2H8z",
    },
    waiting: {
      className: "fill-office-case-stand",
      glyph: "M12 13h4v4h-4zM20 13h4v4h-4zM28 13h4v4h-4z",
    },
    needsYou: { className: "fill-warning", glyph: "M20 6h4v12h-4zM20 20h4v4h-4z" },
    failed: {
      className: "fill-destructive",
      glyph:
        "M14 7h4v4h-4zM18 11h4v4h-4zM22 15h4v4h-4zM26 19h4v4h-4zM26 7h4v4h-4zM22 11h4v4h-4zM18 15h4v4h-4zM14 19h4v4h-4z",
    },
    done: {
      className: "fill-success",
      glyph: "M12 14h4v4h-4zM16 18h4v4h-4zM20 14h4v4h-4zM24 10h4v4h-4zM28 6h4v4h-4z",
    },
  };

export function OfficeScreenGlyph({ screen }: { screen: OfficeScreen }) {
  const { className, glyph } = SCREENS[screen];
  return (
    <>
      <path className={className} d="M3 3h38v24H3z" />
      {glyph === null ? null : (
        <path className={screen === "idle" ? "fill-office-glass-dim" : "fill-white"} d={glyph} />
      )}
    </>
  );
}
