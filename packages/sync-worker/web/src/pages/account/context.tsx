import { createContext, useContext } from "react";
import type { AccountOverview } from "../../lib/api";

export type AccountValue = {
  token: string;
  data: AccountOverview;
  reload: () => void;
  refreshing: boolean;
  signOut: () => void;
};

export const AccountContext = createContext<AccountValue | null>(null);

export function useAccount(): AccountValue {
  const value = useContext(AccountContext);
  if (!value) throw new Error("useAccount outside the account shell");
  return value;
}
