"use client";

import React, { useEffect, useState } from "react";
import {
  AuthUserInfo,
  callAuthEndpoint,
  clearStoredTokens,
  getStoredTokens,
  saveTokens,
} from "../lib/authApi";

export type AuthMode =
  | "login"
  | "register"
  | "verify-email"
  | "verify-login"
  | "forgot-password"
  | "recover-password"
  | "change-password"
  | "refresh";

interface AuthModalProps {
  open: boolean;
  initialMode?: AuthMode;
  onClose: () => void;
  onSessionChange?: (session: {
    accessToken: string | null;
    refreshToken: string | null;
    user: AuthUserInfo | null;
  }) => void;
}

export default function AuthModal({
  open,
  initialMode = "login",
  onClose,
  onSessionChange,
}: AuthModalProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);

  const [name, setName] = useState("Jane Test");
  const [firstname, setFirstname] = useState("Jane");
  const [lastname, setLastname] = useState("Test");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("0712345678");
  const [password, setPassword] = useState("");
  const [cpassword, setCpassword] = useState("");
  const [role, setRole] = useState("USER");

  const [emailOtp, setEmailOtp] = useState("");
  const [loginOtp, setLoginOtp] = useState("");
  const [resetOtp, setResetOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [oldPassword, setOldPassword] = useState("");

  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUserInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [lastResponse, setLastResponse] = useState<string>("");

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setStatusMessage(null);
      const stored = getStoredTokens();
      setAccessToken(stored.accessToken);
      setRefreshToken(stored.refreshToken);
      setUser(stored.user);
      if (stored.user?.email && !email) setEmail(stored.user.email);
      if (stored.raw) setLastResponse(JSON.stringify(stored.raw, null, 2));
    }
  }, [open, initialMode]);

  if (!open) return null;

  function syncSession(data: unknown) {
    const saved = saveTokens(data);
    if (saved.accessToken) { void claimGuestCartOnLogin(saved.accessToken); }
    setAccessToken(saved.accessToken);
    setRefreshToken(saved.refreshToken);
    setUser(saved.user);
    onSessionChange?.({
      accessToken: saved.accessToken,
      refreshToken: saved.refreshToken,
      user: saved.user,
    });
  }

  async function runAction(
    label: string,
    fn: () => Promise<{ status: number; data: unknown }>
  ) {
    setLoading(true);
    setStatusMessage(null);
    try {
      const res = await fn();
      setStatusMessage({ type: "ok", text: `${label} -> HTTP ${res.status}` });
      setLastResponse(JSON.stringify(res.data, null, 2));
      if (res.data && typeof res.data === "object") {
        syncSession(res.data);
      }
    } catch (err) {
      setStatusMessage({
        type: "err",
        text: `${label} failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setLoading(false);
    }
  }

  async function handleLogoutServer() {
    setLoading(true);
    setStatusMessage(null);
    try {
      if (accessToken) {
        await callAuthEndpoint("/logout", {
          method: "POST",
          bearerToken: accessToken,
        }).catch(() => null);
      }
    } finally {
      clearStoredTokens();
      setAccessToken(null);
      setRefreshToken(null);
      setUser(null);
      setLoading(false);
      setStatusMessage({ type: "ok", text: "Signed out and cleared session." });
      onSessionChange?.({ accessToken: null, refreshToken: null, user: null });
    }
  }

  const tabs: { id: AuthMode; label: string }[] = [
    { id: "login", label: "Login" },
    { id: "register", label: "Register" },
    { id: "verify-email", label: "Verify Email" },
    { id: "verify-login", label: "2FA Login" },
    { id: "forgot-password", label: "Forgot Pass" },
    { id: "recover-password", label: "Recover Web" },
    { id: "change-password", label: "Change Pass" },
    { id: "refresh", label: "Refresh" },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl overflow-hidden my-8">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-900">
          <div>
            <h2 className="text-lg font-bold text-white">KilaKitu Account &amp; Auth</h2>
            <p className="text-xs text-slate-400">
              {user?.email
                ? `Signed in as ${user.email}${user.role ? ` (${user.role})` : ""}`
                : accessToken
                ? "Active JWT session stored"
                : "Guest session"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {accessToken && (
              <button
                type="button"
                onClick={handleLogoutServer}
                className="rounded-lg bg-rose-600/20 hover:bg-rose-600/30 border border-rose-700 px-3 py-1.5 text-xs font-semibold text-rose-200"
              >
                Logout
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300"
            >
              Close
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          <div className="flex flex-wrap gap-1.5">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setMode(t.id);
                  setStatusMessage(null);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  mode === t.id
                    ? "bg-amber-400 text-slate-950"
                    : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {statusMessage && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                statusMessage.type === "ok"
                  ? "bg-emerald-950/70 border-emerald-700 text-emerald-200"
                  : "bg-rose-950/70 border-rose-700 text-rose-200"
              }`}
            >
              {statusMessage.text}
            </div>
          )}

          {mode === "login" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction("POST /auth/authenticate", () =>
                  callAuthEndpoint("/authenticate", {
                    method: "POST",
                    body: { email, password },
                  })
                );
              }}
              className="space-y-3"
            >
              <input
                type="email"
                required
                placeholder="Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
              />
              <input
                type="password"
                required
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 py-2.5 text-sm font-bold"
              >
                {loading ? "Signing in..." : "Sign In"}
              </button>
            </form>
          )}

          {mode === "register" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction("POST /auth/register", () =>
                  callAuthEndpoint("/register", {
                    method: "POST",
                    body: {
                      name: name || `${firstname} ${lastname}`.trim(),
                      firstname,
                      lastname,
                      email,
                      phone,
                      password,
                      cpassword,
                      role,
                    },
                  })
                );
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  placeholder="First Name"
                  value={firstname}
                  onChange={(e) => {
                    setFirstname(e.target.value);
                    setName(`${e.target.value} ${lastname}`.trim());
                  }}
                  className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
                <input
                  required
                  placeholder="Last Name"
                  value={lastname}
                  onChange={(e) => {
                    setLastname(e.target.value);
                    setName(`${firstname} ${e.target.value}`.trim());
                  }}
                  className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
              </div>
              <input
                required
                type="email"
                placeholder="Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  placeholder="Phone (0712345678)"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                >
                  <option value="USER">USER (Shopper)</option>
                  <option value="ADMIN">ADMIN</option>
                  <option value="MANAGER">MANAGER</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  type="password"
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
                <input
                  required
                  type="password"
                  placeholder="Confirm Password"
                  value={cpassword}
                  onChange={(e) => setCpassword(e.target.value)}
                  className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 py-2.5 text-sm font-bold"
              >
                {loading ? "Creating Account..." : "Register"}
              </button>
            </form>
          )}

          {mode === "verify-email" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction("POST /auth/verifyemail", () =>
                  callAuthEndpoint("/verifyemail", {
                    method: "POST",
                    body: { email, otp: emailOtp, code: emailOtp },
                  })
                );
              }}
              className="space-y-3"
            >
              <input
                required
                type="email"
                placeholder="Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
              />
              <input
                required
                placeholder="Email OTP / Code"
                value={emailOtp}
                onChange={(e) => setEmailOtp(e.target.value)}
                className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 py-2.5 text-sm font-bold"
                >
                  Verify Email
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() =>
                    runAction("POST /auth/resendcode", () =>
                      callAuthEndpoint("/resendcode", {
                        method: "POST",
                        query: { email },
                      })
                    )
                  }
                  className="rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-4 py-2.5 text-xs font-semibold"
                >
                  Resend Code
                </button>
              </div>
            </form>
          )}

          {mode === "verify-login" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction("POST /auth/verifylogin", () =>
                  callAuthEndpoint("/verifylogin", {
                    method: "POST",
                    body: { email, phone, otp: loginOtp, code: loginOtp },
                  })
                );
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="email"
                  placeholder="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
                <input
                  placeholder="Phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
              </div>
              <input
                required
                placeholder="Login 2FA OTP"
                value={loginOtp}
                onChange={(e) => setLoginOtp(e.target.value)}
                className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 py-2.5 text-sm font-bold"
                >
                  Verify Login
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() =>
                    runAction("POST /auth/resendlogincode", () =>
                      callAuthEndpoint("/resendlogincode", {
                        method: "POST",
                        query: { email, phone },
                        body: { email, phone },
                      })
                    )
                  }
                  className="rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-4 py-2.5 text-xs font-semibold"
                >
                  Resend Login OTP
                </button>
              </div>
            </form>
          )}

          {mode === "forgot-password" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction("POST /auth/forgotpassword", () =>
                  callAuthEndpoint("/forgotpassword", {
                    method: "POST",
                    query: { phone },
                    body: { phone, email },
                  })
                );
              }}
              className="space-y-3"
            >
              <input
                required
                placeholder="Phone (e.g. 0712345678)"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 py-2.5 text-sm font-bold"
              >
                Send Reset Code
              </button>
            </form>
          )}

          {mode === "recover-password" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction("POST /auth/recoverpasswordweb", () =>
                  callAuthEndpoint("/recoverpasswordweb", {
                    method: "POST",
                    body: {
                      phone,
                      otp: resetOtp,
                      newpassword: newPassword,
                      confirmpassword: confirmNewPassword,
                    },
                  })
                );
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  placeholder="Phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
                <input
                  required
                  placeholder="OTP"
                  value={resetOtp}
                  onChange={(e) => setResetOtp(e.target.value)}
                  className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
                />
              </div>
              <input
                required
                type="password"
                placeholder="New Password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
              />
              <input
                required
                type="password"
                placeholder="Confirm New Password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 py-2.5 text-sm font-bold"
              >
                Recover Password
              </button>
            </form>
          )}

          {mode === "change-password" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction("POST /auth/changepassword", () =>
                  callAuthEndpoint("/changepassword", {
                    method: "POST",
                    bearerToken: accessToken,
                    body: {
                      email,
                      oldPassword,
                      newPassword,
                      confirmPassword: confirmNewPassword,
                    },
                  })
                );
              }}
              className="space-y-3"
            >
              <input
                type="email"
                placeholder="Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
              />
              <input
                required
                type="password"
                placeholder="Current Password"
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
              />
              <input
                required
                type="password"
                placeholder="New Password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
              />
              <input
                required
                type="password"
                placeholder="Confirm New Password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 py-2.5 text-sm font-bold"
              >
                Change Password
              </button>
            </form>
          )}

          {mode === "refresh" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction("POST /auth/refresh-token", () =>
                  callAuthEndpoint("/refresh-token", {
                    method: "POST",
                    bearerToken: refreshToken || accessToken,
                    body: refreshToken
                      ? { refreshToken, refresh_token: refreshToken }
                      : undefined,
                  })
                );
              }}
              className="space-y-3"
            >
              <textarea
                rows={3}
                placeholder="Refresh token"
                value={refreshToken || ""}
                onChange={(e) => setRefreshToken(e.target.value)}
                className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-xs font-mono"
              />
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 py-2.5 text-sm font-bold"
              >
                Refresh Token
              </button>
            </form>
          )}

          {lastResponse && (
            <div>
              <p className="text-[11px] text-slate-400 mb-1">Last Auth Response</p>
              <pre className="rounded-xl bg-slate-950 border border-slate-800 p-3 text-[11px] font-mono overflow-auto max-h-40 text-slate-300">
                {lastResponse}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}