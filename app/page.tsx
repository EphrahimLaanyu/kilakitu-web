"use client";

import React, { useState, useSyncExternalStore } from "react";
import {
  AUTH_BASE_URL,
  AuthApiError,
  callAuthEndpoint,
  clearStoredTokens,
  extractResponseMessage,
  getServerTokensSnapshot,
  getStoredTokens,
  saveTokens,
  subscribeTokens,
} from "../lib/authApi";

type AuthMode =
  | "login"
  | "register"
  | "verify-email"
  | "verify-login"
  | "forgot-password"
  | "recover-password"
  | "change-password"
  | "refresh";

interface StatusBanner {
  type: "ok" | "err";
  title: string;
  detail?: string;
  tokenSaved?: boolean;
  showLoginShortcut?: boolean;
}

function formatInspectorPayload(data: unknown, fallback?: Record<string, unknown>): string {
  if (typeof data === "string") {
    return data.trim().length > 0 ? data : JSON.stringify(fallback ?? {}, null, 2);
  }
  if (data && typeof data === "object") {
    if (Array.isArray(data) || Object.keys(data).length > 0) {
      return JSON.stringify(data, null, 2);
    }
  }
  return JSON.stringify(fallback ?? data ?? {}, null, 2);
}

export default function FullAuthPage() {
  const [mode, setMode] = useState<AuthMode>("login");

  const [firstname, setFirstname] = useState("Jane");
  const [lastname, setLastname] = useState("Test");
  const [email, setEmail] = useState("test1@gmail.com");
  const [phone, setPhone] = useState("0712345678");
  const [password, setPassword] = useState("12345678");
  const [cpassword, setCpassword] = useState("12345678");
  const [role, setRole] = useState("USER");

  const [emailOtp, setEmailOtp] = useState("");
  const [loginOtp, setLoginOtp] = useState("");

  const [resetOtp, setResetOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [oldPassword, setOldPassword] = useState("");

  const storedSession = useSyncExternalStore(
    subscribeTokens,
    getStoredTokens,
    getServerTokensSnapshot
  );

  const [manualRefreshToken, setManualRefreshToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [statusMessage, setStatusMessage] = useState<StatusBanner | null>(null);
  const [lastEndpoint, setLastEndpoint] = useState<string | null>(null);
  const [lastHttpStatus, setLastHttpStatus] = useState<number | null>(null);
  const [lastResponse, setLastResponse] = useState<string | null>(null);

  const accessToken = storedSession.accessToken;
  const refreshToken = storedSession.refreshToken;
  const refreshInputValue = manualRefreshToken ?? refreshToken ?? "";
  const displayedResponse =
    lastResponse ??
    (storedSession.raw ? JSON.stringify(storedSession.raw, null, 2) : "");

  function recordResult(
    label: string,
    status: number,
    data: unknown,
    options?: { allowLoginShortcut?: boolean }
  ) {
    setLastEndpoint(label);
    setLastHttpStatus(status);
    setLastResponse(formatInspectorPayload(data));

    const saved =
      data && typeof data === "object"
        ? saveTokens(data)
        : { accessToken: null, refreshToken: null, raw: data };

    if (saved.refreshToken) {
      setManualRefreshToken(null);
    }

    const backendMessage = extractResponseMessage(data);

    if (saved.accessToken) {
      const tokenSummary = saved.refreshToken
        ? "Access token and refresh token saved."
        : "Access token saved.";
      setStatusMessage({
        type: "ok",
        title: `${label} -> HTTP ${status}`,
        detail: backendMessage
          ? `${backendMessage} (${tokenSummary})`
          : tokenSummary,
        tokenSaved: true,
      });
    } else {
      setStatusMessage({
        type: "ok",
        title: `${label} -> HTTP ${status}`,
        detail:
          backendMessage ||
          (options?.allowLoginShortcut
            ? "Account created and ready to sign in."
            : "Request completed successfully."),
        showLoginShortcut: Boolean(options?.allowLoginShortcut),
      });
    }
  }

  function recordError(label: string, err: unknown) {
    setLastEndpoint(label);

    if (err instanceof AuthApiError) {
      setLastHttpStatus(err.status);
      setLastResponse(
        formatInspectorPayload(err.data, {
          status: err.status,
          message: err.backendMessage,
        })
      );
      setStatusMessage({
        type: "err",
        title: `${label} failed (HTTP ${err.status})`,
        detail: err.backendMessage,
      });
      return;
    }

    const fallbackMessage =
      err instanceof Error ? err.message : String(err);
    setLastHttpStatus(null);
    setLastResponse(
      JSON.stringify({ error: fallbackMessage }, null, 2)
    );
    setStatusMessage({
      type: "err",
      title: `${label} failed`,
      detail: fallbackMessage,
    });
  }

  async function runAction(
    label: string,
    fn: () => Promise<{ status: number; data: unknown }>,
    options?: { allowLoginShortcut?: boolean }
  ) {
    setLoading(true);
    setStatusMessage(null);
    try {
      const res = await fn();
      recordResult(label, res.status, res.data, options);
    } catch (err) {
      recordError(label, err);
    } finally {
      setLoading(false);
    }
  }

  async function handleAuthenticate(e: React.FormEvent) {
    e.preventDefault();
    const normalizedEmail = email.trim();
    if (normalizedEmail !== email) {
      setEmail(normalizedEmail);
    }
    await runAction("POST /auth/authenticate", () =>
      callAuthEndpoint("/authenticate", {
        method: "POST",
        body: { email: normalizedEmail, password },
      })
    );
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    const normalizedEmail = email.trim();
    if (normalizedEmail !== email) {
      setEmail(normalizedEmail);
    }
    await runAction(
      "POST /auth/register",
      () =>
        callAuthEndpoint("/register", {
          method: "POST",
          body: {
            firstname: firstname.trim(),
            lastname: lastname.trim(),
            email: normalizedEmail,
            phone: phone.trim(),
            password,
            cpassword,
            role,
          },
        }),
      { allowLoginShortcut: true }
    );
  }

  async function handleVerifyEmail(e: React.FormEvent) {
    e.preventDefault();
    const normalizedEmail = email.trim();
    const normalizedOtp = emailOtp.trim();
    await runAction("POST /auth/verifyemail", () =>
      callAuthEndpoint("/verifyemail", {
        method: "POST",
        body: { email: normalizedEmail, otp: normalizedOtp, code: normalizedOtp },
      })
    );
  }

  async function handleResendEmailCode() {
    const normalizedEmail = email.trim();
    await runAction("POST /auth/resendcode", () =>
      callAuthEndpoint("/resendcode", {
        method: "POST",
        query: { email: normalizedEmail },
      })
    );
  }

  async function handleVerifyLogin(e: React.FormEvent) {
    e.preventDefault();
    const normalizedEmail = email.trim();
    const normalizedPhone = phone.trim();
    const normalizedOtp = loginOtp.trim();
    await runAction("POST /auth/verifylogin", () =>
      callAuthEndpoint("/verifylogin", {
        method: "POST",
        body: {
          email: normalizedEmail,
          phone: normalizedPhone,
          otp: normalizedOtp,
          code: normalizedOtp,
        },
      })
    );
  }

  async function handleResendLoginCode() {
    const normalizedEmail = email.trim();
    const normalizedPhone = phone.trim();
    await runAction("POST /auth/resendlogincode", () =>
      callAuthEndpoint("/resendlogincode", {
        method: "POST",
        query: { email: normalizedEmail, phone: normalizedPhone },
        body: { email: normalizedEmail, phone: normalizedPhone },
      })
    );
  }

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault();
    const normalizedPhone = phone.trim();
    const normalizedEmail = email.trim();
    await runAction("POST /auth/forgotpassword", () =>
      callAuthEndpoint("/forgotpassword", {
        method: "POST",
        query: { phone: normalizedPhone },
        body: { phone: normalizedPhone, email: normalizedEmail },
      })
    );
  }

  async function handleRecoverPasswordWeb(e: React.FormEvent) {
    e.preventDefault();
    await runAction("POST /auth/recoverpasswordweb", () =>
      callAuthEndpoint("/recoverpasswordweb", {
        method: "POST",
        body: {
          phone: phone.trim(),
          otp: resetOtp.trim(),
          newpassword: newPassword,
          confirmpassword: confirmNewPassword,
        },
      })
    );
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    await runAction("POST /auth/changepassword", () =>
      callAuthEndpoint("/changepassword", {
        method: "POST",
        bearerToken: accessToken,
        body: {
          email: email.trim(),
          oldPassword,
          newPassword,
          confirmPassword: confirmNewPassword,
        },
      })
    );
  }

  async function handleRefreshToken(e: React.FormEvent) {
    e.preventDefault();
    const tokenToUse = refreshInputValue.trim();
    await runAction("POST /auth/refresh-token", () =>
      callAuthEndpoint("/refresh-token", {
        method: "POST",
        bearerToken: tokenToUse || accessToken,
        body: tokenToUse
          ? { refreshToken: tokenToUse, refresh_token: tokenToUse }
          : undefined,
      })
    );
  }

  function handleClearSession() {
    clearStoredTokens();
    setManualRefreshToken(null);
    setLastEndpoint(null);
    setLastHttpStatus(null);
    setLastResponse(null);
    setCopiedToken(false);
    setStatusMessage({
      type: "ok",
      title: "Session Cleared",
      detail: "Cleared stored tokens from browser storage.",
    });
  }

  async function handleCopyAccessToken() {
    if (!accessToken || typeof navigator === "undefined" || !navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(accessToken);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      setCopiedToken(false);
    }
  }

  const modeTabs: { id: AuthMode; label: string }[] = [
    { id: "login", label: "Login" },
    { id: "register", label: "Register" },
    { id: "refresh", label: "Refresh Token" },
    { id: "change-password", label: "Change Password" },
    { id: "forgot-password", label: "Forgot Password" },
    { id: "recover-password", label: "Recover Web" },
    { id: "verify-email", label: "Verify Email (Optional)" },
    { id: "verify-login", label: "Verify Login (Optional)" },
  ];

  const isHttpError = lastHttpStatus !== null && lastHttpStatus >= 400;

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              KilaKitu Auth Workbench
            </h1>
            <p className="text-xs text-slate-400 mt-1 font-mono break-all">
              Target: {AUTH_BASE_URL}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium border ${
                accessToken
                  ? "bg-emerald-950/70 border-emerald-700 text-emerald-300"
                  : "bg-slate-900 border-slate-700 text-slate-400"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  accessToken ? "bg-emerald-400" : "bg-slate-600"
                }`}
              />
              {accessToken ? "Access Token Saved" : "No Token Saved"}
            </span>
            {(accessToken || refreshToken) && (
              <button
                type="button"
                onClick={handleClearSession}
                className="rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1.5 text-xs transition"
              >
                Clear Tokens
              </button>
            )}
          </div>
        </header>

        <nav aria-label="Authentication endpoints" className="flex flex-wrap gap-2">
          {modeTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setMode(t.id);
                setStatusMessage(null);
              }}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                mode === t.id
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800"
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {statusMessage && (
          <div
            role={statusMessage.type === "err" ? "alert" : "status"}
            className={`rounded-xl border px-4 py-3 text-sm flex flex-wrap items-start justify-between gap-3 ${
              statusMessage.type === "ok"
                ? "bg-emerald-950/70 border-emerald-700 text-emerald-100"
                : "bg-rose-950/70 border-rose-700 text-rose-100"
            }`}
          >
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 font-semibold">
                <span>{statusMessage.title}</span>
                {statusMessage.tokenSaved && (
                  <span className="rounded-full bg-emerald-600/30 border border-emerald-500/50 px-2 py-0.5 text-[11px] font-medium text-emerald-200">
                    Token Saved
                  </span>
                )}
              </div>
              {statusMessage.detail && (
                <p className="text-xs opacity-90 break-words">
                  {statusMessage.detail}
                </p>
              )}
            </div>
            {statusMessage.showLoginShortcut && mode !== "login" && (
              <button
                type="button"
                onClick={() => setMode("login")}
                className="shrink-0 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white transition"
              >
                Go to Login
              </button>
            )}
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-6">
          <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
            {mode === "login" && (
              <form onSubmit={handleAuthenticate} className="space-y-4">
                <div>
                  <h2 className="text-lg font-semibold">POST /auth/authenticate</h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Direct JWT login (no OTP step required). Email is trimmed on submit while your password is sent verbatim.
                  </p>
                </div>
                <div>
                  <label htmlFor="login-email" className="block text-xs text-slate-300 mb-1">
                    Email
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label htmlFor="login-password" className="block text-xs text-slate-300 mb-1">
                    Password
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 py-2.5 text-sm font-semibold transition"
                >
                  {loading ? "Authenticating..." : "Authenticate"}
                </button>
              </form>
            )}

            {mode === "register" && (
              <form onSubmit={handleRegister} className="space-y-3">
                <div>
                  <h2 className="text-lg font-semibold">POST /auth/register</h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Creates an immediately active account (no OTP verification required). Any returned JWT token is saved automatically.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    required
                    placeholder="First Name"
                    value={firstname}
                    onChange={(e) => setFirstname(e.target.value)}
                    className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                  />
                  <input
                    required
                    placeholder="Last Name"
                    value={lastname}
                    onChange={(e) => setLastname(e.target.value)}
                    className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                  />
                </div>
                <input
                  required
                  type="email"
                  autoComplete="email"
                  placeholder="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    required
                    placeholder="Phone (0712345678)"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                  />
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                  >
                    <option value="USER">USER</option>
                    <option value="ADMIN">ADMIN</option>
                    <option value="MANAGER">MANAGER</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    required
                    type="password"
                    autoComplete="new-password"
                    placeholder="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                  />
                  <input
                    required
                    type="password"
                    autoComplete="new-password"
                    placeholder="Confirm Password"
                    value={cpassword}
                    onChange={(e) => setCpassword(e.target.value)}
                    className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 py-2.5 text-sm font-semibold transition"
                >
                  {loading ? "Registering..." : "Register Account"}
                </button>
              </form>
            )}

            {mode === "verify-email" && (
              <form onSubmit={handleVerifyEmail} className="space-y-4">
                <div>
                  <h2 className="text-lg font-semibold">
                    POST /auth/verifyemail &amp; /resendcode
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Optional endpoint when email OTP verification is enabled on the backend.
                  </p>
                </div>
                <input
                  required
                  type="email"
                  placeholder="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
                <input
                  required
                  placeholder="Email Verification Code / OTP"
                  value={emailOtp}
                  onChange={(e) => setEmailOtp(e.target.value)}
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
                <div className="flex flex-wrap gap-3">
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 py-2.5 text-sm font-semibold transition"
                  >
                    Verify Email
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleResendEmailCode}
                    className="rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-4 py-2.5 text-sm font-medium transition"
                  >
                    Resend Code
                  </button>
                </div>
              </form>
            )}

            {mode === "verify-login" && (
              <form onSubmit={handleVerifyLogin} className="space-y-4">
                <div>
                  <h2 className="text-lg font-semibold">
                    POST /auth/verifylogin &amp; /resendlogincode
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Optional endpoint when login OTP verification is enabled on the backend.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="email"
                    placeholder="Email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                  />
                  <input
                    placeholder="Phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                  />
                </div>
                <input
                  required
                  placeholder="Login OTP / Code"
                  value={loginOtp}
                  onChange={(e) => setLoginOtp(e.target.value)}
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
                <div className="flex flex-wrap gap-3">
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 py-2.5 text-sm font-semibold transition"
                  >
                    Verify Login
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleResendLoginCode}
                    className="rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 px-4 py-2.5 text-sm font-medium transition"
                  >
                    Resend Login Code
                  </button>
                </div>
              </form>
            )}

            {mode === "forgot-password" && (
              <form onSubmit={handleForgotPassword} className="space-y-4">
                <h2 className="text-lg font-semibold">POST /auth/forgotpassword</h2>
                <input
                  required
                  placeholder="Phone (e.g. 0712345678 or 254712345678)"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 py-2.5 text-sm font-semibold transition"
                >
                  Request Reset Code
                </button>
              </form>
            )}

            {mode === "recover-password" && (
              <form onSubmit={handleRecoverPasswordWeb} className="space-y-3">
                <h2 className="text-lg font-semibold">POST /auth/recoverpasswordweb</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    required
                    placeholder="Phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                  />
                  <input
                    required
                    placeholder="OTP Code"
                    value={resetOtp}
                    onChange={(e) => setResetOtp(e.target.value)}
                    className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                  />
                </div>
                <input
                  required
                  type="password"
                  placeholder="New Password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
                <input
                  required
                  type="password"
                  placeholder="Confirm New Password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 py-2.5 text-sm font-semibold transition"
                >
                  Recover Password
                </button>
              </form>
            )}

            {mode === "change-password" && (
              <form onSubmit={handleChangePassword} className="space-y-3">
                <h2 className="text-lg font-semibold">POST /auth/changepassword</h2>
                <input
                  type="email"
                  placeholder="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
                <input
                  required
                  type="password"
                  placeholder="Current / Old Password"
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
                <input
                  required
                  type="password"
                  placeholder="New Password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
                <input
                  required
                  type="password"
                  placeholder="Confirm New Password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 py-2.5 text-sm font-semibold transition"
                >
                  Change Password
                </button>
              </form>
            )}

            {mode === "refresh" && (
              <form onSubmit={handleRefreshToken} className="space-y-4">
                <h2 className="text-lg font-semibold">POST /auth/refresh-token</h2>
                <textarea
                  rows={3}
                  placeholder="Refresh token (auto-filled if returned by login/register/verify)"
                  value={refreshInputValue}
                  onChange={(e) => setManualRefreshToken(e.target.value)}
                  className="w-full rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-xs font-mono"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 py-2.5 text-sm font-semibold transition"
                >
                  Refresh Token
                </button>
              </form>
            )}
          </section>

          <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">Live Response &amp; Token Inspector</h2>
              {accessToken && (
                <span className="rounded-full bg-emerald-950/80 border border-emerald-700 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                  Authenticated
                </span>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <p className="text-xs text-slate-400">Saved Access Token</p>
                {accessToken && (
                  <button
                    type="button"
                    onClick={handleCopyAccessToken}
                    className="text-[11px] text-emerald-400 hover:text-emerald-300 font-medium"
                  >
                    {copiedToken ? "Copied!" : "Copy"}
                  </button>
                )}
              </div>
              <div className="rounded-lg bg-slate-950 border border-slate-800 p-2.5 text-xs font-mono break-all max-h-20 overflow-y-auto text-emerald-300">
                {accessToken || "(none yet)"}
              </div>
            </div>

            <div>
              <p className="text-xs text-slate-400 mb-1">Saved Refresh Token</p>
              <div className="rounded-lg bg-slate-950 border border-slate-800 p-2.5 text-xs font-mono break-all max-h-16 overflow-y-auto text-sky-300">
                {refreshToken || "(none yet)"}
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <p className="text-xs text-slate-400">
                  Latest Server Response{lastEndpoint ? ` (${lastEndpoint})` : ""}
                </p>
                {lastHttpStatus !== null && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-mono font-semibold border ${
                      isHttpError
                        ? "bg-rose-950/70 border-rose-700 text-rose-300"
                        : "bg-emerald-950/70 border-emerald-700 text-emerald-300"
                    }`}
                  >
                    HTTP {lastHttpStatus}
                  </span>
                )}
              </div>
              <pre
                className={`rounded-lg bg-slate-950 border p-3 text-xs font-mono overflow-auto max-h-72 ${
                  isHttpError
                    ? "border-rose-800/80 text-rose-200"
                    : "border-slate-800 text-slate-200"
                }`}
              >
                {displayedResponse || "// Submit an auth form to inspect the backend response"}
              </pre>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
