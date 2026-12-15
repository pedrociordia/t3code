import { OFFICE_SPECIES, sameOfficeFamily } from "@t3tools/shared/officeIdentity";
import { useGT } from "gt-react";
import { useId, useState } from "react";

import { OfficeAvatar } from "../sidebar/OfficeAvatar";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";

/** Picks a Pokémon by its portrait: `family` first, the ones already taken last. */
export function OfficeSpeciesPicker(props: {
  readonly label: string;
  readonly value: string;
  readonly family?: string | undefined;
  readonly isTaken?: ((name: string) => boolean) | undefined;
  readonly onChange: (name: string) => void;
}) {
  const { label, value, isTaken, onChange } = props;
  const gt = useGT();
  const group = useId();
  const [query, setQuery] = useState("");
  const [openedWith] = useState(value);
  const family = props.family ?? openedWith;
  const search = query.trim().toLowerCase();
  const matches = OFFICE_SPECIES.filter(({ name }) => name.toLowerCase().includes(search));
  const isFree = (name: string) => name === value || isTaken?.(name) !== true;
  const rank = (name: string) => (sameOfficeFamily(family, name) ? 0 : isFree(name) ? 1 : 2);
  const options = matches.toSorted((left, right) => rank(left.name) - rank(right.name));
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 flex w-full items-baseline gap-2 font-medium text-sm">
        {label}
        <span className="font-normal text-muted-foreground">{value}</span>
      </legend>
      <Input
        type="search"
        size="sm"
        aria-label={gt`Search Pokémon`}
        placeholder={gt`Search Pokémon`}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="h-36 overflow-hidden rounded-lg border">
        <ScrollArea className="h-full">
          {options.length === 0 ? (
            <p className="p-4 text-center text-muted-foreground text-sm">{gt`No Pokémon found`}</p>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-1 p-2">
              {options.map((species) => {
                return (
                  <label
                    key={species.name}
                    className="flex min-w-0 cursor-pointer flex-col items-center gap-1 rounded-md px-1 py-1.5 hover:bg-accent has-checked:bg-accent has-disabled:cursor-not-allowed has-disabled:opacity-32 has-checked:ring-2 has-checked:ring-primary has-checked:ring-inset has-focus-visible:ring-2 has-focus-visible:ring-inset has-focus-visible:ring-ring"
                  >
                    <input
                      type="radio"
                      className="sr-only"
                      name={group}
                      value={species.name}
                      checked={species.name === value}
                      disabled={!isFree(species.name)}
                      onChange={() => onChange(species.name)}
                    />
                    <OfficeAvatar
                      identity={{
                        kind: "agent",
                        ...species,
                        number: null,
                        task: "",
                        customer: null,
                      }}
                      size={36}
                    />
                    <span className="max-w-full truncate text-muted-foreground text-xs">
                      {species.name}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </ScrollArea>
      </div>
    </fieldset>
  );
}
