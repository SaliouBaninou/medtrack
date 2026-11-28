import { Platform } from "react-native";
import { Tabs } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { AndroidTabBar, type TabItem } from "../../components/android-tab-bar";
import { colors } from "../../components/ui/theme";
import { useDoseBadge } from "../../lib/dose-badge";

/**
 * Onglets du patient.
 * - iOS : barre native (Liquid Glass sur iOS 26).
 * - Android : barre MedTrack sur mesure (carte flottante, pastille animée), voir AndroidTabBar.
 */
export default function TabLayout() {
  const pending = useDoseBadge();

  if (Platform.OS === "android") {
    const items: TabItem[] = [
      { name: "(accueil)", label: "Accueil", icon: { ios: "house.fill", android: "home", web: "home" } },
      { name: "traitement", label: "Traitement", icon: { ios: "pills.fill", android: "medication", web: "medication" }, badge: pending },
      { name: "dossier", label: "Dossier", icon: { ios: "doc.text.fill", android: "folder_shared", web: "folder_shared" } },
      { name: "allergies", label: "Allergies", icon: { ios: "allergens.fill", android: "medical_services", web: "medical_services" } },
      { name: "profil", label: "Profil", icon: { ios: "person.crop.circle.fill", android: "account_circle", web: "account_circle" } },
    ];
    return (
      <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }} tabBar={(props) => <AndroidTabBar {...props} items={items} />}>
        {items.map((item) => <Tabs.Screen key={item.name} name={item.name} options={{ title: item.label }} />)}
      </Tabs>
    );
  }

  return (
    <NativeTabs tintColor={colors.primary} indicatorColor={colors.primarySoft} minimizeBehavior="onScrollDown">
      <NativeTabs.Trigger name="(accueil)">
        <NativeTabs.Trigger.Icon sf={{ default: "house", selected: "house.fill" }} md="home" />
        <NativeTabs.Trigger.Label>Accueil</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="traitement">
        <NativeTabs.Trigger.Icon sf={{ default: "pills", selected: "pills.fill" }} md="medication" />
        <NativeTabs.Trigger.Label>Traitement</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Badge hidden={pending === 0}>{String(pending)}</NativeTabs.Trigger.Badge>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="dossier">
        <NativeTabs.Trigger.Icon sf={{ default: "doc.text", selected: "doc.text.fill" }} md="folder_shared" />
        <NativeTabs.Trigger.Label>Dossier</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="allergies">
        <NativeTabs.Trigger.Icon sf={{ default: "allergens", selected: "allergens.fill" }} md="medical_services" />
        <NativeTabs.Trigger.Label>Allergies</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="profil">
        <NativeTabs.Trigger.Icon sf={{ default: "person.crop.circle", selected: "person.crop.circle.fill" }} md="account_circle" />
        <NativeTabs.Trigger.Label>Profil</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
