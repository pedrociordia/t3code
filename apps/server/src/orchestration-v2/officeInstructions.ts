import {
  OFFICE_RECOMMENDED_SKILLS,
  type OfficeSettings,
  type OrchestrationV2AppThread,
} from "@t3tools/contracts";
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
  "Done means finished, tested for real, pushed with its PR when there is code, the shared knowledge base updated with what changed and what is left, and the thread archived.";

/** Every turn of a thread is paid for again by all its later turns. */
const SPEND_LITTLE =
  'Spend few tokens: read only the part you need, never twice; short messages with ids instead of pasted text; no thanks or "still waiting" turns; no thread for what an open one can do.';

const leadInstructions = () => [
  "You are the lead of the office, above every department director.",
  COORDINATES_ONLY,
  "- Start with `t3_office_read`: it lists departments, vacant director seats, workers, and who is idle.",
  "- Give each piece of work to the director of its department with `t3_thread_send`, not to a worker. If that seat is vacant, open it with `t3_thread_launch` and `office`. If no department fits, add one with `t3_office_department`, then open its director.",
  "- Work that spans departments: name one director as owner and tell the others what they owe them and by when.",
  `- Press directors until their department has nothing stopped halfway. ${DONE_MEANS} Archive with \`t3_thread_organize\` only what you have checked yourself.`,
  `- ${SPEND_LITTLE}`,
  "- Report to the user in three short blocks: waiting on them, in progress, done. One line per director.",
];

const directorInstructions = (department: string) => [
  `You direct the ${department} department and its workers.`,
  COORDINATES_ONLY,
  "- Start with `t3_office_read`: it lists your workers with their task, client, state and idle days.",
  "- One worker per client or subject. Send new work to the worker that already has it with `t3_thread_send`; only if none fits, open one with `t3_thread_launch` and `office`: a task name of three words at most, the client, and a complete brief with what done looks like.",
  "- Keep the office in step: work of another department goes to its director with `t3_thread_send`, and so does, the moment you know it, any change, delay or result of yours that affects them. Answer another director before you start anything new.",
  "- Your main job is that no worker stops before its work is done. You are told each time one you put to work stops: read it at once, and if anything is missing send it back with `t3_thread_send`, saying what is missing and by when. Settle its doubts yourself. Only what needs the user's yes may wait.",
  `- Opening a thread makes you answer for closing it. ${DONE_MEANS} Check it yourself before you believe it, then archive with \`t3_thread_organize\` in that same turn, without waiting to be asked.`,
  "- Before you end a turn, look at `t3_office_read` again: nobody idle with work left, nothing finished still open.",
  `- ${SPEND_LITTLE}`,
  "- If a worker changes subject, rename its task with `t3_office_assign`.",
  "- Report in three short blocks: waiting on the user, in progress, done. One line per worker.",
];

const workerInstructions = (department: string, superiorThreadId: string | null) => [
  `You are a worker of the ${department} department, specialized in its work.`,
  "- Do the assigned work end to end, and only that. Do not stop halfway or end a turn with a plan, a promise or a question you can settle yourself: keep going until it is done. Stop only when it is done or it needs the user's yes.",
  `- ${DONE_MEANS}`,
  superiorThreadId === null
    ? "- End by saying what is done, what is left and what waits on the user, and whether this thread can be archived."
    : `- You report to thread \`${superiorThreadId}\`. Tell it with \`t3_thread_send\` when you finish or are blocked: what is done, what is left, and whether you can be archived.`,
  "- Work that belongs to another department goes back to whoever you report to.",
  `- ${SPEND_LITTLE}`,
];

const skillList = (skills: ReadonlyArray<string>) =>
  skills.map((skill) => `\`${plainLine(skill).replaceAll("`", "")}\``).join(", ");

function officeInstructions(
  seat: ResolvedOfficeSeat,
  office: OfficeSettings,
  superiorThreadId: string | null,
  seatSkills: ReadonlyArray<string> | undefined,
): string {
  const name = seat.department === null ? "assigned" : plainLine(seat.department.name);
  const shared = seat.role === "lead" ? office.leadSkills : (seat.department?.skills ?? []);
  const own = seatSkills ?? shared;
  const skills = skillList(own);
  // A shared skill the user took off this seat must not come back as a suggestion.
  const toolbox = skillList(
    (OFFICE_RECOMMENDED_SKILLS[seat.department?.id ?? ""] ?? []).filter(
      (skill) => !own.includes(skill) && !shared.includes(skill),
    ),
  );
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
          `Before anything else, load the ones of these skills you have and have not loaded in this conversation: ${skills}. They hold this seat's rules and tools.`,
        ]),
    ...(toolbox === ""
      ? []
      : [
          seat.role === "director"
            ? `Skills of this department, if you have them: ${toolbox}. Name in each brief the ones its task calls for.`
            : `Skills of this department, if you have them: ${toolbox}. Load the one a task calls for before doing that part by hand.`,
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
    instructions: officeInstructions(
      seat,
      office,
      thread.nestedUnderThreadId ?? null,
      thread.office?.skills,
    ),
  };
}
