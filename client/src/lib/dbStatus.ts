/** Real reachability check against the API health endpoint (PostgreSQL-backed). */
export interface RuntimeHealth {
  online: boolean;
  demoMode: boolean;
}

export async function getRuntimeHealth(): Promise<RuntimeHealth> {
  try {
    const res = await fetch('/api/v1/health', { credentials: 'include' });
    if (!res.ok) return { online: false, demoMode: false };
    const data = (await res.json()) as { status?: string; demo_data?: boolean };
    return { online: data.status === 'ok', demoMode: data.demo_data === true };
  } catch {
    return { online: false, demoMode: false };
  }
}

export async function checkDatabaseHealth(): Promise<boolean> {
  return (await getRuntimeHealth()).online;
}
