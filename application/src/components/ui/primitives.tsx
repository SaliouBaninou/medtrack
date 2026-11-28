import { useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo, ActivityIndicator, Animated, Platform, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { colors, tones, type Tone } from "./theme";
import { haptic } from "./haptics";
import { useResponsive } from "./responsive";

export type IconName = SymbolViewProps["name"];

/**
 * Écran défilant sous un en-tête natif. Sur iOS, `contentInsetAdjustmentBehavior="automatic"` est indispensable :
 * c'est lui qui fait passer le grand titre en titre compact au défilement.
 */
export function Screen({ children, refreshing, onRefresh }: { children: ReactNode; refreshing?: boolean; onRefresh?: () => void }) {
  // Téléphone : pleine largeur. Tablette : marges plus larges et contenu centré (voir useResponsive).
  const { gutter, maxWidth, isTablet } = useResponsive();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: isTablet ? 12 : 8, paddingBottom: 48 }}
      refreshControl={onRefresh ? <RefreshControl refreshing={Boolean(refreshing)} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} /> : undefined}
    >
      <View style={{ width: "100%", maxWidth, alignSelf: "center" }}>{children}</View>
    </ScrollView>
  );
}

export function Icon({ name, size = 18, color = colors.primary }: { name: IconName; size?: number; color?: string }) {
  return <SymbolView name={name} size={size} tintColor={color} />;
}

export function IconTile({ name, tone = "primary", size = 40 }: { name: IconName; tone?: Tone; size?: number }) {
  const palette = tones[tone];
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: palette.bg }} className="items-center justify-center">
      <Icon name={name} size={size * 0.45} color={palette.fg} />
    </View>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <View className={`rounded-[22px] bg-white p-4 ${className}`} style={[cardShadow, { borderWidth: 1, borderColor: "#f0f4f2" }]}>{children}</View>;
}

/** Ombre très légère, comme les cartes système. */
export const cardShadow = Platform.select({
  ios: { shadowColor: "#0b2e27", shadowOpacity: 0.08, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
  android: { elevation: 2 },
  default: {},
});

export function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <View className="mb-2 mt-7 flex-row items-end justify-between px-1">
      <Text className="text-[12px] font-bold uppercase tracking-[1px] text-[#5a7068]">{title}</Text>
      {action}
    </View>
  );
}

/** Liste groupée façon Réglages iOS / Material : rangées séparées par un filet, dans un bloc arrondi. */
export function ListGroup({ children, footer }: { children: ReactNode; footer?: string }) {
  return (
    <View>
      <View className="overflow-hidden rounded-[22px] bg-white" style={[cardShadow, { borderWidth: 1, borderColor: "#f0f4f2" }]}>{children}</View>
      {footer ? <Text className="mt-2 px-4 text-xs leading-[17px] text-[#5a7068]">{footer}</Text> : null}
    </View>
  );
}

export function ListRow({ icon, tone, title, subtitle, value, last, onPress, chevron, destructive }: {
  icon?: IconName; tone?: Tone; title: string; subtitle?: string | null; value?: ReactNode; last?: boolean;
  onPress?: () => void; chevron?: boolean; destructive?: boolean;
}) {
  const content = (
    <View className="min-h-[60px] flex-row items-center gap-3 pl-4">
      {icon ? <IconTile name={icon} tone={destructive ? "danger" : tone} size={34} /> : null}
      <View className={`flex-1 flex-row items-center gap-3 py-3 pr-4 ${last ? "" : "border-b border-[#e3ebe7]"}`}>
        <View className="flex-1">
          <Text className={`text-[15px] font-semibold ${destructive ? "text-[#b42318]" : "text-[#13302a]"}`}>{title}</Text>
          {subtitle ? <Text className="mt-0.5 text-[13px] leading-[18px] text-[#5a7068]">{subtitle}</Text> : null}
        </View>
        {typeof value === "string" ? <Text className="max-w-[55%] text-right text-[14px] text-[#5a7068]">{value}</Text> : value}
        {chevron ? <Icon name={{ ios: "chevron.right", android: "chevron_right", web: "chevron_right" }} size={13} color={colors.faint} /> : null}
      </View>
    </View>
  );
  if (!onPress) return content;
  return (
    <Pressable accessibilityRole="button" onPress={() => { haptic.tap(); onPress(); }} android_ripple={{ color: "#e2f3ec" }} className="active:bg-[#f2f6f4]">
      {content}
    </Pressable>
  );
}

export function Pill({ label, tone = "neutral" }: { label: string; tone?: Tone }) {
  const palette = tones[tone];
  return (
    <View style={{ backgroundColor: palette.bg }} className="rounded-full px-3 py-1">
      <Text style={{ color: palette.fg }} className="text-[11px] font-semibold">{label}</Text>
    </View>
  );
}

