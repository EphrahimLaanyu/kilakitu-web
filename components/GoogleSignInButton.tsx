"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  authenticateWithGoogle,
  AuthSession,
  GOOGLE_CLIENT_ID,
  hasConfiguredGoogleClientId,
} from "../lib/authApi";

interface GoogleCredentialResponse {
  credential?: string;
  select_by?: string;
  clientId?: string;
}

interface GoogleIdConfiguration {
  client_id: string;
  callback: (response: GoogleCredentialResponse) => void;
  ux_mode?: "popup" | "redirect";
  context?: "signin" | "signup" | "use";
  auto_select?: boolean;
  cancel_on_tap_outside?: boolean;
}

interface GoogleButtonOptions {
  type?: "standard" | "icon";
  theme?: "outline" | "filled_blue" | "filled_black";
  size?: "large" | "medium" | "small";
  text?: "signin_with" | "signup_with" | "continue_with" | "signin";
  shape?: "rectangular" | "pill" | "circle" | "square";
  logo_alignment?: "left" | "center";
  width?: number;
}

interface GoogleAccountsId {
  initialize: (config: GoogleIdConfiguration) => void;
  renderButton: (parent: HTMLElement, options: GoogleButtonOptions) => void;
  cancel?: () => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
      };
    };
  }
}

const GIS_SCRIPT_SRC = "https://accounts.google.com/gsi/client";
let gisLoadPromise: Promise<GoogleAccountsId> | null = null;

function loadGoogleIdentityServices(): Promise<GoogleAccountsId> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Google Sign-In is only available in the browser."));
  }

  if (window.google?.accounts?.id) {
    return Promise.resolve(window.google.accounts.id);
  }

  if (gisLoadPromise) {
    return gisLoadPromise;
  }

  gisLoadPromise = new Promise<GoogleAccountsId>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GIS_SCRIPT_SRC}"]`
    );

    const handleReady = () => {
      if (window.google?.accounts?.id) {
        resolve(window.google.accounts.id);
      } else {
        gisLoadPromise = null;
        reject(new Error("Google Identity Services loaded without accounts.id."));
      }
    };

    const handleError = () => {
      gisLoadPromise = null;
      reject(
        new Error(
          "Could not load Google Sign-In script. Check your network or ad-blocker."
        )
      );
    };

    if (existing) {
      existing.addEventListener("load", handleReady, { once: true });
      existing.addEventListener("error", handleError, { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = handleReady;
    script.onerror = handleError;
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

function GoogleMark() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3a7.17 7.17 0 0 1-10.67-3.77H1.4v3.09A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.39 14.32a7.21 7.21 0 0 1 0-4.64V6.59H1.4a12 12 0 0 0 0 10.82l3.99-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.4 6.59l3.99 3.09A7.16 7.16 0 0 1 12 4.75Z"
      />
    </svg>
  );
}

interface GoogleSignInButtonProps {
  mode: "login" | "register";
  disabled?: boolean;
  onSuccess: (session: AuthSession) => void;
  onError: (message: string) => void;
}

export default function GoogleSignInButton({
  mode,
  disabled = false,
  onSuccess,
  onError,
}: GoogleSignInButtonProps) {
  const configured = hasConfiguredGoogleClientId();
  const buttonSlotRef = useRef<HTMLDivElement>(null);
  const onSuccessRef = useRef(onSuccess);
  const onErrorRef = useRef(onError);
  const exchangingRef = useRef(false);

  const [gisReady, setGisReady] = useState(false);
  const [gisFailed, setGisFailed] = useState(false);
  const [exchanging, setExchanging] = useState(false);

  useEffect(() => {
    onSuccessRef.current = onSuccess;
    onErrorRef.current = onError;
  }, [onSuccess, onError]);

  useEffect(() => {
    if (!configured) return;

    let active = true;

    void loadGoogleIdentityServices()
      .then((googleId) => {
        if (!active || !buttonSlotRef.current) return;

        googleId.initialize({
          client_id: GOOGLE_CLIENT_ID,
          ux_mode: "popup",
          context: mode === "register" ? "signup" : "signin",
          auto_select: false,
          cancel_on_tap_outside: true,
          callback: (response: GoogleCredentialResponse) => {
            if (exchangingRef.current) return;
            const credential = response?.credential;
            if (!credential) {
              onErrorRef.current(
                "Google sign-in did not return a credential. Please try again."
              );
              return;
            }

            exchangingRef.current = true;
            setExchanging(true);

            void authenticateWithGoogle(credential)
              .then((session) => {
                onSuccessRef.current(session);
              })
              .catch((err: unknown) => {
                onErrorRef.current(
                  err instanceof Error
                    ? err.message
                    : "Google sign-in failed. Please try again."
                );
              })
              .finally(() => {
                exchangingRef.current = false;
                if (active) setExchanging(false);
              });
          },
        });

        const container = buttonSlotRef.current;
        container.innerHTML = "";
        const measuredWidth = Math.min(
          Math.max(Math.floor(container.getBoundingClientRect().width || 380), 260),
          400
        );

        googleId.renderButton(container, {
          type: "standard",
          theme: "outline",
          size: "large",
          text: mode === "register" ? "signup_with" : "continue_with",
          shape: "rectangular",
          logo_alignment: "center",
          width: measuredWidth,
        });

        setGisReady(true);
        setGisFailed(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setGisFailed(true);
        setGisReady(false);
        onErrorRef.current(
          err instanceof Error
            ? err.message
            : "Could not load Google Sign-In. Please use email and password."
        );
      });

    return () => {
      active = false;
    };
  }, [configured, mode]);

  if (!configured) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() =>
          onError(
            "Google Sign-In is not configured yet. Set NEXT_PUBLIC_GOOGLE_CLIENT_ID in .env.local and restart the frontend server."
          )
        }
        className="w-full py-2.5 px-4 rounded-md border border-neutral-300 hover:border-neutral-950 bg-white text-neutral-900 text-xs sm:text-sm font-semibold tracking-wide flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-50"
      >
        <GoogleMark />
        <span>Continue with Google</span>
      </button>
    );
  }

  return (
    <div className="space-y-2">
      {exchanging ? (
        <div className="w-full py-2.5 px-4 rounded-md border border-neutral-200 bg-neutral-50 text-neutral-700 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2.5">
          <span className="h-3.5 w-3.5 rounded-full border-2 border-[#C81E2B] border-t-transparent animate-spin" />
          <span>Signing in with Google...</span>
        </div>
      ) : (
        <div
          className={`relative min-h-[44px] flex items-center justify-center ${
            disabled ? "pointer-events-none opacity-50" : ""
          }`}
        >
          <div
            ref={buttonSlotRef}
            className="w-full flex items-center justify-center"
          />

          {!gisReady && !gisFailed && (
            <div className="absolute inset-0 rounded-md border border-neutral-300 bg-white text-neutral-600 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2.5">
              <GoogleMark />
              <span>Loading Google Sign-In...</span>
            </div>
          )}

          {gisFailed && (
            <button
              type="button"
              onClick={() =>
                onError(
                  "Google Sign-In could not load right now. Please check your connection or use email and password below."
                )
              }
              className="w-full py-2.5 px-4 rounded-md border border-neutral-300 hover:border-neutral-950 bg-white text-neutral-900 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
            >
              <GoogleMark />
              <span>Continue with Google</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
