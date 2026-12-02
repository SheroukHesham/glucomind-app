import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { cgmKeys } from "./keys";
import { connectSensor, getUserSensor } from "@/api/cgm";
import Toast from "react-native-toast-message";

export function useGetSensor(userId: string) {
  return useQuery({
    queryKey: cgmKeys.getSensor(userId),
    queryFn: () => getUserSensor(userId),
    enabled: !!userId,
  });
}

export function useConnectSensor(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      return await connectSensor();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["cgm", "getSensor", userId] });
      Toast.show({ type: "success", text1: "Sensor Connected Successfully" });
    },
    onError: (error) => {
      Toast.show({
        type: "error",
        text1: "Error Connecting Sensor",
        text2: error.message,
      });
    },
  });
}
