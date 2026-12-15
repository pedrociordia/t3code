import {
  OFFICE_SPECIES_COUNT,
  type OfficeIdentity,
  type OfficeSpeciesType,
} from "@t3tools/shared/officeIdentity";
import type { ProjectIconColor } from "@t3tools/contracts";

import { cn } from "~/lib/utils";
import portraitsUrl from "../../assets/office/portraits.png";
import { projectIconColorClassName } from "../../projectIconColors";

const CELL = 40;
const COLUMNS = 17;

const TYPE_COLORS: Record<OfficeSpeciesType, ProjectIconColor> = {
  grass: "green",
  fire: "orange",
  water: "blue",
  bug: "lime",
  normal: "gray",
  poison: "purple",
  electric: "amber",
  ground: "yellow",
  fairy: "pink",
  fighting: "red",
  psychic: "fuchsia",
  rock: "gray",
  ghost: "violet",
  ice: "cyan",
  dragon: "indigo",
};
export const officeTint = (identity: OfficeIdentity): ProjectIconColor =>
  identity.kind === "trainer" ? TRAINER_COLORS[identity.name] : TYPE_COLORS[identity.type];

const TRAINER_CELLS = { Ash: 0, Aura: 1 } as const;
const TRAINER_COLORS = { Ash: "sky", Aura: "emerald" } as const;

/** Rank reads from the size: the trainer leads, then each director, then their agents. */
export const OFFICE_AVATAR_SIZES = { trainer: 40, director: 36, agent: 28 } as const;

/** Where a member's portrait sits on the sheet, drawn at `scale` inside a square of `size`. */
function portraitStyle(identity: OfficeIdentity, size: number, scale: number) {
  const cell =
    identity.kind === "trainer"
      ? OFFICE_SPECIES_COUNT + TRAINER_CELLS[identity.name]
      : identity.species;
  const inset = (CELL * scale - size) / 2;
  const x = (cell % COLUMNS) * CELL * scale + inset;
  const y = Math.floor(cell / COLUMNS) * CELL * scale + inset;
  return {
    backgroundImage: `url("${portraitsUrl}")`,
    backgroundPosition: `${-x}px ${-y}px`,
    backgroundSize: `${COLUMNS * CELL * scale}px auto`,
  };
}

/**
 * The round portrait of an office member. Pixel art only stays crisp at whole scales, so a large
 * avatar crops the portrait around the face and the small one halves it, one pixel per Retina dot.
 */
export function OfficeAvatar(props: {
  identity: OfficeIdentity;
  size: number;
  className?: string | undefined;
}) {
  const { identity, size } = props;
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex shrink-0 overflow-hidden rounded-full bg-current/14 ring-1 ring-current/20 ring-inset",
        projectIconColorClassName(officeTint(identity)),
        props.className,
      )}
      style={{ width: size, height: size }}
    >
      <span
        className="size-full bg-no-repeat [image-rendering:pixelated]"
        style={portraitStyle(identity, size, size <= CELL / 2 ? 0.5 : 1)}
      />
    </span>
  );
}

/** The same portrait at twice its size and without a frame, for a member at its desk. */
export function OfficeFigure({ identity }: { identity: OfficeIdentity }) {
  const size = CELL * 2;
  return (
    <span
      aria-hidden
      className="block bg-no-repeat [image-rendering:pixelated]"
      style={{ width: size, height: size, ...portraitStyle(identity, size, 2) }}
    />
  );
}
