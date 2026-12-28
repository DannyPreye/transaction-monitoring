import type { CompanyBooks } from "@/server/books";
import { AccountForm } from "./account-form";
import { SidePanel } from "./side-panel";

/** One more bank account for a company that is here. */
export const AddAccount = ({
  to,
  banks,
  label,
  variant = "outline",
}: {
  to: Pick<CompanyBooks, "id" | "name" | "openedOn">;
  banks: { name: string }[];
  label: string;
  variant?: "default" | "outline";
}) => (
  <SidePanel
    label={label}
    icon="plus"
    variant={variant}
    title={`Add a bank account to ${to.name}`}
    intro="Notifications that were waiting for this account are read as soon as it is added."
  >
    <AccountForm companies={[]} company={to.id} banks={banks.map((b) => b.name)} openedOn={to.openedOn} />
  </SidePanel>
);
