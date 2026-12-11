import { auth } from "@/firebase";

export const getFreshToken = async (): Promise<string | null> =>
  (await auth.currentUser?.getIdToken()) ?? null;
