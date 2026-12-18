"use client";

import React, { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import AuthModal, { AuthMode } from "./AuthModal";
import CompleteProfileModal from "./CompleteProfileModal";
import {
  AUTH_SESSION_UPDATED_EVENT,
  AuthUserInfo,
  getStoredTokens,
  isProfilePromptDismissed,
  logoutSession,
  needsPhoneCompletion,
} from "../lib/authApi";
import { catalogFetch, CategoryRecord } from "../lib/productsApi";

interface NavbarProps {
  search?: string;
  onSearchChange?: (val: string) => void;
  cartCount?: number;
  onOpenCart?: () => void;
  watchlistCount?: number;
  onOpenWatchlist?: () => void;
  categories?: CategoryRecord[];
  selectedCategory?: string;
  onSelectCategory?: (categoryName: string) => void;
  dealsOnly?: boolean;
  onSelectDeals?: () => void;
  onSelectAllProducts?: () => void;
  onRefreshCatalog?: () => void;
  onAuthSessionChange?: (session: {
    accessToken: string | null;
    refreshToken: string | null;
    user: AuthUserInfo | null;
  }) => void;
}

export default function Navbar({
  search,
  onSearchChange,
  cartCount = 0,
  onOpenCart,
  watchlistCount = 0,
  onOpenWatchlist,
  categories,
  selectedCategory = "",
  onSelectCategory,
  dealsOnly = false,
  onSelectDeals,
  onSelectAllProducts,
  onAuthSessionChange,
}: NavbarProps) {
  const pathname = usePathname();
  const router = useRouter();

  const [localSearch, setLocalSearch] = useState("");
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [completeProfileOpen, setCompleteProfileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [fetchedCategories, setFetchedCategories] = useState<CategoryRecord[]>(
    []
  );

  const [sessionState, setSessionState] = useState<{
    accessToken: string | null;
    user: AuthUserInfo | null;
  }>({ accessToken: null, user: null });

  const accountRef = useRef<HTMLDivElement>(null);

  const searchValue = onSearchChange ? (search ?? "") : localSearch;
  const navCategories = categories ?? fetchedCategories;

  // Hydrate auth state on mount and cross-tab storage updates
  useEffect(() => {
    function syncFromStorage() {
      const stored = getStoredTokens();
      setSessionState({
        accessToken: stored.accessToken,
        user: stored.user,
      });
      if (!stored.accessToken) {
        setCompleteProfileOpen(false);
        setMenuOpen(false);
      }
    }
    const frame = window.requestAnimationFrame(syncFromStorage);
    window.addEventListener("storage", syncFromStorage);
    window.addEventListener(AUTH_SESSION_UPDATED_EVENT, syncFromStorage);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("storage", syncFromStorage);
      window.removeEventListener(AUTH_SESSION_UPDATED_EVENT, syncFromStorage);
    };
  }, []);

  // Load categories on secondary routes that don't pass categories prop
  useEffect(() => {
    if (categories !== undefined) return;
    let active = true;
    catalogFetch<CategoryRecord[]>("/productcategory/findAll", false)
      .then((res) => {
        if (active && Array.isArray(res.data)) {
          setFetchedCategories(res.data);
        }
      })
      .catch(() => {
        if (active) setFetchedCategories([]);
      });
    return () => {
      active = false;
    };
  }, [categories]);

  // Close dropdown on outside click or Escape
  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        accountRef.current &&
        !accountRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  function openAuth(mode: AuthMode) {
    setMenuOpen(false);
    setAuthMode(mode);
    setAuthModalOpen(true);
  }

  async function handleSignOut() {
    setMenuOpen(false);
    await logoutSession();
    setSessionState({ accessToken: null, user: null });
    onAuthSessionChange?.({
      accessToken: null,
      refreshToken: null,
      user: null,
    });
  }

  function handleSearchInputChange(next: string) {
    if (onSearchChange) {
      onSearchChange(next);
    } else {
      setLocalSearch(next);
    }
  }

  function handleSearchSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = searchValue.trim();
    if (onSearchChange) {
      onSearchChange(trimmed);
      return;
    }
    router.push(trimmed ? `/?q=${encodeURIComponent(trimmed)}` : "/");
  }

  function clearSearch() {
    handleSearchInputChange("");
  }

  const { accessToken, user } = sessionState;
  const firstName =
    user?.firstname?.trim() ||
    user?.name?.trim().split(/\s+/)[0] ||
    user?.email?.split("@")[0] ||
    "Account";
  const fullName =
    user?.name?.trim() ||
    `${user?.firstname || ""} ${user?.lastname || ""}`.trim() ||
    firstName;

  const isCatalogRoute = pathname === "/" || pathname === "/products";
  const isAllProductsActive =
    isCatalogRoute && !selectedCategory && !dealsOnly;

  return (
    <>
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-neutral-200">
        {/* Tier 1: Primary Utility Bar */}
        <div className="max-w-7xl mx-auto px-4 sm:px-8">
          <div className="h-16 md:h-20 flex items-center justify-between gap-3 md:gap-8">
            {/* Brand Logo */}
            <Link
              href="/"
              onClick={() => {
                if (onSelectAllProducts) onSelectAllProducts();
              }}
              aria-label="KilaKitu Home"
              className="shrink-0 flex items-center focus:outline-none"
            >
              <img
                src="/logo11.svg"
                alt="KilaKitu"
                width={748}
                height={238}
                decoding="async"
                className="h-8 sm:h-9 md:h-10 w-auto object-contain"
              />
            </Link>

            {/* Desktop Bordered Search Bar */}
            <div className="hidden md:block flex-1 max-w-xl">
              <form
                onSubmit={handleSearchSubmit}
                role="search"
                className="flex items-center border border-neutral-300 focus-within:border-neutral-950 rounded-lg bg-neutral-50/60 focus-within:bg-white transition-colors"
              >
                <svg
                  className="h-4 w-4 text-neutral-400 ml-3.5 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                <input
                  type="search"
                  name="q"
                  value={searchValue}
                  onChange={(e) => handleSearchInputChange(e.target.value)}
                  placeholder="Search phones, laptops, audio, brands..."
                  aria-label="Search products, brands and categories"
                  className="w-full bg-transparent px-3 py-2 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none"
                />
                {searchValue && (
                  <button
                    type="button"
                    onClick={clearSearch}
                    aria-label="Clear search"
                    className="p-1.5 text-neutral-400 hover:text-neutral-900 cursor-pointer transition-colors"
                  >
                    <svg
                      className="h-3.5 w-3.5"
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
                )}
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold tracking-wide uppercase text-neutral-950 hover:text-[#C81E2B] border-l border-neutral-200 transition-colors cursor-pointer shrink-0"
                >
                  Search
                </button>
              </form>
            </div>

            {/* Right Utility Actions (Hairline Divided) */}
            <div className="flex items-center divide-x divide-neutral-200 shrink-0">
              {/* Account Dropdown */}
              <div ref={accountRef} className="relative pr-3 sm:pr-4">
                <button
                  type="button"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  aria-expanded={menuOpen}
                  className="inline-flex items-center gap-2 py-1.5 text-neutral-900 hover:text-[#C81E2B] transition-colors cursor-pointer"
                >
                  <svg
                    className="h-4 w-4 shrink-0"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                  <span className="text-xs font-semibold tracking-tight">
                    {accessToken ? firstName : "Account"}
                  </span>
                  {accessToken && (
                    <span
                      title="Signed in"
                      className="h-1.5 w-1.5 rounded-full bg-emerald-600 shrink-0"
                    />
                  )}
                  <svg
                    className={`h-3.5 w-3.5 text-neutral-400 transition-transform ${
                      menuOpen ? "rotate-180" : ""
                    }`}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>

                {menuOpen && (
                  <div className="absolute right-0 top-[calc(100%+12px)] w-60 rounded-lg bg-white border border-neutral-200 shadow-lg divide-y divide-neutral-100 z-50">
                    {accessToken ? (
                      <div className="px-4 py-3">
                        <p className="text-[10px] text-neutral-400 uppercase tracking-[0.14em] font-semibold">
                          Signed in
                        </p>
                        <p className="text-sm font-semibold text-neutral-950 truncate mt-0.5">
                          {fullName}
                        </p>
                        {user?.email && (
                          <p className="text-xs text-neutral-500 truncate">
                            {user.email}
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="p-3.5 space-y-2">
                        <p className="text-xs text-neutral-500 leading-relaxed">
                          Sign in to manage cart, orders, and verified
                          warranties.
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => openAuth("login")}
                            className="py-2 px-2.5 rounded-md bg-[#C81E2B] hover:bg-[#A61621] text-white text-xs font-semibold transition-colors cursor-pointer"
                          >
                            Sign In
                          </button>
                          <button
                            type="button"
                            onClick={() => openAuth("register")}
                            className="py-2 px-2.5 rounded-md border border-neutral-300 hover:border-neutral-950 text-neutral-950 text-xs font-semibold transition-colors cursor-pointer"
                          >
                            Register
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Account Navigation */}
                    <div className="py-1">
                      <Link
                        href="/orders"
                        onClick={() => setMenuOpen(false)}
                        className="block px-4 py-2 text-xs font-semibold text-neutral-900 hover:bg-neutral-50 hover:text-[#C81E2B] transition-colors"
                      >
                        My Orders &amp; Payments
                      </Link>
                      {accessToken && needsPhoneCompletion(user) && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setCompleteProfileOpen(true);
                          }}
                          className="w-full text-left px-4 py-2 text-xs font-semibold text-neutral-950 bg-amber-50/70 hover:bg-amber-50 border-l-2 border-[#D4A024] transition-colors cursor-pointer"
                        >
                          Complete Profile · Add Phone
                        </button>
                      )}
                      {accessToken && (
                        <Link
                          href="/account"
                          onClick={() => setMenuOpen(false)}
                          className="block px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50 hover:text-neutral-950 transition-colors"
                        >
                          Account &amp; Profile
                        </Link>
                      )}
                      <Link
                        href="/lipamdogo"
                        onClick={() => setMenuOpen(false)}
                        className="block px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50 hover:text-neutral-950 transition-colors"
                      >
                        Lipa Mdogo
                      </Link>
                      <Link
                        href="/blog"
                        onClick={() => setMenuOpen(false)}
                        className="block px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50 hover:text-neutral-950 transition-colors"
                      >
                        Guides
                      </Link>
                    </div>

                    {accessToken && (
                      <div className="py-1">
                        <button
                          type="button"
                          onClick={() => void handleSignOut()}
                          className="w-full text-left px-4 py-2 text-xs font-semibold text-[#C81E2B] hover:bg-neutral-50 cursor-pointer"
                        >
                          Sign Out
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Watchlist Trigger */}
              {onOpenWatchlist ? (
                <button
                  type="button"
                  onClick={onOpenWatchlist}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 text-xs font-medium text-neutral-700 hover:text-[#C81E2B] transition-colors cursor-pointer"
                >
                  <span>Watchlist</span>
                  <span className="tabular-nums text-neutral-500">
                    ({watchlistCount})
                  </span>
                </button>
              ) : (
                <Link
                  href="/?watchlist=1"
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 text-xs font-medium text-neutral-700 hover:text-[#C81E2B] transition-colors"
                >
                  <span>Watchlist</span>
                  <span className="tabular-nums text-neutral-500">
                    ({watchlistCount})
                  </span>
                </Link>
              )}

              {/* Cart Trigger */}
              {onOpenCart ? (
                <button
                  type="button"
                  onClick={onOpenCart}
                  aria-label={`Shopping cart with ${cartCount} items`}
                  className="pl-3 sm:pl-4 py-1.5 inline-flex items-center gap-2 text-neutral-950 hover:text-[#C81E2B] transition-colors cursor-pointer"
                >
                  <svg
                    className="h-4 w-4 shrink-0"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="8" cy="21" r="1" />
                    <circle cx="19" cy="21" r="1" />
                    <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
                  </svg>
                  <span className="text-xs font-semibold tracking-tight">
                    Cart
                  </span>
                  <span className="text-xs font-bold text-[#C81E2B] tabular-nums">
                    ({cartCount})
                  </span>
                </button>
              ) : (
                <Link
                  href="/?cart=1"
                  aria-label={`Shopping cart with ${cartCount} items`}
                  className="pl-3 sm:pl-4 py-1.5 inline-flex items-center gap-2 text-neutral-950 hover:text-[#C81E2B] transition-colors"
                >
                  <svg
                    className="h-4 w-4 shrink-0"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="8" cy="21" r="1" />
                    <circle cx="19" cy="21" r="1" />
                    <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
                  </svg>
                  <span className="text-xs font-semibold tracking-tight">
                    Cart
                  </span>
                  <span className="text-xs font-bold text-[#C81E2B] tabular-nums">
                    ({cartCount})
                  </span>
                </Link>
              )}
            </div>
          </div>

          {/* Mobile Search Row */}
          <div className="md:hidden pb-3">
            <form
              onSubmit={handleSearchSubmit}
              role="search"
              className="flex items-center border border-neutral-300 focus-within:border-neutral-950 rounded-lg bg-neutral-50/70 focus-within:bg-white transition-colors"
            >
              <svg
                className="h-4 w-4 text-neutral-400 ml-3 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                type="search"
                name="q"
                value={searchValue}
                onChange={(e) => handleSearchInputChange(e.target.value)}
                placeholder="Search products, brands..."
                aria-label="Search products, brands and categories"
                className="w-full bg-transparent px-2.5 py-2 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none"
              />
              {searchValue && (
                <button
                  type="button"
                  onClick={clearSearch}
                  aria-label="Clear search"
                  className="p-1.5 text-neutral-400 hover:text-neutral-900 cursor-pointer"
                >
                  <svg
                    className="h-3.5 w-3.5"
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
              )}
              <button
                type="submit"
                className="px-3.5 py-2 text-xs font-semibold uppercase tracking-wide text-neutral-950 hover:text-[#C81E2B] border-l border-neutral-200 shrink-0 cursor-pointer"
              >
                Go
              </button>
            </form>
          </div>
        </div>

        {/* Tier 2: Horizontal Underline Category Strip */}
        <nav
          aria-label="Product categories and store links"
          className="border-t border-neutral-100 bg-white"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-8">
            <div className="flex items-center gap-6 overflow-x-auto no-scrollbar text-xs whitespace-nowrap">
              <Link
                href="/"
                onClick={() => {
                  if (onSelectAllProducts) onSelectAllProducts();
                }}
                className={`py-3 border-b-2 transition-colors shrink-0 ${
                  pathname === "/" && !selectedCategory && !dealsOnly
                    ? "border-[#C81E2B] text-neutral-950 font-semibold"
                    : "border-transparent text-neutral-500 hover:text-neutral-950 font-medium"
                }`}
              >
                Home
              </Link>

              {onSelectAllProducts ? (
                <button
                  type="button"
                  onClick={onSelectAllProducts}
                  className={`py-3 border-b-2 transition-colors shrink-0 cursor-pointer ${
                    pathname === "/products" && isAllProductsActive
                      ? "border-[#C81E2B] text-neutral-950 font-semibold"
                      : "border-transparent text-neutral-500 hover:text-neutral-950 font-medium"
                  }`}
                >
                  All Products
                </button>
              ) : (
                <Link
                  href="/products"
                  className={`py-3 border-b-2 transition-colors shrink-0 ${
                    pathname === "/products"
                      ? "border-[#C81E2B] text-neutral-950 font-semibold"
                      : "border-transparent text-neutral-500 hover:text-neutral-950 font-medium"
                  }`}
                >
                  All Products
                </Link>
              )}

              {onSelectDeals ? (
                <button
                  type="button"
                  onClick={onSelectDeals}
                  className={`py-3 border-b-2 transition-colors shrink-0 cursor-pointer ${
                    dealsOnly
                      ? "border-[#C81E2B] text-neutral-950 font-semibold"
                      : "border-transparent text-[#C81E2B] hover:text-neutral-950 font-medium"
                  }`}
                >
                  Deals
                </button>
              ) : (
                <Link
                  href="/?deals=1"
                  className="py-3 border-b-2 border-transparent text-[#C81E2B] hover:text-neutral-950 font-medium transition-colors shrink-0"
                >
                  Deals
                </Link>
              )}

              {navCategories.map((cat) => {
                const isSelected =
                  isCatalogRoute && selectedCategory === cat.name;
                return onSelectCategory ? (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => onSelectCategory(cat.name)}
                    className={`py-3 border-b-2 transition-colors shrink-0 cursor-pointer ${
                      isSelected
                        ? "border-[#C81E2B] text-neutral-950 font-semibold"
                        : "border-transparent text-neutral-500 hover:text-neutral-950 font-medium"
                    }`}
                  >
                    {cat.name}
                  </button>
                ) : (
                  <Link
                    key={cat.id}
                    href={`/?category=${encodeURIComponent(cat.name)}`}
                    className="py-3 border-b-2 border-transparent text-neutral-500 hover:text-neutral-950 font-medium transition-colors shrink-0"
                  >
                    {cat.name}
                  </Link>
                );
              })}

              <div className="ml-auto flex items-center gap-6 shrink-0 pl-4">
                <Link
                  href="/lipamdogo"
                  className={`py-3 border-b-2 transition-colors shrink-0 ${
                    pathname?.startsWith("/lipamdogo")
                      ? "border-[#C81E2B] text-neutral-950 font-semibold"
                      : "border-transparent text-neutral-500 hover:text-neutral-950 font-medium"
                  }`}
                >
                  Lipa Mdogo
                </Link>
                <Link
                  href="/blog"
                  className={`py-3 border-b-2 transition-colors shrink-0 ${
                    pathname?.startsWith("/blog")
                      ? "border-[#C81E2B] text-neutral-950 font-semibold"
                      : "border-transparent text-neutral-500 hover:text-neutral-950 font-medium"
                  }`}
                >
                  Guides
                </Link>
                <Link
                  href="/orders"
                  className={`py-3 border-b-2 transition-colors shrink-0 ${
                    pathname?.startsWith("/orders")
                      ? "border-[#C81E2B] text-neutral-950 font-semibold"
                      : "border-transparent text-neutral-500 hover:text-neutral-950 font-medium"
                  }`}
                >
                  My Orders
                </Link>
              </div>
            </div>
          </div>
        </nav>
      </header>

      <AuthModal
        open={authModalOpen}
        initialMode={authMode}
        onClose={() => setAuthModalOpen(false)}
        onSessionChange={(session, meta) => {
          setSessionState({
            accessToken: session.accessToken,
            user: session.user,
          });
          onAuthSessionChange?.(session);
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
          setSessionState({
            accessToken: updatedSession.accessToken,
            user: updatedSession.user,
          });
          onAuthSessionChange?.(updatedSession);
        }}
      />
    </>
  );
}
