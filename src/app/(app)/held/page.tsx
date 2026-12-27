import Link from "@/components/link";
import { Page } from "@/components/page";
import { BackLink, LinkButton, Nothing, PageHead, Panel } from "@/components/parts";
import { Icon } from "@/components/icons";
import { bankName } from "@/lib/banks";
import { naira } from "@/lib/money";
import { HOLDS } from "@/lib/results";
import { unpack } from "@/lib/stored";
import { moment, momentShort } from "@/lib/time";
import { requireLead } from "@/server/auth";
import { heldFor } from "@/server/records";

export const metadata = { title: "Notifications to review" };

export default async function Held() {
  const v = await requireLead("/held"),
    { waiting, decided } = await heldFor(v);
  return (
    <Page>
      <BackLink href="/import" label="Import notifications" />
      <PageHead
        title="Notifications to review"
        sub="The app could not be sure about these. None of them counts in any figure until you decide."
      />
      <Panel flush>
        {waiting.length ? (
          <ul className="rows">
            {waiting.map((e) => {
              const p = unpack(e.parts);
              return (
                <li
                  key={e.id}
                  className="relative grid gap-x-6 gap-y-3 px-5 py-4 hover:bg-muted md:grid-cols-[minmax(0,1fr)_auto] md:items-center"
                >
                  <div className="min-w-0">
                    <Link href={`/emails/${e.id}`} className="cover text-base font-semibold">
                      {e.reason ? HOLDS[e.reason] : "Needs review"}
                    </Link>
                    <p className="max-w-[80ch]">{e.why}</p>
                    <p className="mt-1 text-meta text-muted-foreground [overflow-wrap:anywhere]">
                      {[
                        p.last4 && `${p.bank ? bankName(p.bank) : "Account"} ••${p.last4}`,
                        p.kind,
                        p.amount && naira(p.amount),
                        p.reference,
                        e.sentAt && `sent ${momentShort(e.sentAt)}`,
                      ]
                        .filter(Boolean)
                        .join(", ")}
                    </p>
                  </div>
                  <span className="link inline-flex items-center gap-1">
                    Review <Icon name="next" size={16} />
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <Nothing
            icon="check"
            title="Nothing to review"
            action={
              <LinkButton href="/import" variant="outline">
                Import more notifications
              </LinkButton>
            }
          >
            When a notification is unclear, it waits here until someone decides.
          </Nothing>
        )}
      </Panel>
      {decided.length > 0 && (
        <Panel className="mt-4" title="Reviewed" note="Each decision can be read again, and most can be undone" flush>
          <ul className="rows">
            {decided.map((e) => (
              <li key={e.id} className="relative px-5 py-3 hover:bg-muted">
                <Link href={`/emails/${e.id}`} className="cover font-semibold">
                  {e.result === "posted" ? "Recorded" : e.result === "failed" ? "Recorded as failed" : "Set aside"}:{" "}
                  {e.subject || "No subject"}
                </Link>
                <p className="[overflow-wrap:anywhere]">“{e.settledWhy}”</p>
                <p className="text-meta text-muted-foreground">
                  {e.settledBy ?? "Someone"}, {e.settledAt && moment(e.settledAt)}
                </p>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </Page>
  );
}
