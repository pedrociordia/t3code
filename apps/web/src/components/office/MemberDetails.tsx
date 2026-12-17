import { derivePendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { useEnvironmentScope } from "../../state/session";
import { SlidersHorizontalIcon, XIcon } from "lucide-react";
import { PopoverClose } from "../ui/popover";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { type ReactNode, useState } from "react";

import { useThreadError, useThreadProjection } from "../../state/entities";
import { buildThreadRouteParams } from "../../threadRoutes";
import ChatMarkdown from "../ChatMarkdown";
import { RelativeTime } from "../RelativeTime";
import { OfficeAvatar } from "../sidebar/OfficeAvatar";
import { Button } from "../ui/button";
import { type DirectorPanelMember, memberStory } from "./directorPanel.logic";
import { memberName, memberWork } from "./officeMember";
import { officeStanding, officeThreadRef } from "./officePage.logic";

/** Somebody on the panel, and the line of theirs the user points at. */
export interface MemberDetailsSubject {
  /** Where its details open, so they leave the lines around it in reach. */
  readonly side?: "left" | "right";
  readonly member: DirectorPanelMember;
  readonly quote: string | null;
}

function Passage(props: {
  readonly title: string;
  readonly at?: string | null;
  readonly children: ReactNode;
}) {
  return (
    <section aria-label={props.title}>
      <div className="mb-1 flex justify-between gap-2 text-muted-foreground text-xs">
        <h4 className="font-medium">{props.title}</h4>
        {props.at == null ? null : (
          <span className="tabular-nums">
            <RelativeTime timestamp={props.at} />
          </span>
        )}
      </div>
      {props.children}
    </section>
  );
}

/**
 * Who somebody on the panel is, what they were asked and what they last reported, in full. It
 * subscribes to their thread, so mount it only while it shows, keyed by that thread.
 */
export function MemberDetails(props: {
  readonly subject: MemberDetailsSubject;
  readonly here: boolean;
  readonly onConfigure: () => void;
  readonly onReply: () => void;
}) {
  const gt = useGT();
  const { thread, identity } = props.subject.member;
  const canOperate = useEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope);
  const [{ scoped }] = useState(() => officeThreadRef(thread));
  const projection = useThreadProjection(scoped);
  const error = useThreadError(scoped);
  const { working, needsYou, asks } = officeStanding(thread);
  const story = memberStory(projection?.projection.messages ?? []);
  const report = story.report ?? thread.officeReport?.text ?? null;
  const assignment = story.assignment ?? thread.officeAssignment ?? null;
  const reportedAt = thread.officeReport?.at ?? null;
  const at = working ? (thread.latestRun?.startedAt ?? null) : reportedAt;
  const pending = projection ? derivePendingThreadRequests(projection.projection) : null;
  const questions =
    pending?.userInputs.flatMap((input) =>
      input.questions.map((q) => q.question.trim()).filter(Boolean),
    ) ?? [];
  const actionable =
    questions.length > 0 || thread.hasPendingUserInput || thread.hasPendingApprovals;
  const open = [...new Set(actionable ? questions : asks)];
  const decision = actionable || open.length > 0;
  const loading = projection === null && error === null;
  const passage = (text: string) => (
    <ChatMarkdown
      text={text}
      cwd={undefined}
      threadRef={scoped}
      className="text-base leading-relaxed [overflow-wrap:anywhere]"
    />
  );
  return (
    <div className="flex min-w-0 max-h-[min(88dvh,calc(100dvh-2rem))] flex-col overflow-y-auto overscroll-contain">
      <header className="flex shrink-0 items-center gap-2 border-b px-3 py-2 sm:gap-4 sm:px-6 sm:py-4">
        <OfficeAvatar identity={identity} size={48} className="bg-muted max-sm:hidden" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold text-base">{memberName(identity)}</h3>
        </div>
        <p className="shrink-0 text-right text-xs">
          <span className="block font-medium">
            {working && !actionable
              ? gt`Working`
              : needsYou || actionable
                ? gt`Waiting for you`
                : gt({ context: "an agent with nothing to do" })`Free`}
          </span>
          {at === null ? null : (
            <span className="text-muted-foreground tabular-nums">
              <RelativeTime timestamp={at} />
            </span>
          )}
        </p>
        <PopoverClose
          aria-label={gt`Close`}
          render={<Button size="icon" variant="ghost" className="min-h-11 min-w-11" />}
        >
          <XIcon aria-hidden className="size-5" />
        </PopoverClose>
      </header>
      <div
        tabIndex={0}
        role="region"
        aria-label={gt`Their last report`}
        className="min-h-16 flex-auto space-y-6 overflow-y-auto overscroll-contain px-4 py-4 [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-8 sm:py-6"
      >
        <p className="text-sm text-muted-foreground">{memberWork(identity)}</p>
        {!decision ? null : (
          <div className="rounded-lg border border-primary/30 bg-primary/5 p-4">
            <Passage title={gt`Waiting for your decision`}>
              {open.length === 0 ? (
                <p>
                  <T>Review the pending request in the chat.</T>
                </p>
              ) : null}
              <ul className="space-y-2 font-medium text-base">
                {open.map((ask) => (
                  <li key={ask} dir="auto">
                    {ask}
                  </li>
                ))}
              </ul>
            </Passage>
          </div>
        )}
        {report === null ? null : (
          <Passage title={gt`Their last report`} at={working ? reportedAt : null}>
            {passage(report)}
          </Passage>
        )}
        {assignment === null ? null : (
          <Passage title={gt`What they were asked`}>{passage(assignment)}</Passage>
        )}
        {loading ? (
          <p role="status" className="text-muted-foreground text-sm">
            <T>Loading the rest…</T>
          </p>
        ) : error !== null && projection === null ? (
          <p role="status" className="text-muted-foreground text-sm">
            <T>The rest could not be loaded. Open the chat to see it.</T>
          </p>
        ) : report === null && assignment === null ? (
          <p className="text-muted-foreground text-sm">
            <T>Nothing said yet.</T>
          </p>
        ) : null}
      </div>
      <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t px-3 py-2 sm:px-6 sm:py-3">
        {canOperate ? (
          <Button className="min-h-11" variant="ghost" onClick={props.onConfigure}>
            <SlidersHorizontalIcon />
            {gt`Set up`}
          </Button>
        ) : null}
        {props.here ? null : (
          <Button
            className="min-h-11"
            variant={actionable ? "default" : "ghost"}
            render={<Link to="/$environmentId/$threadId" params={buildThreadRouteParams(scoped)} />}
          >
            {actionable ? <T>Answer in chat</T> : <T>Open chat</T>}
          </Button>
        )}
        {!actionable && (
          <Button className="min-h-11" onClick={props.onReply}>
            <T>Reply</T>
          </Button>
        )}
      </footer>
    </div>
  );
}
