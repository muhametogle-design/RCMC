import { useEffect, useState } from 'react';
import { getRuntimeHealth } from './dbStatus.js';

let cached: boolean | null = null;
let inflight: Promise<boolean> | null = null;

/**
 * True only when the server reports DEMO mode. Defaults to false so a hardened deployment
 * never flashes demo indicators; development shows the banner once health returns.
 */
export function useDemoMode(): boolean {
  const [demoMode, setDemoMode] = useState<boolean>(cached ?? false);
  useEffect(() => {
    let cancelled = false;
    if (cached !== null) {
      setDemoMode(cached);
      return () => {
        cancelled = true;
      };
    }
    inflight ??= getRuntimeHealth().then((health) => {
      cached = health.demoMode;
      inflight = null;
      return cached;
    });
    void inflight.then((value) => {
      if (!cancelled) setDemoMode(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return demoMode;
}
