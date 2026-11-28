import { zodResolver } from "@hookform/resolvers/zod";
import { Link, router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { clsx } from "clsx";
import { GoogleIcon } from "./icons/GoogleIcon";
import { Controller, useForm } from "react-hook-form";
import { useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { z } from "zod";
import { authBaseURL, authClient } from "../lib/auth-client";

type AuthKind = "login" | "signup" | "forgot" | "otp" | "reset";

const authFormSchema = z
  .object({
    kind: z.enum(["login", "signup", "forgot", "otp", "reset"]),
    username: z.string(),
    email: z.string(),
    password: z.string(),
    confirmPassword: z.string(),
    otp: z.string(),
  })
  .superRefine((data, context) => {
    const addError = (path: keyof typeof data, message: string) =>
      context.addIssue({ code: "custom", path: [path], message });
    const emailValid = z.email().safeParse(data.email.trim()).success;

    if (["login", "signup", "forgot", "reset"].includes(data.kind) && !emailValid) {
      addError("email", "Saisissez une adresse e-mail valide.");
    }
    if (data.kind === "signup" && data.username.trim().length < 2) {
      addError("username", "Le nom utilisateur doit contenir au moins 2 caractères.");
    }
    if (["login", "signup", "reset"].includes(data.kind) && data.password.length < 8) {
      addError("password", "Le mot de passe doit contenir au moins 8 caractères.");
    }
    if (["signup", "reset"].includes(data.kind) && data.password !== data.confirmPassword) {
      addError("confirmPassword", "Les mots de passe ne correspondent pas.");
    }
    if (data.kind === "otp" && !/^\d{6}$/.test(data.otp)) {
      addError("otp", "Saisissez le code à 6 chiffres.");
    }
  });

type AuthFormData = z.infer<typeof authFormSchema>;

function getAuthErrorMessage(error: unknown, fallback: string) {
  const message = error instanceof Error
    ? error.message
    : error && typeof error === "object" && "message" in error && typeof error.message === "string"
      ? error.message
      : "";
  if (/network|fetch|timeout|timed out|abort/i.test(message)) {
    const endpoint = __DEV__ ? ` (${authBaseURL})` : "";
    return `Impossible de joindre le serveur MedTrack${endpoint}. Vérifiez que le backend fonctionne et que l’adresse du serveur est accessible depuis cet appareil.`;
  }
  return message || fallback;
}

const copy = {
  login: {
    title: "Connexion",
    description: "Connectez-vous avec votre e-mail et votre mot de passe.",
    button: "Se connecter",
    footer: "Vous n’avez pas encore de compte ?",
    footerAction: "Créer un compte",
    footerRoute: "/auth/sign-up" as const,
  },
  signup: {
    title: "Créer votre compte",
    description: "Créez un compte pour commencer avec MedTrack.",
    button: "Créer mon compte",
    footer: "Vous avez déjà un compte ?",
    footerAction: "Se connecter",
    footerRoute: "/auth/sign-in" as const,
  },
  forgot: {
    title: "Mot de passe oublié ?",
    description: "Indiquez l’adresse e-mail associée à votre compte pour recevoir un code de vérification.",
    button: "Envoyer le code",
    footer: "Vous vous souvenez de votre mot de passe ?",
    footerAction: "Se connecter",
    footerRoute: "/auth/sign-in" as const,
  },
  otp: {
    title: "Vérifiez votre adresse",
    description: "Saisissez le code à 6 chiffres envoyé à votre adresse e-mail.",
    button: "Confirmer le code",
    footer: "Vous n’avez pas reçu de code ?",
    footerAction: "Renvoyer",
    footerRoute: "/auth/otp" as const,
  },
  reset: {
    title: "Choisissez un nouveau mot de passe",
    description: "Créez un mot de passe sûr pour retrouver l’accès à votre espace MedTrack.",
    button: "Enregistrer le mot de passe",
    footer: "Vous préférez recommencer ?",
    footerAction: "Retour à la connexion",
    footerRoute: "/auth/sign-in" as const,
  },
};

type FieldName = "username" | "email" | "password" | "confirmPassword" | "otp";

function FormField({
  control,
  name,
  label,
  placeholder,
  secureTextEntry,
  secureVisible,
  onToggleSecure,
  keyboardType,
  autoCapitalize = "none",
  maxLength,
}: {
  control: ReturnType<typeof useForm<AuthFormData>>["control"];
  name: FieldName;
  label: string;
  placeholder: string;
  secureTextEntry?: boolean;
  secureVisible?: boolean;
  onToggleSecure?: () => void;
  keyboardType?: "default" | "email-address" | "number-pad";
  autoCapitalize?: "none" | "words";
  maxLength?: number;
}) {
  const [focused, setFocused] = useState(false);

  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <View className="gap-2">
          <Text className="text-xs font-medium text-slate-500">{label}</Text>
          <View
            className={clsx(
              "min-h-[54px] flex-row items-center rounded-[14px] border bg-[#f9fbfa] px-3.5",
              focused ? "border-[1.5px] border-[#0a7a6a] bg-white" : "border-[#e5ece8]",
              fieldState.error && "border-red-500",
            )}
          >
            <TextInput
              className={clsx(
                "min-h-[50px] flex-1 py-0 text-[15px] text-medtrack-900",
                name === "otp" && "text-center text-xl font-bold tracking-[9px]",
              )}
              placeholder={placeholder}
              placeholderTextColor="#9aa9a5"
              secureTextEntry={secureTextEntry && !secureVisible}
              keyboardType={keyboardType}
              autoCapitalize={autoCapitalize}
              autoCorrect={false}
              autoComplete={name === "otp" ? "one-time-code" : undefined}
              maxLength={maxLength}
              value={field.value}
              onChangeText={field.onChange}
              onFocus={() => setFocused(true)}
              onBlur={() => {
                setFocused(false);
                field.onBlur();
              }}
            />
            {onToggleSecure && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={secureVisible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                onPress={onToggleSecure}
                hitSlop={12}
              >
                <SymbolView
                  name={{
                    ios: secureVisible ? "eye.slash" : "eye",
                    android: secureVisible ? "visibility_off" : "visibility",
                    web: secureVisible ? "visibility_off" : "visibility",
                  }}
                  size={19}
                  tintColor="#9aa9b5"
                />
              </Pressable>
            )}
          </View>
          {fieldState.error && <Text className="text-xs leading-[17px] text-red-600">{fieldState.error.message}</Text>}
        </View>
      )}
    />
  );
}

