import { Refused, type Viewer } from "./access";

/**
 * Logins that several people use at once, such as the ones given out for trying the app. They are named in
 * SHARED_LOGINS, with commas between them. Nobody may lock the others out of one, so its password, email and access
 * stay as they are, and nothing can be removed with it from the organisation's own portfolio.
 */
export const isShared = (email: string) =>
  (process.env.SHARED_LOGINS ?? "")
    .toLowerCase()
    .split(/[\s,]+/)
    .includes(email.toLowerCase());

export function assertNotShared(email: string) {
  if (isShared(email))
    throw new Refused("Several people use this login, so it stays as it is. Add a person to try this with.");
}
/** In a portfolio that somebody made for themselves, everything can be removed. */
export function assertMayRemove(v: Viewer) {
  if (!v.own && isShared(v.email))
    throw new Refused(
      "Several people use this login and this portfolio, so nothing can be removed here. Make a portfolio of your own, at the top of the menu, to try this.",
    );
}
