import type { OfficeIdentity } from "@t3tools/shared/officeIdentity";

export const memberName = (identity: OfficeIdentity) =>
  identity.kind === "agent" && identity.number !== null
    ? `${identity.name} ${identity.number}`
    : identity.name;

export const memberWork = (identity: OfficeIdentity) =>
  identity.kind === "agent"
    ? [identity.task, identity.customer].filter(Boolean).join(" · ")
    : identity.kind === "director"
      ? identity.department
      : identity.role;
