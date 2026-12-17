/**
 * Reads who a thread is in the office from its title: "Ash - Lead", "Pikachu - Engineering" or
 * "Raichu 3 - Close the panel [Acme]". The title names the seat; `office` on the thread says which
 * seat it is. Threads from before seats have only the title.
 */
import { isProviderNativeSubagentThread } from "@t3tools/contracts";
import type {
  OfficeDepartment,
  OfficeRole,
  OfficeSeat,
  OfficeSeatRequest,
} from "@t3tools/contracts";

export type OfficeSpeciesType =
  | "grass"
  | "fire"
  | "water"
  | "bug"
  | "normal"
  | "poison"
  | "electric"
  | "ground"
  | "fairy"
  | "fighting"
  | "psychic"
  | "rock"
  | "ghost"
  | "ice"
  | "dragon";

// In national order: the position is the portrait. Never reorder.
const SPECIES: ReadonlyArray<readonly [name: string, type: OfficeSpeciesType]> = [
  ["Bulbasaur", "grass"],
  ["Ivysaur", "grass"],
  ["Venusaur", "grass"],
  ["Charmander", "fire"],
  ["Charmeleon", "fire"],
  ["Charizard", "fire"],
  ["Squirtle", "water"],
  ["Wartortle", "water"],
  ["Blastoise", "water"],
  ["Caterpie", "bug"],
  ["Metapod", "bug"],
  ["Butterfree", "bug"],
  ["Weedle", "bug"],
  ["Kakuna", "bug"],
  ["Beedrill", "bug"],
  ["Pidgey", "normal"],
  ["Pidgeotto", "normal"],
  ["Pidgeot", "normal"],
  ["Rattata", "normal"],
  ["Raticate", "normal"],
  ["Spearow", "normal"],
  ["Fearow", "normal"],
  ["Ekans", "poison"],
  ["Arbok", "poison"],
  ["Pikachu", "electric"],
  ["Raichu", "electric"],
  ["Sandshrew", "ground"],
  ["Sandslash", "ground"],
  ["Nidoran♀", "poison"],
  ["Nidorina", "poison"],
  ["Nidoqueen", "poison"],
  ["Nidoran♂", "poison"],
  ["Nidorino", "poison"],
  ["Nidoking", "poison"],
  ["Clefairy", "fairy"],
  ["Clefable", "fairy"],
  ["Vulpix", "fire"],
  ["Ninetales", "fire"],
  ["Jigglypuff", "normal"],
  ["Wigglytuff", "normal"],
  ["Zubat", "poison"],
  ["Golbat", "poison"],
  ["Oddish", "grass"],
  ["Gloom", "grass"],
  ["Vileplume", "grass"],
  ["Paras", "bug"],
  ["Parasect", "bug"],
  ["Venonat", "bug"],
  ["Venomoth", "bug"],
  ["Diglett", "ground"],
  ["Dugtrio", "ground"],
  ["Meowth", "normal"],
  ["Persian", "normal"],
  ["Psyduck", "water"],
  ["Golduck", "water"],
  ["Mankey", "fighting"],
  ["Primeape", "fighting"],
  ["Growlithe", "fire"],
  ["Arcanine", "fire"],
  ["Poliwag", "water"],
  ["Poliwhirl", "water"],
  ["Poliwrath", "water"],
  ["Abra", "psychic"],
  ["Kadabra", "psychic"],
  ["Alakazam", "psychic"],
  ["Machop", "fighting"],
  ["Machoke", "fighting"],
  ["Machamp", "fighting"],
  ["Bellsprout", "grass"],
  ["Weepinbell", "grass"],
  ["Victreebel", "grass"],
  ["Tentacool", "water"],
  ["Tentacruel", "water"],
  ["Geodude", "rock"],
  ["Graveler", "rock"],
  ["Golem", "rock"],
  ["Ponyta", "fire"],
  ["Rapidash", "fire"],
  ["Slowpoke", "water"],
  ["Slowbro", "water"],
  ["Magnemite", "electric"],
  ["Magneton", "electric"],
  ["Farfetch’d", "normal"],
  ["Doduo", "normal"],
  ["Dodrio", "normal"],
  ["Seel", "water"],
  ["Dewgong", "water"],
  ["Grimer", "poison"],
  ["Muk", "poison"],
  ["Shellder", "water"],
  ["Cloyster", "water"],
  ["Gastly", "ghost"],
  ["Haunter", "ghost"],
  ["Gengar", "ghost"],
  ["Onix", "rock"],
  ["Drowzee", "psychic"],
  ["Hypno", "psychic"],
  ["Krabby", "water"],
  ["Kingler", "water"],
  ["Voltorb", "electric"],
  ["Electrode", "electric"],
  ["Exeggcute", "grass"],
  ["Exeggutor", "grass"],
  ["Cubone", "ground"],
  ["Marowak", "ground"],
  ["Hitmonlee", "fighting"],
  ["Hitmonchan", "fighting"],
  ["Lickitung", "normal"],
  ["Koffing", "poison"],
  ["Weezing", "poison"],
  ["Rhyhorn", "ground"],
  ["Rhydon", "ground"],
  ["Chansey", "normal"],
  ["Tangela", "grass"],
  ["Kangaskhan", "normal"],
  ["Horsea", "water"],
  ["Seadra", "water"],
  ["Goldeen", "water"],
  ["Seaking", "water"],
  ["Staryu", "water"],
  ["Starmie", "water"],
  ["Mr. Mime", "psychic"],
  ["Scyther", "bug"],
  ["Jynx", "ice"],
  ["Electabuzz", "electric"],
  ["Magmar", "fire"],
  ["Pinsir", "bug"],
  ["Tauros", "normal"],
  ["Magikarp", "water"],
  ["Gyarados", "water"],
  ["Lapras", "water"],
  ["Ditto", "normal"],
  ["Eevee", "normal"],
  ["Vaporeon", "water"],
  ["Jolteon", "electric"],
  ["Flareon", "fire"],
  ["Porygon", "normal"],
  ["Omanyte", "rock"],
  ["Omastar", "rock"],
  ["Kabuto", "rock"],
  ["Kabutops", "rock"],
  ["Aerodactyl", "rock"],
  ["Snorlax", "normal"],
  ["Articuno", "ice"],
  ["Zapdos", "electric"],
  ["Moltres", "fire"],
  ["Dratini", "dragon"],
  ["Dragonair", "dragon"],
  ["Dragonite", "dragon"],
  ["Mewtwo", "psychic"],
  ["Mew", "psychic"],
];

