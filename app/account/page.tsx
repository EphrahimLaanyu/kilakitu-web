"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Navbar from "../../components/Navbar";
import Footer from "../../components/Footer";
import AuthModal from "../../components/AuthModal";
import CompleteProfileModal from "../../components/CompleteProfileModal";
import {
  AUTH_SESSION_UPDATED_EVENT,
  AuthApiError,
  AuthUserInfo,
  callAuthEndpoint,
  clearStoredTokens,
  evaluatePasswordStrength,
  extractAuthMessage,
  fetchUserProfile,
  getStoredTokens,
  isAcceptableAuthPassword,
  isProfilePromptDismissed,
  isReauthRequired,
  needsPhoneCompletion,
  normalizeKenyanMobile,
  refreshAccessToken,
  updateUserProfile,
} from "../../lib/authApi";

const UNDERLINE_INPUT =
  "w-full border-b border-neutral-300 focus:border-neutral-950 bg-transparent py-1.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none transition-colors";

const FIELD_LABEL =
  "block text-[11px] font-medium uppercase tracking-wider text-neutral-500 mb-0.5";

export default function AccountSecurityPage() {
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUserInfo | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [completeProfileOpen, setCompleteProfileOpen] = useState(false);

  // Editable Profile Form State
  const [firstname, setFirstname] = useState("");
  const [lastname, setLastname] = useState("");
  const [phone, setPhone] = useState("");
  const [defaultDeliveryAddress, setDefaultDeliveryAddress] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const profileInFlightRef = useRef(false);
  const [profileBanner, setProfileBanner] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  // Change Password Form State
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const passwordInFlightRef = useRef(false);
  const [banner, setBanner] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  function hydrateProfileForm(u: AuthUserInfo | null) {
    setFirstname(typeof u?.firstname === "string" ? u.firstname : "");
    setLastname(typeof u?.lastname === "string" ? u.lastname : "");
    setPhone(typeof u?.phone === "string" ? u.phone : "");
    setDefaultDeliveryAddress(
      typeof u?.defaultDeliveryAddress === "string"
        ? u.defaultDeliveryAddress
        : ""
    );
  }

  useEffect(() => {
    let active = true;

    function syncLocalSession() {
      const stored = getStoredTokens();
      if (!active) return;
      setAccessToken(stored.accessToken);
      setUser(stored.user);
      hydrateProfileForm(stored.user);
      if (!stored.accessToken) {
        setCompleteProfileOpen(false);
      }
    }

    const frame = window.requestAnimationFrame(() => {
      syncLocalSession();
      const stored = getStoredTokens();
      if (stored.accessToken) {
        void fetchUserProfile()
          .then((fresh) => {
            if (!active) return;
            setUser(fresh);
            hydrateProfileForm(fresh);
          })
          .catch(() => null);
      }
    });

    window.addEventListener("storage", syncLocalSession);
    window.addEventListener(AUTH_SESSION_UPDATED_EVENT, syncLocalSession);
    return () => {
      active = false;
      window.cancelAnimationFrame(frame);
      window.removeEventListener("storage", syncLocalSession);
      window.removeEventListener(AUTH_SESSION_UPDATED_EVENT, syncLocalSession);
    };
  }, []);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!accessToken) {
      setAuthOpen(true);
      return;
    }
    if (profileInFlightRef.current || savingProfile) return;

    const trimmedFirst = firstname.trim();
    const trimmedLast = lastname.trim();
    const rawPhone = phone.trim();
    const trimmedAddress = defaultDeliveryAddress.trim();

    if (trimmedFirst && trimmedFirst.length < 2) {
      setProfileBanner({
        type: "err",
        text: "First name must be at least 2 characters.",
      });
      return;
    }
    if (trimmedLast && trimmedLast.length < 2) {
      setProfileBanner({
        type: "err",
        text: "Last name must be at least 2 characters.",
      });
      return;
    }

    let normalizedPhone: string | undefined;
    if (rawPhone) {
      const candidate = normalizeKenyanMobile(rawPhone);
      if (!candidate) {
        setProfileBanner({
          type: "err",
          text: "Enter a valid Kenyan mobile number (e.g. 0712345678, 0112345678, or +254712345678).",
        });
        return;
      }
      normalizedPhone = candidate;
    }

    profileInFlightRef.current = true;
    setSavingProfile(true);
    setProfileBanner(null);

    try {
      const updated = await updateUserProfile({
        ...(trimmedFirst ? { firstname: trimmedFirst } : {}),
        ...(trimmedLast ? { lastname: trimmedLast } : {}),
        ...(normalizedPhone ? { phone: normalizedPhone } : {}),
        defaultDeliveryAddress: trimmedAddress,
      });
      setUser(updated.user);
      hydrateProfileForm(updated.user);
      setProfileBanner({
        type: "ok",
        text: "Your profile details have been saved.",
      });
    } catch (err: unknown) {
      setProfileBanner({
        type: "err",
        text:
          err instanceof Error
            ? err.message
            : "Could not save profile details. Please try again.",
      });
    } finally {
      profileInFlightRef.current = false;
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (!accessToken) {
      setAuthOpen(true);
      return;
    }
    if (passwordInFlightRef.current || submitting) return;

    if (!oldPassword) {
      setBanner({
        type: "err",
        text: "Enter your current password.",
      });
      return;
    }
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

    passwordInFlightRef.current = true;
    setSubmitting(true);
    setBanner(null);

    const requestBody = {
      oldPassword,
      newPassword,
      confirmPassword,
    };

    try {
      let res;
      try {
        res = await callAuthEndpoint("/changepassword", {
          method: "POST",
          attachStoredToken: true,
          body: requestBody,
        });
      } catch (err: unknown) {
        if (err instanceof AuthApiError && err.status === 401) {
          const refreshed = await refreshAccessToken();
          if (refreshed?.accessToken) {
            setAccessToken(refreshed.accessToken);
            res = await callAuthEndpoint("/changepassword", {
              method: "POST",
              bearerToken: refreshed.accessToken,
              body: requestBody,
            });
          } else {
            clearStoredTokens();
            setAccessToken(null);
            setUser(null);
            setOldPassword("");
            setNewPassword("");
            setConfirmPassword("");
            setBanner({
              type: "err",
              text: "Your session expired. Please sign in again to change your password.",
            });
            return;
          }
        } else {
          throw err;
        }
      }

      const dataObj =
        res.data && typeof res.data === "object"
          ? (res.data as Record<string, unknown>)
          : null;
      if (dataObj && typeof dataObj.status === "number" && dataObj.status < 0) {
        if (isReauthRequired(res.data)) {
          clearStoredTokens();
          setAccessToken(null);
          setUser(null);
        }
        setBanner({
          type: "err",
          text:
            extractAuthMessage(res.data) ||
            "Could not update your password. Check your current password.",
        });
        return;
      }

      const msg =
        extractAuthMessage(res.data) ||
        "Password updated. For your security, please sign in again with your new password.";

      // Backend revokes active sessions on password change, requiring fresh sign-in.
      clearStoredTokens();
      setAccessToken(null);
      setUser(null);
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setBanner({ type: "ok", text: msg });
    } catch (err: unknown) {
      if (err instanceof AuthApiError && (err.status === 401 || isReauthRequired(err.data))) {
        clearStoredTokens();
        setAccessToken(null);
        setUser(null);
      }
      setBanner({
        type: "err",
        text:
          err instanceof Error
            ? err.message
            : "Failed to change password. Please try again.",
      });
    } finally {
      passwordInFlightRef.current = false;
      setSubmitting(false);
    }
  }

  const newPasswordStrength = evaluatePasswordStrength(newPassword);
  const confirmMatchesNew =
    confirmPassword.length > 0 && newPassword === confirmPassword;

  const displayName =
    user?.name ||
    `${user?.firstname || ""} ${user?.lastname || ""}`.trim() ||
    user?.email ||
    "KilaKitu Shopper";

  const hasSavedPhone =
    typeof user?.phone === "string" && user.phone.trim().length > 0;
  const phoneVerified = user?.phoneVerified === true;

  return (
    <div className="min-h-screen bg-white text-neutral-950 flex flex-col">
      <Navbar
        onAuthSessionChange={(session) => {
          setAccessToken(session.accessToken);
          setUser(session.user);
          hydrateProfileForm(session.user);
        }}
      />

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-8 pt-8 sm:pt-10 pb-20 space-y-8">
        <div className="pb-6 border-b border-neutral-200 flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#C81E2B]">
              Account &amp; Security
            </p>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-neutral-950">
              Account Settings
            </h1>
            <p className="text-xs text-neutral-500">
              Manage your contact details, default delivery address, and
              account password.
            </p>
          </div>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 hover:border-neutral-950 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-900 transition-colors"
          >
            <span>← Back to Catalog</span>
          </Link>
        </div>

        {banner && (
          <div
            role={banner.type === "err" ? "alert" : "status"}
            className={`border-l-2 px-4 py-3 text-xs font-medium flex flex-wrap items-center justify-between gap-3 ${
              banner.type === "ok"
                ? "border-emerald-600 bg-emerald-50/70 text-emerald-950"
                : "border-[#C81E2B] bg-neutral-50 text-[#C81E2B]"
            }`}
          >
            <span>{banner.text}</span>
            {banner.type === "ok" && !accessToken && (
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="rounded-md bg-[#C81E2B] hover:bg-[#A61621] text-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
              >
                Sign In Now
              </button>
            )}
          </div>
        )}

        {!accessToken ? (
          <section className="rounded-xl bg-white border border-neutral-200 p-8 text-center space-y-3">
            <p className="text-sm font-semibold text-neutral-950">
              Sign in to manage your account
            </p>
            <p className="text-xs text-neutral-500 max-w-sm mx-auto">
              You need an active session to update your phone number, delivery
              address, or password.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="px-5 py-2.5 rounded-md bg-[#C81E2B] hover:bg-[#A61621] text-white text-xs font-semibold tracking-wide transition-colors cursor-pointer"
              >
                Sign In
              </button>
            </div>
          </section>
        ) : (
          <div className="space-y-6">
            {/* Profile & Contact Details Card */}
            <section className="rounded-xl bg-white border border-neutral-200 p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-neutral-100">
                <div className="space-y-0.5">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#D4A024]">
                    Profile &amp; Contact Details
                  </p>
                  <h2 className="text-base font-semibold tracking-tight text-neutral-950">
                    {displayName}
                  </h2>
                  <p className="text-xs text-neutral-500">
                    {user?.email || "—"}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {hasSavedPhone ? (
                    phoneVerified ? (
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                        <span>Phone Verified</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-50 border border-[#D4A024] px-2.5 py-1 text-[11px] font-semibold text-neutral-900">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#D4A024]" />
                        <span>Phone Unverified</span>
                      </span>
                    )
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-md bg-neutral-50 border border-[#C81E2B]/50 px-2.5 py-1 text-[11px] font-semibold text-[#C81E2B]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#C81E2B]" />
                      <span>Phone Missing</span>
                    </span>
                  )}
                </div>
              </div>

              {!hasSavedPhone && (
                <div className="border-l-2 border-[#D4A024] bg-amber-50/70 px-3.5 py-2.5 text-xs text-neutral-900 leading-relaxed">
                  Add your Kenyan mobile number below for M-Pesa checkout,
                  order notifications, and handover PIN delivery.
                </div>
              )}

              {profileBanner && (
                <div
                  role={profileBanner.type === "err" ? "alert" : "status"}
                  className={`border-l-2 px-3.5 py-2.5 text-xs font-medium ${
                    profileBanner.type === "ok"
                      ? "border-emerald-600 bg-emerald-50/70 text-emerald-950"
                      : "border-[#C81E2B] bg-neutral-50 text-[#C81E2B]"
                  }`}
                >
                  {profileBanner.text}
                </div>
              )}

              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="acct-first-name" className={FIELD_LABEL}>
                      First Name
                    </label>
                    <input
                      id="acct-first-name"
                      type="text"
                      autoComplete="given-name"
                      placeholder="First name"
                      value={firstname}
                      onChange={(e) => setFirstname(e.target.value)}
                      className={UNDERLINE_INPUT}
                    />
                  </div>
                  <div>
                    <label htmlFor="acct-last-name" className={FIELD_LABEL}>
                      Last Name
                    </label>
                    <input
                      id="acct-last-name"
                      type="text"
                      autoComplete="family-name"
                      placeholder="Last name"
                      value={lastname}
                      onChange={(e) => setLastname(e.target.value)}
                      className={UNDERLINE_INPUT}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="acct-phone" className={FIELD_LABEL}>
                    Kenyan Phone Number
                  </label>
                  <input
                    id="acct-phone"
                    type="tel"
                    autoComplete="tel"
                    placeholder="0712345678 or +254712345678"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className={`${UNDERLINE_INPUT} tabular-nums`}
                  />
                  <p className="text-[11px] text-neutral-400 mt-1">
                    Stored in standard Kenyan format (254…). Numbers added
                    manually remain unverified until SMS OTP is enabled.
                  </p>
                </div>

                <div>
                  <label htmlFor="acct-address" className={FIELD_LABEL}>
                    Default Delivery Address (Optional)
                  </label>
                  <input
                    id="acct-address"
                    type="text"
                    autoComplete="street-address"
                    maxLength={255}
                    placeholder="e.g. Westlands, Nairobi · Gate / Building"
                    value={defaultDeliveryAddress}
                    onChange={(e) => setDefaultDeliveryAddress(e.target.value)}
                    className={UNDERLINE_INPUT}
                  />
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="w-full sm:w-auto px-6 py-2.5 rounded-md bg-[#C81E2B] hover:bg-[#A61621] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold tracking-wide transition-colors cursor-pointer"
                  >
                    {savingProfile ? "Saving Details..." : "Save Details"}
                  </button>
                </div>
              </form>
            </section>

            {/* Change Password Card */}
            <section className="rounded-xl bg-white border border-neutral-200 p-6 space-y-5">
              <div className="space-y-1">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#C81E2B]">
                  Password Security
                </p>
                <h2 className="text-base font-semibold tracking-tight text-neutral-950">
                  Change Password
                </h2>
                <p className="text-xs text-neutral-500">
                  Use at least 8 characters including a letter and a number.
                  Changing your password signs out active sessions.
                </p>
              </div>

              <form onSubmit={handleChangePassword} className="space-y-4">
                <div>
                  <label htmlFor="acct-old-pass" className={FIELD_LABEL}>
                    Current Password
                  </label>
                  <input
                    id="acct-old-pass"
                    type="password"
                    autoComplete="current-password"
                    required
                    placeholder="Enter current password"
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                    className={UNDERLINE_INPUT}
                  />
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="acct-new-pass" className={FIELD_LABEL}>
                      New Password
                    </label>
                    <input
                      id="acct-new-pass"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      placeholder="Min 8 chars, letter & number"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className={UNDERLINE_INPUT}
                    />
                  </div>
                  <div>
                    <label htmlFor="acct-confirm-pass" className={FIELD_LABEL}>
                      Confirm New Password
                    </label>
                    <input
                      id="acct-confirm-pass"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      placeholder="Re-enter new password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className={UNDERLINE_INPUT}
                    />
                  </div>
                </div>

                {(newPassword.length > 0 || confirmPassword.length > 0) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    {newPassword.length > 0 && (
                      <span
                        className={
                          newPasswordStrength.isAcceptable
                            ? "text-emerald-700 font-medium"
                            : "text-neutral-500"
                        }
                      >
                        Strength: {newPasswordStrength.label}
                        {!newPasswordStrength.isAcceptable
                          ? " (need 8+ chars, letter & number)"
                          : ""}
                      </span>
                    )}
                    {confirmPassword.length > 0 && (
                      <span
                        className={
                          confirmMatchesNew
                            ? "text-emerald-700 font-medium"
                            : "text-[#C81E2B] font-medium"
                        }
                      >
                        {confirmMatchesNew
                          ? "✓ Passwords match"
                          : "Passwords do not match"}
                      </span>
                    )}
                  </div>
                )}

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full sm:w-auto px-6 py-2.5 rounded-md bg-neutral-950 hover:bg-[#C81E2B] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold tracking-wide transition-colors cursor-pointer"
                  >
                    {submitting ? "Updating Password..." : "Update Password"}
                  </button>
                </div>
              </form>
            </section>
          </div>
        )}
      </main>

      <Footer />

      <AuthModal
        open={authOpen}
        initialMode="login"
        onClose={() => setAuthOpen(false)}
        onSessionChange={(session, meta) => {
          setAccessToken(session.accessToken);
          setUser(session.user);
          hydrateProfileForm(session.user);
          if (
            meta?.authMethod === "google" &&
            session.accessToken &&
            needsPhoneCompletion(session.user) &&
            !isProfilePromptDismissed(session.user)
          ) {
            setCompleteProfileOpen(true);
          }
        }}
      />

      <CompleteProfileModal
        open={completeProfileOpen}
        user={user}
        onClose={() => setCompleteProfileOpen(false)}
        onSaved={(updatedSession) => {
          setAccessToken(updatedSession.accessToken);
          setUser(updatedSession.user);
          hydrateProfileForm(updatedSession.user);
          setProfileBanner({
            type: "ok",
            text: "Your profile details have been saved.",
          });
        }}
      />
    </div>
  );
}
