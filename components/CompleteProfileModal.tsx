"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AuthSession,
  AuthUserInfo,
  dismissProfilePromptForSession,
  normalizeKenyanMobile,
  updateUserProfile,
} from "../lib/authApi";

interface CompleteProfileModalProps {
  open: boolean;
  user: AuthUserInfo | null;
  onClose: () => void;
  onSaved?: (session: AuthSession) => void;
  onDismissLater?: () => void;
}

const UNDERLINE_INPUT =
  "w-full border-b border-neutral-300 focus:border-neutral-950 bg-transparent py-1.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none transition-colors";

const FIELD_LABEL =
  "block text-[11px] font-medium uppercase tracking-wider text-neutral-500";

export default function CompleteProfileModal({
  open,
  user,
  onClose,
  onSaved,
  onDismissLater,
}: CompleteProfileModalProps) {
  if (!open || !user) return null;

  const modalKey = `${user.id ?? user.email ?? "user"}:${user.phone ?? ""}:${
    user.defaultDeliveryAddress ?? ""
  }`;

  return (
    <CompleteProfileModalInner
      key={modalKey}
      user={user}
      onClose={onClose}
      onSaved={onSaved}
      onDismissLater={onDismissLater}
    />
  );
}

function CompleteProfileModalInner({
  user,
  onClose,
  onSaved,
  onDismissLater,
}: {
  user: AuthUserInfo;
  onClose: () => void;
  onSaved?: (session: AuthSession) => void;
  onDismissLater?: () => void;
}) {
  const [phone, setPhone] = useState(
    typeof user.phone === "string" ? user.phone : ""
  );
  const [firstname, setFirstname] = useState(user.firstname?.trim() || "");
  const [lastname, setLastname] = useState(user.lastname?.trim() || "");
  const [defaultDeliveryAddress, setDefaultDeliveryAddress] = useState(
    typeof user.defaultDeliveryAddress === "string"
      ? user.defaultDeliveryAddress
      : ""
  );

  const [saving, setSaving] = useState(false);
  const inFlightRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  function handleAddLater() {
    if (saving) return;
    dismissProfilePromptForSession(user);
    onDismissLater?.();
    onClose();
  }

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !inFlightRef.current) {
        dismissProfilePromptForSession(user);
        onDismissLater?.();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [user, onDismissLater, onClose]);

  async function handleSaveDetails(e: React.FormEvent) {
    e.preventDefault();
    if (inFlightRef.current || saving) return;

    const normalizedPhone = normalizeKenyanMobile(phone);
    if (!normalizedPhone) {
      setErrorMsg(
        "Enter a valid Kenyan mobile number (e.g. 0712345678, 0112345678, or +254712345678)."
      );
      return;
    }

    const trimmedFirst = firstname.trim();
    const trimmedLast = lastname.trim();
    const trimmedAddress = defaultDeliveryAddress.trim();

    if (trimmedFirst && trimmedFirst.length < 2) {
      setErrorMsg("First name must be at least 2 characters.");
      return;
    }
    if (trimmedLast && trimmedLast.length < 2) {
      setErrorMsg("Last name must be at least 2 characters.");
      return;
    }

    inFlightRef.current = true;
    setSaving(true);
    setErrorMsg(null);

    try {
      const updated = await updateUserProfile({
        phone: normalizedPhone,
        ...(trimmedFirst ? { firstname: trimmedFirst } : {}),
        ...(trimmedLast ? { lastname: trimmedLast } : {}),
        ...(trimmedAddress ? { defaultDeliveryAddress: trimmedAddress } : {}),
      });
      onSaved?.(updated);
      onClose();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Could not save your details. Please try again."
      );
    } finally {
      inFlightRef.current = false;
      setSaving(false);
    }
  }

  const greetingName =
    user.firstname?.trim() ||
    user.name?.trim().split(/\s+/)[0] ||
    user.email?.split("@")[0] ||
    "there";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Complete Your Profile"
      onClick={handleAddLater}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-950/50 backdrop-blur-[1px] overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-up w-full max-w-md bg-white border border-neutral-200 rounded-lg shadow-xl overflow-hidden my-8"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-neutral-100">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#D4A024]">
              Complete Your Profile
            </p>
            <h2 className="text-lg font-semibold tracking-tight text-neutral-950 mt-1">
              Welcome, {greetingName}
            </h2>
            <p className="text-xs text-neutral-500 mt-1 leading-relaxed">
              Add your Kenyan phone number for faster M-Pesa checkout, delivery
              updates, and handover PINs. You can also add this later.
            </p>
          </div>
          <button
            type="button"
            onClick={handleAddLater}
            disabled={saving}
            aria-label="Close complete profile dialog"
            className="p-1.5 -mr-1.5 rounded-full text-neutral-400 hover:text-neutral-950 hover:bg-neutral-100 transition-colors cursor-pointer shrink-0 disabled:opacity-40"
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

        {/* Form Body */}
        <form onSubmit={handleSaveDetails} className="p-6 space-y-5">
          {errorMsg && (
            <div
              role="alert"
              className="border-l-2 border-[#C81E2B] bg-neutral-50 px-3.5 py-2.5 text-xs font-medium text-[#C81E2B] leading-relaxed"
            >
              {errorMsg}
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="complete-profile-phone" className={FIELD_LABEL}>
              Kenyan Phone Number <span className="text-[#C81E2B]">*</span>
            </label>
            <input
              id="complete-profile-phone"
              type="tel"
              autoComplete="tel"
              required
              autoFocus
              placeholder="0712345678 or +254712345678"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className={`${UNDERLINE_INPUT} tabular-nums`}
            />
            <p className="text-[11px] text-neutral-400 pt-0.5">
              Saved immediately for orders &amp; M-Pesa (unverified until SMS
              verification is enabled).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label htmlFor="complete-profile-first" className={FIELD_LABEL}>
                First Name (Optional)
              </label>
              <input
                id="complete-profile-first"
                type="text"
                autoComplete="given-name"
                placeholder="First name"
                value={firstname}
                onChange={(e) => setFirstname(e.target.value)}
                className={UNDERLINE_INPUT}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="complete-profile-last" className={FIELD_LABEL}>
                Last Name (Optional)
              </label>
              <input
                id="complete-profile-last"
                type="text"
                autoComplete="family-name"
                placeholder="Last name"
                value={lastname}
                onChange={(e) => setLastname(e.target.value)}
                className={UNDERLINE_INPUT}
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="complete-profile-address" className={FIELD_LABEL}>
              Default Delivery Address (Optional)
            </label>
            <input
              id="complete-profile-address"
              type="text"
              autoComplete="street-address"
              maxLength={255}
              placeholder="e.g. Westlands, Nairobi · Gate / Building"
              value={defaultDeliveryAddress}
              onChange={(e) => setDefaultDeliveryAddress(e.target.value)}
              className={UNDERLINE_INPUT}
            />
          </div>

          <div className="pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5">
            <button
              type="button"
              onClick={handleAddLater}
              disabled={saving}
              className="sm:flex-1 py-2.5 px-4 rounded-md border border-neutral-300 hover:border-neutral-950 bg-white text-xs sm:text-sm font-semibold text-neutral-800 transition-colors cursor-pointer disabled:opacity-45"
            >
              Add Later
            </button>
            <button
              type="submit"
              disabled={saving}
              className="sm:flex-1 py-2.5 px-4 rounded-md bg-[#C81E2B] hover:bg-[#A61621] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold tracking-wide transition-colors cursor-pointer"
            >
              {saving ? "Saving..." : "Save Details"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
