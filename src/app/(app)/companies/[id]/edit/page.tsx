import { AccountForm } from "@/components/account-form";
import { NameForm, RemoveAccount, RemoveCompany, StartForm } from "@/components/company-edit";
import { LimitsForm } from "@/components/limits-form";
import { Page } from "@/components/page";
import { PageHead, Panel } from "@/components/parts";
import { SidePanel } from "@/components/side-panel";
import { bankName } from "@/lib/banks";
import { count } from "@/lib/money";
import { requireLead } from "@/server/auth";
import { orMissing } from "@/server/records";
import { myBanks, oneBook } from "@/server/view";

export const metadata = { title: "Edit company" };

export default async function EditCompany({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params,
    v = await requireLead(`/companies/${id}/edit`),
    b = await orMissing(oneBook(v, id)),
    banks = await myBanks(v);
  return (
    <Page>
      <PageHead
        title={`Edit ${b.name}`}
        back={{ href: `/companies/${id}`, label: b.name }}
        actions={
          <SidePanel
            label="Add another bank account"
            icon="plus"
            title={`Add a bank account to ${b.name}`}
            intro="Notifications that were waiting for this account are read as soon as it is added."
          >
            <AccountForm companies={[]} company={id} banks={banks.map((x) => x.name)} openedOn={b.openedOn} />
          </SidePanel>
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 @5xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="grid grid-cols-1 gap-4">
          {b.accounts.map((a) => {
            const name = `${bankName(a.bank)} ••${a.last4}`;
            return (
              <Panel
                key={a.id}
                title={name}
                note={`${count(b.entries.filter((e) => e.accountId === a.id).length, "transaction")} recorded`}
                action={b.accounts.length > 1 && <RemoveAccount id={a.id} name={name} />}
                under
              >
                <StartForm id={a.id} opening={(a.opening / 100).toLocaleString("en-US")} openedOn={a.openedOn} />
              </Panel>
            );
          })}
          <Panel title="Risk thresholds" note="Saving them works out this company’s alerts again">
            <LimitsForm companyId={id} limits={b.limits} />
          </Panel>
        </div>
        <div className="grid grid-cols-1 gap-4">
          <Panel title="Name">
            <NameForm id={id} name={b.name} />
          </Panel>
          <Panel title="Remove this company" note="Deletes everything about it. It cannot be undone.">
            <RemoveCompany id={id} name={b.name} />
          </Panel>
        </div>
      </div>
    </Page>
  );
}
