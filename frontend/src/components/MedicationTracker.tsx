import React, { useState } from "react";
import { Checkbox } from "./ui/checkbox";
import { Text } from "./ui/text";
import { Pressable, View } from "react-native";
import { Button } from "./ui/button";
import { Check } from "lucide-react-native";
import { router } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { useThemeColors } from "@/hooks/use-theme-color";

interface IProps {
  name: string;
  time: string;
  active: boolean;
}

const MedicationTracker = ({ name, time, active }: IProps) => {
  const [tracked, setTracked] = useState<boolean>(false);
  const { colors } = useThemeColors();
  //   todo: only glow when time to take
  return (
    <View>
      {active ? (
        <LinearGradient
          colors={["#202f1c", "#2e4d34", "#202f1c"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          className="absolute inset-0"
        >
          <View className=" w-full rounded-lg py-2 px-5 flex-row justify-between items-center border border-border  ">
            <View className="flex-col flex-1 gap-y-2 ">
              <Text className=" text-xl capitalize text-wrap  ">{name}</Text>
              <Text className="tracking-wider text-base font-semibold ">
                {time}
              </Text>
            </View>
            <Button
              variant={"outline"}
              className={`size-6 p-0 rounded-full`}
              style={{
                backgroundColor: tracked ? colors.primary : "#171C18",
                borderColor: tracked ? "#4C9B62" : "#344238",
              }}

              onPress={() => {
                setTracked((prev) => !prev);
              }}
            >
              <Check
                size={16}
                color={tracked ? colors.foreground : "transparent"}
              />
            </Button>
          </View>
        </LinearGradient>
      ) : (
        <View className=" w-full rounded-lg py-2 px-5 flex-row justify-between items-center border border-border  ">
          <View className="flex-col flex-1 gap-y-2 ">
            <Text className=" text-xl capitalize text-wrap  ">{name}</Text>
            <Text className="tracking-wider text-base font-semibold ">
              {time}
            </Text>
          </View>
          <Button
            variant={"outline"}
            className={`size-6 p-0 rounded-full`}
            style={{
              backgroundColor: tracked ? colors.primary : "#171C18",
              borderColor: tracked ? "#4C9B62" : "#344238",
            }}

            onPress={() => {
              setTracked((prev) => !prev);
            }}
          >
            <Check
              size={16}
              color={tracked ? colors.foreground : "transparent"}
            />
          </Button>
        </View>
      )}
    </View>
  );
};

export default MedicationTracker;
