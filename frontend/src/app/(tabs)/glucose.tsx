import { Text } from "@/components/ui/text";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const glucose = () => {
  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView
        className="flex-1 bg-background"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerClassName="grow gap-y-5 px-4 "
      >
        <View>
          <Text>Glcose details</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

export default glucose;
