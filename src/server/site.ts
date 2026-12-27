/** Links and cookies use this address from the settings, never the one in the request, so a forged Host cannot change them. */
export const siteUrl = () => process.env.BETTER_AUTH_URL || "http://localhost:3300";
