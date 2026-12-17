import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, OfficeDepartment } from "@t3tools/contracts";
import { titledOfficeSeats } from "@t3tools/shared/officeIdentity";
import { T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import { OFFICE_DEPARTMENT_PROBLEMS, officeThreads, readOfficeDepartments } from "../../lib/office";
import { ensureLocalApi } from "../../localApi";
import { readThreadShells } from "../../state/entities";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { toastManager } from "../ui/toast";
import {
  OfficeDepartmentFields,
  officeDepartmentDraft,
  readOfficeDepartmentDraft,
} from "./OfficeDepartmentFields";

/** Changes what a department is called, who works in it and what its threads are told. */
export function OfficeDepartmentDialog(props: {
  readonly environmentId: EnvironmentId;
  readonly department: OfficeDepartment;
  /** Threads seated here. A department goes only once nobody is left in it. */
  readonly seated: number;
  readonly close: () => void;
}) {
  const { environmentId, department, seated, close } = props;
  const gt = useGT();
  const m = useMessages();
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  const setOffice = useOrchestrationCommand(threadEnvironment.setOffice, { reportFailure: false });
  const [departments] = useState(() => readOfficeDepartments(environmentId));
  const [draft, setDraft] = useState(() => officeDepartmentDraft(departments, department));
  const [busy, setBusy] = useState(false);
  const edited = readOfficeDepartmentDraft(draft, departments, department);

  const save = (change: (current: ReadonlyArray<OfficeDepartment>) => OfficeDepartment[]) => {
    setBusy(true);
    updateSettings(
      { office: { departments: change(readOfficeDepartments(environmentId)) } },
      { onSaved: close, onFailed: () => setBusy(false) },
    );
  };
  const saveEdited = async () => {
    setBusy(true);
    const titled = titledOfficeSeats(
      officeThreads(readThreadShells(), environmentId),
      readOfficeDepartments(environmentId),
      department.id,
    );
    for (const { thread, seat } of titled) {
      const kept = await setOffice({ environmentId, input: { threadId: thread.id, office: seat } });
      if (kept._tag === "Success") continue;
      setBusy(false);
      if (isAtomCommandInterrupted(kept)) return;
      toastManager.add({
        type: "error",
        title: gt`Could not change the seat`,
        description:
          thrownErrorMessage(squashAtomCommandFailure(kept), m) ??
          gt`Check the connection and try again.`,
      });
      return;
    }
    save((current) =>
      current.map((other) => (other.id === department.id ? edited.department : other)),
    );
  };
  const remove = async () => {
    const confirmed = await ensureLocalApi().dialogs.confirm(
      gt`Remove the ${{ department: department.name }} department?`,
      { variant: "destructive" },
    );
    if (confirmed) save((current) => current.filter(({ id }) => id !== department.id));
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogPopup className="sm:max-w-xl">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy || edited.problem !== null || edited.department.name === "") return;
            void saveEdited();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <T>Edit department</T>
            </DialogTitle>
            <DialogDescription>
              <T>New threads get the Pokémon you choose. Everyone here gets the rest right away.</T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-4">
              <OfficeDepartmentFields
                environmentId={environmentId}
                draft={draft}
                departments={departments}
                current={department}
                onChange={setDraft}
              />
              <div aria-live="polite">
                {edited.problem === null ? null : (
                  <p className="text-destructive-foreground text-sm">
                    {m(OFFICE_DEPARTMENT_PROBLEMS[edited.problem])}
                  </p>
                )}
              </div>
              {seated > 0 ? (
                <p className="text-muted-foreground text-xs">
                  <T>
                    Only an empty department can be removed. Keep its director and team together.
                  </T>
                </p>
              ) : null}
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button
              type="button"
              variant="destructive-outline"
              className="sm:me-auto"
              disabled={busy || seated > 0}
              onClick={() => void remove()}
            >
              <T>Remove department</T>
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={close}>
              <T>Cancel</T>
            </Button>
            <Button
              type="submit"
              disabled={busy || edited.problem !== null || edited.department.name === ""}
            >
              <T>Save</T>
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
