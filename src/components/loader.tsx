"use client";
import { useState } from "react";
import { pasteNotification } from "@/server/actions";
import { DropZone, type AccountChoice } from "./drop-zone";
import { ActionForm, TextField } from "./form";
import { Icon } from "./icons";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";

/** One notification, as an email or a text message. Its bank only has to be chosen when it does not say who sent it. */
function PasteForm({ accounts, banks, stay }: { accounts: AccountChoice[]; banks: string[]; stay?: boolean }) {
  // A company with several accounts is asked which one it is, when the message does not say.
  const own = stay && accounts.length === 1 ? accounts[0] : undefined,
    [bank, setBank] = useState(own?.bank ?? "");
  return (
    <ActionForm action={pasteNotification} submit="Read it" icon="check" reset>
      {own && <input type="hidden" name="account" value={own.id} />}
      <TextField
        as="textarea"
        label="The notification"
        name="message"
        rows={9}
        spellCheck={false}
        hint="The whole email with its From line, or the text message just as it came"
      />
      {stay && accounts.length > 1 && (
        <TextField
          as="select"
          label="Bank account"
          name="account"
          defaultValue=""
          onChange={(e) => setBank(accounts.find((a) => a.id === e.target.value)?.bank ?? bank)}
          hint="Only needed when the message gives no account number"
        >
          <option value="">The message says which one</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </TextField>
      )}
      <TextField
        as="select"
        label="Bank"
        name="bank"
        value={bank}
        onChange={(e) => setBank(e.target.value)}
        hint="Only used when there is no From line. An email’s sender is always checked"
      >
        <option value="">The email says who sent it</option>
        {banks.map((b) => (
          <option key={b} value={b}>
            {b}
          </option>
        ))}
        <option value="new">Another bank</option>
      </TextField>
      {bank === "new" && <TextField label="Name of the bank" name="bankName" maxLength={80} autoComplete="off" />}
    </ActionForm>
  );
}

/** Every way to bring transactions in: files, or one notification pasted from an inbox or a phone. */
export function Loader(props: {
  accounts: AccountChoice[];
  /** The account a statement is for, when it does not say. */ chosen?: string;
  banks: string[];
  /** Keeps this page open afterwards, for a company's own page. */ stay?: boolean;
}) {
  return (
    <Tabs defaultValue="files" className="gap-3">
      <TabsList className="h-auto! bg-secondary p-1">
        {(
          [
            ["files", "upload", "Upload files"],
            ["paste", "mail", "Paste a notification"],
          ] as const
        ).map(([value, icon, label]) => (
          <TabsTrigger key={value} value={value} className="min-h-9 px-3.5 pointer-coarse:min-h-11">
            <Icon name={icon} size={17} className="max-[359px]:hidden" />
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="files">
        <DropZone accounts={props.accounts} chosen={props.chosen} stay={props.stay} />
      </TabsContent>
      <TabsContent value="paste">
        <div className={props.stay ? "" : "rounded-xl border bg-card px-5 py-5 max-sm:px-4"}>
          <PasteForm {...props} />
        </div>
      </TabsContent>
    </Tabs>
  );
}
