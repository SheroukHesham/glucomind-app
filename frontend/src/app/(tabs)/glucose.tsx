import { trendArrow } from "@/api/cgmStream";
import { useUser } from "@/auth/authProvider";
import CgmIndicator from "@/components/CgmIndicator";
import { GlucoseChart } from "@/components/GlucoseChart";
import GlucoseLevelAndStats from "@/components/GlucoseLevelAndStats";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { useThemeColors } from "@/hooks/use-theme-color";
import { useLiveGlucose } from "@/hooks/useLiveGlucose";
import {
  useConnectSensor,
  useGetAGPReport,
  useGetPast24hStats,
  useGetSensor,
  useGlucose24h,
} from "@/lib/queries/cgm";
import { useGetUser } from "@/lib/queries/user";
import { Plus } from "lucide-react-native";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const glucose = () => {
  const { uid: userId } = useUser();

  const agpReport = useGetAGPReport(userId);
  const { data: readings = [], isLoading, isError } = useGlucose24h(userId);

  const { data: userInfo } = useGetUser(userId);
  console.log(userInfo);

  const handleAGPDownload = () =>
    agpReport.mutate({ days: 14, patientName: userInfo?.name });

  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView
        className="flex-1 bg-background"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerClassName="grow gap-y-5 px-4 "
      >
        <GlucoseLevelAndStats />

        <View>
          <Text>Chart</Text>
          {isLoading ? (
            <ActivityIndicator />
          ) : (
            <GlucoseChart readings={readings} />
          )}
        </View>

        <View>
          <Button onPress={handleAGPDownload} disabled={agpReport.isPending}>
            <Text>
              {agpReport.isPending
                ? "Generating report…"
                : "Download AGP Report"}
            </Text>
          </Button>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

export default glucose;
