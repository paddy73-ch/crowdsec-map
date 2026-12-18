import { useEffect, useState } from "react";

// Polls /api/bouncers. Reusable wherever the bouncer status is shown.
export function useBouncers(intervalSeconds = 60) {
  const [bouncers, setBouncers] = useState(null);
  useEffect(() => {
    let cancelled = false;
    const load = () => fetch("/api/bouncers")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => { if (!cancelled && payload) setBouncers(payload); })
      .catch(() => {});
    load();
    const interval = window.setInterval(load, intervalSeconds * 1000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [intervalSeconds]);
  return bouncers;
}