export const OFFICE_SPECIES_COUNT = SPECIES.length;

// How many forms each evolution line has, in national order.
const FAMILY_SIZES = [
  3, 3, 3, 3, 3, 3, 2, 2, 2, 2, 2, 3, 3, 2, 2, 2, 2, 3, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 2, 3, 2, 2,
  2, 1, 2, 2, 2, 2, 3, 1, 2, 2, 2, 2, 2, 1, 1, 1, 2, 2, 1, 1, 1, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 2, 1,
  1, 4, 1, 2, 2, 1, 1, 1, 1, 1, 3, 2,
];
const FAMILY_OF: ReadonlyArray<number> = FAMILY_SIZES.flatMap((size, family) =>
  Array.from({ length: size }, () => family),
);

export interface OfficeSpecies {
  readonly name: string;
  /** Zero-based place in national order. */
  readonly species: number;
  readonly type: OfficeSpeciesType;
}

const TRAINERS = ["Ash", "Aura"] as const;
export const OFFICE_LEAD_NAME = TRAINERS[0];
export type OfficeTrainer = (typeof TRAINERS)[number];

export type OfficeIdentity =
  | { readonly kind: "trainer"; readonly name: OfficeTrainer; readonly role: string }
  | (OfficeSpecies & { readonly kind: "director"; readonly department: string })
  | (OfficeSpecies & {
      readonly kind: "agent";
      /** Null when the thread has a seat but its title gives no number. */
      readonly number: number | null;
      readonly task: string;
      readonly customer: string | null;
    });

const nameKey = (name: string) => name.toLowerCase().replaceAll("\u2019", "'");
const trainerByKey = new Map(TRAINERS.map((name) => [nameKey(name), name] as const));
const memberByKey = new Map(
  SPECIES.map(([name, type], species) => [nameKey(name), { name, species, type }] as const),
);

export const OFFICE_SPECIES: ReadonlyArray<OfficeSpecies> = [...memberByKey.values()];

export function officeSpecies(name: string): OfficeSpecies | null {
  return memberByKey.get(nameKey(name.trim())) ?? null;
}

