/** Real reachability check against the API health endpoint (PostgreSQL-backed). */
export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    const res = await fetch('/api/v1/health', { credentials: 'include' });
    if (!res.ok) return false;
    const data = (await res.json()) as { status?: string };
    return data.status === 'ok';
  } catch {
    return false;
  }
}
