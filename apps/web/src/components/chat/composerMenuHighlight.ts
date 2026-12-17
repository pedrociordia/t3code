import { SKILL_ORIGIN_SEPARATOR } from "@t3tools/shared/inlineSkills";
import type { ComposerCommandItem } from "./ComposerCommandMenu";

export function requiresSkillOriginChoice(item: ComposerCommandItem | undefined) {
  return (
    item?.type === "skill" &&
    item.provider === "codex" &&
    item.skill.name.includes(SKILL_ORIGIN_SEPARATOR)
  );
}

export function defaultComposerMenuItem(items: ReadonlyArray<ComposerCommandItem>) {
  const first = items[0];
  return requiresSkillOriginChoice(first) ? null : first;
}

export function resolveComposerMenuActiveItemId(input: {
  items: ReadonlyArray<ComposerCommandItem>;
  highlightedItemId: string | null;
  currentSearchKey: string | null;
  highlightedSearchKey: string | null;
}): string | null {
  if (input.items.length === 0) {
    return null;
  }

  if (
    input.currentSearchKey === input.highlightedSearchKey &&
    input.highlightedItemId &&
    input.items.some((item) => item.id === input.highlightedItemId)
  ) {
    return input.highlightedItemId;
  }

  return defaultComposerMenuItem(input.items)?.id ?? null;
}
