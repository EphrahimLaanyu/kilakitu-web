"use client";

import React, { useEffect, useState } from "react";
import AuthModal, { AuthMode } from "./AuthModal";
import {
  AuthUserInfo,
  clearStoredTokens,
  getStoredTokens,
} from "../lib/authApi";

interface NavbarProps {
  search?: string;
  onSearchChange?: (val: string) => void;
  cartCount?: number;
  onOpenCart?: () => void;
  onRefreshCatalog?: () => void;
}

export default function Navbar({
  search = "",
  onSearchChange,
  cartCount = 0,
  onOpenCart,
  onRefreshCatalog,
}: NavbarProps) {
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [menuOpen, setMenuOpen] = useState(false);

  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUserInfo | null>(null);

  useEffect(() => {
    const stored = getStoredTokens();
    setAccessToken(stored.accessToken);
    setUser(stored.user);
  }, []);

  function openAuth(mode: AuthMode) {
    setMenuOpen(false);
    setAuthMode(mode);
    setAuthModalOpen(true);
  }

  function handleQuickLogout() {
    clearStoredTokens();
    setAccessToken(null);
    setUser(null);
    setMenuOpen(false);
  }

  const displayAccountLabel =
    user?.firstname || user?.name || user?.email?.split("@")[0] || "Account";

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/95 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-5 shrink-0">
            <a href="/" className="flex items-center gap-2.5">
              <img
                src="/logo11.svg"
                alt="KilaKitu"
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
                className="h-8 w-auto object-contain"
              />
              <span className="text-lg font-extrabold tracking-tight text-white">
                KilaKitu
              </span>
            </a>

            <nav className="flex items-center gap-2 text-xs font-semibold">
              <a
                href="/"
                className="rounded-lg px-2.5 py-1.5 text-slate-300 hover:text-white hover:bg-slate-900"
              >
                Products
              </a>
              <a
                href="/orders"
                className="rounded-lg px-2.5 py-1.5 text-amber-300 hover:text-amber-200 hover:bg-slate-900"
              >
                Orders &amp; Track
              </a>
            </nav>
          </div>

          {onSearchChange && (
            <div className="hidden md:flex flex-1 max-w-md">
              <input
                type="search"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search products, brands, categories..."
                className="w-full rounded-full bg-slate-900 border border-slate-800 focus:border-amber-400 focus:outline-none px-4 py-2 text-sm text-white placeholder:text-slate-500"
              />
            </div>
          )}

          <div className="flex items-center gap-2">
            {onRefreshCatalog && (
              <button
                type="button"
                onClick={onRefreshCatalog}
                className="hidden sm:inline-flex rounded-full bg-slate-900 hover:bg-slate-800 border border-slate-800 px-3 py-2 text-xs font-medium text-slate-300"
              >
                Refresh
              </button>
            )}

            <div className="relative">
              {accessToken ? (
                <button
                  type="button"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  className="rounded-full bg-emerald-950/80 hover:bg-emerald-900/80 border border-emerald-700/70 px-3.5 py-2 text-xs font-semibold text-emerald-200 flex items-center gap-2"
                >
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                  <span>{displayAccountLabel}</span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openAuth("login")}
                    className="rounded-full bg-slate-900 hover:bg-slate-800 border border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-200"
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => openAuth("register")}
                    className="hidden sm:inline-flex rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3.5 py-2 text-xs font-semibold text-amber-300"
                  >
                    Register
                  </button>
                  <button
                    type="button"
                    onClick={() => setMenuOpen((prev) => !prev)}
                    className="rounded-full bg-slate-900 hover:bg-slate-800 border border-slate-800 px-2.5 py-2 text-xs text-slate-300"
                    title="More Auth Options"
                  >
                    Auth ▾
                  </button>
                </div>
              )}

              {menuOpen && (
                <div className="absolute right-0 mt-2 w-56 rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl p-2 space-y-1 z-40">
                  <a
                    href="/orders"
                    onClick={() => setMenuOpen(false)}
                    className="block w-full text-left rounded-xl px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-slate-800"
                  >
                    My Orders &amp; Tracking
                  </a>
                  <button
                    type="button"
                    onClick={() => openAuth("login")}
                    className="w-full text-left rounded-xl px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"
                  >
                    Sign In (Authenticate)
                  </button>
                  <button
                    type="button"
                    onClick={() => openAuth("register")}
                    className="w-full text-left rounded-xl px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"
                  >
                    Create Account (Register)
                  </button>
                  <button
                    type="button"
                    onClick={() => openAuth("verify-email")}
                    className="w-full text-left rounded-xl px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"
                  >
                    Verify Email &amp; Resend Code
                  </button>
                  <button
                    type="button"
                    onClick={() => openAuth("verify-login")}
                    className="w-full text-left rounded-xl px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"
                  >
                    Verify Login OTP (2FA)
                  </button>
                  <button
                    type="button"
                    onClick={() => openAuth("forgot-password")}
                    className="w-full text-left rounded-xl px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"
                  >
                    Forgot Password
                  </button>
                  <button
                    type="button"
                    onClick={() => openAuth("recover-password")}
                    className="w-full text-left rounded-xl px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"
                  >
                    Recover Password (Web)
                  </button>
                  <button
                    type="button"
                    onClick={() => openAuth("change-password")}
                    className="w-full text-left rounded-xl px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"
                  >
                    Change Password
                  </button>
                  <button
                    type="button"
                    onClick={() => openAuth("refresh")}
                    className="w-full text-left rounded-xl px-3 py-2 text-xs text-slate-200 hover:bg-slate-800"
                  >
                    Refresh Token
                  </button>
                  {accessToken && (
                    <button
                      type="button"
                      onClick={handleQuickLogout}
                      className="w-full text-left rounded-xl px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-950/50 border-t border-slate-800 mt-1 pt-2"
                    >
                      Logout
                    </button>
                  )}
                </div>
              )}
            </div>

            {onOpenCart && (
              <button
                type="button"
                onClick={onOpenCart}
                className="rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 px-4 py-2 text-xs font-bold flex items-center gap-2 transition"
              >
                <span>Cart</span>
                <span className="rounded-full bg-slate-950 text-amber-400 px-2 py-0.5 text-[11px]">
                  {cartCount}
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      <AuthModal
        open={authModalOpen}
        initialMode={authMode}
        onClose={() => setAuthModalOpen(false)}
        onSessionChange={(session) => {
          setAccessToken(session.accessToken);
          setUser(session.user);
        }}
      />
    </>
  );
}