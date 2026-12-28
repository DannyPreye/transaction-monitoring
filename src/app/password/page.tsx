import { redirect } from "next/navigation";
import { Brand } from "@/components/brand";
import { ActionForm, TextField } from "@/components/form";
import { BackLink } from "@/components/parts";
import { Card } from "@/components/ui/card";
import { insidePath } from "@/lib/paths";
import { changeMyPassword, leaveOtherDevices, signOut } from "@/server/actions";
import { signedIn } from "@/server/auth";
import { PASSWORD } from "@/server/people";
import { isShared } from "@/server/shared";

export const metadata = { title: "Your password" };

export default async function Password({ searchParams }: { searchParams: Promise<{ to?: string }> }) {
  const to = insidePath((await searchParams).to),
    v = await signedIn();
  if (!v) redirect("/login?to=/password");
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-[460px] content-start gap-8 px-5 py-6 sm:py-12">
      <Brand />
      <div>
        {!v.mustChange && <BackLink href="/" label="Dashboard" />}
        <h1>{v.mustChange ? "Choose your own password" : "Change your password"}</h1>
        <p className="mt-2 text-muted-foreground">
          {v.mustChange
            ? "The one you signed in with was made by somebody else. Choose one that only you know, and then you can go on."
            : `For ${v.email}.${isShared(v.email) ? "" : " Changing it signs you out everywhere else."}`}
        </p>
      </div>
      {isShared(v.email) ? (
        <Card className="px-5 sm:px-6">
          <p>
            Several people use this login, so its password stays as it is.
            {v.role === "lead" &&
              " To see how passwords work, add a person under People in the settings, then sign in as them."}
          </p>
        </Card>
      ) : (
        <Card className="px-5 sm:px-6">
          <ActionForm action={changeMyPassword} submit="Save the password" inline wide reset>
            <input type="hidden" name="to" value={to} />
            {/* Lets a password manager save the new one with the right account. */}
            <input type="hidden" name="username" value={v.email} autoComplete="username" />
            {!v.mustChange && (
              <TextField label="Your password now" name="current" type="password" autoComplete="current-password" />
            )}
            <TextField
              label="New password"
              name="password"
              type="password"
              autoComplete="new-password"
              hint={`${PASSWORD.min} characters or more. Three or four words that do not belong together work well`}
            />
            <TextField label="New password again" name="again" type="password" autoComplete="new-password" />
          </ActionForm>
        </Card>
      )}
      {v.mustChange ? (
        <form action={signOut}>
          <button type="submit" className="link">
            Sign out instead
          </button>
        </form>
      ) : (
        !isShared(v.email) && (
          <Card className="px-5 sm:px-6">
            <div>
              <h2>Signed in somewhere else?</h2>
              <p className="mt-1 text-muted-foreground">
                Signs you out on every other computer and phone. You stay signed in here.
              </p>
            </div>
            <ActionForm action={leaveOtherDevices} submit="Sign out everywhere else" look="outline" inline />
          </Card>
        )
      )}
    </main>
  );
}
