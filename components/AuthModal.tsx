"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AuthApiError,
  AuthSession,
  AuthUserInfo,
  callAuthEndpoint,
  extractAuthMessage,
  FORGOT_PASSWORD_GENERIC_MESSAGE,
  getStoredTokens,
  isAcceptableAuthPassword,
  isEmailVerificationRequired,
  isValidAuthEmail,
  normalizeAuthEmail,
  normalizeKenyanMobile,
  requestPasswordResetLink,
  saveTokens,
} from "../lib/authApi";
import { claimGuestCartOnLogin } from "../lib/cartApi";
import GoogleSignInButton from "./GoogleSignInButton";

export type AuthMode =
  | "login"
  | "register"
  | "verify-email"
  | "forgot-password";

interface AuthModalProps {
  open: boolean;
  initialMode?: AuthMode;
  onClose: () => void;
  onSessionChange?: (
    session: {
      accessToken: string | null;
      refreshToken: string | null;
      user: AuthUserInfo | null;
    },
    meta?: { authMethod: "google" | "email" }
  ) => void;
}

const RESEND_COOLDOWN_SECONDS = 60;

const UNDERLINE_INPUT =
  "w-full border-b border-neutral-300 focus:border-neutral-950 bg-transparent py-1.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none transition-colors";

const FIELD_LABEL =
  "block text-[11px] font-medium uppercase tracking-wider text-neutral-500";

const PRIMARY_BTN =
  "w-full py-2.5 px-4 rounded-md bg-[#C81E2B] hover:bg-[#A61621] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold tracking-wide transition-colors cursor-pointer";

const SECONDARY_BTN =
  "rounded-md border border-neutral-300 hover:border-neutral-950 bg-white px-4 py-2.5 text-xs font-semibold text-neutral-950 transition-colors cursor-pointer disabled:opacity-45";

function isBasicResponseFailure(data: unknown): boolean {
  if (!data || typeof data !== "object") return false;
  const statusVal = (data as Record<string, unknown>).status;
  return typeof statusVal === "number" && statusVal < 0;
}

export default function AuthModal({
  open,
  initialMode = "login",
  onClose,
  onSessionChange,
}: AuthModalProps) {
  if (!open) return null;

  return (
    <AuthModalInner
      key={initialMode}
      initialMode={initialMode}
      onClose={onClose}
      onSessionChange={onSessionChange}
    />
  );
}