export function AuthScreen({ kind }: { kind: AuthKind }) {
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSocialSubmitting, setIsSocialSubmitting] = useState(false);
  const params = useLocalSearchParams<{ email?: string; purpose?: string; otp?: string }>();
  const routeEmail = typeof params.email === "string" ? params.email : "";
  const otpPurpose = params.purpose === "reset" ? "reset" : "verify";
  const content = copy[kind];
  const isOtp = kind === "otp";
  const form = useForm<AuthFormData>({
    resolver: zodResolver(authFormSchema),
    defaultValues: {
      kind,
      username: "",
      email: routeEmail,
      password: "",
      confirmPassword: "",
      otp: "",
    },
  });

  async function continueFlow(values: AuthFormData) {
    setSubmitError(null);
    try {
      if (kind === "login") {
        const { error } = await authClient.signIn.email({
          email: values.email.trim().toLowerCase(),
          password: values.password,
        });
        if (error) {
          setSubmitError(getAuthErrorMessage(error, "Connexion impossible. Vérifiez vos identifiants."));
          return;
        }
        router.replace("/");
        return;
      }

      if (kind === "signup") {
        const email = values.email.trim().toLowerCase();
        const { error } = await authClient.signUp.email({
          email,
          password: values.password,
          name: values.username.trim(),
        });
        if (error) {
          setSubmitError(getAuthErrorMessage(error, "Inscription impossible. Réessayez."));
          return;
        }
        router.push({ pathname: "/auth/otp", params: { email, purpose: "verify" } });
        return;
      }

      if (kind === "forgot") {
        const email = values.email.trim().toLowerCase();
        const { error } = await authClient.emailOtp.requestPasswordReset({ email });
        if (error) {
          setSubmitError(getAuthErrorMessage(error, "La demande de réinitialisation a échoué."));
          return;
        }
        router.push({ pathname: "/auth/otp", params: { email, purpose: "reset" } });
        return;
      }

      if (kind === "otp") {
        if (!routeEmail) {
          setSubmitError("L’adresse e-mail manque. Recommencez depuis l’écran de récupération ou d’inscription.");
          return;
        }
        if (otpPurpose === "reset") {
          router.push({ pathname: "/auth/reset-password", params: { email: routeEmail, otp: values.otp } });
          return;
        }
        const { error } = await authClient.emailOtp.verifyEmail({ email: routeEmail, otp: values.otp });
        if (error) {
          setSubmitError(getAuthErrorMessage(error, "Le code de vérification est invalide."));
          return;
        }
        router.replace({ pathname: "/auth/sign-in", params: { email: routeEmail } });
        return;
      }

      if (kind === "reset") {
        const email = values.email.trim().toLowerCase();
        const otp = typeof params.otp === "string" ? params.otp : "";
        if (!otp) {
          setSubmitError("Le code de vérification manque. Recommencez la récupération du mot de passe.");
          return;
        }
        const { error } = await authClient.emailOtp.resetPassword({ email, otp, password: values.password });
        if (error) {
          setSubmitError(getAuthErrorMessage(error, "La réinitialisation du mot de passe a échoué."));
          return;
        }
        router.replace({ pathname: "/auth/sign-in", params: { email } });
      }
    } catch (error) {
      setSubmitError(getAuthErrorMessage(error, "La demande n’a pas pu aboutir. Réessayez."));
    }
  }

  const submit = form.handleSubmit(continueFlow);

  async function signInWithGoogle() {
    setSubmitError(null);
    setIsSocialSubmitting(true);
    try {
      const { error } = await authClient.signIn.social({ provider: "google", callbackURL: "/" });
      if (error) {
        setSubmitError(getAuthErrorMessage(error, "La connexion Google est indisponible."));
        return;
      }
      router.replace("/");
    } catch (error) {
      setSubmitError(getAuthErrorMessage(error, "La connexion Google n’a pas pu aboutir."));
    } finally {
      setIsSocialSubmitting(false);
    }
  }

  async function resendOtp() {
    if (!routeEmail) return;
    setSubmitError(null);
    try {
      const result = otpPurpose === "reset"
        ? await authClient.emailOtp.requestPasswordReset({ email: routeEmail })
        : await authClient.emailOtp.sendVerificationOtp({ email: routeEmail, type: "email-verification" });
      if (result.error) setSubmitError(getAuthErrorMessage(result.error, "Le code n’a pas pu être renvoyé."));
    } catch (error) {
      setSubmitError(getAuthErrorMessage(error, "Le code n’a pas pu être renvoyé."));
    }
  }

  return (
    <SafeAreaView className="flex-1 bg-white">
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          className="flex-1"
          contentContainerClassName="grow px-6 pb-6 pt-4"
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        >
          <View className="w-full max-w-[440px] flex-1 self-center">
            {kind === "signup" ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Retour à la connexion"
                onPress={() => router.back()}
                className="mt-3 h-8 w-9 justify-center"
              >
                <SymbolView name={{ ios: "arrow.left", android: "arrow_back", web: "arrow_back" }} size={22} tintColor="#243a35" />
              </Pressable>
            ) : (
              <Link href="/" asChild>
                <Pressable className="mb-8 mt-1 self-start">
                  <Image source={require("../../assets/images/medtrack-lockup.png")} className="h-10 w-40" resizeMode="contain" />
                </Pressable>
              </Link>
            )}

            <View className="mt-8">
              <Text className="text-[28px] font-extrabold leading-[34px] tracking-[-0.7px] text-slate-900">{content.title}</Text>
              <Text className="mt-2 text-[13px] leading-5 text-slate-500">{content.description}</Text>
              {isOtp && routeEmail && (
                <Text className="mt-2 text-sm font-semibold text-medtrack-700">Code envoyé à {routeEmail}</Text>
              )}
            </View>

            <View className="mt-7 gap-4">
              {kind === "signup" && (
                <FormField control={form.control} name="username" label="Nom utilisateur" placeholder="Votre nom" autoCapitalize="words" />
              )}
              {!isOtp && (
                <FormField control={form.control} name="email" label="Adresse e-mail" placeholder="vous@exemple.com" keyboardType="email-address" />
              )}
              {isOtp && (
                <FormField control={form.control} name="otp" label="Code de vérification" placeholder="000000" keyboardType="number-pad" maxLength={6} />
              )}
              {(kind === "login" || kind === "signup" || kind === "reset") && (
                <FormField
                  control={form.control}
                  name="password"
                  label={kind === "reset" ? "Nouveau mot de passe" : "Mot de passe"}
                  placeholder="8 caractères minimum"
                  secureTextEntry
                  secureVisible={showPassword}
                  onToggleSecure={() => setShowPassword((shown) => !shown)}
                />
              )}
              {(kind === "signup" || kind === "reset") && (
                <FormField
                  control={form.control}
                  name="confirmPassword"
                  label="Confirmer le mot de passe"
                  placeholder="Saisissez-le à nouveau"
                  secureTextEntry
                  secureVisible={showConfirmation}
                  onToggleSecure={() => setShowConfirmation((shown) => !shown)}
                />
              )}
              {kind === "login" && (
                <Link href="/auth/forgot-password" className="mt-[-4px] self-end text-xs font-bold text-medtrack-500">
                  Mot de passe oublié ?
                </Link>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={kind === "login" ? "Connexion" : kind === "signup" ? "S’inscrire" : content.button}
                onPress={() => void submit()}
                disabled={form.formState.isSubmitting}
                className="mt-2 min-h-[56px] w-full items-center justify-center rounded-[16px] border border-medtrack-800 bg-medtrack-600 active:scale-[0.98] active:bg-medtrack-700 disabled:opacity-60"
              >
                <Text className="self-stretch text-center text-base font-extrabold text-white">
                  {form.formState.isSubmitting ? "Patientez…" : kind === "login" ? "Connexion" : kind === "signup" ? "S’inscrire" : content.button}
                </Text>
              </Pressable>
            </View>

            {submitError && (
              <View accessibilityRole="alert" className="mt-4 rounded-[16px] border border-red-100 bg-red-50/80 px-3.5 py-3">
                <Text className="text-sm leading-5 text-red-700">{submitError}</Text>
              </View>
            )}

            {(kind === "login" || kind === "signup") && (
              <>
                <View className="mt-6 flex-row items-center gap-3">
                  <View className="h-px flex-1 bg-slate-200" />
                  <Text className="text-[11px] font-bold tracking-[1.5px] text-slate-500">OU CONTINUER AVEC</Text>
                  <View className="h-px flex-1 bg-slate-200" />
                </View>
                <Pressable accessibilityRole="button" disabled={isSocialSubmitting} style={Platform.OS === "android" ? { elevation: 1 } : undefined} className="mt-3 min-h-[54px] items-center justify-center rounded-[16px] border border-slate-200 bg-white active:scale-[0.98] active:bg-slate-50 disabled:opacity-60" onPress={() => void signInWithGoogle()}>
                  <View className="flex-row items-center justify-center gap-2.5">
                    <View className="h-[22px] w-5 items-center justify-center">
                      <GoogleIcon width={20} height={20} />
                    </View>
                    <Text className="text-sm font-bold text-slate-700">{isSocialSubmitting ? "Connexion…" : "Continuer avec Google"}</Text>
                  </View>
                </Pressable>
              </>
            )}

            {(kind === "forgot" || kind === "reset") && (
              <View className="mt-4 flex-row items-center gap-2 rounded-xl bg-medtrack-50 p-3">
                <SymbolView name={{ ios: "shield.lefthalf.filled", android: "shield", web: "shield" }} size={16} tintColor="#0b776a" />
                <Text className="flex-1 text-xs leading-[18px] text-[#42635a]">
                  {kind === "forgot" ? "Le code est à usage unique et valable pendant 10 minutes." : "Choisissez au moins 8 caractères. Le code ne peut être utilisé qu’une seule fois."}
                </Text>
              </View>
            )}

            {isOtp && <Text className="mt-3 text-center text-xs text-slate-500">Le code expire après 10 minutes.</Text>}

            <View className="mt-14 items-center gap-1">
              <Text className="text-center text-xs text-slate-500">{kind === "login" ? "Vous n’avez pas encore de compte ?" : content.footer}</Text>
              {isOtp ? (
                <Pressable onPress={() => void resendOtp()}>
                  <Text className="text-[13px] font-extrabold text-medtrack-500">{content.footerAction}</Text>
                </Pressable>
              ) : (
                <Link href={content.footerRoute} className="text-[13px] font-extrabold text-medtrack-500">
                  {content.footerAction}
                </Link>
              )}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
