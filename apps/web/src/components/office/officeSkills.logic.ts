import {
  OFFICE_RECOMMENDED_SKILLS,
  type OfficeDepartment,
  type ServerProvider,
  type ServerProviderSkill,
} from "@t3tools/contracts";
import { dedupeProviderSkillsByName } from "@t3tools/client-runtime/providerSkills";
import { formatProviderSkillDisplayName } from "@t3tools/shared/inlineSkills";

import { scoreProviderSkill } from "../../providerSkillSearch";

const RECOMMENDED_MAX = 6;
/** Rows a search shows. Typing narrows it faster than scrolling hundreds. */
const LISTED_MAX = 60;
// Long enough to tell words apart, short enough that a plural or a verb form still matches.
const STEM_LENGTH = 6;

/** Every skill an agent on this machine can load by itself, whichever provider has it. */
export const officeSkillsOf = (
  providers: ReadonlyArray<Pick<ServerProvider, "skills">>,
): ReadonlyArray<ServerProviderSkill> =>
  dedupeProviderSkillsByName(
    providers
      .flatMap((provider) => provider.skills)
      .filter((skill) => skill.enabled && skill.userInvocationOnly !== true),
  );

/** Plugins prefix their skills; the prefix only repeats in a list of them. */
export const officeSkillLabel = (skill: Pick<ServerProviderSkill, "name" | "displayName">) =>
  formatProviderSkillDisplayName(skill).split(":").at(-1) ?? skill.name;

const stemsOf = (text: string): ReadonlySet<string> =>
  new Set(
    (
      text
        .normalize("NFD")
        .replaceAll(/\p{M}/gu, "")
        .toLowerCase()
        .match(/[\p{L}\p{N}]{4,}/gu) ?? []
    ).map((word) => word.slice(0, STEM_LENGTH)),
  );

/**
 * What to offer a department: the skills picked for it, or, for one the user made, those named
 * after something it does. Words most skills are named with tell nothing, so rare ones win.
 */
export function recommendedOfficeSkills(
  skills: ReadonlyArray<ServerProviderSkill>,
  department: Pick<OfficeDepartment, "id" | "name" | "instructions">,
): ReadonlyArray<ServerProviderSkill> {
  const picked = (OFFICE_RECOMMENDED_SKILLS[department.id] ?? []).flatMap(
    (name) => skills.find((skill) => skill.name === name) ?? [],
  );
  if (picked.length > 0) return picked;
  const named = skills.map((skill) => ({ skill, stems: stemsOf(officeSkillLabel(skill)) }));
  const uses = new Map<string, number>();
  for (const { stems } of named)
    for (const stem of stems) uses.set(stem, (uses.get(stem) ?? 0) + 1);
  const title = stemsOf(department.name);
  const words = new Set([...title, ...stemsOf(department.instructions)]);
  return named
    .map(({ skill, stems }) => {
      let score = 0;
      for (const stem of stems)
        if (words.has(stem)) score += (title.has(stem) ? 2 : 1) / (uses.get(stem) ?? 1);
      return { skill, score };
    })
    .filter(({ score }) => score > 0)
    .toSorted((left, right) => right.score - left.score)
    .slice(0, RECOMMENDED_MAX)
    .map(({ skill }) => skill);
}

/** The skills to list for a search, best match first. Recommended ones lead an empty search. */
export function listedOfficeSkills(
  skills: ReadonlyArray<ServerProviderSkill>,
  recommended: ReadonlyArray<ServerProviderSkill>,
  search: string,
): ReadonlyArray<ServerProviderSkill> {
  const query = search.trim();
  if (query === "")
    return [...recommended, ...skills.filter((skill) => !recommended.includes(skill))].slice(
      0,
      LISTED_MAX,
    );
  return skills
    .flatMap((skill) => {
      const score = scoreProviderSkill(skill, query);
      return score === null ? [] : [{ skill, score }];
    })
    .toSorted((left, right) => left.score - right.score)
    .slice(0, LISTED_MAX)
    .map(({ skill }) => skill);
}