function AuthModalInner({
  initialMode,
  onClose,
  onSessionChange,
}: {
  initialMode: AuthMode;
  onClose: () => void;
  onSessionChange?: AuthModalProps["onSessionChange"];
}) {
  const initialStored = getStoredTokens();

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [firstname, setFirstname] = useState(
    initialStored.user?.firstname || ""
  );
  const [lastname, setLastname] = useState(initialStored.user?.lastname || "");
  const [email, setEmail] = useState(initialStored.user?.email || "");
  const [phone, setPhone] = useState(
    typeof initialStored.user?.phone === "string"
      ? initialStored.user.phone
      : ""
  );
  const [password, setPassword] = useState("");
  const [cpassword, setCpassword] = useState("");

  const [emailOtp, setEmailOtp] = useState("");
  const [resetLinkSent, setResetLinkSent] = useState(false);

  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);
  const [loading, setLoading] = useState(false);
  const inFlightRef = useRef(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  // Close modal on Escape
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  // 60-second resend cooldown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  function completeSignIn(data: unknown) {
    const saved = saveTokens(data);
    if (saved.accessToken) {
      void claimGuestCartOnLogin(saved.accessToken).catch(() => null);
    }
    onSessionChange?.(
      {
        accessToken: saved.accessToken,
        refreshToken: saved.refreshToken,
        user: saved.user,
      },
      { authMethod: "email" }
    );
    onClose();
  }

  function handleGoogleAuthSuccess(session: AuthSession) {
    if (session.accessToken) {
      void claimGuestCartOnLogin(session.accessToken).catch(() => null);
    }
    onSessionChange?.(
      {
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
        user: session.user,
      },
      { authMethod: "google" }
    );
    onClose();
  }

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    if (inFlightRef.current || loading) return;

    const normalizedEmail = normalizeAuthEmail(email);
    if (!isValidAuthEmail(normalizedEmail)) {
      setStatusMessage({
        type: "err",
        text: "Enter a valid email address.",
      });
      return;
    }
    if (normalizedEmail !== email) setEmail(normalizedEmail);

    inFlightRef.current = true;
    setLoading(true);
    setStatusMessage(null);
    try {
      const res = await callAuthEndpoint("/authenticate", {
        method: "POST",
        body: { email: normalizedEmail, password },
      });

      if (isEmailVerificationRequired(res.data)) {
        const msg =
          extractAuthMessage(res.data) ||
          `Please verify your email (${normalizedEmail}) before signing in. Enter your 6-digit code or resend a new one.`;
        setEmailOtp("");
        setResendCooldown(0);
        setMode("verify-email");
        setStatusMessage({ type: "ok", text: msg });
        return;
      }

      if (isBasicResponseFailure(res.data)) {
        setStatusMessage({
          type: "err",
          text:
            extractAuthMessage(res.data) ||
            "Invalid email or password. Please try again.",
        });
        return;
      }

      completeSignIn(res.data);
    } catch (err: unknown) {
      if (err instanceof AuthApiError && isEmailVerificationRequired(err.data)) {
        setEmailOtp("");
        setResendCooldown(0);
        setMode("verify-email");
        setStatusMessage({
          type: "ok",
          text:
            err.backendMessage ||
            `Please verify your email (${normalizedEmail}) to continue.`,
        });
        return;
      }
      setStatusMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Could not sign in.",
      });
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    if (inFlightRef.current || loading) return;

    const trimmedFirst = firstname.trim();
    const trimmedLast = lastname.trim();
    const normalizedEmail = normalizeAuthEmail(email);
    const normalizedPhone = normalizeKenyanMobile(phone);

    if (trimmedFirst.length < 2 || trimmedLast.length < 2) {
      setStatusMessage({
        type: "err",
        text: "First name and last name must each be at least 2 characters.",
      });
      return;
    }
    if (!isValidAuthEmail(normalizedEmail)) {
      setStatusMessage({
        type: "err",
        text: "Enter a valid email address.",
      });
      return;
    }
    if (!normalizedPhone) {
      setStatusMessage({
        type: "err",
        text: "Enter a valid Kenyan mobile number (e.g. 0712345678, 0112345678, or +254712345678).",
      });
      return;
    }
    if (password !== cpassword) {
      setStatusMessage({
        type: "err",
        text: "Those passwords do not match.",
      });
      return;
    }
    if (!isAcceptableAuthPassword(password)) {
      setStatusMessage({
        type: "err",
        text: "Use at least 8 characters, including a letter and a number.",
      });
      return;
    }

    setEmail(normalizedEmail);
    setPhone(normalizedPhone);
    inFlightRef.current = true;
    setLoading(true);
    setStatusMessage(null);

    try {
      const res = await callAuthEndpoint("/register", {
        method: "POST",
        body: {
          firstname: trimmedFirst,
          lastname: trimmedLast,
          email: normalizedEmail,
          phone: normalizedPhone,
          password,
          cpassword,
        },
      });

      if (isBasicResponseFailure(res.data)) {
        setStatusMessage({
          type: "err",
          text:
            extractAuthMessage(res.data) ||
            "Could not create account. Please check your details.",
        });
        return;
      }

      const msg =
        extractAuthMessage(res.data) ||
        `We sent a 6-digit verification code to ${normalizedEmail}. Enter it below to activate your account.`;

      setEmailOtp("");
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setMode("verify-email");
      setStatusMessage({ type: "ok", text: msg });
    } catch (err: unknown) {
      setStatusMessage({
        type: "err",
        text:
          err instanceof Error
            ? err.message
            : "Registration failed. Please try again.",
      });
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }

  async function handleVerifyEmail(e: React.FormEvent) {
    e.preventDefault();
    if (inFlightRef.current || loading) return;

    const normalizedEmail = normalizeAuthEmail(email);
    const cleanOtp = emailOtp.replace(/\D/g, "").trim();

    if (cleanOtp.length < 6) {
      setStatusMessage({
        type: "err",
        text: "Enter the full 6-digit verification code sent to your email.",
      });
      return;
    }

    inFlightRef.current = true;
    setLoading(true);
    setStatusMessage(null);

    try {
      const res = await callAuthEndpoint("/verifyemail", {
        method: "POST",
        body: {
          email: normalizedEmail,
          otp: cleanOtp,
        },
      });

      if (isBasicResponseFailure(res.data)) {
        setStatusMessage({
          type: "err",
          text:
            extractAuthMessage(res.data) ||
            "That verification code is invalid or expired.",
        });
        return;
      }

      completeSignIn(res.data);
    } catch (err: unknown) {
      setStatusMessage({
        type: "err",
        text:
          err instanceof Error
            ? err.message
            : "Verification failed. Please check the code and try again.",
      });
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }

  async function handleResendEmailOtp() {
    const normalizedEmail = normalizeAuthEmail(email);
    if (!normalizedEmail || resendCooldown > 0 || resending) return;

    setResending(true);
    setStatusMessage(null);
    try {
      const res = await callAuthEndpoint("/resendcode", {
        method: "POST",
        query: { email: normalizedEmail },
      });
      const msg =
        extractAuthMessage(res.data) ||
        `A fresh 6-digit code was sent to ${normalizedEmail}.`;
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setStatusMessage({ type: "ok", text: msg });
    } catch (err: unknown) {
      setStatusMessage({
        type: "err",
        text:
          err instanceof Error
            ? err.message
            : "Could not resend verification code.",
      });
    } finally {
      setResending(false);
    }
  }

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault();
    if (inFlightRef.current || loading || resendCooldown > 0) return;

    const normalizedEmail = normalizeAuthEmail(email);
    if (!isValidAuthEmail(normalizedEmail)) {
      setStatusMessage({
        type: "err",
        text: "Enter a valid account email address.",
      });
      return;
    }

    setEmail(normalizedEmail);
    inFlightRef.current = true;
    setLoading(true);
    setStatusMessage(null);

    try {
      await requestPasswordResetLink(normalizedEmail);
      setResetLinkSent(true);
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setStatusMessage({
        type: "ok",
        text: FORGOT_PASSWORD_GENERIC_MESSAGE,
      });
    } catch (err: unknown) {
      // Never leak whether an account exists for 404/account-lookup responses
      if (err instanceof AuthApiError && err.status === 404) {
        setResetLinkSent(true);
        setResendCooldown(RESEND_COOLDOWN_SECONDS);
        setStatusMessage({
          type: "ok",
          text: FORGOT_PASSWORD_GENERIC_MESSAGE,
        });
        return;
      }
      setStatusMessage({
        type: "err",
        text:
          err instanceof Error
            ? err.message
            : "Could not send a password reset link right now. Please try again.",
      });
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }

  const headerMeta: Record<
    AuthMode,
    { eyebrow: string; title: string; subtitle: string }
  > = {
    login: {
      eyebrow: "KilaKitu Account",
      title: "Sign in to continue",
      subtitle:
        "Access your saved cart, verified warranties, orders, and handover PINs.",
    },
    register: {
      eyebrow: "New Account",
      title: "Create your KilaKitu account",
      subtitle:
        "We'll send a 6-digit verification code to your email to activate your account.",
    },
    "verify-email": {
      eyebrow: "Email Verification",
      title: "Verify your email",
      subtitle: email.trim()
        ? `Enter the 6-digit code sent to ${email.trim()}.`
        : "Enter the 6-digit verification code sent to your inbox.",
    },
    "forgot-password": {
      eyebrow: "Password Recovery",
      title: "Reset your password",
      subtitle:
        "Enter your account email and we'll send you a secure password reset link.",
    },
  };

  const activeHeader = headerMeta[mode];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={activeHeader.title}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-950/50 backdrop-blur-[1px] overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-up w-full max-w-md bg-white border border-neutral-200 rounded-lg shadow-xl overflow-hidden my-8"
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-neutral-100">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#C81E2B]">
              {activeHeader.eyebrow}
            </p>
            <h2 className="text-lg font-semibold tracking-tight text-neutral-950 mt-1">
              {activeHeader.title}
            </h2>
            <p className="text-xs text-neutral-500 mt-1 leading-relaxed">
              {activeHeader.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="p-1.5 -mr-1.5 rounded-full text-neutral-400 hover:text-neutral-950 hover:bg-neutral-100 transition-colors cursor-pointer shrink-0"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {statusMessage && (
            <div
              role={statusMessage.type === "err" ? "alert" : "status"}
              className={`border-l-2 px-3.5 py-2.5 text-xs font-medium leading-relaxed ${
                statusMessage.type === "ok"
                  ? "border-emerald-600 bg-emerald-50/70 text-emerald-900"
                  : "border-[#C81E2B] bg-neutral-50 text-[#C81E2B]"
              }`}
            >
              {statusMessage.text}
            </div>
          )}

          {/* CONTINUE WITH GOOGLE (SIGN IN & REGISTER) */}
          {(mode === "login" || mode === "register") && (
            <div className="space-y-4">
              <GoogleSignInButton
                mode={mode}
                disabled={loading}
                onSuccess={handleGoogleAuthSuccess}
                onError={(msg) => setStatusMessage({ type: "err", text: msg })}
              />
              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-neutral-200" />
                <span className="px-3 text-[10px] font-medium uppercase tracking-[0.14em] text-neutral-400">
                  or email
                </span>
                <div className="flex-grow border-t border-neutral-200" />
              </div>
            </div>
          )}

          {/* SIGN IN */}
          {mode === "login" && (
            <form onSubmit={handleSignIn} className="space-y-4">
              <div className="space-y-1">
                <label htmlFor="auth-login-email" className={FIELD_LABEL}>
                  Email Address
                </label>
                <input
                  id="auth-login-email"
                  type="email"
                  autoComplete="email"
                  required
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={UNDERLINE_INPUT}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="auth-login-password" className={FIELD_LABEL}>
                  Password
                </label>
                <input
                  id="auth-login-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={UNDERLINE_INPUT}
                />
                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setResetLinkSent(false);
                      setResendCooldown(0);
                      setMode("forgot-password");
                      setStatusMessage(null);
                    }}
                    className="text-xs font-medium text-neutral-500 hover:text-[#C81E2B] underline underline-offset-4 transition-colors cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
              </div>

              <button type="submit" disabled={loading} className={PRIMARY_BTN}>
                {loading ? "Signing in..." : "Sign In"}
              </button>

              <div className="pt-3 border-t border-neutral-100 flex items-center justify-between text-xs text-neutral-600">
                <span>New to KilaKitu?</span>
                <button
                  type="button"
                  onClick={() => {
                    setMode("register");
                    setStatusMessage(null);
                  }}
                  className="font-semibold text-neutral-950 hover:text-[#C81E2B] underline underline-offset-4 cursor-pointer transition-colors"
                >
                  Create an account
                </button>
              </div>
            </form>
          )}

          {/* REGISTER */}
          {mode === "register" && (
            <form onSubmit={handleRegister} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label htmlFor="auth-reg-first" className={FIELD_LABEL}>
                    First Name
                  </label>
                  <input
                    id="auth-reg-first"
                    type="text"
                    autoComplete="given-name"
                    required
                    placeholder="e.g. Jane"
                    value={firstname}
                    onChange={(e) => setFirstname(e.target.value)}
                    className={UNDERLINE_INPUT}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="auth-reg-last" className={FIELD_LABEL}>
                    Last Name
                  </label>
                  <input
                    id="auth-reg-last"
                    type="text"
                    autoComplete="family-name"
                    required
                    placeholder="e.g. Wanjiku"
                    value={lastname}
                    onChange={(e) => setLastname(e.target.value)}
                    className={UNDERLINE_INPUT}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="auth-reg-email" className={FIELD_LABEL}>
                  Email Address
                </label>
                <input
                  id="auth-reg-email"
                  type="email"
                  autoComplete="email"
                  required
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={UNDERLINE_INPUT}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="auth-reg-phone" className={FIELD_LABEL}>
                  Kenyan Mobile Number
                </label>
                <input
                  id="auth-reg-phone"
                  type="tel"
                  autoComplete="tel"
                  required
                  placeholder="0712345678 or +254712345678"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={`${UNDERLINE_INPUT} tabular-nums`}
                />
                <p className="text-[11px] text-neutral-400">
                  Accepts 07xx, 01xx, or +254 format (normalized automatically).
                </p>
              </div>

              <div className="space-y-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label htmlFor="auth-reg-password" className={FIELD_LABEL}>
                      Password
                    </label>
                    <input
                      id="auth-reg-password"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      placeholder="e.g. Kilakitu2026"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={UNDERLINE_INPUT}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="auth-reg-cpassword" className={FIELD_LABEL}>
                      Confirm Password
                    </label>
                    <input
                      id="auth-reg-cpassword"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      placeholder="Re-enter password"
                      value={cpassword}
                      onChange={(e) => setCpassword(e.target.value)}
                      className={UNDERLINE_INPUT}
                    />
                  </div>
                </div>
                <p className="text-[11px] text-neutral-400">
                  Use at least 8 characters, including at least one letter and one number.
                </p>
              </div>

              <button type="submit" disabled={loading} className={PRIMARY_BTN}>
                {loading ? "Creating Account..." : "Create Account"}
              </button>

              <div className="pt-3 border-t border-neutral-100 flex items-center justify-between text-xs text-neutral-600">
                <span>Already have an account?</span>
                <button
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setStatusMessage(null);
                  }}
                  className="font-semibold text-neutral-950 hover:text-[#C81E2B] underline underline-offset-4 cursor-pointer transition-colors"
                >
                  Sign In
                </button>
              </div>
            </form>
          )}

          {/* VERIFY EMAIL (6-DIGIT RESEND OTP) */}
          {mode === "verify-email" && (
            <form onSubmit={handleVerifyEmail} className="space-y-4">
              <div className="space-y-1">
                <label htmlFor="auth-verify-email" className={FIELD_LABEL}>
                  Email Address
                </label>
                <input
                  id="auth-verify-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={UNDERLINE_INPUT}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="auth-verify-otp" className={FIELD_LABEL}>
                  6-Digit Verification Code
                </label>
                <input
                  id="auth-verify-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  maxLength={6}
                  placeholder="000000"
                  value={emailOtp}
                  onChange={(e) =>
                    setEmailOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  className="w-full rounded-md border border-neutral-300 focus:border-neutral-950 bg-neutral-50/50 focus:bg-white py-2.5 px-3 text-center text-lg font-mono font-semibold tracking-[0.35em] text-neutral-950 placeholder:text-neutral-300 focus:outline-none tabular-nums"
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="submit"
                  disabled={loading}
                  className={`${PRIMARY_BTN} sm:flex-1`}
                >
                  {loading ? "Verifying..." : "Confirm Email"}
                </button>
                <button
                  type="button"
                  disabled={resending || resendCooldown > 0 || !email.trim()}
                  onClick={() => void handleResendEmailOtp()}
                  className={`${SECONDARY_BTN} shrink-0 tabular-nums`}
                >
                  {resending
                    ? "Sending..."
                    : resendCooldown > 0
                    ? `Resend Code (${resendCooldown}s)`
                    : "Resend Code"}
                </button>
              </div>

              <div className="pt-3 border-t border-neutral-100 flex items-center justify-between text-xs text-neutral-600">
                <button
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setStatusMessage(null);
                  }}
                  className="font-medium text-neutral-600 hover:text-neutral-950 underline underline-offset-4 cursor-pointer"
                >
                  ← Back to Sign In
                </button>
                <span className="text-[11px] text-neutral-400">
                  Check spam if not in inbox
                </span>
              </div>
            </form>
          )}

          {/* FORGOT PASSWORD — EMAIL RESET LINK */}
          {mode === "forgot-password" && (
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <div className="space-y-1">
                <label htmlFor="auth-forgot-email" className={FIELD_LABEL}>
                  Account Email Address
                </label>
                <input
                  id="auth-forgot-email"
                  type="email"
                  autoComplete="email"
                  required
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (resetLinkSent) setResetLinkSent(false);
                  }}
                  className={UNDERLINE_INPUT}
                />
                <p className="text-[11px] text-neutral-400 pt-0.5">
                  We&apos;ll email you a one-time reset link to choose a new
                  password.
                </p>
              </div>

              <button
                type="submit"
                disabled={loading || resendCooldown > 0}
                className={`${PRIMARY_BTN} tabular-nums`}
              >
                {loading
                  ? "Sending Reset Link..."
                  : resendCooldown > 0
                  ? `Resend Reset Link (${resendCooldown}s)`
                  : resetLinkSent
                  ? "Send Another Reset Link"
                  : "Send Reset Link"}
              </button>

              <div className="pt-3 border-t border-neutral-100 flex items-center justify-between text-xs text-neutral-600">
                <button
                  type="button"
                  onClick={() => {
                    setResetLinkSent(false);
                    setMode("login");
                    setStatusMessage(null);
                  }}
                  className="font-medium text-neutral-600 hover:text-neutral-950 underline underline-offset-4 cursor-pointer"
                >
                  ← Back to Sign In
                </button>
                <span className="text-[11px] text-neutral-400">
                  Check spam if not in inbox
                </span>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
