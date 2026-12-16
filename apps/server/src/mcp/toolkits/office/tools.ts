import {
  OfficeDepartment,
  OfficeDepartmentId,
  OfficeRole,
  OrchestratorMcpEnvironmentTarget,
  OrchestratorMcpFailure,
  ThreadId,
  TrimmedNonEmptyString,
} from "@t3tools/contracts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/ai";

import * as ThreadCommandExecutor from "../../../orchestration-v2/ThreadCommandExecutor.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ServerSettings from "../../../serverSettings.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ServerSettings.ServerSettingsService,
    ThreadCommandExecutor.ThreadCommandExecutor,
    SecureRandom.SecureRandom,
  ],
};

export const OfficeMember = Schema.Struct({
  threadId: ThreadId,
  title: Schema.String,
  state: Schema.Literals(["working", "waiting_for_user", "failed", "idle", "settled"]),
  idleDays: Schema.Number,
  skills: Schema.optional(
    Schema.Array(Schema.String).annotate({
      description: "Only where the seat has its own instead of its department's.",
    }),
  ),
});

const OfficeReadTool = Tool.make("t3_office_read", {
  ...shared,
  description:
    "List the office: the lead, each department with its director and workers, and each one's state and idle days. An empty `directors` is a vacant seat. Open a seat with `t3_thread_launch` and its `office`.",
  parameters: Schema.Struct({
    environmentId: OrchestratorMcpEnvironmentTarget,
    departmentId: Schema.optional(OfficeDepartmentId),
  }),
  success: Schema.Struct({
    leads: Schema.Array(OfficeMember),
    departments: Schema.Array(
      Schema.Struct({
        ...OfficeDepartment.fields,
        directors: Schema.Array(OfficeMember),
        workers: Schema.Array(OfficeMember),
      }),
    ),
    unplaced: Schema.Array(OfficeMember),
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const OfficeAssignTool = Tool.make("t3_office_assign", {
  ...shared,
  description:
    "Change an existing thread's office seat: role, department, Pokémon, task, client or skills. Its title, portrait, instructions and place in the sidebar follow. What you omit stays. `none` makes it a plain thread.",
  parameters: Schema.Struct({
    environmentId: OrchestratorMcpEnvironmentTarget,
    threadId: ThreadId,
    role: Schema.Literals([...OfficeRole.literals, "none"]),
    departmentId: Schema.optional(OfficeDepartmentId),
    species: Schema.optional(TrimmedNonEmptyString),
    task: Schema.optional(
      TrimmedNonEmptyString.annotate({ description: "Workers only: three words at most." }),
    ),
    customer: Schema.optional(Schema.String.annotate({ description: "Empty clears it." })),
    skills: Schema.optional(
      Schema.NullOr(Schema.Array(TrimmedNonEmptyString)).annotate({
        description: "This seat's own, instead of its department's. Null goes back to those.",
      }),
    ),
  }),
  success: Schema.Struct({
    threadId: ThreadId,
    title: Schema.String,
    parentThreadId: Schema.NullOr(ThreadId),
  }),
}).annotate(Tool.Destructive, true);

const OfficeDepartmentTool = Tool.make("t3_office_department", {
  ...shared,
  description:
    "Add, change or remove an office department. A new one needs `name` and `directorSpecies`, a Pokémon whose family no department uses. Removing one needs its seats archived first. Full-access callers only.",
  parameters: Schema.Struct({
    departmentId: Schema.optional(
      OfficeDepartmentId.annotate({ description: "Omit to add a department." }),
    ),
    remove: Schema.optional(Schema.Boolean),
    name: Schema.optional(OfficeDepartment.fields.name),
    emoji: Schema.optional(Schema.String),
    directorSpecies: Schema.optional(TrimmedNonEmptyString),
    workerSpecies: Schema.optional(
      TrimmedNonEmptyString.annotate({ description: "Default: the director's next form." }),
    ),
    skills: Schema.optional(Schema.Array(TrimmedNonEmptyString)),
    instructions: Schema.optional(
      Schema.String.annotate({ description: "What the department covers." }),
    ),
  }),
  success: Schema.Struct({ departments: Schema.Array(OfficeDepartment) }),
}).annotate(Tool.Destructive, true);

export const OfficeToolkit = Toolkit.make(OfficeReadTool, OfficeAssignTool, OfficeDepartmentTool);
