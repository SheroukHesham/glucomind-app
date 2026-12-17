import { useQuery } from "@tanstack/react-query";
import { userKeys } from "./keys";
import { getUserInfo } from "@/api/user";

export function useGetUser(userId: string) {
  return useQuery({
    queryKey: userKeys.getUser(userId),
    queryFn: () => getUserInfo(),
    enabled: !!userId,
  });
}
