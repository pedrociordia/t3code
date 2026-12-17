import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import type { ServerProviderSkill } from "@t3tools/contracts";
import { SKILL_MENTION_PATTERN } from "./composerInlineTokens.ts";

export type InlineSkill = Pick<ServerProviderSkill, "name" | "displayName">;

export function formatProviderSkillDisplayName(
  skill: Pick<ServerProviderSkill, "name"> & { readonly displayName?: string | null | undefined },
): string {
  return skill.displayName?.trim() || skill.name;
}

export function* matchInlineSkills<Skill extends InlineSkill>(
  text: string,
  skills: readonly Skill[],
) {
  const byName = new Map<string, Skill | undefined>();
  for (const match of text.matchAll(SKILL_MENTION_PATTERN)) {
    const name = match[2] ?? "";
    if (!byName.has(name)) {
      byName.set(
        name,
        skills.find((candidate) => matchesInlineSkill(candidate, name)),
      );
    }
    const skill = byName.get(name);
    if (!skill) continue;
    const start = match.index + (match[1]?.length ?? 0);
    yield { start, end: match.index + match[0].length, skill, rawText: `$${name}` };
  }
}

// A chip is persisted as $name, including when a draft moves between clients.
// Bind choices to a route without putting the user's path in the transcript.
export const SKILL_ORIGIN_SEPARATOR = ":origin-";

export function codexSkillToken(skill: Pick<ServerProviderSkill, "name" | "path">) {
  const digest = bytesToHex(sha256(utf8ToBytes(JSON.stringify([skill.name, skill.path]))));
  return skill.name + SKILL_ORIGIN_SEPARATOR + digest;
}

export function matchesInlineSkill(skill: InlineSkill & { readonly path?: string }, name: string) {
  return (
    skill.name === name ||
    (skill.path !== undefined &&
      name.startsWith(skill.name + SKILL_ORIGIN_SEPARATOR) &&
      codexSkillToken({ name: skill.name, path: skill.path }) === name)
  );
}
