import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, PanResponder, Pressable, Text, Vibration, View, type LayoutChangeEvent } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { setAudioModeAsync, useAudioPlayer } from "expo-audio";
import { Icon } from "../components/ui/primitives";
import { haptic } from "../components/ui/haptics";
import { rescheduleDoseAlarms, scheduleSnooze } from "../lib/dose-alarms";
import { updateDoseBadge } from "../lib/dose-badge";
import { fetchPlanning, isAnswerable, sendResponses, type Dose } from "../lib/doses";
import { setActiveAlarm } from "../lib/use-dose-notifications";

const alarmSound = require("../../assets/sounds/alarm.wav") as number;
/** L'alarme s'arrête d'elle-même au bout de 2 minutes ; la notification et la prise restent à renseigner. */
const AUTO_STOP_MS = 2 * 60_000;
/** Délai d'affichage de « Prise enregistrée » avant le retour à l'accueil. */
const DONE_DELAY_MS = 1600;
const KNOB = 64;

type Phase = "loading" | "ask" | "saving" | "done" | "already" | "error";

/**
 * Alarme de prise, plein écran. Ouverte automatiquement si l'application est au premier plan à l'heure de la prise
 * (avec sonnerie), ou en touchant la notification d'alarme (la notification a déjà sonné : courte vibration seulement).
 * Glisser à droite : prise enregistrée. Glisser à gauche : réponse « pas pris » avec son motif.
 */
