import { count } from "@/lib/money";
import { moment } from "@/lib/time";
import { whatItReads } from "@/lib/mailbox";
import { disconnect, pauseReading } from "@/server/actions";
import type { MailboxHere } from "@/server/mailbox";
import { CheckNow } from "./check-now";
import { Confirm } from "./confirm";
import { ActionForm } from "./form";
import { Icon, type IconName } from "./icons";
import Link from "./link";
import { LinkButton, Panel } from "./parts";

type State = { icon: IconName; look: string; label: string; text: string };
function stateOf(m: MailboxHere): State {
  if (m.pausedAt)
    return {
      icon: "pause",
      look: "bg-secondary text-muted-foreground",
      label: "Paused",
      text: `Paused since ${moment(m.pausedAt)}. Nothing new comes in.`,
    };
  if (m.trouble)
    return {
      icon: "alert",
      look: "bg-amber-wash text-amber",
      label: "Cannot be read",
      text: `Nothing has come in since ${moment(m.troubleAt!)}. ${m.trouble}${m.stopped ? "" : " It is tried again by itself."}`,
    };
  return {
    icon: "check",
    look: "bg-good-wash text-good",
    label: "Read by itself",
    text: m.checkedAt
      ? `Checked ${moment(m.checkedAt)}. ${m.newAt ? `The last new email came in ${moment(m.newAt)}.` : "Nothing new has come in yet."}`
      : "Not read to the end yet. It goes on by itself.",
  };
}

/** The mailboxes that are read by themselves, or how to connect the first one. */
export function Mailboxes({ list }: { list: MailboxHere[] }) {
  if (!list.length)
    return (
      <section
        id="mailboxes"
        className="flex flex-wrap items-center gap-x-5 gap-y-4 rounded-xl border border-water/35 bg-accent/60 px-5 py-4.5 max-sm:px-4"
      >
        <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-water text-white">
          <Icon name="mail" size={22} />
        </span>
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-base font-semibold">Or let the bank’s emails come in by themselves</h2>
          <p className="text-muted-foreground">
            Connect the mailbox that gets them. The app reads what is there, then keeps looking for new ones.
          </p>
        </div>
        <LinkButton href="/import/mailbox" icon="plus">
          Connect a mailbox
        </LinkButton>
      </section>
    );
  return (
    <Panel
      id="mailboxes"
      title="Connected mailboxes"
      flush
      under
      action={
        <LinkButton href="/import/mailbox" icon="plus" variant="outline" size="sm">
          Connect another
        </LinkButton>
      }
    >
      <ul className="rows">
        {list.map((m) => {
          const now = stateOf(m);
          return (
            <li key={m.id} className="grid gap-3 px-5 py-4 max-sm:px-4">
              <div className="flex items-start gap-3.5">
                <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${now.look}`} title={now.label}>
                  <Icon name={now.icon} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold [overflow-wrap:anywhere]">{m.address}</div>
                  <p className="text-meta text-muted-foreground">
                    {whatItReads(m)}. {count(m.taken, "email")} read
                    {m.by && `, connected by ${m.by}`}
                  </p>
                  <p className={`mt-1 text-meta ${m.trouble && !m.pausedAt ? "font-medium text-amber" : ""}`}>
                    {now.text}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 sm:pl-12.5">
                {m.stopped && !m.pausedAt ? (
                  <LinkButton href={`/import/mailbox?again=${m.id}`} size="sm" icon="mail">
                    Connect it again
                  </LinkButton>
                ) : (
                  !m.pausedAt && <CheckNow id={m.id} address={m.address} />
                )}
                <ActionForm
                  action={pauseReading.bind(null, m.id, !m.pausedAt)}
                  submit={m.pausedAt ? "Go on reading" : "Pause"}
                  icon={m.pausedAt ? "play" : "pause"}
                  look="outline"
                  size="sm"
                  className="grid"
                />
                <Confirm
                  label="Disconnect"
                  icon="trash"
                  size="sm"
                  title={`Disconnect ${m.address}?`}
                  text="Its password is deleted here and nothing new comes in. The transactions that came from it stay. You can delete the app password at your mail provider as well."
                  yes="Yes, disconnect it"
                  action={disconnect.bind(null, m.id)}
                />
                {!m.stopped && (
                  <Link
                    href={`/import/mailbox?again=${m.id}`}
                    className="link inline-flex min-h-8.5 items-center px-2 text-meta"
                  >
                    Change what is read
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