/** Whether two species are forms of the same evolution line. */
export function sameOfficeFamily(left: string, right: string): boolean {
  const a = officeSpecies(left);
  const b = officeSpecies(right);
  return a !== null && b !== null && FAMILY_OF[a.species] === FAMILY_OF[b.species];
}

// A leading emoji is decoration; the name, an optional number, then what follows the dash.
const OFFICE_TITLE = /^[^\p{L}\p{N}]*(\p{L}.*?)(?: (\d{1,4}))? - (\S.*)$/u;
const CUSTOMER_SUFFIX = /^(.*\S)\s*\[([^[\]]+)\]$/u;

export function parseOfficeTitle(title: string): OfficeIdentity | null {
  const match = OFFICE_TITLE.exec(title.trim());
  if (match === null) return null;
  const [, rawName = "", number, rest = ""] = match;
  const key = nameKey(rawName);
  const trainer = trainerByKey.get(key);
  if (trainer !== undefined) {
    return number === undefined ? { kind: "trainer", name: trainer, role: rest } : null;
  }
  const member = memberByKey.get(key);
  if (member === undefined) return null;
  if (number === undefined) return { kind: "director", ...member, department: rest };
  const withCustomer = CUSTOMER_SUFFIX.exec(rest);
  return {
    kind: "agent",
    ...member,
    number: Number(number),
    task: withCustomer?.[1] ?? rest,
    customer: withCustomer?.[2]?.trim() ?? null,
  };
}

/**
 * Whether a subagent is a member of the office rather than a step inside someone's turn. Needs no
 * departments, so the server can keep its row in a shell that drops idle subagents.
 */
export function isOfficeAgentThread(thread: {
  readonly title: string;
  readonly office?: { readonly role: OfficeRole } | null | undefined;
}): boolean {
  if (thread.office !== undefined) return thread.office !== null;
  return parseOfficeTitle(thread.title)?.kind === "agent";
}

type NativeOrigin = Parameters<typeof isProviderNativeSubagentThread>[0];
export interface ResolvedOfficeSeat {
  readonly role: OfficeRole;
  /** Null for the lead, and for a seat whose department no longer exists. */
  readonly department: OfficeDepartment | null;
}

/** The seat a thread holds, or null for a plain thread. */
export function resolveOfficeSeat(
  thread: Partial<NativeOrigin> & {
    readonly title: string;
    readonly office?: OfficeSeat | null | undefined;
  },
  departments: ReadonlyArray<OfficeDepartment>,
): ResolvedOfficeSeat | null {
  if (
    thread.lineage &&
    thread.creationSource &&
    isProviderNativeSubagentThread({
      lineage: thread.lineage,
      creationSource: thread.creationSource,
    })
  )
    return null;
  const seat = thread.office;
  if (seat === null) return null;
  if (seat !== undefined) {
    if (seat.role === "lead") return { role: "lead", department: null };
    const { departmentId } = seat;
    return {
      role: seat.role,
      department: departments.find((department) => department.id === departmentId) ?? null,
    };
  }
  const identity = parseOfficeTitle(thread.title);
  if (identity === null) return null;
  if (identity.kind === "trainer") return { role: "lead", department: null };
  const department =
    (identity.kind === "director"
      ? departments.find(
          (candidate) => nameKey(candidate.name) === nameKey(identity.department.trim()),
        )
      : undefined) ??
    departments.find(
      (candidate) =>
        sameOfficeFamily(candidate.directorSpecies, identity.name) ||
        sameOfficeFamily(candidate.workerSpecies, identity.name),
    ) ??
    null;
  return { role: identity.kind === "director" ? "director" : "worker", department };
}

/** The portrait and name a seat shows. A title that names nobody falls back to the department. */
export function officeIdentityOf(
  title: string,
  seat: ResolvedOfficeSeat | null,
): OfficeIdentity | null {
  if (seat === null) return null;
  const named = parseOfficeTitle(title);
  const kind = OFFICE_IDENTITY_KIND[seat.role];
  if (named?.kind === kind) return named;
  if (seat.role === "lead") return { kind: "trainer", name: TRAINERS[0], role: title };
  const fallback =
    (named !== null && named.kind !== "trainer" ? officeSpecies(named.name) : null) ??
    officeSpecies(
      (seat.role === "director"
        ? seat.department?.directorSpecies
        : seat.department?.workerSpecies) ?? "",
    );
  if (fallback === null) return null;
  return seat.role === "director"
    ? { kind: "director", ...fallback, department: seat.department?.name ?? title }
    : {
        kind: "agent",
        ...fallback,
        number: null,
        task: named?.kind === "agent" ? named.task : title,
        customer: null,
      };
}

