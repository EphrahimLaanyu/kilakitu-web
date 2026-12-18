export const API_ORIGIN = (
  process.env.NEXT_PUBLIC_API_ORIGIN || "http://localhost:8085"
).replace(/\/+$/, "");

export const AUTH_BASE = `/${(
  process.env.NEXT_PUBLIC_AUTH_BASE || "/api/kilakitu/v1/auth"
).replace(/^\/+|\/+$/g, "")}`;

export const AUTH_BASE_URL = `${API_ORIGIN}${AUTH_BASE}`;

export const GOOGLE_CLIENT_ID = (
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || ""
).trim();

export function hasConfiguredGoogleClientId(): boolean {
  return (
    GOOGLE_CLIENT_ID.length > 0 &&
    !GOOGLE_CLIENT_ID.includes("<") &&
    !GOOGLE_CLIENT_ID.toLowerCase().includes("your-google-client-id")
  );
}

export interface AuthUserInfo {
  id?: number;
  email?: string;
  name?: string;
  firstname?: string;
  lastname?: string;
  phone?: string | null;
  phoneVerified?: boolean;
  defaultDeliveryAddress?: string | null;
  role?: string;
  [key: string]: unknown;
}

export interface UpdateProfilePayload {
  firstname?: string;
  lastname?: string;
  name?: string;
  phone?: string;
  defaultDeliveryAddress?: string;
}

export const AUTH_SESSION_UPDATED_EVENT = "kilakitu:auth-updated";

export interface AuthSession {
  accessToken: string | null;
  refreshToken: string | null;
  user: AuthUserInfo | null;
  raw: unknown;
}

export class AuthApiError extends Error {
  readonly status: number;
  readonly data: unknown;
  readonly backendMessage: string;

  constructor(status: number, backendMessage: string, data: unknown) {
    super(backendMessage);
    this.name = "AuthApiError";
    this.status = status;
    this.backendMessage = backendMessage;
    this.data = data;
  }
}

const ACCESS_KEY = "kilakitu_access_token";
const REFRESH_KEY = "kilakitu_refresh_token";
const USER_KEY = "kilakitu_auth_user";
const SESSION_KEY = "kilakitu_auth_raw";
const PROFILE_DISMISSED_PREFIX = "kilakitu_profile_prompt_dismissed:";

function notifyAuthSessionUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(AUTH_SESSION_UPDATED_EVENT));
  }
}

let activeRefreshPromise: Promise<AuthSession | null> | null = null;

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function pickString(
  obj: Record<string, unknown> | null,
  keys: string[]
): string | null {
  if (!obj) return null;
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

function extractUser(obj: Record<string, unknown>): AuthUserInfo | null {
  if (obj.user && typeof obj.user === "object") {
    return obj.user as AuthUserInfo;
  }
  const email = typeof obj.email === "string" ? obj.email : undefined;
  const firstname =
    typeof obj.firstname === "string" ? obj.firstname : undefined;
  const lastname = typeof obj.lastname === "string" ? obj.lastname : undefined;
  const name = typeof obj.name === "string" ? obj.name : undefined;
  const phone = typeof obj.phone === "string" ? obj.phone : undefined;
  const phoneVerified =
    typeof obj.phoneVerified === "boolean" ? obj.phoneVerified : undefined;
  const defaultDeliveryAddress =
    typeof obj.defaultDeliveryAddress === "string"
      ? obj.defaultDeliveryAddress
      : undefined;
  const role = typeof obj.role === "string" ? obj.role : undefined;
  if (
    email ||
    firstname ||
    lastname ||
    name ||
    phone ||
    phoneVerified !== undefined ||
    defaultDeliveryAddress ||
    role
  ) {
    return {
      email,
      firstname,
      lastname,
      name,
      phone,
      phoneVerified,
      defaultDeliveryAddress,
      role,
    };
  }
  return null;
}

export function isEmailVerificationRequired(payload: unknown): boolean {
  const root = asRecord(payload);
  if (!root) return false;
  if (
    root.emailVerificationRequired === true ||
    root.email_verification_required === true ||
    root.verificationRequired === true
  ) {
    return true;
  }
  const nested = asRecord(root.data);
  if (
    nested &&
    (nested.emailVerificationRequired === true ||
      nested.email_verification_required === true ||
      nested.verificationRequired === true)
  ) {
    return true;
  }
  return false;
}

export function normalizeAuthEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidAuthEmail(raw: string): boolean {
  const email = normalizeAuthEmail(raw);
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
}

/**
 * Matches backend AuthenticationService.normalizeKenyanPhone:
 * Accepts 07xxxxxxxx, 01xxxxxxxx, 7xxxxxxxx, 1xxxxxxxx, 2547xxxxxxxx, 2541xxxxxxxx (with optional +/spaces/dashes)
 * and returns canonical 12-digit 2547xxxxxxxx / 2541xxxxxxxx, or null if invalid.
 */
export function normalizeKenyanMobile(raw: string): string | null {
  const digits = raw.replace(/[^0-9]/g, "");
  if (/^0[17]\d{8}$/.test(digits)) return `254${digits.slice(1)}`;
  if (/^[17]\d{8}$/.test(digits)) return `254${digits}`;
  if (/^254[17]\d{8}$/.test(digits)) return digits;
  return null;
}

export const FORGOT_PASSWORD_GENERIC_MESSAGE =
  "If an account exists for that email, we've sent a password reset link. Check your inbox and spam folder.";

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: "Too short" | "Weak" | "Fair" | "Good" | "Strong";
  meetsMinLength: boolean;
  hasLetter: boolean;
  hasDigit: boolean;
  hasBonus: boolean;
  isAcceptable: boolean;
}

