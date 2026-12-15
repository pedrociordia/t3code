import { useGT } from "gt-react";
import { useNavigate } from "@tanstack/react-router";

import { useTheme } from "../../hooks/useTheme";
import { officeDepartmentsIn, officeIdentityOfThread, officeThreads } from "../../lib/office";
import { cn } from "../../lib/utils";
import { useQuietThreadShells, useServerConfigs } from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { POKEDEX_THEME, resolveThemeHalf } from "../../themePalette";
import { officeHeadcount } from "../office/officePage.logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useSidebarMobile } from "../ui/sidebar";

/** Whether the colors on screen are the Pokédex ones, which bring the red casing with them. */
export function usePokedexCasing(): boolean {
  const { resolvedTheme, theme, themeHalves } = useTheme();
  return resolveThemeHalf(theme, themeHalves, resolvedTheme) === POKEDEX_THEME.id;
}

const casingLayers = [
  { key: "edge", className: "top-0.5 bg-pokedex-shade", fill: "fill-pokedex-shade" },
  { key: "shell", className: "top-0 bg-pokedex-shell", fill: "fill-pokedex-shell" },
];

/** The lid of a Pokédex: its lower edge steps up halfway, over a darker rim. */
export function PokedexCasing() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 select-none"
      data-pokedex-casing=""
    >
      {casingLayers.map((layer) => (
        <div key={layer.key} className={cn("absolute inset-x-0 h-full", layer.className)}>
          <svg
            viewBox="0 0 8 8"
            className={cn("absolute top-full left-1/2 size-2", layer.fill)}
            preserveAspectRatio="none"
          >
            <path d="M0 0h8L0 8z" />
          </svg>
          <div className="absolute top-full left-0 h-2 w-1/2 bg-inherit" />
        </div>
      ))}
    </div>
  );
}

/** Red means somebody waits for you, yellow that somebody works, green that nothing is pending. */
export function PokedexLights(props: { readonly needsYou: boolean; readonly working: boolean }) {
  const lights = [
    { key: "red", x: 4, lit: props.needsYou && "fill-pokedex-red" },
    { key: "yellow", x: 15, lit: props.working && "fill-pokedex-yellow" },
    { key: "green", x: 26, lit: !props.needsYou && !props.working && "fill-pokedex-green" },
  ];
  return (
    <svg aria-hidden viewBox="0 0 30 8" className="h-2 w-7.5 shrink-0">
      {lights.map(({ key, x, lit }) => (
        <circle
          key={key}
          cx={x}
          cy="4"
          r="3.5"
          className={cn("stroke-pokedex-shade", lit || "fill-pokedex-unlit")}
        />
      ))}
    </svg>
  );
}

export function PokedexLensGlass() {
  return (
    <svg aria-hidden viewBox="0 0 28 28" className="size-7 shrink-0">
      <circle cx="14" cy="14" r="13.5" className="fill-pokedex-shade" />
      <circle cx="14" cy="13.5" r="12.5" className="fill-white" />
      <circle cx="14" cy="13.5" r="9.5" className="fill-pokedex-lens-rim" />
      <circle cx="14" cy="13.5" r="8" className="fill-pokedex-lens" />
      <path d="M8 12a6 6 0 0 1 5-5.4A4.2 4.2 0 0 1 8 12z" className="fill-white/85" />
      <circle cx="17.5" cy="17" r="1.5" className="fill-white/40" />
    </svg>
  );
}

/** The lens opens the office, and the lights beside it tell how it goes there. */
export function PokedexLens() {
  const gt = useGT();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const environmentId = usePrimaryEnvironmentId();
  const threads = useQuietThreadShells();
  const configs = useServerConfigs();
  const departments = environmentId === null ? [] : officeDepartmentsIn(configs, environmentId);
  const { working, needsYou } = officeHeadcount(
    officeThreads(threads, environmentId).filter(
      (thread) => officeIdentityOfThread(thread, departments) !== null,
    ),
  );
  const label = gt`Office: ${{ working }} working, ${{ waiting: needsYou }} waiting for you`;
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-label={label}
          className="relative z-10 flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full pr-1 pl-1.5 outline-hidden [-webkit-app-region:no-drag] hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
          onClick={() => {
            if (isMobile) setOpenMobile(false);
            void navigate({ to: "/office" });
          }}
        >
          <PokedexLights needsYou={needsYou > 0} working={working > 0} />
          <PokedexLensGlass />
        </button>
      }
      label={label}
      side="bottom"
    />
  );
}
