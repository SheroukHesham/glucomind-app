import { invitationResponse } from "@/api/emergency";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Toast from "react-native-toast-message";
import { notificationKeys } from "./keys";

export function useInvitationResponse() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      invitationId,
      status,
    }: {
      invitationId: string;
      status: "accepted" | "declined";
    }) => invitationResponse({ invitationId, status }),

    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: notificationKeys.list,
        }),
      ]);
    },
  });
}
