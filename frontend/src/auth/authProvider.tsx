import { createContext, ReactNode, useContext } from "react";
import { User } from "firebase/auth";
import { useAuthBootstrap } from "@/hooks/useAuthBootstrap";

const AuthContext = createContext<User | null | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const user = useAuthBootstrap(); // the only call in the app
  return <AuthContext.Provider value={user}>{children}</AuthContext.Provider>;
}

/** undefined = restoring the session, null = signed out, User = signed in. */
export function useAuthState() {
  return useContext(AuthContext);
}

/** For screens that only render when signed in: guarantees a user. */
export function useUser(): User {
  const user = useContext(AuthContext);
  if (!user) throw new Error("useUser() was used outside a signed-in screen");
  return user;
}