type ButtonVariant = "primary" | "secondary" | "destructive" | "plain";
const buttonStyles: Record<ButtonVariant, { box: string; text: string; spinner: string }> = {
  primary: { box: "bg-[#0a7a6a] active:bg-[#075a51]", text: "text-white", spinner: "#ffffff" },
  secondary: { box: "bg-[#e2f3ec] active:bg-[#cfe9df]", text: "text-[#075a51]", spinner: colors.primary },
  destructive: { box: "bg-[#fdecea] active:bg-[#f9d7d3]", text: "text-[#b42318]", spinner: colors.danger },
  plain: { box: "bg-transparent active:bg-[#e2f3ec]", text: "text-[#0a7a6a]", spinner: colors.primary },
};

const primaryButtonShadow = Platform.select({
  ios: { shadowColor: "#0a7a6a", shadowOpacity: 0.22, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } },
  android: { elevation: 3 },
  default: {},
});

export function Button({ title, onPress, variant = "primary", icon, loading, disabled, compact }: {
  title: string; onPress: () => void; variant?: ButtonVariant; icon?: IconName; loading?: boolean; disabled?: boolean; compact?: boolean;
}) {
  const style = buttonStyles[variant];
  const inactive = Boolean(disabled || loading);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: Boolean(loading) }}
      disabled={inactive}
      onPress={() => { haptic.tap(); onPress(); }}
      style={variant === "primary" && !inactive ? primaryButtonShadow : undefined}
      className={`flex-row items-center justify-center gap-2 rounded-[16px] px-4 active:scale-[0.98] ${compact ? "min-h-[40px]" : "min-h-[50px]"} ${style.box} ${inactive ? "opacity-50" : ""}`}
    >
      {loading ? <ActivityIndicator color={style.spinner} /> : icon ? <Icon name={icon} size={16} color={style.spinner} /> : null}
      <Text className={`text-[15px] font-bold ${style.text}`}>{title}</Text>
    </Pressable>
  );
}

export function Notice({ tone = "accent", icon, title, children, action }: { tone?: Tone; icon: IconName; title?: string; children: ReactNode; action?: ReactNode }) {
  const palette = tones[tone];
  return (
    <View style={{ backgroundColor: palette.bg }} className="rounded-[20px] p-4">
      <View className="flex-row gap-3">
        <Icon name={icon} size={20} color={palette.fg} />
        <View className="flex-1">
          {title ? <Text style={{ color: palette.fg }} className="text-[14px] font-bold">{title}</Text> : null}
          <Text style={{ color: palette.fg }} className={`text-[13px] leading-[18px] ${title ? "mt-0.5" : ""}`}>{children}</Text>
        </View>
      </View>
      {action ? <View className="mt-3">{action}</View> : null}
    </View>
  );
}

export function EmptyState({ icon, title, message, tone = "primary" }: { icon: IconName; title: string; message: string; tone?: Tone }) {
  return (
    <View className="items-center rounded-[24px] bg-white px-6 py-9" style={[cardShadow, { borderWidth: 1, borderColor: "#f0f4f2" }]}>
      <IconTile name={icon} tone={tone} size={64} />
      <Text className="mt-4 text-center text-[17px] font-bold text-[#13302a]">{title}</Text>
      <Text className="mt-1.5 text-center text-[14px] leading-5 text-[#5a7068]">{message}</Text>
    </View>
  );
}

/**
 * Chargement : des blocs à la forme du contenu (squelettes) plutôt qu'un simple indicateur.
 * Le libellé reste annoncé par les lecteurs d'écran ; l'animation s'arrête si l'utilisateur réduit les animations.
 */
export function LoadingState({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} className="mt-2 gap-3">
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} className="rounded-[22px] bg-white p-4" style={[cardShadow, { borderWidth: 1, borderColor: "#f0f4f2" }]}>
          <View className="flex-row items-center gap-3">
            <SkeletonBlock width={40} height={40} radius={12} />
            <View className="flex-1 gap-2"><SkeletonBlock width="60%" height={14} radius={10} /><SkeletonBlock width="85%" height={12} radius={10} /></View>
          </View>
        </View>
      ))}
      <Text className="text-center text-[13px] text-[#5a7068]">{label}</Text>
    </View>
  );
}

export function SkeletonBlock({ width, height, radius = 7 }: { width: number | `${number}%`; height: number; radius?: number }) {
  const [opacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!active || reduce) return;
      loop = Animated.loop(Animated.sequence([
        Animated.timing(opacity, { toValue: 0.45, duration: 750, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: 750, useNativeDriver: true }),
      ]));
      loop.start();
    });
    return () => { active = false; loop?.stop(); };
  }, [opacity]);
  return <Animated.View style={{ width, height, borderRadius: radius, backgroundColor: "#e3ebe7", opacity }} />;
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Card className="mt-2">
      <View className="flex-row items-center gap-3">
        <IconTile name={{ ios: "wifi.exclamationmark", android: "cloud_off", web: "cloud_off" }} tone="danger" />
        <View className="flex-1"><Text className="text-[15px] font-bold text-[#13302a]">Chargement impossible</Text><Text className="mt-0.5 text-[13px] text-[#5b6e67]">{message}</Text></View>
      </View>
      <View className="mt-4"><Button title="Réessayer" variant="secondary" onPress={onRetry} /></View>
    </Card>
  );
}
