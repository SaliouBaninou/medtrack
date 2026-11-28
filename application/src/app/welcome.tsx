import { Link } from "expo-router";
import { SymbolView } from "expo-symbols";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { authClient } from "../lib/auth-client";

export default function HomeScreen() {
  const { data: session } = authClient.useSession();

  // Déjà connecté : la navigation racine redirige vers l'accueil ; on évite d'afficher un écran vide entre-temps.
  if (session?.user) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-[#f2f6f4] px-6">
        <Image
          source={require("../../assets/images/medtrack-lockup.png")}
          className="h-11 w-44"
          resizeMode="contain"
        />
        <ActivityIndicator
          className="mt-6"
          size="small"
          color="#0a7a6a"
          accessibilityLabel="Ouverture de votre espace"
        />
        <Text className="mt-3 text-[13px] font-medium text-[#5a7068]">
          Ouverture de votre espace…
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-[#f5f8f7]">
      <ScrollView
        className="flex-1"
        contentContainerClassName="grow px-[23px] pb-8 pt-4"
      >
        <View className="w-full max-w-[520px] self-center">
          <View className="mb-6 flex-row items-center">
            <Image
              source={require("../../assets/images/medtrack-lockup.png")}
              className="h-10 w-40"
              resizeMode="contain"
            />
          </View>

          <View className="min-h-[285px] justify-center overflow-hidden rounded-[32px] bg-medtrack-700 p-7">
            <View className="absolute -right-[95px] -top-[85px] h-[253px] w-[253px] rounded-full border border-white/15" />
            <View className="absolute -right-[40px] -top-12 h-[178px] w-[178px] rounded-full border border-white/15" />
            <View className="mb-5 flex-row items-center gap-2 self-start rounded-2xl bg-white/10 px-4 py-2.5">
              <View className="h-1.5 w-1.5 rounded-full bg-[#7fe0b3]" />
              <Text className="text-[12px] font-extrabold tracking-[1px] text-medtrack-100">
                VOTRE ESPACE SANTÉ
              </Text>
            </View>
            <View className="mb-1 flex-row items-center gap-1.5">
              <Text className="text-[15px] font-semibold text-medtrack-300">
                Bonjour
              </Text>
              <SymbolView
                name={{
                  ios: "hand.wave.fill",
                  android: "waving_hand",
                  web: "waving_hand",
                }}
                size={17}
                tintColor="#b6e6d5"
              />
            </View>
            <Text className="max-w-[300px] text-[30px] font-extrabold leading-[36px] tracking-[-0.7px] text-white">
              Prenez soin de votre santé, simplement.
            </Text>
            <Text className="mt-2.5 max-w-[300px] text-[14px] leading-[21px] text-[#c4dfd8]">
              MedTrack vous accompagne dans le suivi des traitements et le
              quotidien des soins.
            </Text>
            <View className="absolute bottom-[22px] right-[23px] h-12 w-12 items-center justify-center rounded-[17px] border border-white/20 bg-white/10">
              <SymbolView
                name={{
                  ios: "heart.text.square",
                  android: "health_and_safety",
                  web: "health_and_safety",
                }}
                size={24}
                tintColor="#d2f3e3"
              />
            </View>
          </View>

          <View className="mb-4 mt-7">
            <Text className="text-[19px] font-extrabold tracking-[-0.3px] text-[#1a332e]">
              Prêt à commencer ?
            </Text>
            <Text className="mt-1 text-xs text-[#5b6e67]">
              Rejoignez MedTrack et prenez soin de votre santé.
            </Text>
          </View>

          <Link href="/auth/sign-in" asChild>
            <Pressable className="min-h-[60px] w-full flex-row items-center justify-center gap-2.5 rounded-[20px] border border-medtrack-800 bg-medtrack-600 shadow-xl shadow-medtrack-700/25 active:bg-medtrack-700 active:scale-[0.98]">
              <Text className="text-base font-extrabold text-white">
                Commencer
              </Text>
              <View className="h-[22px] w-[22px] items-center justify-center">
                <SymbolView
                  name={{
                    ios: "arrow.right",
                    android: "arrow_forward",
                    web: "arrow_forward",
                  }}
                  size={19}
                  tintColor="white"
                />
              </View>
            </Pressable>
          </Link>

          <View className="flex-row items-center justify-center gap-2 px-2.5 pt-6">
            <SymbolView
              name={{
                ios: "lock.shield",
                android: "shield_lock",
                web: "shield_lock",
              }}
              size={15}
              tintColor="#0b776a"
            />
            <Text className="shrink text-center text-[12px] text-[#5b6e67]">
              Vos informations de santé sont protégées et confidentielles.
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
