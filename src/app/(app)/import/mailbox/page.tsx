import { Icon, type IconName } from "@/components/icons";
import { ConnectMailbox } from "@/components/mailbox-connect";
import { Page } from "@/components/page";
import { BackLink, PageHead, Panel } from "@/components/parts";
import type { Query } from "@/lib/filters";
import { requireLead } from "@/server/auth";
import { isShared } from "@/server/shared";
import { myMailboxes } from "@/server/view";

export const metadata = { title: "Connect a mailbox" };

const PROMISES: { icon: IconName; title: string; text: string }[] = [
  {
    icon: "eye",
    title: "It only looks",
    text: "Nothing in the mailbox is changed, moved, deleted or marked as read. The app has no way to send an email.",
  },
  {
    icon: "person",
    title: "Only the senders you choose",
    text: "Emails from anybody else are never opened, and who they are is not kept.",
  },
  {
    icon: "shield",
    title: "The password is locked away",
    text: "It is stored encrypted, and nobody can see it again, you included. Disconnecting deletes it.",
  },
  {
    icon: "alert",
    title: "Fakes wait for you",
    text: "When the mail server cannot confirm that a bank sent an email, it counts in no figure until a person has decided.",
  },
];

export default async function MailboxPage({ searchParams }: { searchParams: Promise<Query> }) {
  const v = await requireLead("/import/mailbox"),
    { again } = await searchParams,
    had = (await myMailboxes(v)).find((m) => m.id === again);
  return (
    <Page>
      <BackLink href="/import" label="Import notifications" />
      <PageHead
        title={had ? "Connect it again" : "Connect a mailbox"}
        sub={
          had
            ? "Give its password once more, then choose what is read. What is here already stays."
            : "The bank’s emails then come in by themselves, through the same checks as a file."
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 @5xl:grid-cols-[minmax(0,1fr)_360px]">
        <Panel>
          <ConnectMailbox
            again={had && { id: had.id, address: had.address, host: had.host }}
            shared={!v.own && isShared(v.email)}
          />
        </Panel>
        <aside className="min-w-0">
          <Panel title="What it can and cannot do">
            <ul className="grid grid-cols-1 gap-4">
              {PROMISES.map((p) => (
                <li key={p.title} className="flex items-start gap-3">
                  <Icon name={p.icon} className="mt-0.5 text-water" />
                  <div>
                    <div className="font-semibold">{p.title}</div>
                    <p className="text-meta text-muted-foreground">{p.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        </aside>
      </div>
    </Page>
  );
}
