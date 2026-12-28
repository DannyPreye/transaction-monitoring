import { CompanyForm } from "@/components/account-form";
import { Icon } from "@/components/icons";
import Link from "@/components/link";
import { Page } from "@/components/page";
import { PageHead, Panel } from "@/components/parts";
import { requireLead } from "@/server/auth";
import { myBanks } from "@/server/view";

export const metadata = { title: "Add a company" };

const NEXT = [
  ["Add the company", "Its name, its bank accounts and when to raise an alert."],
  ["Load its transactions", "Its page opens with a box for the bank’s emails or a statement."],
  ["See where it stands", "Balances, cash flow, risk alerts and AI insights fill in from that file."],
];

export default async function NewCompany() {
  const v = await requireLead("/companies/new"),
    banks = await myBanks(v);
  return (
    <Page>
      <PageHead title="Add a company" back={{ href: "/companies", label: "Companies" }} />
      <div className="grid grid-cols-1 items-start gap-4 @5xl:grid-cols-[minmax(0,1fr)_340px]">
        <Panel>
          <CompanyForm banks={banks.map((b) => b.name)} />
        </Panel>
        <aside className="grid grid-cols-1 gap-4">
          <Panel title="How it goes">
            <ol className="grid grid-cols-1 gap-4">
              {NEXT.map(([title, text], i) => (
                <li key={title} className="flex items-start gap-3">
                  <span className="num grid size-6 shrink-0 place-items-center rounded-full border border-line-strong text-meta font-semibold text-muted-foreground">
                    {i + 1}
                  </span>
                  <div>
                    <div className="font-semibold">{title}</div>
                    <p className="text-meta text-muted-foreground">{text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Panel>
          <Panel title="Not sure of the opening balance?">
            <p className="text-muted-foreground">
              Load the bank’s files first. The app lists every account in them, and works out each opening balance from
              the first balance the bank gives, for you to check.
            </p>
            <Link href="/import" className="link mt-3 inline-flex items-center gap-2 font-semibold">
              <Icon name="upload" size={17} />
              Load files first
            </Link>
          </Panel>
        </aside>
      </div>
    </Page>
  );
}
