import { getUserMealPlan } from "@/api/recommender";
import { useUser } from "@/auth/authProvider";
import MealCards from "@/components/MealCards";
import { recommenderKeys } from "@/lib/queries/keys";
import { useQuery } from "@tanstack/react-query";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Text } from "@/components/ui/text";

const Meals = () => {
  const { uid: userId } = useUser();

  const { data, error, isFetching, isFetched } = useQuery({
    queryKey: recommenderKeys.getUserMealPlan(userId),
    queryFn: () => getUserMealPlan(userId),
  });
  console.log(data);
  const renderMealPlan = Object.entries(data?.day_plan ?? {}).map(
    ([mealType, meal], idx) => {
      return (
        <MealCards
          key={meal._id}
          meal={mealType}
          name={meal.title}
          calories={meal.total_calories}
          cuisine="American"
          cookingTime={meal.estimated_cooking_time}
        />
      );
    },
  );
  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView
        className="flex-1 bg-background"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerClassName="grow gap-y-5 px-4 "
      >
        <View className="flex-row w-full justify-between items-center">
          <Text variant={"h3"}>Meals</Text>
        </View>
        {renderMealPlan}
      </ScrollView>
    </SafeAreaView>
  );
};

export default Meals;
