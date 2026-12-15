import { expect, it } from "@effect/vitest";
import {
  DEFAULT_OFFICE_DEPARTMENTS,
  EnvironmentId,
  EventId,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as McpToolkitSupport from "../../../../testkit/McpToolkitSupport.ts";
import * as EventSink from "../../../orchestration-v2/EventSink.ts";
import * as ProjectionStore from "../../../orchestration-v2/ProjectionStore.ts";
import * as ProjectStore from "../../../orchestration-v2/ProjectStore.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { idleThreadProjection, liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as OfficeHandlers from "./handlers.ts";
import { OfficeToolkit } from "./tools.ts";

const environmentId = EnvironmentId.make("environment:office");
const projectId = ProjectId.make("project:office");
const SEEDED = {
  lead: "ASH - Orquestador",
  legal: "🔵 Squirtle - Legal",
  worker: "Charmeleon 1 - Ads [Acme]",
  orphan: "Charmeleon 2 - Blog [Acme]",
  spare: "Plain chat",
} as const;

const seed = Layer.effectDiscard(
  Effect.gen(function* () {
    const projectStore = yield* ProjectStore.ProjectStoreV2;
    yield* projectStore.apply({
      sequence: 1,
      eventId: EventId.make("seed:project:office"),
      aggregateKind: "project",
      aggregateId: projectId,
      occurredAt: "2026-10-18T00:00:00.000Z",
      commandId: null,
      causationEventId: null,
      correlationId: null,
      metadata: {},
      type: "project.created",
      payload: {
        projectId,
        title: "Office",
        workspaceRoot: "/workspace/office",
        defaultModelSelection: null,
        scripts: [],
        createdAt: "2026-10-18T00:00:00.000Z",
        updatedAt: "2026-10-18T00:00:00.000Z",
      },
    });
    const eventSink = yield* EventSink.EventSinkV2;
    yield* eventSink.write({
      events: Object.entries(SEEDED).map(([id, title]) => {
        const threadId = ThreadId.make(id);
        const shell = { ...liveThreadShell(threadId, { activeRunId: null }), projectId, title };
        return {
          id: EventId.make(`seed:thread:${id}`),
          type: "thread.created" as const,
          threadId,
          occurredAt: DateTime.makeUnsafe(0),
          payload: idleThreadProjection(shell).thread,
        };
      }),
    });
  }),
);

/** An outside client with full access, as a bot connected over OAuth is. */
const layer = McpToolAccess.HandlersLayer.layer(OfficeHandlers.layer).pipe(
  Layer.provideMerge(
    Layer.merge(
      seed.pipe(
        Layer.provideMerge(
          McpToolkitSupport.makeMcpTestBaseLayer({
            prefix: "t3-mcp-office-",
            name: "mcp-office",
            environmentDescriptor: {
              environmentId,
              label: "Test",
              platform: { os: "linux", arch: "x64" },
              serverVersion: "0.0.0",
              capabilities: { repositoryIdentity: false },
            },
          }),
        ),
      ),
      Layer.succeed(McpInvocationContext.McpInvocationContext, {
        environmentId,
        requestNamespace: "client:office",
        thread: undefined,
        client: { sessionId: "session-office", label: "Bot", access: "full-access" },
        capabilities: new Set(["orchestration" as const]),
        issuedAt: 0,
      }),
    ),
  ),
);

it.effect("a client runs the office: adds a department, moves a worker and reads it back", () =>
  Effect.gen(function* () {
    const toolkit = yield* OfficeToolkit;
    const call = <Name extends keyof typeof OfficeToolkit.tools>(
      name: Name,
      params: Parameters<typeof toolkit.handle<Name>>[1],
    ) =>
      toolkit.handle(name, params).pipe(
        Stream.unwrap,
        Stream.runCollect,
        Effect.map((chunks) => chunks.at(-1)?.result),
      );

    expect(
      yield* call("t3_office_department", { name: "Compras", directorSpecies: "oddish" }),
    ).toEqual({
      departments: [
        ...DEFAULT_OFFICE_DEPARTMENTS,
        {
          id: "compras",
          name: "Compras",
          emoji: "",
          directorSpecies: "Oddish",
          workerSpecies: "Gloom",
          skills: [],
          instructions: "",
        },
      ],
    });
    expect(
      yield* call("t3_office_assign", {
        threadId: ThreadId.make("worker"),
        role: "worker",
        departmentId: "legal",
      }),
    ).toEqual({
      threadId: "worker",
      title: "Wartortle 1 - Ads [Acme]",
      parentThreadId: "legal",
    });
    expect(
      yield* call("t3_office_assign", {
        threadId: ThreadId.make("worker"),
        role: "director",
        departmentId: "legal",
      }),
    ).toMatchObject({ code: "invalid_request" });
    expect(
      yield* call("t3_office_department", { departmentId: "legal", remove: true }),
    ).toMatchObject({ code: "invalid_request" });
    expect(yield* call("t3_office_read", { departmentId: "legal" })).toMatchObject({
      leads: [{ threadId: "lead" }],
      departments: [
        { id: "legal", directors: [{ threadId: "legal" }], workers: [{ threadId: "worker" }] },
      ],
    });
    // Its threads are seated by a title that names the old Pokémon, and they stay.
    yield* call("t3_office_department", { departmentId: "legal", directorSpecies: "horsea" });
    expect(yield* call("t3_office_read", { departmentId: "legal" })).toMatchObject({
      departments: [
        { directorSpecies: "Horsea", directors: [{ threadId: "legal" }], workers: [{}] },
      ],
    });
    // Taking over a department lists the workers it had without a director.
    yield* call("t3_office_assign", {
      threadId: ThreadId.make("spare"),
      role: "director",
      departmentId: "marketing",
    });
    const { getThread } = yield* ProjectionStore.ProjectionStoreV2;
    expect((yield* getThread(ThreadId.make("orphan"))).nestedUnderThreadId).toBe("spare");
    expect((yield* getThread(ThreadId.make("worker"))).nestedUnderThreadId).toBe("legal");
    expect(
      yield* call("t3_office_assign", { threadId: ThreadId.make("worker"), role: "none" }),
    ).toMatchObject({ title: "Ads" });
    expect(yield* call("t3_office_read", { departmentId: "legal" })).toMatchObject({
      departments: [{ workers: [] }],
    });
  }).pipe(Effect.provide(layer)),
);