/**
 * Matches backend AuthenticationService.isAcceptablePassword:
 * At least 8 characters, containing at least one letter and one digit.
 */
export function isAcceptableAuthPassword(password: string): boolean {
  return (
    typeof password === "string" &&
    password.length >= 8 &&
    /[A-Za-z]/.test(password) &&
    /\d/.test(password)
  );
}

export function evaluatePasswordStrength(
  password: string
): PasswordStrengthResult {
  const value = typeof password === "string" ? password : "";
  const meetsMinLength = value.length >= 8;
  const hasLetter = /[A-Za-z]/.test(value);
  const hasDigit = /\d/.test(value);
  const hasBonus =
    value.length >= 12 ||
    (/[a-z]/.test(value) && /[A-Z]/.test(value)) ||
    /[^A-Za-z0-9]/.test(value);
  const isAcceptable = meetsMinLength && hasLetter && hasDigit;

  if (!value.length) {
    return {
      score: 0,
      label: "Too short",
      meetsMinLength,
      hasLetter,
      hasDigit,
      hasBonus,
      isAcceptable,
    };
  }
  if (!meetsMinLength) {
    return {
      score: 1,
      label: "Too short",
      meetsMinLength,
      hasLetter,
      hasDigit,
      hasBonus,
      isAcceptable,
    };
  }
  if (!isAcceptable) {
    return {
      score: 2,
      label: "Weak",
      meetsMinLength,
      hasLetter,
      hasDigit,
      hasBonus,
      isAcceptable,
    };
  }
  if (hasBonus && value.length >= 10) {
    return {
      score: 4,
      label: "Strong",
      meetsMinLength,
      hasLetter,
      hasDigit,
      hasBonus,
      isAcceptable,
    };
  }
  return {
    score: hasBonus ? 3 : 2,
    label: hasBonus ? "Good" : "Fair",
    meetsMinLength,
    hasLetter,
    hasDigit,
    hasBonus,
    isAcceptable,
  };
}

export function isReauthRequired(payload: unknown): boolean {
  const root = asRecord(payload);
  if (!root) return false;
  const check = (obj: Record<string, unknown> | null) =>
    Boolean(
      obj &&
        (obj.reauthRequired === true ||
          obj.requiresReauth === true ||
          obj.reauthenticate === true ||
          obj.reauth_required === true ||
          obj.requires_reauth === true ||
          obj.sessionsRevoked === true ||
          obj.sessions_revoked === true)
    );
  return check(root) || check(asRecord(root.data));
}