export type OfficeSendProblem =
  | { readonly kind: "other_department"; readonly department: OfficeDepartment }
  | { readonly kind: "client_missing" | "client_mismatch"; readonly customer: string };

const clientKey = (name: string) =>
  ` ${name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;

/** "Estevano" names the same client as "ESTEVANO Hoteles"; "WeSound" does not. */
export function sameOfficeClient(left: string, right: string): boolean {
  const a = clientKey(left);
  const b = clientKey(right);
  return a.trim() !== "" && b.trim() !== "" && (a.includes(b) || b.includes(a));
}

type OfficeSender = Partial<NativeOrigin> & {
  readonly title: string;
  readonly office?: OfficeSeat | null | undefined;
};

/**
 * Why an office member may not send this to a worker, or null. A worker takes work only from its
 * own department, and from its director only for the client its title names.
 */
export function officeSendProblem(input: {
  readonly sender: OfficeSender;
  readonly target: OfficeSender;
  readonly departments: ReadonlyArray<OfficeDepartment>;
  readonly client?: string | undefined;
}): OfficeSendProblem | null {
  const from = resolveOfficeSeat(input.sender, input.departments);
  const to = resolveOfficeSeat(input.target, input.departments);
  if (from === null || from.role === "lead" || to?.role !== "worker") return null;
  if (from.department !== null && to.department !== null && from.department.id !== to.department.id)
    return { kind: "other_department", department: to.department };
  if (from.role !== "director") return null;
  const named = parseOfficeTitle(input.target.title);
  const customer = named?.kind === "agent" ? named.customer : null;
  if (customer === null) return null;
  if (input.client === undefined) return { kind: "client_missing", customer };
  return sameOfficeClient(input.client, customer) ? null : { kind: "client_mismatch", customer };
}

const OFFICE_IDENTITY_KIND = {
  lead: "trainer",
  director: "director",
  worker: "agent",
} as const satisfies Record<OfficeRole, OfficeIdentity["kind"]>;

const OFFICE_LEAD_TITLE = "ASH - Orquestador";

export function officeDirectorTitle(
  department: Pick<OfficeDepartment, "emoji" | "name" | "directorSpecies">,
  species: string = department.directorSpecies,
): string {
  return `${department.emoji} ${species} - ${department.name}`.trim();
}

function officeWorkerTitle(input: {
  readonly species: string;
  readonly number: number;
  readonly task: string;
  readonly customer?: string | null | undefined;
}): string {
  const customer = input.customer?.replace(/[[\]]/g, "").trim();
  return `${input.species} ${input.number} - ${input.task.trim()}${customer ? ` [${customer}]` : ""}`;
}

/** The first number no thread of that species uses, counting the titles given. */
function nextOfficeNumber(species: string, titles: Iterable<string>): number {
  let highest = 0;
  for (const title of titles) {
    const identity = parseOfficeTitle(title);
    if (identity?.kind === "agent" && nameKey(identity.name) === nameKey(species))
      highest = Math.max(highest, identity.number ?? 0);
  }
  return highest + 1;
}

/** The trainer and the directors keep a fixed title, so their row says what they were last asked. */
export function officeShowsAssignment(title: string): boolean {
  const kind = parseOfficeTitle(title)?.kind;
  return kind === "trainer" || kind === "director";
}

export const OFFICE_ASSIGNMENT_MAX_LENGTH = 140;
/** A shorter message ("go on", "ok, do it") steers the work without saying what it is. */
export const OFFICE_ASSIGNMENT_MIN_LENGTH = 24;

// Work handed out in the office opens with where it belongs, which says nothing of the work itself.
const ASSIGNMENT_ROUTING_LINE = /^\s*Área PolarDex:[^\n]*\n\s*/u;

export function officeAssignmentText(message: string): string {
  return message.replace(ASSIGNMENT_ROUTING_LINE, "");
}

/** One line of plain text from the start of a message, or null when it has none. */
export function officeAssignmentExcerpt(message: string): string | null {
  const text = officeAssignmentText(message)
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:#{1,6}|>|[-*]) /gm, "")
    .replace(/\*\*|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (text === "") return null;
  if (text.length <= OFFICE_ASSIGNMENT_MAX_LENGTH) return text;
  const cut = text.slice(0, OFFICE_ASSIGNMENT_MAX_LENGTH - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > 0 ? lastSpace : undefined).trimEnd()}…`;
}

