import { View } from "react-native";
import { Text } from "./ui/text";
import CgmIndicator from "./CgmIndicator";
import { Button } from "./ui/button";
import { Plus, Settings, Unplug } from "lucide-react-native";
import { trendArrow } from "@/api/cgmStream";
import { useUser } from "@/auth/authProvider";
import { LinearGradient } from "expo-linear-gradient";
import {
  useConnectSensor,
  useGetPast24hStats,
  useGetSensor,
} from "@/lib/queries/cgm";
import { useLiveGlucose } from "@/hooks/useLiveGlucose";
import { useThemeColors } from "@/hooks/use-theme-color";
import { useEffect } from "react";
import { glucoseColor } from "@/functions";

const GlucoseLevelAndStats = () => {
  const { uid: userId } = useUser();
  const { data: sensor } = useGetSensor(userId);
  const { reading } = useLiveGlucose(userId);
  const { colors } = useThemeColors();
  const { data: stats } = useGetPast24hStats(userId);

  useEffect(() => {}, [reading]);

  const connect = useConnectSensor(userId);
  const onConnectSensor = async () => {
    try {
      await connect.mutateAsync();
    } catch (error) {
      console.error(error);
    }
  };

  return (
    <View className="flex-col gap-y-5 min-h-60">
      <View className="flex-row justify-between">
        <Text variant={"h3"}>Live Reading</Text>
        <View className="items-end">
          <Button size="sm" variant="link" className="self-end w-auto">
            <Settings color={colors.foreground} strokeWidth={1.5} />
          </Button>
        </View>
      </View>
      {sensor ? (
        <View className="mb-5">
          <CgmIndicator value={reading?.glucoseLevel || 0} />
          <View className="flex-row gap-x-1 items-center self-end mt-5 mr-14">
            <Text
              className={`capitalize font-semibold`}
              style={{
                color: glucoseColor(reading?.glucoseLevel ?? 80, colors),
              }}
            >
              {reading?.trend}
            </Text>
            {reading?.trend &&
              trendArrow(reading?.trend, colors, reading.glucoseLevel)}
          </View>
        </View>
      ) : (
        <Button
          onPress={() => {
            onConnectSensor();
          }}
        >
          <Plus size={16} color={colors.foreground} />
          <Text>Connect Sensor</Text>
        </Button>
      )}

      <LinearGradient
        colors={["#202f1c", "#2e4d34", "#202f1c"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        className="absolute inset-0 "
      >
        <View className="flex-row flex-wrap border border-primary rounded-md">
          <View className="flex-col justify-center items-center  py-3 px-3 w-1/3">
            <Text className="font-semibold ">AVG</Text>
            <Text className="font-semibold ">{stats?.averageGlucose}</Text>
          </View>
          <View className="flex-col justify-center items-center  py-3 px-3 w-1/3">
            <Text className="font-semibold ">HIGH</Text>
            <Text className="font-semibold ">{stats?.highestReading}</Text>
          </View>
          <View className="flex-col justify-center items-center  py-3 px-3 w-1/3">
            <Text className="font-semibold ">LOW</Text>
            <Text className="font-semibold ">{stats?.lowestReading}</Text>
          </View>
        </View>
      </LinearGradient>
      {stats?.message && <Text>{stats?.message}</Text>}
    </View>
  );
};

export default GlucoseLevelAndStats;