export function extractAuthMessage(payload: unknown): string | null {
  if (typeof payload === "string" && payload.trim().length > 0) {
    return payload.trim();
  }
  const root = asRecord(payload);
  if (!root) return null;

  // Prefer specific Spring @Valid subErrors messages over generic "Validation failed"
  if (Array.isArray(root.subErrors) && root.subErrors.length > 0) {
    const subMessages = root.subErrors
      .map((item) => {
        const sub = asRecord(item);
        return pickString(sub, ["message", "defaultMessage"]);
      })
      .filter((msg): msg is string => Boolean(msg));
    if (subMessages.length > 0) {
      return subMessages.join(" · ");
    }
  }

  const direct = pickString(root, [
    "message",
    "detail",
    "error_description",
    "error",
  ]);
  if (direct) return direct;
  const nested = asRecord(root.data);
  return pickString(nested, ["message", "detail", "error_description", "error"]);
}

export function saveTokens(payload: unknown): AuthSession {
  const obj = asRecord(payload) ?? {};
  const nested = asRecord(obj.data);

  const access =
    pickString(obj, ["access_token", "accessToken", "token", "jwt"]) ??
    pickString(nested, ["access_token", "accessToken", "token", "jwt"]);

  const refresh =
    pickString(obj, ["refresh_token", "refreshToken"]) ??
    pickString(nested, ["refresh_token", "refreshToken"]);

  const user = extractUser(obj) ?? (nested ? extractUser(nested) : null);

  if (typeof window !== "undefined") {
    const prevUser = getStoredTokens().user;
    const isDifferentAccount =
      Boolean(user && prevUser) &&
      ((user?.id !== undefined &&
        prevUser?.id !== undefined &&
        user.id !== prevUser.id) ||
        (Boolean(user?.email && prevUser?.email) &&
          user?.email?.trim().toLowerCase() !==
            prevUser?.email?.trim().toLowerCase()));

    if (isDifferentAccount && !refresh) {
      localStorage.removeItem(REFRESH_KEY);
    }
    if (access) {
      localStorage.setItem(ACCESS_KEY, access);
      localStorage.setItem("kilakitu_token", access);
    }
    if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
    if (user) {
      // Preserve any existing client-known profile fields only when updating the same account
      // with a partial payload; authoritative non-undefined backend fields always win.
      const mergedUser: AuthUserInfo =
        !isDifferentAccount && prevUser
          ? {
              ...prevUser,
              ...Object.fromEntries(
                Object.entries(user).filter(([, value]) => value !== undefined)
              ),
            }
          : user;
      localStorage.setItem(USER_KEY, JSON.stringify(mergedUser));
    }
    localStorage.setItem(SESSION_KEY, JSON.stringify(payload ?? {}));
    notifyAuthSessionUpdated();
  }

  const latest = getStoredTokens();
  return {
    accessToken: access ?? latest.accessToken,
    refreshToken: refresh ?? latest.refreshToken,
    user: latest.user ?? user,
    raw: payload,
  };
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

export function clearStoredTokens(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem("kilakitu_token");
  localStorage.removeItem("access_token");
  localStorage.removeItem("refresh_token");
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (key && key.startsWith(PROFILE_DISMISSED_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => window.sessionStorage.removeItem(key));
  } catch {
    // Ignore storage access errors in restricted browsing modes
  }
  notifyAuthSessionUpdated();
}

export function needsPhoneCompletion(
  user: AuthUserInfo | null | undefined
): boolean {
  if (!user) return false;
  return typeof user.phone !== "string" || user.phone.trim().length === 0;
}

function profileDismissalStorageKey(
  user: AuthUserInfo | null | undefined
): string {
  const identity =
    user?.id !== undefined && user?.id !== null
      ? String(user.id)
      : user?.email?.trim().toLowerCase() || "current";
  return `${PROFILE_DISMISSED_PREFIX}${identity}`;
}

export function isProfilePromptDismissed(
  user: AuthUserInfo | null | undefined
): boolean {
  if (typeof window === "undefined") return false;
  try {
    return (
      window.sessionStorage.getItem(profileDismissalStorageKey(user)) === "1"
    );
  } catch {
    return false;
  }
}

export function dismissProfilePromptForSession(
  user: AuthUserInfo | null | undefined
): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(profileDismissalStorageKey(user), "1");
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function clearProfilePromptDismissal(
  user: AuthUserInfo | null | undefined
): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(profileDismissalStorageKey(user));
  } catch {
    // Ignore storage errors
  }
}

