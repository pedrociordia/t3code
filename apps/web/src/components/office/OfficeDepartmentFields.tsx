import {
  OFFICE_INSTRUCTIONS_MAX_LENGTH,
  type OfficeDepartment,
  OfficeDepartmentId,
} from "@t3tools/contracts";
import {
  freeOfficeSpecies,
  nextOfficeForm,
  officeDepartmentIdFrom,
  officeDepartmentProblem,
  sameOfficeFamily,
} from "@t3tools/shared/officeIdentity";
import { useGT } from "gt-react";

import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import { OfficeSpeciesPicker } from "./OfficeSpeciesPicker";

/** What someone types for a department. Skills stay text until it is saved. */
export interface OfficeDepartmentDraft {
  readonly name: string;
  readonly emoji: string;
  readonly directorSpecies: string;
  readonly workerSpecies: string;
  readonly skills: string;
  readonly instructions: string;
}

export function officeDepartmentDraft(
  departments: ReadonlyArray<OfficeDepartment>,
  department?: OfficeDepartment,
): OfficeDepartmentDraft {
  if (department !== undefined) return { ...department, skills: department.skills.join("\n") };
  const director = freeOfficeSpecies(departments)[0]?.name ?? "Eevee";
  return {
    name: "",
    emoji: "",
    directorSpecies: director,
    workerSpecies: nextOfficeForm(director),
    skills: "",
    instructions: "",
  };
}

/** The department a draft describes, and why it can't be saved yet. */
export function readOfficeDepartmentDraft(
  draft: OfficeDepartmentDraft,
  departments: ReadonlyArray<OfficeDepartment>,
  current?: OfficeDepartment,
) {
  const department: OfficeDepartment = {
    id: current?.id ?? OfficeDepartmentId.make(officeDepartmentIdFrom(draft.name, departments)),
    name: draft.name.trim(),
    emoji: draft.emoji.trim(),
    directorSpecies: draft.directorSpecies,
    workerSpecies: draft.workerSpecies,
    skills: [
      ...new Set(
        draft.skills
          .split(/[\n,]/)
          .map((skill) => skill.trim())
          .filter((skill) => skill !== ""),
      ),
    ],
    instructions: draft.instructions.trim(),
  };
  return {
    department,
    problem: department.name === "" ? null : officeDepartmentProblem(department, departments),
  };
}

export function OfficeDepartmentFields(props: {
  readonly draft: OfficeDepartmentDraft;
  readonly departments: ReadonlyArray<OfficeDepartment>;
  readonly current?: OfficeDepartment | undefined;
  readonly onChange: (draft: OfficeDepartmentDraft) => void;
}) {
  const { draft, departments, current, onChange } = props;
  const gt = useGT();
  const isTaken = (name: string) =>
    departments.some(
      (department) =>
        department.id !== current?.id &&
        (sameOfficeFamily(department.directorSpecies, name) ||
          sameOfficeFamily(department.workerSpecies, name)),
    );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2">
        <Label className="min-w-0 flex-1 flex-col items-stretch">
          {gt`Department name`}
          <Input
            dir="auto"
            autoFocus
            maxLength={40}
            value={draft.name}
            onChange={(event) => onChange({ ...draft, name: event.target.value })}
          />
        </Label>
        <Label className="w-20 flex-col items-stretch">
          {gt`Emoji`}
          <Input
            maxLength={16}
            value={draft.emoji}
            onChange={(event) => onChange({ ...draft, emoji: event.target.value })}
          />
        </Label>
      </div>
      <OfficeSpeciesPicker
        label={gt`Director`}
        value={draft.directorSpecies}
        isTaken={isTaken}
        onChange={(name) =>
          onChange({ ...draft, directorSpecies: name, workerSpecies: nextOfficeForm(name) })
        }
      />
      <OfficeSpeciesPicker
        label={gt`Workers`}
        value={draft.workerSpecies}
        family={draft.directorSpecies}
        isTaken={isTaken}
        onChange={(name) => onChange({ ...draft, workerSpecies: name })}
      />
      <Label className="flex-col items-stretch">
        {gt`What it does`}
        <Textarea
          dir="auto"
          rows={3}
          maxLength={OFFICE_INSTRUCTIONS_MAX_LENGTH}
          placeholder={gt`Its threads get this with every message.`}
          value={draft.instructions}
          onChange={(event) => onChange({ ...draft, instructions: event.target.value })}
        />
      </Label>
      <Label className="flex-col items-stretch">
        {gt`Skills, one per line`}
        <Textarea
          rows={2}
          spellCheck={false}
          value={draft.skills}
          onChange={(event) => onChange({ ...draft, skills: event.target.value })}
        />
      </Label>
    </div>
  );
}
