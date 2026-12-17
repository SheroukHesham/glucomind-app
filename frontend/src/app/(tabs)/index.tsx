import CgmIndicator from "@/components/CgmIndicator";
import { Text } from "@/components/ui/text";
import { Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLiveGlucose } from "@/hooks/useLiveGlucose";
import MealCards from "@/components/MealCards";
import { useQuery } from "@tanstack/react-query";
import { getUserMealPlan } from "@/api/recommender";
import { Button } from "@/components/ui/button";
import { ArrowRight, Plus } from "lucide-react-native";
import { router } from "expo-router";
import { medicationKeys, recommenderKeys } from "@/lib/queries/keys";
import MedicationTracker from "@/components/MedicationTracker";
import { getUserMedications } from "@/api/medications";
import { formatMedicationTime, glucoseColor } from "../../functions";
import { useColorScheme } from "nativewind";
import { useUser } from "@/auth/authProvider";
import { useThemeColors } from "@/hooks/use-theme-color";
import { useConnectSensor, useGetSensor } from "@/lib/queries/cgm";
import { trendArrow } from "@/api/cgmStream";

//todo: trend arrow
export default function Index() {
  const { uid: userId } = useUser();
  const { reading } = useLiveGlucose(userId);
  const { colorScheme } = useColorScheme();
  const { colors } = useThemeColors();

  const { data, error, isFetching, isFetched } = useQuery({
    queryKey: recommenderKeys.getUserMealPlan(userId),
    queryFn: () => getUserMealPlan(userId),
  });

  const { data: sensor } = useGetSensor(userId);

  //todo: change endpoint to get today's medications sorted according to time of intake, multiple times are shown as separate trackers
  const { data: medications } = useQuery({
    queryKey: medicationKeys.getUserMedications(userId),
    queryFn: () => getUserMedications(userId),
  });

  const connect = useConnectSensor(userId);
  const onConnectSensor = async () => {
    try {
      await connect.mutateAsync();
    } catch (error) {
      console.error(error);
    }
  };

  //todo:change to display meal depending on time of day
  const renderMealPlan = Object.entries(data?.day_plan ?? {}).map(
    ([mealType, meal], idx) => {
      return (
        idx == 0 && (
          <MealCards
            key={meal._id}
            meal={mealType}
            name={meal.title}
            calories={meal.total_calories}
            cuisine="American"
            cookingTime={meal.estimated_cooking_time}
          />
        )
      );
    },
  );

  const renderMedications = medications?.map((medication) => {
    const { formattedTime, active } = formatMedicationTime(medication.times[0]);

    return (
      <Pressable
        key={medication._id}
        onPress={() => {
          console.log("pressed");
          router.push({
            pathname: "/(tabs)/medications/medication-details",
            params: {
              userId: medication.userId,
              medicationId: medication._id,
            },
          });
        }}
      >
        <MedicationTracker
          name={medication.name}
          time={formattedTime}
          active={active}
        />
      </Pressable>
    );
  });
  console.log(sensor);

  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView
        className="flex-1 bg-background"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerClassName="grow gap-y-5 px-4"
      >
        <View className="flex-col gap-y-3 min-h-60  ">
          <Text variant={"h3"}>Live Reading</Text>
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
        </View>

        <View className="flex-col gap-y-3 w-full ">
          <Text variant={"h3"}>Next Meal</Text>
          <View className="gap-y-2">{renderMealPlan}</View>
          <Button
            variant={"link"}
            className="no-underline items-end flex self-end w-fit"
            onPress={() => {
              router.push("/(tabs)/meals");
            }}
          >
            <View className="flex-row items-center">
              <Text className="text-center justify-self-center ">
                Go to Meals
              </Text>
              <ArrowRight size={16} color={colors.primary} />
            </View>
          </Button>
        </View>

        <View className="flex-col gap-y-3 w-full ">
          <Text variant={"h3"}>Upcoming Medications</Text>
          <View className="flex-col gap-6">{renderMedications}</View>
          <Button
            variant={"link"}
            className="no-underline items-end flex self-end w-fit"
            onPress={() => {
              router.push("/(tabs)/medications");
            }}
          >
            <View className="flex-row items-center">
              <Text className="text-center justify-self-center ">
                Go to Medications
              </Text>
              <ArrowRight size={16} color={colors.primary} />
            </View>
          </Button>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
