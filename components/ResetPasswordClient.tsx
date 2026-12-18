"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Navbar from "./Navbar";
import Footer from "./Footer";
import AuthModal, { AuthMode } from "./AuthModal";
import {
  AuthApiError,
  clearStoredTokens,
  evaluatePasswordStrength,
  extractAuthMessage,
  FORGOT_PASSWORD_GENERIC_MESSAGE,
  isAcceptableAuthPassword,
  isValidAuthEmail,
  normalizeAuthEmail,
  requestPasswordResetLink,
  resetPasswordWithToken,
} from "../lib/authApi";

const UNDERLINE_INPUT =
  "w-full border-b border-neutral-300 focus:border-neutral-950 bg-transparent py-1.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none transition-colors";

const FIELD_LABEL =
  "block text-[11px] font-medium uppercase tracking-wider text-neutral-500 mb-0.5";

const PRIMARY_BTN =
  "w-full sm:w-auto px-6 py-2.5 rounded-md bg-[#C81E2B] hover:bg-[#A61621] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold tracking-wide transition-colors cursor-pointer";

const SECONDARY_BTN =
  "w-full sm:w-auto px-5 py-2.5 rounded-md border border-neutral-300 hover:border-neutral-950 bg-white text-xs sm:text-sm font-semibold text-neutral-950 transition-colors cursor-pointer disabled:opacity-45";

const RESEND_COOLDOWN_SECONDS = 60;

function isBasicResponseFailure(data: unknown): boolean {
  if (!data || typeof data !== "object") return false;
  const statusVal = (data as Record<string, unknown>).status;
  return typeof statusVal === "number" && statusVal < 0;
}

