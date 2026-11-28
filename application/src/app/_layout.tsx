import { useEffect } from "react";
import { router, Stack, useSegments } from "expo-router";
import { authClient } from "../lib/auth-client";
import { ApiError, getApi } from "../lib/api";
import { useDoseNotifications } from "../lib/use-dose-notifications";
import { colors } from "../components/ui/theme";
import { useOrientationPolicy } from "../components/ui/responsive";
import "../../global.css";

export default function RootLayout() {
  const { data: session, isPending } = authClient.useSession();
  const segments = useSegments();
  const isAuthRoute = segments[0] === "auth";
  const isTabsRoute = segments[0] === "(tabs)";
  const isWelcomeRoute = segments[0] === "welcome";
  const isPatientProfileRoute = segments[0] === "patient-profile";
  const isConsentRoute = segments[0] === "consent";
  // Écrans ouverts par-dessus les onglets (réponse à une prise, alarme) : la vérification de session ne doit pas les fermer.
  const isPatientOverlayRoute = segments[0] === "dose-response" || segments[0] === "alarm" || segments[0] === "side-effect" || segments[0] === "delete-account" || segments[0] === "other-intakes";
  const userId = session?.user.id;
  const userRole = (session?.user as { role?: string | null } | undefined)?.role ?? "";
  const isPatientUser = userRole.split(",").map((role) => role.trim()).includes("patient");

  // Téléphone en portrait ; tablette libre de tourner.
  useOrientationPolicy();

  // Alarmes de prise : actives seulement pour un patient connecté.
  useDoseNotifications(userId && isPatientUser ? userId : null, isPending);

  useEffect(() => {
    if (isPending) return;

    if (!userId) {
      if (isTabsRoute || isPatientProfileRoute || isConsentRoute) router.replace("/welcome");
      return;
    }

    const isPatient = userRole.split(",").map((role) => role.trim()).includes("patient");
    if (!isPatient) {
      if (isAuthRoute || isWelcomeRoute || isPatientProfileRoute) router.replace("/(tabs)/(accueil)");
      return;
    }

    // Let email verification finish before enforcing the patient profile.
    if (isAuthRoute) return;

    let isCurrent = true;
    void getApi<{ patient: { id: string }; consentRequired?: boolean }>("patients/me")
      .then(({ consentRequired }) => {
        if (!isCurrent) return;
        // Consentement au suivi absent ou texte mis à jour (F39) : rien d'autre n'est accessible avant l'accord.
        if (consentRequired) {
          if (!isConsentRoute) router.replace("/consent");
          return;
        }
        if (isConsentRoute || isPatientProfileRoute || isWelcomeRoute || (!isTabsRoute && !isPatientOverlayRoute)) {
          router.replace("/(tabs)/(accueil)");
        }
      })
      .catch((error: unknown) => {
        if (!isCurrent) return;
        // Seul un « profil absent » confirmé par le backend mène au formulaire : un 404 de ngrok (serveur arrêté) ne doit pas.
        if (error instanceof ApiError && error.code === "PATIENT_PROFILE_MISSING") {
          if (!isPatientProfileRoute) router.replace("/patient-profile");
        } else if (isWelcomeRoute) {
          router.replace("/(tabs)/(accueil)");
        }
      });

    return () => {
      isCurrent = false;
    };
  }, [isAuthRoute, isConsentRoute, isPatientOverlayRoute, isPatientProfileRoute, isPending, isTabsRoute, isWelcomeRoute, userId, userRole]);

  return (
    <Stack screenOptions={{ headerShown: false }}>
      {/* Feuille native (glissable, avec poignée sur iOS) pour répondre à une prise. */}
      <Stack.Screen
        name="dose-response"
        options={{ presentation: "formSheet", sheetAllowedDetents: [0.75, 1], sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: { backgroundColor: colors.background } }}
      />
      <Stack.Screen
        name="side-effect"
        options={{ presentation: "formSheet", sheetAllowedDetents: [0.9, 1], sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: { backgroundColor: colors.background } }}
      />
      <Stack.Screen
        name="other-intakes"
        options={{ presentation: "formSheet", sheetAllowedDetents: [0.9, 1], sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: { backgroundColor: colors.background } }}
      />
      <Stack.Screen
        name="delete-account"
        options={{ presentation: "formSheet", sheetAllowedDetents: [1], sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: { backgroundColor: colors.background } }}
      />
      {/* Alarme plein écran : ne se ferme qu'en glissant le curseur (pas de geste de retour). */}
      <Stack.Screen name="alarm" options={{ presentation: "fullScreenModal", gestureEnabled: false, animation: "fade" }} />
    </Stack>
  );
}