const REPORT_HEADING = /^\s*(?:#{1,6}\s+(.+)|\*\*([^*]+)\*\*(?:\s*\(.*\))?:?\s*)$/;
/** A bold label that opens a line, such as "- **Waiting on you:** the signature". */
const REPORT_LABEL = /^(\s*)(?:[-*]\s+)?\*\*([^*]+?)(?::\*\*|\*\*:)(.*)$/;
const REPORT_LIST_ITEM = /^\s*(?:[-*]|\d+[.)])\s+/;
const REPORT_STATUS_LABEL = /^(?:status|state|estado):\s*/i;
// The office is told to close with what waits on the user. The heading names them in the language
// of the conversation, so it is recognized by what it says of them, whatever their name is.
const REPORT_WAITS_ON_USER =
  /(?<!\p{L})(?:waiting (?:on|for)|waits? (?:on|for)|needs? (?:from )?(?:you|the user)|(?:up|yours?) to (?:you|decide)|te toca|esperan? (?:de|a)|esperando a|dependen? de|pendientes? de|necesito de|faltan? de|pregunta para)(?!\p{L})/iu;
const REPORT_NO_ASK = /^(?:nothing|none|nada|ninguno|ninguna)\b.{0,12}$/i;
const OFFICE_REPORT_MAX_ASKS = 4;

const reportHeadingOf = (line: string): string | null => {
  const match = REPORT_HEADING.exec(line);
  return match === null ? null : (match[1] ?? match[2] ?? "");
};
const reportSays = (line: string) =>
  line.trim() !== "" && !line.trimStart().startsWith("|") && reportHeadingOf(line) === null;
const REPORT_TABLE_RULE = /^\s*\|[\s|:-]+$/;
/** A table's rows as a list. The longest cell is the one that says what each row is about. */
const reportRowsAsList = (lines: ReadonlyArray<string>) =>
  lines.flatMap((line, index) => {
    if (!line.trimStart().startsWith("|")) return [line];
    if (REPORT_TABLE_RULE.test(line) || REPORT_TABLE_RULE.test(lines[index + 1] ?? "")) return [];
    const cells = line.split("|").map((cell) => cell.trim());
    return [
      `- ${cells.reduce((longest, cell) => (cell.length > longest.length ? cell : longest))}`,
    ];
  });
const indentOf = (line: string) => line.length - line.trimStart().length;

/** Where a report lists what waits on the user: the lines it takes, and what they ask. */
function reportAsks(lines: ReadonlyArray<string>) {
  for (const [start, line] of lines.entries()) {
    const heading = reportHeadingOf(line);
    const label = heading === null ? REPORT_LABEL.exec(line) : null;
    if (!REPORT_WAITS_ON_USER.test(heading ?? label?.[2] ?? "")) continue;
    const ends = (next: string) =>
      label === null
        ? reportHeadingOf(next) !== null
        : next.trim() !== "" && indentOf(next) <= (label[1] ?? "").length;
    const length = lines.slice(start + 1).findIndex(ends);
    const end = length === -1 ? lines.length : start + 1 + length;
    return { start, end, block: [label?.[3] ?? "", ...lines.slice(start + 1, end)] };
  }
  return null;
}

/** What a member's message says in one line, and what it lists as waiting on the user. */
export function officeReportExcerpt(
  message: string,
): { readonly text: string; readonly needsUser: ReadonlyArray<string> } | null {
  const lines = message.replace(/```[\s\S]*?(?:```|$)/g, "").split("\n");
  const asks = reportAsks(lines);
  const block = reportRowsAsList(asks?.block ?? []).filter(reportSays);
  const said = asks === null ? lines : [...lines.slice(0, asks.start), ...lines.slice(asks.end)];
  const line = said.find(reportSays) ?? block[0];
  const text = line && officeAssignmentExcerpt(line)?.replace(REPORT_STATUS_LABEL, "");
  if (!text) return null;
  const listed = block.filter((ask) => REPORT_LIST_ITEM.test(ask));
  const items: string[] = [];
  for (const ask of listed.length > 0 ? listed : block) {
    const item = officeAssignmentExcerpt(ask.replace(REPORT_LIST_ITEM, ""));
    if (item === null) continue;
    // "Contract:" over its own list only says what the first of them is about.
    if (items.at(-1)?.endsWith(":")) items.push(`${items.pop()} ${item}`);
    else items.push(item);
  }
  return {
    text,
    needsUser: items
      .flatMap((item) => officeAssignmentExcerpt(item) ?? [])
      .filter((item) => !REPORT_NO_ASK.test(item))
      .slice(0, OFFICE_REPORT_MAX_ASKS),
  };
}