export default function AlarmScreen() {
  const { slot, snoozeCount, ring } = useLocalSearchParams<{ slot: string; snoozeCount?: string; ring?: string }>();
  const player = useAudioPlayer(alarmSound);
  const [doses, setDoses] = useState<Dose[]>([]);
  const [phase, setPhase] = useState<Phase>("loading");
  const [message, setMessage] = useState<string | null>(null);
  const [sliderKey, setSliderKey] = useState(0);
  const stopped = useRef(false);
  const [pulse] = useState(() => new Animated.Value(0));
  const snoozes = Number(snoozeCount ?? 0);
  const ringing = ring !== "0";

  const stopRinging = useMemo(() => () => {
    if (stopped.current) return;
    stopped.current = true;
    try { player.pause(); } catch { /* lecteur déjà libéré */ }
    Vibration.cancel();
  }, [player]);

  useEffect(() => {
    setActiveAlarm(slot);
    if (ringing) {
      // La sonnerie doit s'entendre même téléphone en mode silencieux, et couper la musique en cours.
      void setAudioModeAsync({ playsInSilentMode: true, interruptionMode: "doNotMix", shouldPlayInBackground: false })
        .catch(() => undefined)
        .then(() => { if (!stopped.current) { player.loop = true; player.volume = 1; player.play(); } });
      Vibration.vibrate([0, 800, 600], true);
    } else {
      stopped.current = true;
      Vibration.vibrate(400);
    }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 700, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 700, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    const autoStop = setTimeout(stopRinging, AUTO_STOP_MS);
    void fetchPlanning().then((planning) => {
      const slotDoses = planning.doses.filter((dose) => dose.scheduledAt === slot);
      setDoses(slotDoses);
      // Prise déjà renseignée (bouton de la notification, autre écran) : rien à demander.
      if (slotDoses.length && !slotDoses.some((dose) => isAnswerable(dose))) { stopRinging(); setPhase("already"); }
      else setPhase("ask");
    }).catch(() => setPhase("ask"));
    return () => { clearTimeout(autoStop); loop.stop(); stopRinging(); setActiveAlarm(null); };
  }, [player, pulse, ringing, slot, stopRinging]);

  const answerable = doses.filter((dose) => isAnswerable(dose));

  const taken = useCallback(async () => {
    stopRinging();
    if (!answerable.length) { setPhase("already"); return; }
    setPhase("saving");
    try {
      const result = await sendResponses(answerable.map((dose) => ({ doseId: dose.id, type: "TAKEN", source: "APP" })));
      const refused = result.results.filter((item) => !item.ok);
      if (refused.length) throw new Error(refused.map((item) => !item.ok ? item.message : "").join("\n"));
      haptic.success();
      setMessage(result.queued ? "Pas de réseau : la réponse partira dès le retour de la connexion." : null);
      setPhase("done");
      void fetchPlanning().then((planning) => { updateDoseBadge(planning.doses); return rescheduleDoseAlarms(planning.doses); }).catch(() => undefined);
      setTimeout(() => router.replace("/(tabs)/(accueil)"), DONE_DELAY_MS);
    } catch (cause) {
      haptic.error();
      setMessage(cause instanceof Error ? cause.message : "Impossible d’enregistrer la prise. Réessayez.");
      setPhase("error");
      setSliderKey((key) => key + 1);
    }
  }, [answerable, stopRinging]);

  const notTaken = useCallback(() => {
    stopRinging();
    haptic.warning();
    router.replace({ pathname: "/dose-response", params: { slot, action: "not_taken" } });
  }, [slot, stopRinging]);

  const answerOneByOne = () => {
    stopRinging();
    router.replace({ pathname: "/dose-response", params: { slot, action: "open" } });
  };

  async function snooze() {
    stopRinging();
    haptic.tap();
    const doseIds = (answerable.length ? answerable : doses).map((dose) => dose.id);
    await scheduleSnooze({ kind: "dose", scheduledAt: slot, doseIds, snoozeCount: snoozes });
    if (doseIds.length) void sendResponses(doseIds.map((doseId) => ({ doseId, type: "SNOOZED", source: "APP" }))).catch(() => undefined);
    router.back();
  }

  const close = () => router.canGoBack() ? router.back() : router.replace("/(tabs)/(accueil)");
  const time = doses[0]?.localTime ?? new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" }).format(new Date(slot));
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] });
  const halo = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0] });
  const finished = phase === "done" || phase === "already";

  return (
    <SafeAreaView className="flex-1 bg-[#042824]">
      <View className="flex-1 items-center justify-between px-6 pb-6 pt-10">
        <View className="items-center">
          <Text className="text-[13px] font-semibold uppercase tracking-[2px] text-[#8fd6bf]">Alarme de prise</Text>
          <Text className="mt-2 text-[80px] font-extralight text-white" style={{ fontVariant: ["tabular-nums"] }}>{time}</Text>
          <Text className="mt-1 text-[17px] text-[#cfe9df]">
            {phase === "done" ? "Prise enregistrée" : phase === "already" ? "Cette prise est déjà renseignée" : "C’est l’heure de votre traitement"}
          </Text>
        </View>

        <View className="items-center justify-center">
          {finished ? (
            <View className="h-[140px] w-[140px] items-center justify-center rounded-full bg-[#12805c]">
              <Icon name={{ ios: "checkmark", android: "check", web: "check" }} size={64} color="#ffffff" />
            </View>
          ) : (
            <>
              <Animated.View style={{ position: "absolute", width: 200, height: 200, borderRadius: 100, backgroundColor: "#8fd6bf", opacity: halo, transform: [{ scale }] }} />
              <Animated.View style={{ transform: [{ scale }] }} className="h-[140px] w-[140px] items-center justify-center rounded-full bg-[#0a7a6a]">
                <Icon name={{ ios: "pills.fill", android: "medication", web: "medication" }} size={60} color="#ffffff" />
              </Animated.View>
            </>
          )}
          <View className="mt-8 items-center gap-1">
            {doses.map((dose) => <Text key={dose.id} className="text-[16px] font-semibold text-white">{dose.medication.brandName} <Text className="font-normal text-[#a8d8c8]">· {dose.doseQuantity} {dose.doseUnit}</Text></Text>)}
          </View>
          {message ? <Text accessibilityRole="alert" className={`mt-4 max-w-[340px] text-center text-[14px] ${phase === "error" ? "text-[#ffb4a8]" : "text-[#cfe9df]"}`}>{message}</Text> : null}
        </View>

        <View className="w-full max-w-[420px] gap-4">
          {finished ? (
            phase === "already" ? (
              <Pressable accessibilityRole="button" onPress={close} className="min-h-[52px] items-center justify-center rounded-[20px] bg-white active:opacity-80">
                <Text className="text-[16px] font-semibold text-[#075a51]">Fermer</Text>
              </Pressable>
            ) : null
          ) : (
            <>
              <SlideToAnswer key={sliderKey} disabled={phase !== "ask" && phase !== "error"} onTaken={() => void taken()} onNotTaken={notTaken} />
              {answerable.length > 1 && (phase === "ask" || phase === "error") ? (
                <Pressable accessibilityRole="button" onPress={answerOneByOne} className="min-h-[44px] items-center justify-center">
                  <Text className="text-[15px] font-semibold text-[#cfe9df] underline">Répondre médicament par médicament</Text>
                </Pressable>
              ) : null}
              {snoozes < 3 && (phase === "ask" || phase === "error") ? (
                <Pressable accessibilityRole="button" onPress={() => void snooze()} className="min-h-[52px] items-center justify-center rounded-[20px] border border-white/25 active:bg-white/10">
                  <Text className="text-[16px] font-semibold text-white">Rappeler dans 10 min</Text>
                </Pressable>
              ) : null}
            </>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

/**
 * Curseur à deux sens : le rond part du centre. À droite « Pris » (enregistré tout de suite), à gauche « Pas pris »
 * (ouvre le choix du motif). Il faut le pousser presque jusqu'au bout ; sinon il revient au centre.
 */
function SlideToAnswer({ disabled, onTaken, onNotTaken }: { disabled: boolean; onTaken: () => void; onNotTaken: () => void }) {
  const [x] = useState(() => new Animated.Value(0));
  const [width, setWidth] = useState(0);
  const [done, setDone] = useState(false);
  // Course possible de chaque côté, depuis le centre.
  const half = Math.max(0, (width - KNOB - 8) / 2);

  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !disabled,
    onMoveShouldSetPanResponder: () => !disabled,
    onPanResponderGrant: () => haptic.select(),
    onPanResponderMove: (_, gesture) => x.setValue(Math.min(Math.max(-half, gesture.dx), half)),
    onPanResponderRelease: (_, gesture) => {
      if (!done && half > 0 && Math.abs(gesture.dx) >= half * 0.85) {
        setDone(true);
        const right = gesture.dx > 0;
        Animated.timing(x, { toValue: right ? half : -half, duration: 120, useNativeDriver: true }).start(right ? onTaken : onNotTaken);
      } else {
        Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 8 }).start();
      }
    },
    onPanResponderTerminate: () => Animated.spring(x, { toValue: 0, useNativeDriver: true }).start(),
  }), [disabled, done, half, onNotTaken, onTaken, x]);

  const leftOpacity = half ? x.interpolate({ inputRange: [-half, 0, half * 0.5], outputRange: [1, 1, 0], extrapolate: "clamp" }) : 1;
  const rightOpacity = half ? x.interpolate({ inputRange: [-half * 0.5, 0, half], outputRange: [0, 1, 1], extrapolate: "clamp" }) : 1;
  const takenTint = half ? x.interpolate({ inputRange: [0, half], outputRange: [0, 0.55], extrapolate: "clamp" }) : 0;
  const notTakenTint = half ? x.interpolate({ inputRange: [-half, 0], outputRange: [0.55, 0], extrapolate: "clamp" }) : 0;

  return (
    <View
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Glisser à droite si vous avez pris votre traitement, à gauche sinon"
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: "taken", label: "J’ai pris mon traitement" }, { name: "notTaken", label: "Je ne l’ai pas pris" }]}
      onAccessibilityAction={(event) => {
        if (disabled || done) return;
        setDone(true);
        if (event.nativeEvent.actionName === "taken") onTaken(); else onNotTaken();
      }}
      className="h-[76px] items-center justify-center overflow-hidden rounded-[38px] bg-white/15 p-1"
      style={{ opacity: disabled ? 0.6 : 1 }}
    >
      <Animated.View pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, backgroundColor: "#12805c", opacity: takenTint }} />
      <Animated.View pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, backgroundColor: "#c2410c", opacity: notTakenTint }} />
      <Animated.Text style={{ opacity: leftOpacity, position: "absolute", left: 22 }} className="text-[16px] font-semibold text-[#ffd7b5]">‹‹ Pas pris</Animated.Text>
      <Animated.Text style={{ opacity: rightOpacity, position: "absolute", right: 22 }} className="text-[16px] font-semibold text-[#b8f0d6]">Pris ››</Animated.Text>
      <Animated.View {...responder.panHandlers} style={{ transform: [{ translateX: x }], width: KNOB, height: KNOB }} className="items-center justify-center rounded-full bg-white">
        <Icon name={{ ios: "pills.fill", android: "medication", web: "medication" }} size={26} color="#075a51" />
      </Animated.View>
    </View>
  );
}
