import { expoClient } from "@better-auth/expo/client";
import { emailOTPClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import * as SecureStore from "expo-secure-store";

export const authBaseURL =
  process.env.EXPO_PUBLIC_BETTER_AUTH_URL ??
  "https://chimp-unlaced-consumer.ngrok-free.dev";

export const authClient = createAuthClient({
  baseURL: authBaseURL,
  fetchOptions: {
    timeout: 15_000,
  },
  plugins: [
    emailOTPClient(),
    expoClient({
      scheme: "medtrack",
      storagePrefix: "medtrack",
      storage: SecureStore,
    }),
  ],
});
