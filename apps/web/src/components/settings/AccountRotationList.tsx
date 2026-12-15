import type { ProviderInstanceId, ServerProvider } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";

import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";

/** Accounts a thread moves through in order. Only instances that resume a session are offered. */
export function AccountRotationList(props: {
  readonly instanceIds: ReadonlyArray<ProviderInstanceId>;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly onChange: (next: ProviderInstanceId[]) => void;
}) {
  const gt = useGT();
  const { instanceIds, providers, onChange } = props;
  const resumable = providers.filter((provider) => provider.continuation?.groupKey);
  const unlisted = resumable.filter((provider) => !instanceIds.includes(provider.instanceId));
  const rows = [...instanceIds, ...unlisted.map((provider) => provider.instanceId)];
  const nameOf = (instanceId: ProviderInstanceId) =>
    providers.find((provider) => provider.instanceId === instanceId)?.displayName ?? instanceId;
  const move = (index: number, steps: number) => {
    const next = [...instanceIds];
    const [moved] = next.splice(index, 1);
    if (moved === undefined) return;
    next.splice(index + steps, 0, moved);
    onChange(next);
  };

  if (rows.length === 0) return null;
  return (
    <ol
      aria-label={gt`Accounts, first used first`}
      className="divide-y divide-border/60 rounded-lg border border-border/60"
    >
      {rows.map((instanceId) => {
        const index = instanceIds.indexOf(instanceId);
        const listed = index !== -1;
        const name = nameOf(instanceId);
        return (
          <li
            key={instanceId}
            className="grid grid-cols-[1rem_auto_minmax(0,1fr)_auto] items-center gap-x-2 py-1.5 ps-3 pe-1.5"
          >
            <span className="text-xs tabular-nums text-muted-foreground">
              {listed ? index + 1 : null}
            </span>
            <Checkbox
              aria-label={gt`Rotate through ${{ name }}`}
              checked={listed}
              onCheckedChange={(checked) =>
                onChange(
                  checked === true
                    ? [...instanceIds, instanceId]
                    : instanceIds.filter((id) => id !== instanceId),
                )
              }
            />
            <span className="text-sm leading-5 break-words">{name}</span>
            <span className="flex items-center gap-0.5">
              <Button
                type="button"
                size="icon-xs"
                variant="ghost-muted"
                disabled={!listed || index === 0}
                aria-label={gt`Move ${{ name }} up`}
                onClick={() => move(index, -1)}
              >
                <ArrowUpIcon />
              </Button>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost-muted"
                disabled={!listed || index === instanceIds.length - 1}
                aria-label={gt`Move ${{ name }} down`}
                onClick={() => move(index, 1)}
              >
                <ArrowDownIcon />
              </Button>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
