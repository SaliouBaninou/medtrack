import { Redirect } from "expo-router";

export default function IndexScreen() {
  // Don't block the first screen on the network session check. The root layout
  // redirects signed-in users once Better Auth has loaded their session.
  return <Redirect href="/welcome" />;
}
