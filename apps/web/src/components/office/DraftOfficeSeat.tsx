import type { EnvironmentId, OfficeSeatRequest } from "@t3tools/contracts";
import { officeIdentityOf, resolveOfficeSeat } from "@t3tools/shared/officeIdentity";
import { T, useGT } from "gt-react";
import { Building2Icon, MessageSquareIcon, UserRoundIcon, UsersRoundIcon } from "lucide-react";

import { type DraftId, useComposerDraftStore } from "../../composerDraftStore";
import { planSeat, useOfficeDepartments } from "../../lib/office";
import { OfficeAvatar } from "../sidebar/OfficeAvatar";
import { Button, InlineButton } from "../ui/button";
import { openOfficeSeatDialog, type OfficeSeatChoice } from "./OfficeSeatDialog";

/** Where a new thread sits: a plain chat, or a seat in the office. */
export function DraftOfficeSeat(props: {
  readonly draftId: DraftId;
  readonly environmentId: EnvironmentId;
}) {
  const { draftId, environmentId } = props;
  const gt = useGT();
  const departments = useOfficeDepartments(environmentId);
  const request = useComposerDraftStore((store) => store.getDraftSession(draftId)?.office);
  const setDraftThreadContext = useComposerDraftStore((store) => store.setDraftThreadContext);
  if (departments.length === 0) return null;

  const onChoose = (office: OfficeSeatRequest | null) => setDraftThreadContext(draftId, { office });
  const open = (choice: OfficeSeatChoice) =>
    openOfficeSeatDialog({ kind: "draft", environmentId, choice, seat: request, onChoose });

  if (request !== undefined) {
    const plan = planSeat(environmentId, request, undefined, departments);
    const identity =
      plan.problem === null
        ? officeIdentityOf(
            plan.title,
            resolveOfficeSeat({ title: plan.title, office: plan.seat }, departments),
          )
        : null;
    return (
      <div className="pointer-events-auto mt-3 flex max-w-full items-center gap-2.5 text-sm">
        {identity === null ? null : <OfficeAvatar identity={identity} size={28} />}
        <span className="min-w-0 truncate font-medium">
          {plan.problem === null ? plan.title : gt`That seat is taken`}
        </span>
        <InlineButton tone="muted" onClick={() => open(request.role)}>
          <T>Change</T>
        </InlineButton>
        <InlineButton tone="muted" onClick={() => onChoose(null)}>
          <T>Leave the office</T>
        </InlineButton>
      </div>
    );
  }

  const options = [
    { choice: "worker", label: gt`Worker`, Icon: UserRoundIcon },
    { choice: "director", label: gt`Director`, Icon: UsersRoundIcon },
    { choice: "department", label: gt`New department`, Icon: Building2Icon },
  ] as const;
  return (
    <div
      role="group"
      aria-label={gt`Where this thread sits`}
      className="pointer-events-auto mt-3 flex max-w-full flex-wrap items-center justify-center gap-1.5"
    >
      <Button size="xs" variant="secondary" aria-pressed>
        <MessageSquareIcon />
        <T>Plain chat</T>
      </Button>
      {options.map(({ choice, label, Icon }) => (
        <Button key={choice} size="xs" variant="ghost" onClick={() => open(choice)}>
          <Icon />
          {label}
        </Button>
      ))}
    </div>
  );
}