interface OfficeThread {
  readonly id: string;
  readonly title: string;
  readonly office?: OfficeSeat | null | undefined;
}

export interface OfficeRoom<T> {
  readonly department: OfficeDepartment;
  /** Empty while the seat is vacant. Titles alone can name more than one. */
  readonly directors: ReadonlyArray<T>;
  readonly workers: ReadonlyArray<T>;
}

export interface OfficeRoster<T> {
  readonly leads: ReadonlyArray<T>;
  readonly rooms: ReadonlyArray<OfficeRoom<T>>;
  /** Seats whose department no longer exists. */
  readonly unplaced: ReadonlyArray<T>;
}

/** Who holds which seat, keeping the order of the threads and departments given. */
export function officeRoster<T extends Omit<OfficeThread, "id">>(
  threads: Iterable<T>,
  departments: ReadonlyArray<OfficeDepartment>,
): OfficeRoster<T> {
  const leads: T[] = [];
  const unplaced: T[] = [];
  const rooms = departments.map((department) => ({
    department,
    directors: [] as T[],
    workers: [] as T[],
  }));
  for (const thread of threads) {
    const seat = resolveOfficeSeat(thread, departments);
    if (seat === null) continue;
    if (seat.role === "lead") {
      leads.push(thread);
      continue;
    }
    const room = rooms.find(({ department }) => department.id === seat.department?.id);
    if (room === undefined) unplaced.push(thread);
    else room[seat.role === "director" ? "directors" : "workers"].push(thread);
  }
  return { leads, rooms, unplaced };
}

/**
 * Threads whose title alone seats them in a department, with that seat spelled out. Write these
 * before the department's name or Pokémon changes, or the title stops naming it.
 */
export function titledOfficeSeats<T extends Omit<OfficeThread, "id">>(
  threads: Iterable<T>,
  departments: ReadonlyArray<OfficeDepartment>,
  departmentId: OfficeDepartment["id"],
): ReadonlyArray<{ readonly thread: T; readonly seat: OfficeSeat }> {
  return Array.from(threads).flatMap((thread) => {
    if (thread.office !== undefined) return [];
    const seat = resolveOfficeSeat(thread, departments);
    return seat === null || seat.role === "lead" || seat.department?.id !== departmentId
      ? []
      : [{ thread, seat: { role: seat.role, departmentId } }];
  });
}

export type OfficeSeatPlan<T> =
  | {
      readonly problem: null;
      readonly seat: OfficeSeat;
      readonly title: string;
      /** The thread it answers to: the lead for a director, the director for a worker. */
      readonly parent: T | null;
      /** False when the thread keeps its role and department, so it stays where it is listed. */
      readonly moved: boolean;
    }
  | { readonly problem: "unknown_department" | "unknown_species" | "missing_task" }
  | { readonly problem: "seat_taken"; readonly holder: T };

/**
 * The seat, title and parent a request gives a thread. `current` is the thread when it exists:
 * what the request leaves out stays as it was, except the species and skills of a thread that
 * moves to another department.
 */
