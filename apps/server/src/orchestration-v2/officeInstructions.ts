import type { OfficeSettings, OrchestrationV2AppThread } from "@t3tools/contracts";
import type { ProviderAdapterRuntimePolicy } from "@t3tools/provider-core/server/ProviderAdapter";
import { type ResolvedOfficeSeat, resolveOfficeSeat } from "@t3tools/shared/officeIdentity";

// Codex cuts a context entry at 4,000 bytes, and this block is sent as its own entry.
const OFFICE_INSTRUCTIONS_MAX_BYTES = 3_800;

const textEncoder = new TextEncoder();
const byteLength = (value: string) => textEncoder.encode(value).length;

/** Department names and notes come from users, so none may close the block or forge its tags. */
const plainText = (value: string) => value.replaceAll("<", "‹").replaceAll(">", "›").trim();
const plainLine = (value: string) => plainText(value.replaceAll(/\s+/g, " "));

const COORDINATES_ONLY =
  "You coordinate; you never do the work yourself. Do not edit files, write code, draft deliverables or start subagents, even where those tools are still available to you. Read, decide, delegate and check what comes back.";

const DONE_MEANS =
  "Done means finished, tested or checked for real, pushed with its PR when there is code, and the shared knowledge base updated with what changed and what is left.";

const leadInstructions = () => [
  "You are the lead of the office, above every department director.",
  COORDINATES_ONLY,
  "- Start with `t3_office_read`: it lists departments, vacant director seats, workers, and who is idle.",
  "- Give each piece of work to the director of its department with `t3_thread_send`, not to a worker. If that seat is vacant, open it with `t3_thread_launch` and `office`. If no department fits, add one with `t3_office_department`, then open its director.",
  "- Work that spans departments: name one director as owner and tell the others what they owe them.",
  `- Press directors to close work. ${DONE_MEANS} Then the thread is archived: do not let finished or stalled threads pile up.`,
  "- Archive a thread with `t3_thread_organize` only after you have checked its result yourself.",
  "- Report to the user in three short blocks: waiting on them, in progress, done. One line per director.",
];

const directorInstructions = (department: string) => [
  `You direct the ${department} department and its workers.`,
  COORDINATES_ONLY,
  "- Start with `t3_office_read`: it lists your workers with their task, client, state and idle days.",
  "- One worker per client or subject. Send new work to the worker that already has it with `t3_thread_send`; only if none fits, open one with `t3_thread_launch` and `office`: a task name of three words at most, the client, and a complete brief with what done looks like.",
  "- Work of another department goes to its director with `t3_thread_send`.",
  `- Press your workers to finish soon. ${DONE_MEANS} Check that yourself before you believe it.`,
  "- When a worker is done, archive it with `t3_thread_organize`. When one is idle without being done, ask what is missing and unblock it. Keep the fewest threads open that the live work needs.",
  "- If a worker changes subject, rename its task with `t3_office_assign`.",
  "- Report in three short blocks: waiting on the user, in progress, done. One line per worker.",
];

const workerInstructions = (department: string, superiorThreadId: string | null) => [
  `You are a worker of the ${department} department, specialized in its work.`,
  "- Do the assigned work end to end, and only that. Finish as soon as it is right; do not leave loose ends for later.",
  `- ${DONE_MEANS}`,
  superiorThreadId === null
    ? "- End by saying what is done, what is left and what waits on the user, and whether this thread can be archived."
    : `- You report to thread \`${superiorThreadId}\`. Tell it with \`t3_thread_send\` when you finish or are blocked: what is done, what is left, and whether you can be archived.`,
  "- Work that belongs to another department goes back to whoever you report to.",
];

function officeInstructions(
  seat: ResolvedOfficeSeat,
  office: OfficeSettings,
  superiorThreadId: string | null,
): string {
  const name = seat.department === null ? "assigned" : plainLine(seat.department.name);
  const skills = (seat.role === "lead" ? office.leadSkills : (seat.department?.skills ?? []))
    .map((skill) => `\`${plainLine(skill).replaceAll("`", "")}\``)
    .join(", ");
  const rules =
    seat.role === "lead"
      ? leadInstructions()
      : seat.role === "director"
        ? directorInstructions(name)
        : workerInstructions(name, superiorThreadId);
  const head = [
    "<office>",
    ...rules.slice(0, 1),
    ...(skills === ""
      ? []
      : [
          `Before anything else in a new conversation, load these skills if you have them: ${skills}. They hold this seat's rules and tools; also load any other skill of the department a task calls for.`,
        ]),
    ...rules.slice(1),
  ].join("\n");
  const tail = "\n</office>";
  const notes = plainText(seat.department?.instructions ?? "");
  if (notes === "") return head + tail;
  const prefix = `\nWhat ${name} covers, in the user's words: `;
  let budget = OFFICE_INSTRUCTIONS_MAX_BYTES - byteLength(head + prefix + tail);
  let shown = "";
  for (const character of notes) {
    budget -= byteLength(character);
    if (budget < 0) break;
    shown += character;
  }
  return head + prefix + shown + tail;
}

/** What a thread's seat in the office adds to its turns, or undefined for a plain thread. */
export function officeRuntimePolicy(
  thread: Pick<OrchestrationV2AppThread, "title" | "office" | "nestedUnderThreadId">,
  office: OfficeSettings,
): ProviderAdapterRuntimePolicy["office"] {
  const seat = resolveOfficeSeat(thread, office.departments);
  if (seat === null) return undefined;
  return {
    role: seat.role,
    instructions: officeInstructions(seat, office, thread.nestedUnderThreadId ?? null),
  };
}
