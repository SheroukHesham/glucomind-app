import { unregisterDevice } from "@/api/auth";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { auth } from "@/firebase";
import { fetchDeviceToken } from "@/functions/allowNotifications";
import { getFreshToken } from "@/hooks/useLiveGlucose";
import { useLogout } from "@/lib/queries/auth";
import { View } from "react-native";

export default function Index() {
  const logout = useLogout();
  const onLogout = async () => {
    try {
      await logout.mutateAsync();
    } catch (error) {
      console.error("Error signing out: ", error);
    }
  };
  return (
    <View>
      <Text>Profile</Text>
      <Button variant={"outline_destructive"} onPress={onLogout}>
        <Text>Logout</Text>
      </Button>
    </View>
  );
}