export function saveStoredUserProfile(user: AuthUserInfo): AuthSession {
  const current = getStoredTokens();
  const mergedUser: AuthUserInfo = {
    ...(current.user || {}),
    ...user,
  };
  if (typeof window !== "undefined") {
    localStorage.setItem(USER_KEY, JSON.stringify(mergedUser));
    if (!needsPhoneCompletion(mergedUser)) {
      clearProfilePromptDismissal(mergedUser);
    }
    notifyAuthSessionUpdated();
  }
  return {
    accessToken: current.accessToken,
    refreshToken: current.refreshToken,
    user: mergedUser,
    raw: current.raw,
  };
}

export async function callAuthEndpoint<T = unknown>(
  endpointPath: string,
  options: {
    method?: string;
    body?: unknown;
    query?: Record<string, string>;
    bearerToken?: string | null;
    attachStoredToken?: boolean;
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
    "Cache-Control": "no-store",
  };

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const tokenToAttach =
    options.bearerToken !== undefined
      ? options.bearerToken
      : options.attachStoredToken
      ? getStoredTokens().accessToken
      : null;

  if (tokenToAttach) {
    headers["Authorization"] = `Bearer ${tokenToAttach}`;
  }

  const res = await fetch(url.toString(), {
    method: options.method || "POST",
    headers,
    cache: "no-store",
    body:
      options.body !== undefined ? JSON.stringify(options.body) : undefined,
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
    const errMsg =
      extractAuthMessage(parsed) ||
      (typeof parsed === "object" &&
      parsed !== null &&
      Object.keys(parsed).length > 0
        ? JSON.stringify(parsed)
        : `Request failed (HTTP ${res.status})`);
    throw new AuthApiError(res.status, errMsg, parsed);
  }

  return { status: res.status, data: parsed as T };
}

/**
 * Silently refreshes an expired access token using the stored refresh_token.
 * Deduplicates concurrent refresh requests and clears dead sessions on 401.
 */
export async function refreshAccessToken(): Promise<AuthSession | null> {
  const { accessToken, refreshToken } = getStoredTokens();
  if (!refreshToken) {
    if (accessToken) {
      clearStoredTokens();
    }
    return null;
  }

  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }

  activeRefreshPromise = (async () => {
    try {
      const res = await callAuthEndpoint("/refresh-token", {
        method: "POST",
        bearerToken: refreshToken,
      });
      const updated = saveTokens(res.data);
      if (!updated.accessToken) {
        clearStoredTokens();
        return null;
      }
      return updated;
    } catch {
      clearStoredTokens();
      return null;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}

/**
 * Performs an authenticated fetch attaching Authorization: Bearer <access_token>,
 * silently refreshing the token once if the backend responds with 401, and clearing
 * stale local session tokens if refresh fails or the retried request is still 401.
 */
export async function fetchWithAuth(
  input: string | URL,
  init: RequestInit = {}
): Promise<Response> {
  const buildHeaders = (token: string | null) => {
    const headers = new Headers(init.headers);
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    if (!headers.has("Cache-Control")) {
      headers.set("Cache-Control", "no-store");
    }
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return headers;
  };

  const initialToken = getStoredTokens().accessToken;
  const firstRes = await fetch(input, {
    ...init,
    cache: "no-store",
    headers: buildHeaders(initialToken),
  });

  if (firstRes.status !== 401 || !initialToken) {
    return firstRes;
  }

  const refreshed = await refreshAccessToken();
  if (!refreshed?.accessToken) {
    clearStoredTokens();
    return firstRes;
  }

  const retryRes = await fetch(input, {
    ...init,
    cache: "no-store",
    headers: buildHeaders(refreshed.accessToken),
  });

  if (retryRes.status === 401) {
    clearStoredTokens();
  }

  return retryRes;
}

/**
 * Signs in or registers a shopper using a Google Identity Services ID token.
 * Calls POST /api/kilakitu/v1/auth/google with { idToken, credential } and
 * persists access_token, refresh_token, and user via saveTokens.
 */
export async function authenticateWithGoogle(
  credential: string
): Promise<AuthSession> {
  const token = credential.trim();
  if (!token) {
    throw new Error("Google did not return a valid sign-in credential.");
  }

  const res = await callAuthEndpoint("/google", {
    method: "POST",
    body: {
      idToken: token,
      credential: token,
    },
  });

  const saved = saveTokens(res.data);
  if (!saved.accessToken) {
    throw new Error(
      extractAuthMessage(res.data) ||
        "Google sign-in succeeded but no access token was returned."
    );
  }

  return saved;
}

/**
 * Fetches the signed-in user's fresh profile from GET /api/kilakitu/v1/user/profile
 * and synchronizes localStorage without modifying stored JWT tokens.
 */
export async function fetchUserProfile(): Promise<AuthUserInfo> {
  const res = await fetchWithAuth(`${API_ORIGIN}/api/kilakitu/v1/user/profile`, {
    method: "GET",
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
    const errMsg =
      extractAuthMessage(parsed) ||
      `Could not load profile (HTTP ${res.status})`;
    throw new AuthApiError(res.status, errMsg, parsed);
  }

  const record = asRecord(parsed);
  if (!record) {
    throw new Error("Unexpected profile response from server.");
  }

  const user = record as AuthUserInfo;
  saveStoredUserProfile(user);
  return user;
}

/**
 * Updates the signed-in user's profile via PATCH /api/kilakitu/v1/user/profile
 * and persists the updated safe user object into the active session.
 */
export async function updateUserProfile(
  payload: UpdateProfilePayload
): Promise<AuthSession> {
  const res = await fetchWithAuth(`${API_ORIGIN}/api/kilakitu/v1/user/profile`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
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
    const errMsg =
      extractAuthMessage(parsed) ||
      `Could not update profile (HTTP ${res.status})`;
    throw new AuthApiError(res.status, errMsg, parsed);
  }

  const record = asRecord(parsed);
  if (!record) {
    throw new Error("Unexpected profile response from server.");
  }

  return saveStoredUserProfile(record as AuthUserInfo);
}

/**
 * Requests a password reset email link via POST /api/kilakitu/v1/auth/forgotpassword.
 * Always returns the generic non-enumerating confirmation message to the caller.
 */
export async function requestPasswordResetLink(email: string): Promise<{
  status: number;
  message: string;
}> {
  const normalizedEmail = normalizeAuthEmail(email);
  const res = await callAuthEndpoint("/forgotpassword", {
    method: "POST",
    body: { email: normalizedEmail },
  });
  return {
    status: res.status,
    message: FORGOT_PASSWORD_GENERIC_MESSAGE,
  };
}

/**
 * Completes a password reset using a one-time email link token via
 * POST /api/kilakitu/v1/auth/reset-password.
 */
export async function resetPasswordWithToken(payload: {
  token: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ status: number; data: unknown; message: string }> {
  const res = await callAuthEndpoint("/reset-password", {
    method: "POST",
    body: {
      token: payload.token.trim(),
      newPassword: payload.newPassword,
      confirmPassword: payload.confirmPassword,
    },
  });
  return {
    status: res.status,
    data: res.data,
    message:
      extractAuthMessage(res.data) ||
      "Your password has been updated. Please sign in with your new password.",
  };
}

/**
 * Signs out the active session on the backend (best-effort) and clears local storage.
 */
export async function logoutSession(): Promise<void> {
  const { accessToken } = getStoredTokens();
  try {
    if (accessToken) {
      await callAuthEndpoint("/logout", {
        method: "POST",
        bearerToken: accessToken,
      }).catch(() => null);
    }
  } finally {
    clearStoredTokens();
  }
}
