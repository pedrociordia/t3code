import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, OfficeDepartment } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { PlusIcon, XIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { serverEnvironment } from "../../state/server";
import { Badge } from "../ui/badge";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import {
  listedOfficeSkills,
  officeSkillLabel,
  officeSkillsOf,
  recommendedOfficeSkills,
} from "./officeSkills.logic";

/** Picks the skills a department or a seat loads, from this machine's or by typing a name. */
export function OfficeSkillsPicker(props: {
  readonly environmentId: EnvironmentId;
  readonly department: Pick<OfficeDepartment, "id" | "name" | "instructions">;
  /** Who loads them, beside the heading. */
  readonly hint: ReactNode;
  readonly value: ReadonlyArray<string>;
  readonly onChange: (skills: ReadonlyArray<string>) => void;
}) {
  const { environmentId, department, value, onChange } = props;
  const gt = useGT();
  const [query, setQuery] = useState("");
  const providers = useAtomValue(serverEnvironment.providersValueAtom(environmentId));
  const skills = officeSkillsOf(providers ?? []);
  const recommended = recommendedOfficeSkills(skills, department);
  const listed = listedOfficeSkills(skills, recommended, query);
  const typed = query.trim().replace(/^[$/]/, "");
  const canAdd =
    typed !== "" && !value.includes(typed) && !skills.some((skill) => skill.name === typed);
  const offered = recommended.filter((skill) => !value.includes(skill.name));
  const toggle = (name: string) =>
    onChange(value.includes(name) ? value.filter((other) => other !== name) : [...value, name]);
  const addTyped = () => {
    onChange([...value, typed]);
    setQuery("");
  };
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 flex w-full items-baseline gap-2 font-medium text-sm">
        {gt`Skills`}
        <span className="font-normal text-muted-foreground">{props.hint}</span>
      </legend>
      {value.length === 0 ? null : (
        <div className="flex flex-wrap gap-1.5">
          {value.map((name) => {
            const label = officeSkillLabel(skills.find((skill) => skill.name === name) ?? { name });
            return (
              <Badge
                key={name}
                size="control"
                variant="secondary"
                render={
                  <button
                    type="button"
                    aria-label={gt`Remove the skill ${{ skill: label }}`}
                    onClick={() => toggle(name)}
                  />
                }
              >
                {label}
                <XIcon />
              </Badge>
            );
          })}
        </div>
      )}
      {offered.length === 0 ? null : (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground text-xs">{gt`Recommended`}</span>
          {offered.map((skill) => (
            <Badge
              key={skill.name}
              size="control"
              variant="outline"
              render={
                <button
                  type="button"
                  aria-label={gt`Add the skill ${{ skill: officeSkillLabel(skill) }}`}
                  onClick={() => toggle(skill.name)}
                />
              }
            >
              <PlusIcon />
              {officeSkillLabel(skill)}
            </Badge>
          ))}
        </div>
      )}
      <Input
        type="search"
        size="sm"
        spellCheck={false}
        aria-label={gt`Search skills or type a name`}
        placeholder={gt`Search skills or type a name`}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          // Enter would save the whole department.
          event.preventDefault();
          if (canAdd) addTyped();
        }}
      />
      <div className="h-44 overflow-hidden rounded-lg border">
        <ScrollArea className="h-full">
          <div className="flex flex-col p-1">
            {canAdd ? (
              <button
                type="button"
                className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-start text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                onClick={addTyped}
              >
                <PlusIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="truncate">{gt`Add “${{ skill: typed }}”`}</span>
              </button>
            ) : null}
            {listed.map((skill) => (
              <label
                key={skill.name}
                className="flex min-h-9 cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 hover:bg-accent"
              >
                <Checkbox
                  checked={value.includes(skill.name)}
                  onCheckedChange={() => toggle(skill.name)}
                />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-sm">{officeSkillLabel(skill)}</span>
                  <span className="line-clamp-2 text-muted-foreground text-xs">
                    {skill.shortDescription ?? skill.description ?? skill.name}
                  </span>
                </span>
              </label>
            ))}
            {listed.length === 0 && !canAdd ? (
              <p className="p-4 text-center text-muted-foreground text-sm">
                {gt`This machine has no skills to show. Type a name to add one.`}
              </p>
            ) : null}
          </div>
        </ScrollArea>
      </div>
    </fieldset>
  );
}
