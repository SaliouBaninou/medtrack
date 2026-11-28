import { useEffect, useState } from "react"

/** Heure courante, rafraîchie régulièrement (par défaut chaque minute) : évite d'appeler Date.now() pendant le rendu. */
export function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}
