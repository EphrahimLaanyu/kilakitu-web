const API_ORIGIN =
  process.env.NEXT_PUBLIC_API_ORIGIN || "http://localhost:8085";
const AUTH_BASE =
  process.env.NEXT_PUBLIC_AUTH_BASE || "/api/kilakitu/v1/auth";

export interface AuthUserInfo {
  email?: string;
  name?: string;
  firstname?: string;
  lastname?: string;
  phone?: string;
  role?: string;
  [key: string]: unknown;
}

export interface AuthSession {
  accessToken: string | null;
  refreshToken: string | null;
  user: AuthUserInfo | null;
  raw: unknown;
}

const ACCESS_KEY = "kilakitu_access_token";
const REFRESH_KEY = "kilakitu_refresh_token";
const USER_KEY = "kilakitu_auth_user";
const SESSION_KEY = "kilakitu_auth_raw";

function extractUser(obj: Record<string, unknown>): AuthUserInfo | null {
  if (obj.user && typeof obj.user === "object") {
    return obj.user as AuthUserInfo;
  }
  const email = typeof obj.email === "string" ? obj.email : undefined;
  const role = typeof obj.role === "string" ? obj.role : undefined;
  if (email || role) {
    return { email, role };
  }
  return null;
}

export function saveTokens(payload: unknown): AuthSession {
  const obj =
    payload && typeof payload === "object"
      ? (payload as Record<string, unknown>)
      : {};

  const access =
    (typeof obj.access_token === "string" && obj.access_token) ||
    (typeof obj.accessToken === "string" && obj.accessToken) ||
    (typeof obj.token === "string" && obj.token) ||
    null;

  const refresh =
    (typeof obj.refresh_token === "string" && obj.refresh_token) ||
    (typeof obj.refreshToken === "string" && obj.refreshToken) ||
    null;

  const user = extractUser(obj);

  if (typeof window !== "undefined") {
    if (access) {
      localStorage.setItem(ACCESS_KEY, access);
      localStorage.setItem("kilakitu_token", access);
    }
    if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    localStorage.setItem(SESSION_KEY, JSON.stringify(payload ?? {}));
  }

  return { accessToken: access, refreshToken: refresh, user, raw: payload };
}

export function getStoredTokens(): AuthSession {
  if (typeof window === "undefined") {
    return { accessToken: null, refreshToken: null, user: null, raw: null };
  }
  let raw: unknown = null;
  let user: AuthUserInfo | null = null;
  try {
    const savedRaw = localStorage.getItem(SESSION_KEY);
    if (savedRaw) raw = JSON.parse(savedRaw);
  } catch {
    raw = null;
  }
  try {
    const savedUser = localStorage.getItem(USER_KEY);
    if (savedUser) user = JSON.parse(savedUser) as AuthUserInfo;
  } catch {
    user = null;
  }
  return {
    accessToken: localStorage.getItem(ACCESS_KEY),
    refreshToken: localStorage.getItem(REFRESH_KEY),
    user,
    raw,
  };
}

export function clearStoredTokens() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem("kilakitu_token");
}

export async function callAuthEndpoint<T = unknown>(
  endpointPath: string,
  options: {
    method?: string;
    body?: unknown;
    query?: Record<string, string>;
    bearerToken?: string | null;
  } = {}
): Promise<{ status: number; data: T }> {
  const url = new URL(`${API_ORIGIN}${AUTH_BASE}${endpointPath}`);
  if (options.query) {
    Object.entries(options.query).forEach(([k, v]) => {
      if (v !== undefined && v !== "") url.searchParams.set(k, v);
    });
  }

  const headers: Record<string, string> = {
    Accept: "*/*",
  };

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (options.bearerToken) {
    headers["Authorization"] = `Bearer ${options.bearerToken}`;
  }

  const res = await fetch(url.toString(), {
    method: options.method || "POST",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = text;
  }

  if (!res.ok) {
    const errMsg =
      typeof parsed === "object" && parsed !== null
        ? ((parsed as Record<string, unknown>).message as string) ||
          ((parsed as Record<string, unknown>).error as string) ||
          JSON.stringify(parsed)
        : String(parsed || `HTTP ${res.status}`);
    throw new Error(`${res.status}: ${errMsg}`);
  }

  return { status: res.status, data: parsed as T };
}