import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

/** Retours haptiques discrets ; sans effet sur le web ou si le téléphone les désactive. */
const run = (effect: () => Promise<void>) => {
  if (Platform.OS === "web") return;
  void effect().catch(() => undefined);
};

export const haptic = {
  tap: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  select: () => run(() => Haptics.selectionAsync()),
  success: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  warning: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
  error: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
};
