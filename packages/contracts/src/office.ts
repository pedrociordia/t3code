import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

/** `lead` runs the whole office, `director` one department, `worker` does the work in one. */
export const OfficeRole = Schema.Literals(["lead", "director", "worker"]);
export type OfficeRole = typeof OfficeRole.Type;

export const OfficeDepartmentId = TrimmedNonEmptyString.check(
  Schema.isMaxLength(40),
  Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
);
export type OfficeDepartmentId = typeof OfficeDepartmentId.Type;

/** The lead belongs to no department. */
export const OfficeSeat = Schema.Union([
  Schema.Struct({ role: Schema.Literal("lead") }),
  Schema.Struct({
    role: Schema.Literals(["director", "worker"]),
    departmentId: OfficeDepartmentId,
  }),
]);
export type OfficeSeat = typeof OfficeSeat.Type;

/** `null` is a plain thread by choice; `undefined` one whose title still decides. They differ. */
export const sameOfficeSeat = (
  left: OfficeSeat | null | undefined,
  right: OfficeSeat | null | undefined,
): boolean =>
  left === right ||
  (left != null &&
    right != null &&
    left.role === right.role &&
    (left.role === "lead" || right.role === "lead" || left.departmentId === right.departmentId));

/** What someone picks for a thread. Its title, number and superior are worked out from the office. */
export const OfficeSeatRequest = Schema.Struct({
  role: OfficeRole,
  departmentId: Schema.optional(Schema.String),
  species: Schema.optional(Schema.String),
  task: Schema.optional(Schema.String),
  customer: Schema.optional(Schema.NullOr(Schema.String)),
});
export type OfficeSeatRequest = typeof OfficeSeatRequest.Type;

export const OFFICE_DEPARTMENTS_MAX = 24;
export const OFFICE_INSTRUCTIONS_MAX_LENGTH = 2_000;

export const OfficeDepartment = Schema.Struct({
  id: OfficeDepartmentId,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(40)),
  emoji: Schema.String.check(Schema.isMaxLength(16)).pipe(
    Schema.withDecodingDefault(Effect.succeed("")),
  ),
  /** Species names as the portraits know them. Workers start as the next form of their director. */
  directorSpecies: TrimmedNonEmptyString,
  workerSpecies: TrimmedNonEmptyString,
  /** Skills a thread of this department loads before it works, by the provider's skill name. */
  skills: Schema.Array(TrimmedNonEmptyString).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  instructions: Schema.String.check(Schema.isMaxLength(OFFICE_INSTRUCTIONS_MAX_LENGTH)).pipe(
    Schema.withDecodingDefault(Effect.succeed("")),
  ),
});
export type OfficeDepartment = typeof OfficeDepartment.Type;

export const OfficeDepartments = Schema.Array(OfficeDepartment).check(
  Schema.isMaxLength(OFFICE_DEPARTMENTS_MAX),
);

const department = (
  id: string,
  emoji: string,
  name: string,
  directorSpecies: string,
  workerSpecies: string,
  instructions: string,
): OfficeDepartment => ({
  id,
  name,
  emoji,
  directorSpecies,
  workerSpecies,
  skills: [`polargate-herramientas:departamento-${id}`],
  instructions,
});

export const DEFAULT_OFFICE_DEPARTMENTS: ReadonlyArray<OfficeDepartment> = [
  department(
    "desarrollo",
    "⚡️",
    "Desarrollo",
    "Pikachu",
    "Raichu",
    "Apps, webs, data, deployments and security.",
  ),
  department(
    "marketing",
    "🔥",
    "Marketing",
    "Charmander",
    "Charmeleon",
    "Social content, ads, video, brand and landing copy.",
  ),
  department(
    "comercial",
    "💗",
    "Comercial",
    "Mew",
    "Mewtwo",
    "Clients, proposals, quotes, meetings and follow-up.",
  ),
  department(
    "idi",
    "🍀",
    "I+D+i",
    "Bulbasaur",
    "Ivysaur",
    "Research, prototypes, new tools and internal systems.",
  ),
  department(
    "legal",
    "🔵",
    "Legal",
    "Squirtle",
    "Wartortle",
    "Contracts, compliance, privacy, trademarks and disputes.",
  ),
  department(
    "finanzas",
    "🦇",
    "Finanzas",
    "Zubat",
    "Golbat",
    "Invoices, expenses, bank, taxes and collections.",
  ),
  department(
    "seo",
    "🔮",
    "SEO y GEO",
    "Abra",
    "Kadabra",
    "Search rankings, technical SEO, directories and visibility in AI answers.",
  ),
];

export const OfficeSettings = Schema.Struct({
  departments: OfficeDepartments.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_OFFICE_DEPARTMENTS)),
  ),
  /** Skills the lead loads before it works. */
  leadSkills: Schema.Array(TrimmedNonEmptyString).pipe(
    Schema.withDecodingDefault(Effect.succeed(["polargate-herramientas:orquestador"])),
  ),
}).pipe(Schema.withDecodingDefault(Effect.succeed({})));
export type OfficeSettings = typeof OfficeSettings.Type;
