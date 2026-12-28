/** One bank, as the people of a portfolio described it. None is built into the app. */
export type Bank = {
  /** Its name, which is also how accounts and emails refer to it. */ name: string;
  /** What it was called here before somebody corrected its name. */ also: string[];
  /** Where it writes from. An email from anywhere else is never treated as this bank's. */ domains: string[];
  /** None of its emails has a reference, so the app makes one from what they do say. */ noRefs: boolean;
};
