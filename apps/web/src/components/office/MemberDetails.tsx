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
  readonly onReply: () => void;
}) {
  const gt = useGT();
  const { thread, identity } = props.subject.member;
  const [{ scoped }] = useState(() => officeThreadRef(thread));
  const projection = useThreadProjection(scoped);
  const error = useThreadError(scoped);
  const { working, needsYou, asks } = officeStanding(thread);
  const story = memberStory(projection?.projection.messages ?? []);
  const report = story.report ?? thread.officeReport?.text ?? null;
  const assignment = story.assignment ?? thread.officeAssignment ?? null;
  const reportedAt = thread.officeReport?.at ?? null;
  const at = working ? (thread.latestRun?.startedAt ?? null) : reportedAt;
  // The full report already says what it waits for, in its own words.
  const open = asks.filter((ask) => !report?.includes(ask));
  const loading = projection === null && error === null;
  const passage = (text: string) => (
    <ChatMarkdown text={text} cwd={undefined} threadRef={scoped} className="text-sm" />
  );
  return (
    <div className="flex max-h-[min(28rem,var(--available-height))] flex-col">
      <header className="flex items-center gap-2.5 border-b p-3">
        <OfficeAvatar identity={identity} size={36} className="bg-muted" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold text-sm">{memberName(identity)}</h3>
          <p className="truncate text-muted-foreground text-xs">{memberWork(identity)}</p>
        </div>
        <p className="shrink-0 text-right text-xs">
          <span className="block font-medium">
            {working
              ? gt`Working`
              : needsYou
                ? gt`Waiting for you`
                : gt({ context: "an agent with nothing to do" })`Free`}
          </span>
          {at === null ? null : (
            <span className="text-muted-foreground tabular-nums">
              <RelativeTime timestamp={at} />
            </span>
          )}
        </p>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-3">
        {open.length === 0 ? null : (
          <Passage title={gt`Waiting for your decision`}>
            <ul className="list-disc space-y-1 pl-4 text-sm">
              {open.map((ask) => (
                <li key={ask} dir="auto">
                  {ask}
                </li>
              ))}
            </ul>
          </Passage>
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
      <footer className="flex justify-end gap-2 border-t p-2">
        {props.here ? null : (
          <Button
            size="sm"
            variant="ghost"
            render={<Link to="/$environmentId/$threadId" params={buildThreadRouteParams(scoped)} />}
          >
            <T>Open chat</T>
          </Button>
        )}
        <Button size="sm" onClick={props.onReply}>
          <T>Reply</T>
        </Button>
      </footer>
    </div>
  );
}
