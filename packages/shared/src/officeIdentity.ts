/**
 * Reads who a thread is in the office from its title, which the orchestrator writes: "Ash - Lead",
 * "Pikachu - Engineering" or "Raichu 3 - Close the panel [Acme]". Any other title is a plain thread.
 */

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

const TRAINERS = ["Ash", "Aura"] as const;
export type OfficeTrainer = (typeof TRAINERS)[number];

interface OfficeMember {
  readonly name: string;
  /** Zero-based place in national order. */
  readonly species: number;
  readonly type: OfficeSpeciesType;
}

export type OfficeIdentity =
  | { readonly kind: "trainer"; readonly name: OfficeTrainer; readonly role: string }
  | (OfficeMember & { readonly kind: "director"; readonly department: string })
  | (OfficeMember & {
      readonly kind: "agent";
      readonly number: number;
      readonly task: string;
      readonly customer: string | null;
    });

const nameKey = (name: string) => name.toLowerCase().replaceAll("\u2019", "'");
const trainerByKey = new Map(TRAINERS.map((name) => [nameKey(name), name] as const));
const memberByKey = new Map(
  SPECIES.map(([name, type], species) => [nameKey(name), { name, species, type }] as const),
);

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

/** The trainer and the directors keep a fixed title, so their row says what they were last asked. */
export function officeShowsAssignment(title: string): boolean {
  const kind = parseOfficeTitle(title)?.kind;
  return kind === "trainer" || kind === "director";
}

export const OFFICE_ASSIGNMENT_MAX_LENGTH = 140;
/** A shorter message ("go on", "ok, do it") steers the work without saying what it is. */
export const OFFICE_ASSIGNMENT_MIN_LENGTH = 24;

/** One line of plain text from the start of a message, or null when it has none. */
export function officeAssignmentExcerpt(message: string): string | null {
  const text = message
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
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
