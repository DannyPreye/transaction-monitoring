import { redirect } from "next/navigation";
import { Brand, Mark } from "@/components/brand";
import { ActionForm, TextField } from "@/components/form";
import { insidePath } from "@/lib/paths";
import { signIn } from "@/server/actions";
import { signedIn } from "@/server/auth";

export const metadata = { title: "Sign in" };

/** The example shows the idea with a made-up shape, and gives no figures. */
function Sea() {
  return (
    <div className="relative min-h-[250px] flex-1 overflow-hidden lg:min-h-0" aria-hidden>
      <svg viewBox="0 0 600 600" preserveAspectRatio="none" className="absolute inset-0 size-full">
        <path
          d="M0 150H70V240H130V175H205V300H250V250H300V430H352V392H398V468H440V300H505V345H560V285H600V600H0Z"
          fill="var(--color-water)"
          fillOpacity="0.38"
        />
        <path d="M300 372H352V392H398V372H440V468H398V392H352V430H300Z" fill="#ff8a69" fillOpacity="0.9" />
        <path
          d="M0 150H70V240H130V175H205V300H250V250H300V430H352V392H398V468H440V300H505V345H560V285H600"
          fill="none"
          stroke="var(--color-foam)"
          strokeWidth="3"
          vectorEffect="non-scaling-stroke"
        />
        <path d="M0 372H600" stroke="#fff" strokeWidth="2" strokeDasharray="9 7" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="absolute top-[62%] left-6 flex -translate-y-[130%] items-center gap-2 text-sm font-semibold text-white sm:left-10">
        <Mark size={20} /> Minimum liquidity threshold
      </span>
    </div>
  );
}

export default async function Login({ searchParams }: { searchParams: Promise<{ to?: string }> }) {
  const to = insidePath((await searchParams).to);
  const v = await signedIn();
  if (v) redirect(v.mustChange ? "/password" : to);
  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(420px,1fr)_1.3fr]">
      <section className="flex flex-col bg-card px-5 py-6 sm:px-10 lg:px-14">
        <Brand />
        <div className="mx-auto my-auto grid w-full max-w-[380px] gap-6 py-12">
          <h1>Sign in</h1>
          <ActionForm action={signIn} submit="Sign in" inline wide>
            {to !== "/" && <input type="hidden" name="to" value={to} />}
            <TextField label="Email" name="email" type="email" autoComplete="username" />
            <TextField label="Password" name="password" type="password" autoComplete="current-password" />
          </ActionForm>
          <p className="text-muted-foreground">
            Forgot your password? Ask a monitoring lead in your organisation for a new one.
          </p>
        </div>
      </section>
      <section className="on-deep flex flex-col bg-deep text-white">
        <div className="px-6 pt-12 pb-6 sm:px-10 lg:pt-20">
          <h2 className="max-w-[20ch] text-[clamp(1.75rem,1.2rem+2.1vw,2.875rem)] leading-[1.05] font-[680] tracking-[-0.03em]">
            Watch every portfolio company from its bank notifications.
          </h2>
          <p className="mt-4 max-w-[48ch] text-[1.0625rem] text-deep-text">
            Waterline reads the transaction emails that banks send, works out each company’s balance and cash flow, and
            raises an alert when something looks risky.
          </p>
        </div>
        <Sea />
      </section>
    </main>
  );
}
