/** Everything the app needs to know about one bank's alert emails. */
export type Bank = {
  id: string;
  name: string;
  /** Where the bank writes from. An email from anywhere else is never treated as this bank's. */
  domains: string[];
  /** The words this bank puts in front of each value. Capitals and punctuation do not matter. */
  labels: {
    account: string[];
    /** For banks that say debit or credit on a line of its own. */ kind?: string[];
    amount?: string[];
    /** For banks whose amount label says which way the money went. */ moneyIn?: string[];
    moneyOut?: string[];
    time: string[];
    about: string[];
    reference: string[];
    balance: string[];
    status: string[];
  };
  /** Added by a person, so its exact layout is not known. Labels are also looked for inside lines and sentences. */
  common?: boolean;
};
