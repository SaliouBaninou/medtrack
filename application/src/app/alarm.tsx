import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, PanResponder, Pressable, Text, Vibration, View, type LayoutChangeEvent } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { setAudioModeAsync, useAudioPlayer } from "expo-audio";
import { Icon } from "../components/ui/primitives";
import { haptic } from "../components/ui/haptics";
import { scheduleSnooze } from "../lib/dose-alarms";
import { fetchPlanning, sendResponses, type Dose } from "../lib/doses";
import { setActiveAlarm } from "../lib/use-dose-notifications";

const alarmSound = require("../../assets/sounds/alarm.wav") as number;
/** L'alarme s'arrête d'elle-même au bout de 2 minutes ; la notification et la prise restent à renseigner. */
const AUTO_STOP_MS = 2 * 60_000;
const KNOB = 64;

/**
 * Alarme de prise, plein écran, quand l'application est ouverte à l'heure de la prise :
 * sonnerie en boucle et vibrations jusqu'à ce que le patient glisse pour arrêter, puis réponse à la prise.
 */
export default function AlarmScreen() {
  const { slot, snoozeCount } = useLocalSearchParams<{ slot: string; snoozeCount?: string }>();
  const player = useAudioPlayer(alarmSound);
  const [doses, setDoses] = useState<Dose[]>([]);
  const stopped = useRef(false);
  const [pulse] = useState(() => new Animated.Value(0));
  const snoozes = Number(snoozeCount ?? 0);

  const stopRinging = useMemo(() => () => {
    if (stopped.current) return;
    stopped.current = true;
    try { player.pause(); } catch { /* lecteur déjà libéré */ }
    Vibration.cancel();
  }, [player]);

  useEffect(() => {
    setActiveAlarm(slot);
    // La sonnerie doit s'entendre même téléphone en mode silencieux, et couper la musique en cours.
    void setAudioModeAsync({ playsInSilentMode: true, interruptionMode: "doNotMix", shouldPlayInBackground: false })
      .catch(() => undefined)
      .then(() => { if (!stopped.current) { player.loop = true; player.volume = 1; player.play(); } });
    Vibration.vibrate([0, 800, 600], true);
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 700, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 700, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    const autoStop = setTimeout(stopRinging, AUTO_STOP_MS);
    void fetchPlanning().then((planning) => setDoses(planning.doses.filter((dose) => dose.scheduledAt === slot))).catch(() => undefined);
    return () => { clearTimeout(autoStop); loop.stop(); stopRinging(); setActiveAlarm(null); };
  }, [player, pulse, slot, stopRinging]);

  const stopAndAnswer = useCallback(() => {
    stopRinging();
    haptic.success();
    router.replace({ pathname: "/dose-response", params: { slot, action: "open" } });
  }, [slot, stopRinging]);

  async function snooze() {
    stopRinging();
    haptic.tap();
    const doseIds = doses.map((dose) => dose.id);
    await scheduleSnooze({ kind: "dose", scheduledAt: slot, doseIds, snoozeCount: snoozes });
    if (doseIds.length) void sendResponses(doseIds.map((doseId) => ({ doseId, type: "SNOOZED", source: "APP" }))).catch(() => undefined);
    router.back();
  }

  const time = doses[0]?.localTime ?? new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" }).format(new Date(slot));
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] });
  const halo = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0] });

  return (
    <SafeAreaView className="flex-1 bg-[#042824]">
      <View className="flex-1 items-center justify-between px-6 pb-6 pt-10">
        <View className="items-center">
          <Text className="text-[13px] font-semibold uppercase tracking-[2px] text-[#8fd6bf]">Alarme de prise</Text>
          <Text className="mt-2 text-[80px] font-extralight text-white" style={{ fontVariant: ["tabular-nums"] }}>{time}</Text>
          <Text className="mt-1 text-[17px] text-[#cfe9df]">C’est l’heure de votre traitement</Text>
        </View>

        <View className="items-center justify-center">
          <Animated.View style={{ position: "absolute", width: 200, height: 200, borderRadius: 100, backgroundColor: "#8fd6bf", opacity: halo, transform: [{ scale }] }} />
          <Animated.View style={{ transform: [{ scale }] }} className="h-[140px] w-[140px] items-center justify-center rounded-full bg-[#0a7a6a]">
            <Icon name={{ ios: "pills.fill", android: "medication", web: "medication" }} size={60} color="#ffffff" />
          </Animated.View>
          <View className="mt-8 items-center gap-1">
            {doses.map((dose) => <Text key={dose.id} className="text-[16px] font-semibold text-white">{dose.medication.brandName} <Text className="font-normal text-[#a8d8c8]">· {dose.doseQuantity} {dose.doseUnit}</Text></Text>)}
          </View>
        </View>

        <View className="w-full max-w-[420px] gap-4">
          <SlideToStop onComplete={stopAndAnswer} />
          {snoozes < 3 ? (
            <Pressable accessibilityRole="button" onPress={() => void snooze()} className="min-h-[52px] items-center justify-center rounded-[20px] border border-white/25 active:bg-white/10">
              <Text className="text-[16px] font-semibold text-white">Rappeler dans 10 min</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </SafeAreaView>
  );
}

/** Curseur « Glisser pour arrêter », comme une alarme de réveil : il faut le pousser jusqu'au bout. */
function SlideToStop({ onComplete }: { onComplete: () => void }) {
  const [x] = useState(() => new Animated.Value(0));
  const [width, setWidth] = useState(0);
  const [done, setDone] = useState(false);
  const max = Math.max(0, width - KNOB - 8);

  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => haptic.select(),
    onPanResponderMove: (_, gesture) => x.setValue(Math.min(Math.max(0, gesture.dx), max)),
    onPanResponderRelease: (_, gesture) => {
      if (!done && gesture.dx >= max * 0.85) {
        setDone(true);
        Animated.timing(x, { toValue: max, duration: 120, useNativeDriver: true }).start(onComplete);
      } else {
        Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 8 }).start();
      }
    },
    onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: true }).start(),
  }), [done, max, onComplete, x]);

  const labelOpacity = max ? x.interpolate({ inputRange: [0, max * 0.6], outputRange: [1, 0], extrapolate: "clamp" }) : 1;

  return (
    <View
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Glisser pour arrêter l’alarme"
      accessibilityActions={[{ name: "activate", label: "Arrêter l’alarme" }]}
      onAccessibilityAction={() => onComplete()}
      className="h-[76px] justify-center rounded-[38px] bg-white/15 p-1"
    >
      <Animated.Text style={{ opacity: labelOpacity }} className="absolute self-center text-[17px] font-semibold text-white">Glisser pour arrêter  ›››</Animated.Text>
      <Animated.View {...responder.panHandlers} style={{ transform: [{ translateX: x }], width: KNOB, height: KNOB }} className="items-center justify-center rounded-full bg-white">
        <Icon name={{ ios: "bell.slash.fill", android: "alarm_off", web: "alarm_off" }} size={24} color="#075a51" />
      </Animated.View>
    </View>
  );
}