export default function ResetPasswordClient() {
  const [tokenChecked, setTokenChecked] = useState(false);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [tokenRejected, setTokenRejected] = useState(false);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const inFlightRef = useRef(false);
  const [resetComplete, setResetComplete] = useState(false);
  const [banner, setBanner] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  // Inline "Request New Reset Link" flow
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [requestEmail, setRequestEmail] = useState("");
  const [requestingLink, setRequestingLink] = useState(false);
  const [requestCooldown, setRequestCooldown] = useState(0);
  const [requestBanner, setRequestBanner] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  // Sign-In modal after completion
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthMode>("login");

  // Read ?token=... once on mount and immediately strip it from the URL & browser history.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      let extracted: string | null = null;
      try {
        const params = new URLSearchParams(window.location.search);
        const raw = params.get("token");
        if (raw && raw.trim().length > 0) {
          extracted = raw.trim();
        }
        if (window.location.search || window.location.hash) {
          window.history.replaceState(null, "", "/reset-password");
        }
      } catch {
        extracted = null;
      }
      setResetToken(extracted);
      setTokenChecked(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // Resend cooldown timer for requesting a new reset link
  useEffect(() => {
    if (requestCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setRequestCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [requestCooldown]);

  const strength = evaluatePasswordStrength(newPassword);
  const hasConfirmInput = confirmPassword.length > 0;
  const passwordsMatch =
    hasConfirmInput && newPassword === confirmPassword;

  async function handleResetSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (inFlightRef.current || submitting || !resetToken) return;

    if (!isAcceptableAuthPassword(newPassword)) {
      setBanner({
        type: "err",
        text: "Use at least 8 characters, including at least one letter and one number.",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setBanner({
        type: "err",
        text: "New passwords do not match. Please re-enter them.",
      });
      return;
    }

    inFlightRef.current = true;
    setSubmitting(true);
    setBanner(null);

    try {
      const res = await resetPasswordWithToken({
        token: resetToken,
        newPassword,
        confirmPassword,
      });

      if (isBasicResponseFailure(res.data)) {
        const msg =
          extractAuthMessage(res.data) ||
          "This password reset link is invalid, expired, or has already been used.";
        setTokenRejected(true);
        setBanner({ type: "err", text: msg });
        return;
      }

      // Clear any stale stored session tokens so the user signs in cleanly with their new password.
      clearStoredTokens();
      setResetToken(null);
      setNewPassword("");
      setConfirmPassword("");
      setResetComplete(true);
      setTokenRejected(false);
      setBanner({
        type: "ok",
        text: res.message,
      });
    } catch (err: unknown) {
      if (
        err instanceof AuthApiError &&
        (err.status === 400 || err.status === 410 || err.status === 404)
      ) {
        setTokenRejected(true);
        const fallback =
          err.status === 410
            ? "This password reset link has expired or has already been used. Request a new link below."
            : "This password reset link is invalid or expired. Request a new link below.";
        setBanner({
          type: "err",
          text: err.backendMessage || fallback,
        });
        return;
      }
      setBanner({
        type: "err",
        text:
          err instanceof Error
            ? err.message
            : "Could not reset your password. Please try again.",
      });
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  }

  async function handleRequestNewLink(e: React.FormEvent) {
    e.preventDefault();
    if (requestingLink || requestCooldown > 0) return;

    const normalizedEmail = normalizeAuthEmail(requestEmail);
    if (!isValidAuthEmail(normalizedEmail)) {
      setRequestBanner({
        type: "err",
        text: "Enter a valid account email address.",
      });
      return;
    }

    setRequestEmail(normalizedEmail);
    setRequestingLink(true);
    setRequestBanner(null);

    try {
      await requestPasswordResetLink(normalizedEmail);
      setRequestCooldown(RESEND_COOLDOWN_SECONDS);
      setRequestBanner({
        type: "ok",
        text: FORGOT_PASSWORD_GENERIC_MESSAGE,
      });
    } catch (err: unknown) {
      if (err instanceof AuthApiError && err.status === 404) {
        setRequestCooldown(RESEND_COOLDOWN_SECONDS);
        setRequestBanner({
          type: "ok",
          text: FORGOT_PASSWORD_GENERIC_MESSAGE,
        });
        return;
      }
      setRequestBanner({
        type: "err",
        text:
          err instanceof Error
            ? err.message
            : "Could not send a reset link right now. Please try again.",
      });
    } finally {
      setRequestingLink(false);
    }
  }

  const strengthBarColors: Record<number, string> = {
    0: "bg-neutral-200",
    1: "bg-[#C81E2B]",
    2: "bg-[#D4A024]",
    3: "bg-emerald-500",
    4: "bg-emerald-600",
  };

  return (
    <div className="min-h-screen bg-white text-neutral-950 flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-xl w-full mx-auto px-4 sm:px-8 pt-10 sm:pt-14 pb-20 space-y-6">
        <div className="pb-6 border-b border-neutral-200 space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#C81E2B]">
            Account Security
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-neutral-950">
            {resetComplete
              ? "Password Updated"
              : showRequestForm
              ? "Request a New Reset Link"
              : "Choose a New Password"}
          </h1>
          <p className="text-xs text-neutral-500 leading-relaxed">
            {resetComplete
              ? "All previous sessions have been cleared. Sign in with your new password to continue shopping."
              : showRequestForm
              ? "Enter your account email and we'll send you a fresh one-time password reset link."
              : "Enter and confirm a strong new password for your KilaKitu account."}
          </p>
        </div>

        {/* Loading / Checking URL Token */}
        {!tokenChecked && (
          <section className="rounded-xl bg-white border border-neutral-200 p-6 space-y-3 animate-pulse">
            <div className="h-3 w-32 bg-neutral-100 rounded" />
            <div className="h-4 w-3/4 bg-neutral-100 rounded" />
            <div className="h-9 w-full bg-neutral-100 rounded" />
          </section>
        )}

        {/* Completed State */}
        {tokenChecked && resetComplete && (
          <section className="rounded-xl bg-white border border-neutral-200 p-6 space-y-5">
            {banner && (
              <div
                role="status"
                className="border-l-2 border-emerald-600 bg-emerald-50/70 px-3.5 py-3 text-xs font-medium text-emerald-950 leading-relaxed"
              >
                {banner.text}
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setAuthModalMode("login");
                  setAuthModalOpen(true);
                }}
                className={PRIMARY_BTN}
              >
                Sign In with New Password
              </button>
              <Link
                href="/"
                className={`${SECONDARY_BTN} text-center inline-flex items-center justify-center`}
              >
                Return to Store
              </Link>
            </div>
          </section>
        )}

        {/* Missing Token State (when not requesting a new link) */}
        {tokenChecked && !resetComplete && !resetToken && !showRequestForm && (
          <section className="rounded-xl bg-white border border-neutral-200 p-6 space-y-5">
            <div
              role="alert"
              className="border-l-2 border-[#C81E2B] bg-neutral-50 px-3.5 py-3 text-xs font-medium text-[#C81E2B] leading-relaxed"
            >
              This password reset link is missing a security token or has
              already been opened. Please request a fresh password reset link to
              continue.
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowRequestForm(true);
                  setRequestBanner(null);
                }}
                className={PRIMARY_BTN}
              >
                Request New Reset Link
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthModalMode("login");
                  setAuthModalOpen(true);
                }}
                className={SECONDARY_BTN}
              >
                Back to Sign In
              </button>
            </div>
          </section>
        )}

        {/* Active Reset Password Form */}
        {tokenChecked && !resetComplete && resetToken && !showRequestForm && (
          <section className="rounded-xl bg-white border border-neutral-200 p-6 space-y-5">
            {banner && (
              <div
                role={banner.type === "err" ? "alert" : "status"}
                className={`border-l-2 px-3.5 py-3 text-xs font-medium leading-relaxed space-y-2.5 ${
                  banner.type === "ok"
                    ? "border-emerald-600 bg-emerald-50/70 text-emerald-950"
                    : "border-[#C81E2B] bg-neutral-50 text-[#C81E2B]"
                }`}
              >
                <p>{banner.text}</p>
                {tokenRejected && (
                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowRequestForm(true);
                        setRequestBanner(null);
                      }}
                      className="rounded-md bg-[#C81E2B] hover:bg-[#A61621] text-white px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Request New Reset Link
                    </button>
                  </div>
                )}
              </div>
            )}

            <form onSubmit={handleResetSubmit} className="space-y-5">
              {/* New Password */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="reset-new-password" className={FIELD_LABEL}>
                    New Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    className="text-[11px] font-medium text-neutral-500 hover:text-neutral-950 cursor-pointer"
                  >
                    {showNewPassword ? "Hide" : "Show"}
                  </button>
                </div>
                <input
                  id="reset-new-password"
                  type={showNewPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  placeholder="Min 8 characters, letter & number"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className={UNDERLINE_INPUT}
                />

                {/* Strength Meter & Criteria */}
                {newPassword.length > 0 && (
                  <div className="pt-1 space-y-2">
                    <div className="flex items-center gap-1.5">
                      {[1, 2, 3, 4].map((step) => (
                        <span
                          key={step}
                          className={`h-1 flex-1 rounded-full transition-colors ${
                            strength.score >= step
                              ? strengthBarColors[strength.score]
                              : "bg-neutral-200"
                          }`}
                        />
                      ))}
                      <span className="text-[11px] font-semibold text-neutral-600 ml-1.5 shrink-0">
                        {strength.label}
                      </span>
                    </div>
                    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
                      <li
                        className={
                          strength.meetsMinLength
                            ? "text-emerald-700 font-medium"
                            : "text-neutral-400"
                        }
                      >
                        {strength.meetsMinLength ? "✓" : "○"} 8+ characters
                      </li>
                      <li
                        className={
                          strength.hasLetter
                            ? "text-emerald-700 font-medium"
                            : "text-neutral-400"
                        }
                      >
                        {strength.hasLetter ? "✓" : "○"} At least one letter
                      </li>
                      <li
                        className={
                          strength.hasDigit
                            ? "text-emerald-700 font-medium"
                            : "text-neutral-400"
                        }
                      >
                        {strength.hasDigit ? "✓" : "○"} At least one number
                      </li>
                    </ul>
                  </div>
                )}
              </div>

              {/* Confirm Password */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="reset-confirm-password"
                    className={FIELD_LABEL}
                  >
                    Confirm New Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    className="text-[11px] font-medium text-neutral-500 hover:text-neutral-950 cursor-pointer"
                  >
                    {showConfirmPassword ? "Hide" : "Show"}
                  </button>
                </div>
                <input
                  id="reset-confirm-password"
                  type={showConfirmPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  placeholder="Re-enter your new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className={UNDERLINE_INPUT}
                />
                {hasConfirmInput && (
                  <p
                    className={`text-[11px] font-medium ${
                      passwordsMatch ? "text-emerald-700" : "text-[#C81E2B]"
                    }`}
                  >
                    {passwordsMatch
                      ? "✓ Passwords match"
                      : "Passwords do not match"}
                  </p>
                )}
              </div>

              <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <button
                  type="submit"
                  disabled={submitting}
                  className={PRIMARY_BTN}
                >
                  {submitting ? "Updating Password..." : "Update Password"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowRequestForm(true);
                    setRequestBanner(null);
                  }}
                  className="text-xs font-medium text-neutral-500 hover:text-[#C81E2B] underline underline-offset-4 cursor-pointer sm:ml-auto text-center"
                >
                  Request New Reset Link
                </button>
              </div>
            </form>
          </section>
        )}

        {/* Inline Request New Reset Link Form */}
        {tokenChecked && !resetComplete && showRequestForm && (
          <section className="rounded-xl bg-white border border-neutral-200 p-6 space-y-5">
            {requestBanner && (
              <div
                role={requestBanner.type === "err" ? "alert" : "status"}
                className={`border-l-2 px-3.5 py-3 text-xs font-medium leading-relaxed ${
                  requestBanner.type === "ok"
                    ? "border-emerald-600 bg-emerald-50/70 text-emerald-950"
                    : "border-[#C81E2B] bg-neutral-50 text-[#C81E2B]"
                }`}
              >
                {requestBanner.text}
              </div>
            )}

            <form onSubmit={handleRequestNewLink} className="space-y-4">
              <div>
                <label htmlFor="request-reset-email" className={FIELD_LABEL}>
                  Account Email Address
                </label>
                <input
                  id="request-reset-email"
                  type="email"
                  autoComplete="email"
                  required
                  placeholder="you@example.com"
                  value={requestEmail}
                  onChange={(e) => setRequestEmail(e.target.value)}
                  className={UNDERLINE_INPUT}
                />
              </div>

              <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <button
                  type="submit"
                  disabled={requestingLink || requestCooldown > 0}
                  className={`${PRIMARY_BTN} tabular-nums`}
                >
                  {requestingLink
                    ? "Sending Reset Link..."
                    : requestCooldown > 0
                    ? `Resend Reset Link (${requestCooldown}s)`
                    : "Send Reset Link"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthModalMode("login");
                    setAuthModalOpen(true);
                  }}
                  className={SECONDARY_BTN}
                >
                  Back to Sign In
                </button>
              </div>
            </form>
          </section>
        )}
      </main>

      <Footer />

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
      />
    </div>
  );
}
