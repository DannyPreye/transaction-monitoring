import { Accounts } from "@/components/accounts";
import { AccountForm } from "@/components/account-form";
import { Page } from "@/components/page";
import { LinkButton, Nothing, PageHead, Panel } from "@/components/parts";
import { SidePanel } from "@/components/side-panel";
import { count } from "@/lib/money";
import { dayOf } from "@/lib/time";
import { requireViewer } from "@/server/auth";
import { myAlerts, myBanks, myBooks } from "@/server/view";

export const metadata = { title: "Companies" };

export default async function Companies() {
  const v = await requireViewer("/companies"),
    [books, alerts, banks] = await Promise.all([myBooks(v), myAlerts(v), myBanks(v)]),
    lead = v.role === "lead";
  return (
    <Page>
      <PageHead
        title="Companies"
        sub={
          books.length
            ? `${count(books.length, "portfolio company", "portfolio companies")}. Open one to see its financial profile.`
            : undefined
        }
        actions={
          lead && (
            <SidePanel
              label="Add a company or account"
              icon="plus"
              title="Add a company or account"
              intro="Notifications that were waiting for this account are read as soon as it is added."
            >
              <AccountForm
                companies={books.map((b) => ({ id: b.id, name: b.name }))}
                banks={banks.map((b) => b.name)}
                openedOn={books[0]?.openedOn ?? dayOf(new Date())}
              />
            </SidePanel>
          )
        }
      />
      {books.length ? (
        <Accounts books={books} alerts={alerts} title="Company accounts" />
      ) : (
        <Panel>
          <Nothing
            icon="building"
            title="No companies yet"
            action={
              lead && (
                <LinkButton href="/import" icon="upload">
                  Import notifications
                </LinkButton>
              )
            }
          >
            Import the bank’s notifications, and the app lists the accounts it finds in them for you to confirm.
          </Nothing>
        </Panel>
      )}
    </Page>
  );
}
