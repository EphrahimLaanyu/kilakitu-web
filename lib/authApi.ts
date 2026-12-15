export const API_ORIGIN = (
  process.env.NEXT_PUBLIC_API_ORIGIN || "http://localhost:8085"
).replace(/\/+$/, "");

export const AUTH_BASE = `/${(
  process.env.NEXT_PUBLIC_AUTH_BASE || "/api/kilakitu/v1/auth"
).replace(/^\/+|\/+$/g, "")}`;

export const AUTH_BASE_URL = `${API_ORIGIN}${AUTH_BASE}`;

export interface AuthSession {
  accessToken: string | null;
  refreshToken: string | null;
  raw: unknown;
}

export class AuthApiError extends Error {
  readonly status: number;
  readonly backendMessage: string;
  readonly data: unknown;

  constructor(status: number, backendMessage: string, data: unknown) {
    super(`HTTP ${status}: ${backendMessage}`);
    this.name = "AuthApiError";
    this.status = status;
    this.backendMessage = backendMessage;
    this.data = data;
  }
}

const ACCESS_KEY = "kilakitu_access_token";
const REFRESH_KEY = "kilakitu_refresh_token";
const SESSION_KEY = "kilakitu_auth_raw";

const ACCESS_TOKEN_KEYS = ["access_token", "accessToken", "token", "jwt"] as const;
const REFRESH_TOKEN_KEYS = ["refresh_token", "refreshToken"] as const;

const SERVER_SNAPSHOT: AuthSession = {
  accessToken: null,
  refreshToken: null,
  raw: null,
};

const listeners = new Set<() => void>();
let cachedSnapshotKey: string | null = null;
let cachedSnapshot: AuthSession = SERVER_SNAPSHOT;

function notifyTokenListeners(): void {
  listeners.forEach((listener) => listener());
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function pickNonEmptyString(
  record: Record<string, unknown>,
  keys: readonly string[]
): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
  }
  return null;
}

export function extractTokens(payload: unknown): {
  accessToken: string | null;
  refreshToken: string | null;
} {
  const root = asRecord(payload);
  if (!root) {
    return { accessToken: null, refreshToken: null };
  }

  const nestedData = asRecord(root.data);

  const accessToken =
    pickNonEmptyString(root, ACCESS_TOKEN_KEYS) ??
    (nestedData ? pickNonEmptyString(nestedData, ACCESS_TOKEN_KEYS) : null);

  const refreshToken =
    pickNonEmptyString(root, REFRESH_TOKEN_KEYS) ??
    (nestedData ? pickNonEmptyString(nestedData, REFRESH_TOKEN_KEYS) : null);

  return { accessToken, refreshToken };
}

export function extractResponseMessage(payload: unknown): string | null {
  if (typeof payload === "string" && payload.trim().length > 0) {
    return payload.trim();
  }

  const root = asRecord(payload);
  if (!root) return null;

  const direct = pickNonEmptyString(root, [
    "message",
    "detail",
    "error_description",
    "error",
  ]);
  if (direct) return direct;

  const nestedData = asRecord(root.data);
  if (nestedData) {
    const nested = pickNonEmptyString(nestedData, [
      "message",
      "detail",
      "error_description",
      "error",
    ]);
    if (nested) return nested;
  }

  if (Array.isArray(root.errors) && root.errors.length > 0) {
    const messages = root.errors
      .map((item) => {
        if (typeof item === "string") return item;
        const itemObj = asRecord(item);
        return itemObj
          ? pickNonEmptyString(itemObj, ["defaultMessage", "message", "error"])
          : null;
      })
      .filter((msg): msg is string => Boolean(msg));
    if (messages.length > 0) return messages.join("; ");
  }

  return null;
}

export function saveTokens(payload: unknown): AuthSession {
  const { accessToken, refreshToken } = extractTokens(payload);

  if (typeof window !== "undefined") {
    if (accessToken) localStorage.setItem(ACCESS_KEY, accessToken);
    if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
    localStorage.setItem(SESSION_KEY, JSON.stringify(payload ?? {}));
    notifyTokenListeners();
  }

  return { accessToken, refreshToken, raw: payload };
}

export function getStoredTokens(): AuthSession {
  if (typeof window === "undefined") {
    return SERVER_SNAPSHOT;
  }

  const accessToken = localStorage.getItem(ACCESS_KEY);
  const refreshToken = localStorage.getItem(REFRESH_KEY);
  const saved = localStorage.getItem(SESSION_KEY);
  const key = `${accessToken ?? ""}\u0000${refreshToken ?? ""}\u0000${saved ?? ""}`;

  if (key === cachedSnapshotKey) {
    return cachedSnapshot;
  }

  let raw: unknown = null;
  try {
    if (saved) raw = JSON.parse(saved);
  } catch {
    raw = null;
  }

  cachedSnapshotKey = key;
  cachedSnapshot = {
    accessToken,
    refreshToken,
    raw,
  };

  return cachedSnapshot;
}

export function getServerTokensSnapshot(): AuthSession {
  return SERVER_SNAPSHOT;
}

export function subscribeTokens(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStoreChange);
  }
  return () => {
    listeners.delete(onStoreChange);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStoreChange);
    }
  };
}

export function clearStoredTokens(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(SESSION_KEY);
  notifyTokenListeners();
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
  const normalizedPath = endpointPath.startsWith("/")
    ? endpointPath
    : `/${endpointPath}`;
  const url = new URL(`${AUTH_BASE_URL}${normalizedPath}`);

  if (options.query) {
    Object.entries(options.query).forEach(([k, v]) => {
      if (v !== undefined && v !== "") url.searchParams.set(k, v);
    });
  }

  const headers: Record<string, string> = {
    Accept: "application/json, */*",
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
  let parsed: unknown = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!res.ok) {
    const backendMessage =
      extractResponseMessage(parsed) ||
      (typeof parsed === "object" &&
      parsed !== null &&
      Object.keys(parsed).length > 0
        ? JSON.stringify(parsed)
        : `HTTP ${res.status} ${res.statusText}`.trim());
    throw new AuthApiError(res.status, backendMessage, parsed);
  }

  return { status: res.status, data: parsed as T };
}