export function planOfficeSeat<T extends OfficeThread>(input: {
  readonly request: OfficeSeatRequest;
  readonly departments: ReadonlyArray<OfficeDepartment>;
  readonly threads: ReadonlyArray<T>;
  readonly current?: T | undefined;
}): OfficeSeatPlan<T> {
  const { request, departments, current } = input;
  const others = input.threads.filter((thread) => thread.id !== current?.id);
  const currentSeat = current === undefined ? null : resolveOfficeSeat(current, departments);
  const roster = officeRoster(others, departments);
  const withSkills = (moved: boolean) => {
    const skills =
      request.skills === undefined && !moved ? current?.office?.skills : request.skills;
    return skills == null ? {} : { skills };
  };
  if (request.role === "lead") {
    const holder = roster.leads[0];
    const moved = currentSeat?.role !== "lead";
    return holder === undefined
      ? {
          problem: null,
          seat: { role: "lead", ...withSkills(moved) },
          title: OFFICE_LEAD_TITLE,
          parent: null,
          moved,
        }
      : { problem: "seat_taken", holder };
  }
  const departmentId = request.departmentId ?? currentSeat?.department?.id;
  const room = roster.rooms.find(({ department }) => department.id === departmentId);
  if (room === undefined) return { problem: "unknown_department" };
  const { department } = room;
  const requested = request.species === undefined ? undefined : officeSpecies(request.species);
  if (requested === null) return { problem: "unknown_species" };
  const identity = current === undefined ? null : officeIdentityOf(current.title, currentSeat);
  const moved = currentSeat?.role !== request.role || currentSeat.department?.id !== department.id;
  const kept = identity !== null && identity.kind !== "trainer" && !moved ? identity : null;
  if (request.role === "director") {
    const holder = room.directors[0];
    if (holder !== undefined) return { problem: "seat_taken", holder };
    return {
      problem: null,
      seat: { role: "director", departmentId: department.id, ...withSkills(moved) },
      title: officeDirectorTitle(
        department,
        requested?.name ?? kept?.name ?? department.directorSpecies,
      ),
      parent: roster.leads[0] ?? null,
      moved,
    };
  }
  const worker = identity?.kind === "agent" ? identity : null;
  const task = request.task?.trim() || worker?.task || (identity === null ? current?.title : "");
  if (!task) return { problem: "missing_task" };
  const species = requested?.name ?? kept?.name ?? department.workerSpecies;
  const number =
    worker?.number != null && worker.name === species
      ? worker.number
      : nextOfficeNumber(
          species,
          others.map(({ title }) => title),
        );
  return {
    problem: null,
    seat: { role: "worker", departmentId: department.id, ...withSkills(moved) },
    title: officeWorkerTitle({
      species,
      number,
      task,
      customer: request.customer === undefined ? worker?.customer : request.customer,
    }),
    parent: room.directors[0] ?? null,
    moved,
  };
}

/** The title a thread keeps when it leaves the office: a worker's task, anyone else's as it is. */
export function officeLeaveTitle(title: string): string {
  const identity = parseOfficeTitle(title);
  return identity?.kind === "agent" ? identity.task : title;
}

/** The next form of a species, or the species itself when it is the last one. */
export function nextOfficeForm(name: string): string {
  const species = officeSpecies(name);
  if (species === null) return name;
  const next = OFFICE_SPECIES[species.species + 1];
  return next !== undefined && FAMILY_OF[next.species] === FAMILY_OF[species.species]
    ? next.name
    : species.name;
}

const departmentUses = (department: OfficeDepartment, name: string) =>
  sameOfficeFamily(department.directorSpecies, name) ||
  sameOfficeFamily(department.workerSpecies, name);

/** The first form of every family no department uses yet. */
export function freeOfficeSpecies(
  departments: ReadonlyArray<OfficeDepartment>,
): ReadonlyArray<OfficeSpecies> {
  return OFFICE_SPECIES.filter(
    ({ name, species }) =>
      FAMILY_OF[species] !== FAMILY_OF[species - 1] &&
      !departments.some((department) => departmentUses(department, name)),
  );
}

export type OfficeDepartmentProblem = "unknown_species" | "species_taken" | "name_taken";

/** Departments need their own family and name: a title alone has to say which one it means. */
export function officeDepartmentProblem(
  candidate: OfficeDepartment,
  departments: ReadonlyArray<OfficeDepartment>,
): OfficeDepartmentProblem | null {
  const names = [candidate.directorSpecies, candidate.workerSpecies];
  if (names.some((name) => officeSpecies(name) === null)) return "unknown_species";
  const others = departments.filter(({ id }) => id !== candidate.id);
  if (others.some((other) => names.some((name) => departmentUses(other, name))))
    return "species_taken";
  return others.some(({ name }) => nameKey(name.trim()) === nameKey(candidate.name.trim()))
    ? "name_taken"
    : null;
}

/** A department id made from its name that no other department has. */
export function officeDepartmentIdFrom(
  name: string,
  departments: ReadonlyArray<Pick<OfficeDepartment, "id">>,
): string {
  const base =
    name
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 36)
      .replace(/^-+|-+$/g, "") || "departamento";
  const taken = new Set(departments.map(({ id }) => id));
  if (!taken.has(base)) return base;
  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}
