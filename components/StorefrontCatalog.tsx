"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Navbar from "./Navbar";
import Footer from "./Footer";
import AuthModal from "./AuthModal";
import CheckoutDrawer from "./CheckoutDrawer";
import CompleteProfileModal from "./CompleteProfileModal";
import {
  addCartItem,
  CartLineItem,
  claimGuestCartOnLogin,
  clearMyCart,
  fetchMyCart,
  normalizeCartPayload,
  removeCartItem,
} from "../lib/cartApi";
import {
  getOrderPaymentStatus,
  OrderPaymentStatusResponse,
  OrderRecord,
  OrderTrackingResponse,
  trackOrderByRef,
} from "../lib/ordersApi";
import {
  BrowseFacets,
  browseProducts,
  CheckoutOptionsResponse,
  DeliveryZoneRecord,
  fetchCheckoutOptions,
  fetchDeliveryZones,
} from "../lib/storefrontExtrasApi";
import {
  ActiveDealRecord,
  ActiveDealsResponse,
  addToWatchlist,
  ClassificationRecord,
  fetchActiveClassifications,
  fetchActiveDeals,
  fetchReviewSummary,
  fetchWatchlist,
  removeFromWatchlist,
  ReviewSummaryResponse,
  submitProductReview,
  WatchlistEntry,
} from "../lib/priority2Api";
import {
  AUTH_SESSION_UPDATED_EVENT,
  AuthUserInfo,
  getStoredTokens,
  isProfilePromptDismissed,
  needsPhoneCompletion,
} from "../lib/authApi";
import {
  catalogFetch,
  CategoryRecord,
  getUnitPrice,
  ProductRecord,
  resolveProductImageUrl,
  SubcategoryRecord,
} from "../lib/productsApi";

function formatKes(amount: number): string {
  return `KES ${Number(amount || 0).toLocaleString("en-KE")}`;
}

function formatRemainingCountdown(
  endsAt?: string,
  nowMs: number = 0
): string {
  if (!endsAt || nowMs <= 0) return "";
  const endMs = Date.parse(endsAt);
  if (Number.isNaN(endMs)) return "";
  const diffSec = Math.max(0, Math.floor((endMs - nowMs) / 1000));
  if (diffSec <= 0) return "Ended";
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  return `${hrs}h ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s left`;
}

function getStockMeta(maxStock: number) {
  if (maxStock <= 0) {
    return {
      label: "Out of stock",
      dotClass: "bg-[#C81E2B]",
      textClass: "text-neutral-400",
    };
  }
  if (maxStock <= 5) {
    return {
      label: `Low stock (${maxStock})`,
      dotClass: "bg-[#D4A024]",
      textClass: "text-neutral-700",
    };
  }
  return {
    label: "In stock",
    dotClass: "bg-emerald-600",
    textClass: "text-neutral-600",
  };
}

const UNDERLINE_FILTER =
  "border-b border-neutral-300 focus:border-neutral-950 bg-transparent py-1.5 text-xs sm:text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none transition-colors";

export default function StorefrontCatalog() {
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [subcategories, setSubcategories] = useState<SubcategoryRecord[]>([]);
  const [classifications, setClassifications] = useState<
    ClassificationRecord[]
  >([]);
  const [facets, setFacets] = useState<BrowseFacets | null>(null);

  // Active deals state (/deal/active)
  const [dealsData, setDealsData] = useState<ActiveDealsResponse>({
    active: [],
    upcoming: [],
  });
  const [nowTick, setNowTick] = useState<number>(0);

  // Server-side /product/browse query & filter state
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [selectedSubcategory, setSelectedSubcategory] = useState("");
  const [selectedClassification, setSelectedClassification] = useState<
    number | ""
  >("");
  const [selectedBrand, setSelectedBrand] = useState("");
  const [selectedCondition, setSelectedCondition] = useState("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [dealsOnly, setDealsOnly] = useState(false);
  const [sortBy, setSortBy] = useState("featured");
  const [page, setPage] = useState(0);
  const [pageSize] = useState(12);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(0);

  // Product modal + Reviews state (/review/summary, /review/save)
  const [activeProduct, setActiveProduct] = useState<ProductRecord | null>(
    null
  );
  const [reviewSummary, setReviewSummary] =
    useState<ReviewSummaryResponse | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [newRating, setNewRating] = useState(5);
  const [newComment, setNewComment] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewNotice, setReviewNotice] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  // Watchlist state (/watchlist)
  const [watchlistEntries, setWatchlistEntries] = useState<WatchlistEntry[]>(
    []
  );
  const [watchlistOpen, setWatchlistOpen] = useState(false);
  const [watchlistBusyId, setWatchlistBusyId] = useState<number | null>(null);

  const [cardQuantities, setCardQuantities] = useState<Record<number, number>>(
    {}
  );
  const [modalQty, setModalQty] = useState(1);

  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUserInfo | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userPhone, setUserPhone] = useState<string>("");
  const [userDefaultAddress, setUserDefaultAddress] = useState<string>("");
  const [loginPromptOpen, setLoginPromptOpen] = useState(false);
  const [completeProfileOpen, setCompleteProfileOpen] = useState(false);
  const [pendingAdd, setPendingAdd] = useState<{
    product: ProductRecord;
    qty: number;
  } | null>(null);

  const [cartLines, setCartLines] = useState<CartLineItem[]>([]);
  const [cartItemCount, setCartItemCount] = useState(0);
  const [cartSubtotal, setCartSubtotal] = useState(0);
  const [cartOpen, setCartOpen] = useState(false);
  const [justAddedToCart, setJustAddedToCart] = useState(false);
  const [cartLoading, setCartLoading] = useState(false);
  const [busyProductId, setBusyProductId] = useState<number | null>(null);
  const [cartMessage, setCartMessage] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const [deliveryZones, setDeliveryZones] = useState<DeliveryZoneRecord[]>([]);
  const [checkoutOptions, setCheckoutOptions] =
    useState<CheckoutOptionsResponse>({
      payOnDeliveryEnabled: true,
      promoCodesEnabled: true,
    });
  const [lastOrderPhone, setLastOrderPhone] = useState("");

  const [lastOrder, setLastOrder] = useState<OrderRecord | null>(null);
  const [paymentStatusInfo, setPaymentStatusInfo] =
    useState<OrderPaymentStatusResponse | null>(null);
  const [trackingInfo, setTrackingInfo] =
    useState<OrderTrackingResponse | null>(null);
  const [orderBanner, setOrderBanner] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Live 1s countdown ticker for active deals
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setNowTick(Date.now()));
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => {
      window.cancelAnimationFrame(frame);
      clearInterval(timer);
    };
  }, []);

  // Close overlays on Escape
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (activeProduct) {
        setActiveProduct(null);
      } else if (watchlistOpen) {
        setWatchlistOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeProduct, watchlistOpen]);

  // Apply URL query parameters when arriving from secondary pages
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q");
    const category = params.get("category");
    const deals = params.get("deals");
    const openWatch = params.get("watchlist");
    const openCart = params.get("cart");

    const frame = window.requestAnimationFrame(() => {
      if (q) setSearch(q);
      if (category) setSelectedCategory(category);
      if (deals === "1") setDealsOnly(true);
      if (openWatch === "1" && getStoredTokens().accessToken) {
        setWatchlistOpen(true);
      }
      if (openCart === "1" && getStoredTokens().accessToken) {
        setCartOpen(true);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const syncAuthState = useCallback(() => {
    const session = getStoredTokens();
    const logged = Boolean(session.accessToken);
    setIsLoggedIn(logged);
    setAuthUser(session.user);
    setUserEmail(session.user?.email || null);
    const phone =
      typeof session.user?.phone === "string" ? session.user.phone : "";
    setUserPhone(phone);
    const defaultAddr =
      typeof session.user?.defaultDeliveryAddress === "string"
        ? session.user.defaultDeliveryAddress
        : "";
    setUserDefaultAddress(defaultAddr);
    if (!logged) {
      setCompleteProfileOpen(false);
    }
    return logged;
  }, []);

  useEffect(() => {
    function handleAuthUpdate() {
      syncAuthState();
    }
    window.addEventListener("storage", handleAuthUpdate);
    window.addEventListener(AUTH_SESSION_UPDATED_EVENT, handleAuthUpdate);
    return () => {
      window.removeEventListener("storage", handleAuthUpdate);
      window.removeEventListener(AUTH_SESSION_UPDATED_EVENT, handleAuthUpdate);
    };
  }, [syncAuthState]);

  const applyCartPayload = useCallback((rawPayload: unknown) => {
    const normalized = normalizeCartPayload(rawPayload);
    setCartLines(normalized.lines);
    setCartItemCount(normalized.itemCount);
    setCartSubtotal(normalized.subtotal);
  }, []);

  const loadCartFromServer = useCallback(async () => {
    if (!syncAuthState()) {
      setCartLines([]);
      setCartItemCount(0);
      setCartSubtotal(0);
      return;
    }
    setCartLoading(true);
    setCartMessage(null);
    try {
      const data = await fetchMyCart();
      applyCartPayload(data);
    } catch (err: unknown) {
      setCartMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to load cart",
      });
    } finally {
      setCartLoading(false);
    }
  }, [applyCartPayload, syncAuthState]);

  const loadWatchlistFromServer = useCallback(async () => {
    if (!syncAuthState()) {
      setWatchlistEntries([]);
      return;
    }
    try {
      const list = await fetchWatchlist();
      setWatchlistEntries(list);
    } catch {
      setWatchlistEntries([]);
    }
  }, [syncAuthState]);

  const loadCheckoutConfig = useCallback(async () => {
    const [zonesRes, optsRes] = await Promise.all([
      fetchDeliveryZones().catch(() => [] as DeliveryZoneRecord[]),
      fetchCheckoutOptions().catch(
        () =>
          ({
            payOnDeliveryEnabled: true,
            promoCodesEnabled: true,
          }) as CheckoutOptionsResponse
      ),
    ]);

    const activeZones = zonesRes
      .filter((z) => z.status === undefined || z.status === 1)
      .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));

    setDeliveryZones(activeZones);
    setCheckoutOptions(optsRes);
  }, []);

  const loadTaxonomyAndDeals = useCallback(async () => {
    const [catRes, subRes, classRes, dealsRes] = await Promise.all([
      catalogFetch<CategoryRecord[]>("/productcategory/findAll", false).catch(
        () => ({ data: [], status: 200, url: "" })
      ),
      catalogFetch<SubcategoryRecord[]>(
        "/productcategory/findAllSubcategories",
        false
      ).catch(() => ({ data: [], status: 200, url: "" })),
      fetchActiveClassifications().catch(() => [] as ClassificationRecord[]),
      fetchActiveDeals().catch(
        () => ({ active: [], upcoming: [] }) as ActiveDealsResponse
      ),
    ]);
    setCategories(Array.isArray(catRes.data) ? catRes.data : []);
    setSubcategories(Array.isArray(subRes.data) ? subRes.data : []);
    setClassifications(classRes);
    setDealsData(dealsRes);
  }, []);

  const loadBrowsedProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await browseProducts({
        q: search,
        category: selectedCategory,
        subcategory: selectedSubcategory,
        classification: selectedClassification,
        brand: selectedBrand,
        condition: selectedCondition,
        minPrice: minPrice ? Number(minPrice) : "",
        maxPrice: maxPrice ? Number(maxPrice) : "",
        inStock: inStockOnly,
        deals: dealsOnly,
        sort: sortBy,
        page,
        size: pageSize,
      });

      const list = Array.isArray(res.items) ? res.items : [];
      setProducts(list);
      setFacets(res.facets || null);
      setTotalItems(typeof res.total === "number" ? res.total : list.length);
      setTotalPages(
        typeof res.pages === "number"
          ? res.pages
          : list.length > 0
          ? 1
          : 0
      );
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to browse products"
      );
    } finally {
      setLoading(false);
    }
  }, [
    search,
    selectedCategory,
    selectedSubcategory,
    selectedClassification,
    selectedBrand,
    selectedCondition,
    minPrice,
    maxPrice,
    inStockOnly,
    dealsOnly,
    sortBy,
    page,
    pageSize,
  ]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      void loadTaxonomyAndDeals();
      void loadCartFromServer();
      void loadWatchlistFromServer();
      void loadCheckoutConfig();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    loadTaxonomyAndDeals,
    loadCartFromServer,
    loadWatchlistFromServer,
    loadCheckoutConfig,
  ]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      void loadBrowsedProducts();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [loadBrowsedProducts]);

  const watchedProductIds = new Set<number>(
    watchlistEntries
      .map((w) => Number(w.productId ?? w.productid ?? w.product?.id ?? 0))
      .filter((id) => id > 0)
  );

  async function openProductDetailsWithReviews(
    product: ProductRecord,
    qty = 1
  ) {
    setModalQty(qty);
    setActiveProduct(product);
    setReviewSummary(null);
    setReviewNotice(null);
    setNewComment("");
    setNewRating(5);
    setReviewLoading(true);
    try {
      const summary = await fetchReviewSummary(product.id);
      setReviewSummary(summary);
    } catch (err: unknown) {
      setReviewNotice({
        type: "err",
        text:
          err instanceof Error
            ? err.message
            : "Could not load reviews for this item",
      });
    } finally {
      setReviewLoading(false);
    }
  }

  async function handleSubmitReview(e: React.FormEvent) {
    e.preventDefault();
    if (!activeProduct) return;
    if (!syncAuthState()) {
      setLoginPromptOpen(true);
      return;
    }
    setSubmittingReview(true);
    setReviewNotice(null);
    try {
      await submitProductReview({
        productId: activeProduct.id,
        rating: newRating,
        comment: newComment,
      });
      setNewComment("");
      setReviewNotice({ type: "ok", text: "Thank you — your review is live." });
      const updated = await fetchReviewSummary(activeProduct.id);
      setReviewSummary(updated);
    } catch (err: unknown) {
      setReviewNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to submit review",
      });
    } finally {
      setSubmittingReview(false);
    }
  }

  async function handleToggleWatchlist(productId: number) {
    if (!syncAuthState()) {
      setLoginPromptOpen(true);
      return;
    }
    setWatchlistBusyId(productId);
    try {
      if (watchedProductIds.has(productId)) {
        await removeFromWatchlist(productId);
      } else {
        await addToWatchlist(productId);
      }
      await loadWatchlistFromServer();
    } catch (err: unknown) {
      setOrderBanner({
        type: "err",
        text:
          err instanceof Error ? err.message : "Could not update watchlist",
      });
    } finally {
      setWatchlistBusyId(null);
    }
  }

  function getCardQty(product: ProductRecord): number {
    const maxStock = Math.max(1, Number(product.quantity || 1));
    const current = cardQuantities[product.id] ?? 1;
    return Math.min(maxStock, Math.max(1, current));
  }

  function setCardQty(product: ProductRecord, nextQty: number) {
    const maxStock = Math.max(1, Number(product.quantity || 1));
    const clamped = Math.min(maxStock, Math.max(1, nextQty));
    setCardQuantities((prev) => ({ ...prev, [product.id]: clamped }));
  }

  async function executeAddToCart(product: ProductRecord, qty = 1) {
    const cleanQty = Math.max(1, Math.floor(qty));
    setCartLoading(true);
    setBusyProductId(product.id);
    setCartMessage(null);
    try {
      const res = await addCartItem(product.id, cleanQty);
      applyCartPayload(res);
      setJustAddedToCart(true);
      setCartOpen(true);
      setCartMessage({
        type: "ok",
        text: `Added ${cleanQty} × "${product.name}" to your cart.`,
      });
    } catch (err: unknown) {
      setJustAddedToCart(false);
      setCartOpen(true);
      setCartMessage({
        type: "err",
        text:
          err instanceof Error ? err.message : "Failed to add item to cart",
      });
    } finally {
      setCartLoading(false);
      setBusyProductId(null);
    }
  }

  function handleAddToCartClick(product: ProductRecord, qty = 1) {
    if (!syncAuthState()) {
      setPendingAdd({ product, qty });
      setLoginPromptOpen(true);
      return;
    }
    void executeAddToCart(product, qty);
  }

  function handleOpenCartClick() {
    if (!syncAuthState()) {
      setPendingAdd(null);
      setLoginPromptOpen(true);
      return;
    }
    setJustAddedToCart(false);
    setCartOpen(true);
    void loadCartFromServer();
    void loadCheckoutConfig();
  }

  function handleOpenWatchlistClick() {
    if (!syncAuthState()) {
      setLoginPromptOpen(true);
      return;
    }
    setWatchlistOpen(true);
    void loadWatchlistFromServer();
  }

  async function handleIncrementCartLine(line: CartLineItem) {
    setCartLoading(true);
    setBusyProductId(line.productId);
    setCartMessage(null);
    try {
      const res = await addCartItem(line.productId, 1);
      applyCartPayload(res);
    } catch (err: unknown) {
      setCartMessage({
        type: "err",
        text:
          err instanceof Error ? err.message : "Failed to increase quantity",
      });
    } finally {
      setCartLoading(false);
      setBusyProductId(null);
    }
  }

  async function handleDecrementCartLine(line: CartLineItem) {
    if (line.quantity <= 1) {
      await handleRemoveItem(line.productId);
      return;
    }
    setCartLoading(true);
    setBusyProductId(line.productId);
    setCartMessage(null);
    try {
      const targetQty = line.quantity - 1;
      await removeCartItem(line.productId);
      const res = await addCartItem(line.productId, targetQty);
      applyCartPayload(res);
    } catch (err: unknown) {
      setCartMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to update quantity",
      });
      await loadCartFromServer();
    } finally {
      setCartLoading(false);
      setBusyProductId(null);
    }
  }

  async function handleRemoveItem(productId: number) {
    setCartLoading(true);
    setBusyProductId(productId);
    setCartMessage(null);
    try {
      const res = await removeCartItem(productId);
      applyCartPayload(res);
      setCartMessage({
        type: "ok",
        text: `Removed item #${productId} from cart.`,
      });
    } catch (err: unknown) {
      setCartMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to remove item",
      });
    } finally {
      setCartLoading(false);
      setBusyProductId(null);
    }
  }

  async function handleClearCart() {
    setCartLoading(true);
    setCartMessage(null);
    try {
      const res = await clearMyCart();
      applyCartPayload(res);
      setCartMessage({ type: "ok", text: "Cart cleared." });
    } catch (err: unknown) {
      setCartMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to clear cart",
      });
    } finally {
      setCartLoading(false);
    }
  }

  function handleDrawerOrderConfirmed(
    order: OrderRecord,
    meta: {
      methodLabel: string;
      receipt?: string;
      bannerText: string;
      phoneUsed?: string;
    }
  ) {
    setLastOrder(order);
    if (meta.phoneUsed) setLastOrderPhone(meta.phoneUsed);
    setPaymentStatusInfo(null);
    setTrackingInfo(null);
    setOrderBanner({
      type: "ok",
      text: meta.bannerText,
    });
    if (isLoggedIn) {
      void loadCartFromServer();
    }
    void loadBrowsedProducts();
  }

  async function handleCheckPaymentStatus() {
    if (!lastOrder) return;
    setOrderBanner(null);
    try {
      const st = await getOrderPaymentStatus(
        lastOrder.id,
        lastOrder.paybillref || "Nil"
      );
      setPaymentStatusInfo(st);
    } catch (err: unknown) {
      setOrderBanner({
        type: "err",
        text:
          err instanceof Error
            ? err.message
            : "Failed to check payment status",
      });
    }
  }

  async function handleTrackOrder() {
    if (!lastOrder?.orderid) return;
    setOrderBanner(null);
    try {
      const tr = await trackOrderByRef(
        lastOrder.orderid,
        lastOrderPhone || userPhone || "0712345678"
      );
      setTrackingInfo(tr);
    } catch (err: unknown) {
      setOrderBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to track order",
      });
    }
  }

  function resetBrowseFilters() {
    setSearch("");
    setSelectedCategory("");
    setSelectedSubcategory("");
    setSelectedClassification("");
    setSelectedBrand("");
    setSelectedCondition("");
    setMinPrice("");
    setMaxPrice("");
    setInStockOnly(false);
    setDealsOnly(false);
    setSortBy("featured");
    setPage(0);
  }

  function handleRefreshAll() {
    void loadTaxonomyAndDeals();
    void loadBrowsedProducts();
    void loadCheckoutConfig();
    if (syncAuthState()) {
      void loadCartFromServer();
      void loadWatchlistFromServer();
    }
  }

  const activeDealsList = dealsData.active || [];
  const reviewItemsList = reviewSummary?.reviews || reviewSummary?.items || [];
  const avgRating =
    reviewSummary?.averageRating ?? reviewSummary?.average ?? 0;
  const totalReviewsCount =
    reviewSummary?.totalReviews ??
    reviewSummary?.count ??
    reviewItemsList.length;
  const canSubmitReview =
    reviewSummary?.can_review ?? reviewSummary?.canReview ?? isLoggedIn;
  const cannotReviewReason =
    reviewSummary?.cannot_review_reason || reviewSummary?.cannotReviewReason;

  const hasActiveFilters = Boolean(
    search ||
      selectedCategory ||
      selectedSubcategory ||
      selectedClassification ||
      selectedBrand ||
      selectedCondition ||
      minPrice ||
      maxPrice ||
      inStockOnly ||
      dealsOnly ||
      sortBy !== "featured"
  );

  const activeProductImg = activeProduct
    ? resolveProductImageUrl(activeProduct.coverimage)
    : null;
  const activeProductStock = activeProduct
    ? getStockMeta(Math.max(0, Number(activeProduct.quantity || 0)))
    : null;

  return (
    <div className="min-h-screen bg-white text-neutral-950 flex flex-col">
      <Navbar
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(0);
        }}
        cartCount={isLoggedIn ? cartItemCount : 0}
        onOpenCart={handleOpenCartClick}
        watchlistCount={isLoggedIn ? watchedProductIds.size : 0}
        onOpenWatchlist={handleOpenWatchlistClick}
        categories={categories}
        selectedCategory={selectedCategory}
        onSelectCategory={(catName) => {
          setSelectedCategory(catName);
          setSelectedSubcategory("");
          setDealsOnly(false);
          setPage(0);
        }}
        dealsOnly={dealsOnly}
        onSelectDeals={() => {
          setDealsOnly((prev) => !prev);
          setSelectedCategory("");
          setSelectedSubcategory("");
          setPage(0);
        }}
        onSelectAllProducts={resetBrowseFilters}
        onRefreshCatalog={handleRefreshAll}
        onAuthSessionChange={(session) => {
          const authed = Boolean(session.accessToken);
          setIsLoggedIn(authed);
          setUserEmail(session.user?.email || null);
          if (authed) {
            void loadCartFromServer();
            void loadWatchlistFromServer();
          } else {
            setCartLines([]);
            setCartItemCount(0);
            setCartSubtotal(0);
            setWatchlistEntries([]);
          }
        }}
      />

      {/* Editorial Value Strip */}
      <div className="border-b border-neutral-200 bg-neutral-50/50">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-3 flex flex-wrap items-center justify-between gap-y-1.5 text-[11px] sm:text-xs text-neutral-600">
          <div className="flex items-center divide-x divide-neutral-300">
            <span className="pr-3 sm:pr-4 font-medium text-neutral-900">
              Genuine Electronics
            </span>
            <span className="px-3 sm:px-4">Verified Warranty</span>
            <span className="pl-3 sm:pl-4">4-Digit Handover PIN</span>
          </div>
          <span className="hidden md:inline text-neutral-500">
            {isLoggedIn
              ? `Signed in as ${userEmail || "verified account"}`
              : "Nairobi CBD Pickup · Nationwide Courier Delivery"}
          </span>
        </div>
      </div>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 pt-8 sm:pt-10 pb-20 space-y-10">
        {/* Minimal Editorial Intro Header */}
        <section className="pb-8 border-b border-neutral-200 flex flex-col sm:flex-row sm:items-end justify-between gap-5">
          <div className="space-y-1.5 max-w-xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#C81E2B]">
              KilaKitu Storefront
            </p>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-neutral-950 leading-tight">
              Genuine tech, verified warranties, transparent pricing.
            </h1>
            <p className="text-xs text-neutral-500 pt-1">
              {totalItems > 0 ? (
                <span className="tabular-nums">
                  {totalItems} {totalItems === 1 ? "item" : "items"} available
                </span>
              ) : (
                "Browse live inventory from our verified store"
              )}
              {selectedCategory ? ` · ${selectedCategory}` : ""}
              {dealsOnly ? " · Active Deals" : ""}
              {!isLoggedIn ? " · Sign in to save cart & place orders" : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3.5 text-xs shrink-0">
            <button
              type="button"
              onClick={() => {
                if (dealsOnly) {
                  setDealsOnly(false);
                } else {
                  setDealsOnly(true);
                }
                setPage(0);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-neutral-950 hover:bg-[#C81E2B] text-white font-semibold tracking-wide transition-colors cursor-pointer"
            >
              <span>{dealsOnly ? "Browse Full Catalog" : "Shop Active Deals"}</span>
              <svg
                className="h-3.5 w-3.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M5 12h14" />
                <path d="m12 5 7 7-7 7" />
              </svg>
            </button>
            <button
              type="button"
              onClick={handleOpenWatchlistClick}
              className="font-semibold text-neutral-700 hover:text-[#C81E2B] underline underline-offset-4 transition-colors cursor-pointer tabular-nums"
            >
              Watchlist ({isLoggedIn ? watchedProductIds.size : 0})
            </button>
            <button
              type="button"
              onClick={handleRefreshAll}
              className="font-medium text-neutral-500 hover:text-neutral-950 transition-colors cursor-pointer"
            >
              Refresh
            </button>
          </div>
        </section>

        {/* Order Feedback Banner */}
        {orderBanner && (
          <div
            role={orderBanner.type === "err" ? "alert" : "status"}
            className={`border-l-2 px-4 py-3 text-xs flex items-center justify-between gap-4 ${
              orderBanner.type === "ok"
                ? "border-emerald-600 bg-emerald-50/70 text-emerald-950"
                : "border-[#C81E2B] bg-neutral-50 text-[#C81E2B]"
            }`}
          >
            <span className="font-medium">{orderBanner.text}</span>
            <button
              type="button"
              onClick={() => setOrderBanner(null)}
              className="font-semibold underline underline-offset-4 shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Latest Order Confirmation Card */}
        {lastOrder && (
          <section className="rounded-lg bg-white border border-neutral-200 p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-neutral-100">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#C81E2B]">
                    Latest Order
                  </span>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-neutral-900 border border-[#D4A024] font-mono tabular-nums">
                    {lastOrder.orderid || `#${lastOrder.id}`}
                  </span>
                </div>
                <p className="text-neutral-600 tabular-nums">
                  Order PK #{lastOrder.id} · Ref {lastOrder.paybillref || "Nil"}{" "}
                  · Total{" "}
                  <strong className="text-neutral-950">
                    {formatKes(Number(lastOrder.totalcost || 0))}
                  </strong>{" "}
                  · Paid {formatKes(Number(lastOrder.amountpaid || 0))} · Bal{" "}
                  {formatKes(Number(lastOrder.balance || 0))}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href="/orders"
                  className="rounded-md bg-[#C81E2B] hover:bg-[#A61621] text-white px-3.5 py-2 text-xs font-semibold tracking-wide transition-colors"
                >
                  Open Orders Page
                </Link>
                <button
                  type="button"
                  onClick={() => void handleCheckPaymentStatus()}
                  className="rounded-md border border-neutral-300 hover:border-neutral-950 bg-white px-3 py-2 text-xs font-semibold text-neutral-900 transition-colors cursor-pointer"
                >
                  Check Payment Status
                </button>
                <button
                  type="button"
                  onClick={() => void handleTrackOrder()}
                  className="rounded-md border border-neutral-300 hover:border-neutral-950 bg-white px-3 py-2 text-xs font-semibold text-neutral-900 transition-colors cursor-pointer"
                >
                  Track Order
                </button>
              </div>
            </div>

            {paymentStatusInfo && (
              <pre className="rounded-md bg-neutral-50 border border-neutral-200 p-3 text-[11px] font-mono overflow-auto text-neutral-700">
                {JSON.stringify(paymentStatusInfo, null, 2)}
              </pre>
            )}

            {trackingInfo && (
              <pre className="rounded-md bg-neutral-50 border border-neutral-200 p-3 text-[11px] font-mono overflow-auto text-neutral-700">
                {JSON.stringify(trackingInfo, null, 2)}
              </pre>
            )}
          </section>
        )}

        {/* Active Deals Strip (GET /deal/active) */}
        {activeDealsList.length > 0 && (
          <section
            aria-labelledby="section-active-deals"
            className="space-y-5 pb-8 border-b border-neutral-200"
          >
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-0.5">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#C81E2B]">
                  Biggest Price Drops
                </p>
                <h2
                  id="section-active-deals"
                  className="text-lg sm:text-xl font-semibold tracking-tight text-neutral-950 tabular-nums"
                >
                  Active Deals ({activeDealsList.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDealsOnly((prev) => !prev);
                  setPage(0);
                }}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold border transition-colors cursor-pointer ${
                  dealsOnly
                    ? "bg-[#C81E2B] border-[#C81E2B] text-white"
                    : "bg-white border-neutral-300 text-neutral-900 hover:border-[#C81E2B] hover:text-[#C81E2B]"
                }`}
              >
                {dealsOnly ? "Showing Deals Only · Clear" : "Filter Deals Only"}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {activeDealsList.slice(0, 3).map((deal: ActiveDealRecord) => {
                const label =
                  deal.title ||
                  deal.name ||
                  deal.productName ||
                  deal.product?.name ||
                  `Deal #${deal.id}`;
                const countdown = formatRemainingCountdown(
                  deal.endsAt,
                  nowTick
                );
                return (
                  <div
                    key={deal.id}
                    className="rounded-lg bg-white border border-neutral-200 hover:border-neutral-400 transition-colors p-4 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-medium text-neutral-950 truncate">
                        {label}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums">
                        <span className="font-semibold text-[#C81E2B]">
                          {deal.dealPrice !== undefined
                            ? formatKes(Number(deal.dealPrice))
                            : deal.discountPercent
                            ? `${deal.discountPercent}% off`
                            : "Limited Offer"}
                        </span>
                        {countdown && (
                          <span className="text-[11px] font-mono text-neutral-500">
                            · {countdown}
                          </span>
                        )}
                      </div>
                    </div>
                    {deal.product && (
                      <button
                        type="button"
                        onClick={() => handleAddToCartClick(deal.product!, 1)}
                        className="rounded-md border border-neutral-200 hover:border-[#C81E2B] hover:bg-[#C81E2B] hover:text-white text-neutral-950 px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer shrink-0"
                      >
                        Add
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Faceted Filter Bar & Catalog Header */}
        <section aria-labelledby="section-catalog" className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-0.5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#D4A024]">
                Curated Picks
              </p>
              <h2
                id="section-catalog"
                className="text-lg sm:text-xl font-semibold tracking-tight text-neutral-950"
              >
                {selectedCategory || (dealsOnly ? "Active Deals" : "All Products")}
              </h2>
            </div>

            <div className="flex items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-2 text-neutral-500">
                <span className="uppercase tracking-wider text-[10px] font-semibold">
                  Sort
                </span>
                <select
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value);
                    setPage(0);
                  }}
                  className={UNDERLINE_FILTER}
                >
                  <option value="featured">Featured</option>
                  <option value="price-low">Price: Low to High</option>
                  <option value="price-high">Price: High to Low</option>
                  <option value="discount">Biggest Discount</option>
                  <option value="newest">Newest</option>
                  <option value="name">Name (A–Z)</option>
                </select>
              </label>
            </div>
          </div>

          {/* Clean Underline Filter Bar */}
          <div className="pb-5 border-b border-neutral-200 flex flex-wrap items-center gap-x-4 gap-y-3 text-xs">
            <select
              aria-label="Filter by category"
              value={selectedCategory}
              onChange={(e) => {
                setSelectedCategory(e.target.value);
                setSelectedSubcategory("");
                setPage(0);
              }}
              className={UNDERLINE_FILTER}
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by subcategory"
              value={selectedSubcategory}
              onChange={(e) => {
                setSelectedSubcategory(e.target.value);
                setPage(0);
              }}
              className={UNDERLINE_FILTER}
            >
              <option value="">All Subcategories</option>
              {subcategories.map((sc) => (
                <option key={sc.id} value={sc.name}>
                  {sc.name}
                </option>
              ))}
            </select>

            {classifications.length > 0 && (
              <select
                aria-label="Filter by collection"
                value={selectedClassification}
                onChange={(e) => {
                  const v = e.target.value;
                  setSelectedClassification(v ? Number(v) : "");
                  setPage(0);
                }}
                className={UNDERLINE_FILTER}
              >
                <option value="">All Collections</option>
                {classifications.map((cl) => (
                  <option key={cl.id} value={cl.id}>
                    {cl.name}
                  </option>
                ))}
              </select>
            )}

            {facets?.brands && facets.brands.length > 0 && (
              <select
                aria-label="Filter by brand"
                value={selectedBrand}
                onChange={(e) => {
                  setSelectedBrand(e.target.value);
                  setPage(0);
                }}
                className={UNDERLINE_FILTER}
              >
                <option value="">All Brands</option>
                {facets.brands.map((b) => (
                  <option key={b.value} value={b.value}>
                    {b.value} ({b.count})
                  </option>
                ))}
              </select>
            )}

            {facets?.conditions && facets.conditions.length > 0 && (
              <select
                aria-label="Filter by condition"
                value={selectedCondition}
                onChange={(e) => {
                  setSelectedCondition(e.target.value);
                  setPage(0);
                }}
                className={UNDERLINE_FILTER}
              >
                <option value="">All Conditions</option>
                {facets.conditions.map((cond) => (
                  <option key={cond.value} value={cond.value}>
                    {cond.value} ({cond.count})
                  </option>
                ))}
              </select>
            )}

            <input
              type="number"
              min="0"
              aria-label="Minimum price in KES"
              placeholder={
                facets?.priceMin !== undefined
                  ? `Min KES (${facets.priceMin})`
                  : "Min KES"
              }
              value={minPrice}
              onChange={(e) => {
                setMinPrice(e.target.value);
                setPage(0);
              }}
              className={`${UNDERLINE_FILTER} w-28 tabular-nums`}
            />

            <input
              type="number"
              min="0"
              aria-label="Maximum price in KES"
              placeholder={
                facets?.priceMax !== undefined
                  ? `Max KES (${facets.priceMax})`
                  : "Max KES"
              }
              value={maxPrice}
              onChange={(e) => {
                setMaxPrice(e.target.value);
                setPage(0);
              }}
              className={`${UNDERLINE_FILTER} w-28 tabular-nums`}
            />

            <label className="inline-flex items-center gap-2 cursor-pointer text-neutral-700 hover:text-neutral-950 select-none">
              <input
                type="checkbox"
                checked={inStockOnly}
                onChange={(e) => {
                  setInStockOnly(e.target.checked);
                  setPage(0);
                }}
                className="h-3.5 w-3.5 accent-[#C81E2B] rounded border-neutral-300 cursor-pointer"
              />
              <span>In Stock</span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer text-neutral-700 hover:text-neutral-950 select-none">
              <input
                type="checkbox"
                checked={dealsOnly}
                onChange={(e) => {
                  setDealsOnly(e.target.checked);
                  setPage(0);
                }}
                className="h-3.5 w-3.5 accent-[#C81E2B] rounded border-neutral-300 cursor-pointer"
              />
              <span>Active Deals</span>
            </label>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetBrowseFilters}
                className="ml-auto text-xs font-semibold text-neutral-600 hover:text-[#C81E2B] underline underline-offset-4 transition-colors cursor-pointer"
              >
                Reset Filters
              </button>
            )}
          </div>

          {/* API Error State */}
          {error && (
            <div
              role="alert"
              className="border-l-2 border-[#C81E2B] bg-neutral-50 px-4 py-3 text-xs text-[#C81E2B] font-medium"
            >
              {error}
            </div>
          )}

          {/* Product Grid */}
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-10">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="space-y-3 animate-pulse">
                  <div className="aspect-square bg-[#F7F7F7] border border-neutral-200/70" />
                  <div className="h-3 w-1/3 bg-neutral-100 rounded" />
                  <div className="h-4 w-4/5 bg-neutral-100 rounded" />
                  <div className="h-4 w-1/2 bg-neutral-100 rounded" />
                </div>
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="py-16 border border-neutral-200 rounded-lg text-center space-y-3">
              <p className="text-sm font-semibold text-neutral-950">
                No products match your current filters
              </p>
              <p className="text-xs text-neutral-500">
                Try broadening your search terms or clearing active filters.
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetBrowseFilters}
                  className="inline-flex items-center px-4 py-2 rounded-md bg-neutral-950 hover:bg-[#C81E2B] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Reset All Filters
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-10">
                {products.map((p) => {
                  const unitPrice = getUnitPrice(p);
                  const baseCost = Number(p.cost || 0);
                  const discountVal = Number(p.discount || 0);
                  const hasDiscount = discountVal > 0 && baseCost > unitPrice;
                  const discountPct = hasDiscount
                    ? Math.round((discountVal / baseCost) * 100)
                    : 0;
                  const imgUrl = resolveProductImageUrl(p.coverimage);
                  const maxStock = Math.max(0, Number(p.quantity || 0));
                  const outOfStock = maxStock <= 0;
                  const stockMeta = getStockMeta(maxStock);
                  const qty = getCardQty(p);
                  const isBusy = busyProductId === p.id;
                  const isWatched = isLoggedIn && watchedProductIds.has(p.id);

                  return (
                    <article
                      key={p.id}
                      className="group flex flex-col justify-between h-full"
                    >
                      <div className="flex-1 flex flex-col">
                        {/* Square Studio Image Frame */}
                        <div className="relative aspect-square bg-[#F7F7F7] border border-neutral-200/70 group-hover:border-neutral-400 transition-colors overflow-hidden flex items-center justify-center p-5">
                          <button
                            type="button"
                            onClick={() =>
                              void openProductDetailsWithReviews(p, qty)
                            }
                            aria-label={`View details for ${p.name}`}
                            className="w-full h-full flex items-center justify-center cursor-pointer focus:outline-none"
                          >
                            {imgUrl ? (
                              <img
                                src={imgUrl}
                                alt={p.name}
                                loading="lazy"
                                decoding="async"
                                onError={(e) => {
                                  e.currentTarget.style.display = "none";
                                }}
                                className="w-full h-full object-contain group-hover:scale-[1.03] transition-transform duration-300"
                              />
                            ) : (
                              <span className="text-xs text-neutral-400">
                                Image unavailable
                              </span>
                            )}
                          </button>

                          {/* Unboxed Editorial Discount Label */}
                          {hasDiscount && discountPct > 0 && (
                            <span className="absolute top-3 left-3 text-[11px] font-semibold tracking-wide text-[#C81E2B] tabular-nums pointer-events-none">
                              -{discountPct}%
                            </span>
                          )}

                          {/* Watchlist Toggle */}
                          <button
                            type="button"
                            disabled={watchlistBusyId === p.id}
                            onClick={() => void handleToggleWatchlist(p.id)}
                            className={`absolute top-2.5 right-2.5 px-2 py-1 rounded-md bg-white/90 hover:bg-white border border-neutral-200/80 text-[11px] font-medium transition-colors cursor-pointer ${
                              isWatched
                                ? "text-[#D4A024] border-[#D4A024]/60"
                                : "text-neutral-600 hover:text-neutral-950"
                            }`}
                          >
                            {isWatched ? "★ Watched" : "☆ Watch"}
                          </button>
                        </div>

                        {/* Typographic Product Details */}
                        <div className="pt-3.5 space-y-1 flex-1">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold uppercase tracking-[0.08em] text-neutral-500 truncate">
                              {p.brand || p.category || "KilaKitu"}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1.5 font-medium shrink-0 ${stockMeta.textClass}`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${stockMeta.dotClass}`}
                              />
                              <span className="tabular-nums">
                                {stockMeta.label}
                              </span>
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              void openProductDetailsWithReviews(p, qty)
                            }
                            className="block text-left text-sm sm:text-[15px] font-medium text-neutral-950 group-hover:text-[#C81E2B] transition-colors line-clamp-2 leading-snug cursor-pointer"
                          >
                            {p.name}
                          </button>

                          {(p.warranty || p.category) && (
                            <p className="text-xs text-neutral-500 pt-0.5 truncate">
                              {p.warranty || p.category}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Hairline Price Footer + Stepper + Add to Cart */}
                      <div className="mt-3 pt-2.5 border-t border-neutral-100 space-y-2.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                          <span className="text-sm sm:text-base font-semibold text-neutral-950 tabular-nums">
                            {formatKes(unitPrice)}
                          </span>
                          {hasDiscount && (
                            <span className="text-xs text-neutral-400 line-through tabular-nums">
                              {formatKes(baseCost)}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="inline-flex items-center border border-neutral-200 rounded-md bg-white">
                            <button
                              type="button"
                              aria-label="Decrease quantity"
                              disabled={outOfStock || qty <= 1}
                              onClick={() => setCardQty(p, qty - 1)}
                              className="px-2 py-1 text-xs font-medium text-neutral-600 hover:text-neutral-950 disabled:opacity-35 cursor-pointer"
                            >
                              −
                            </button>
                            <span className="px-2 text-xs font-semibold text-neutral-950 tabular-nums">
                              {qty}
                            </span>
                            <button
                              type="button"
                              aria-label="Increase quantity"
                              disabled={outOfStock || qty >= maxStock}
                              onClick={() => setCardQty(p, qty + 1)}
                              className="px-2 py-1 text-xs font-medium text-neutral-600 hover:text-neutral-950 disabled:opacity-35 cursor-pointer"
                            >
                              +
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              void openProductDetailsWithReviews(p, qty)
                            }
                            className="text-[11px] font-medium text-neutral-500 hover:text-neutral-950 underline underline-offset-4 transition-colors cursor-pointer"
                          >
                            Details &amp; Reviews
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={outOfStock || isBusy}
                          onClick={() => handleAddToCartClick(p, qty)}
                          className="w-full py-2 px-3 rounded-md border border-neutral-200 hover:border-[#C81E2B] hover:bg-[#C81E2B] hover:text-white disabled:opacity-40 disabled:hover:border-neutral-200 disabled:hover:bg-white disabled:hover:text-neutral-500 text-neutral-950 text-xs font-semibold tracking-wide transition-colors cursor-pointer tabular-nums"
                        >
                          {isBusy
                            ? "Adding..."
                            : outOfStock
                            ? "Out of Stock"
                            : qty > 1
                            ? `Add ${qty} to Cart · ${formatKes(unitPrice * qty)}`
                            : "Add to Cart"}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="pt-8 border-t border-neutral-200 flex items-center justify-between text-xs">
                  <span className="text-neutral-500 tabular-nums">
                    Page {page + 1} of {totalPages} · {totalItems} items
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={page <= 0}
                      onClick={() => setPage((p) => Math.max(0, p - 1))}
                      className="rounded-md border border-neutral-300 hover:border-neutral-950 disabled:opacity-40 bg-white px-3.5 py-1.5 font-semibold text-neutral-900 transition-colors cursor-pointer"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={page + 1 >= totalPages}
                      onClick={() => setPage((p) => p + 1)}
                      className="rounded-md border border-neutral-300 hover:border-neutral-950 disabled:opacity-40 bg-white px-3.5 py-1.5 font-semibold text-neutral-900 transition-colors cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </main>

      <Footer />

      {/* Product Detail & Reviews Modal */}
      {activeProduct && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={activeProduct.name}
          onClick={() => setActiveProduct(null)}
          className="fixed inset-0 z-50 bg-neutral-950/50 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-sheet-up w-full max-w-3xl bg-white border border-neutral-200 rounded-xl shadow-xl overflow-hidden my-8 max-h-[90vh] flex flex-col"
          >
            {/* Top Bar */}
            <div className="px-6 py-4 border-b border-neutral-100 flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-neutral-400 truncate">
                <span className="text-[#C81E2B]">
                  {activeProduct.brand || activeProduct.category || "KilaKitu"}
                </span>
                {activeProduct.subcategory && (
                  <>
                    <span>/</span>
                    <span>{activeProduct.subcategory}</span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleToggleWatchlist(activeProduct.id)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    isLoggedIn && watchedProductIds.has(activeProduct.id)
                      ? "border-[#D4A024] bg-amber-50 text-neutral-900"
                      : "border-neutral-200 text-neutral-600 hover:border-neutral-950 hover:text-neutral-950"
                  }`}
                >
                  {isLoggedIn && watchedProductIds.has(activeProduct.id)
                    ? "★ Watched"
                    : "☆ Watch"}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveProduct(null)}
                  aria-label="Close product details"
                  className="p-1.5 -mr-1.5 rounded-full text-neutral-400 hover:text-neutral-950 hover:bg-neutral-100 transition-colors cursor-pointer"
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
            </div>

            {/* Scrollable Body */}
            <div className="overflow-y-auto">
              {/* 2-Column Editorial Product Split */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 p-6">
                {/* Left: Square Studio Image */}
                <div className="aspect-square bg-[#F7F7F7] border border-neutral-200/70 rounded-lg flex items-center justify-center p-6 overflow-hidden">
                  {activeProductImg ? (
                    <img
                      src={activeProductImg}
                      alt={activeProduct.name}
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-neutral-400">
                      Image unavailable
                    </span>
                  )}
                </div>

                {/* Right: Pricing, Stock, Quantity & Crimson CTA */}
                <div className="flex flex-col justify-between gap-5">
                  <div className="space-y-3">
                    <h3 className="text-xl font-semibold tracking-tight text-neutral-950 leading-snug">
                      {activeProduct.name}
                    </h3>

                    {activeProductStock && (
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <span
                          className={`inline-flex items-center gap-1.5 font-medium ${activeProductStock.textClass}`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${activeProductStock.dotClass}`}
                          />
                          <span>{activeProductStock.label}</span>
                        </span>
                        {totalReviewsCount > 0 && (
                          <span className="text-neutral-500 tabular-nums">
                            ·{" "}
                            <span className="text-[#D4A024]">★</span>{" "}
                            {Number(avgRating || 0).toFixed(1)} (
                            {totalReviewsCount})
                          </span>
                        )}
                      </div>
                    )}

                    <div className="pt-2 border-t border-neutral-100 flex items-baseline gap-2.5">
                      <span className="text-2xl font-semibold text-neutral-950 tabular-nums">
                        {formatKes(getUnitPrice(activeProduct))}
                      </span>
                      {Number(activeProduct.discount || 0) > 0 &&
                        Number(activeProduct.cost || 0) >
                          getUnitPrice(activeProduct) && (
                          <span className="text-sm text-neutral-400 line-through tabular-nums">
                            {formatKes(Number(activeProduct.cost || 0))}
                          </span>
                        )}
                    </div>

                    {activeProduct.warranty && (
                      <p className="text-xs text-neutral-600">
                        Warranty:{" "}
                        <span className="font-medium text-neutral-900">
                          {activeProduct.warranty}
                        </span>
                      </p>
                    )}

                    {activeProduct.deliveryEstimate && (
                      <p className="text-xs text-neutral-600">
                        Delivery:{" "}
                        <span className="font-medium text-neutral-900">
                          {activeProduct.deliveryEstimate}
                        </span>
                      </p>
                    )}
                  </div>

                  <div className="space-y-3 pt-4 border-t border-neutral-100">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium uppercase tracking-wider text-neutral-500">
                        Quantity
                      </span>
                      <div className="inline-flex items-center border border-neutral-200 rounded-md bg-white">
                        <button
                          type="button"
                          disabled={modalQty <= 1}
                          onClick={() =>
                            setModalQty((q) => Math.max(1, q - 1))
                          }
                          className="px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:text-neutral-950 disabled:opacity-35 cursor-pointer"
                        >
                          −
                        </button>
                        <span className="px-3.5 text-xs font-semibold text-neutral-950 tabular-nums">
                          {modalQty}
                        </span>
                        <button
                          type="button"
                          disabled={
                            modalQty >=
                            Math.max(1, Number(activeProduct.quantity || 1))
                          }
                          onClick={() =>
                            setModalQty((q) =>
                              Math.min(
                                Math.max(
                                  1,
                                  Number(activeProduct.quantity || 1)
                                ),
                                q + 1
                              )
                            )
                          }
                          className="px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:text-neutral-950 disabled:opacity-35 cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={Number(activeProduct.quantity || 0) <= 0}
                      onClick={() => {
                        const prod = activeProduct;
                        const chosenQty = modalQty;
                        setActiveProduct(null);
                        handleAddToCartClick(prod, chosenQty);
                      }}
                      className="w-full py-3 px-4 rounded-md bg-[#C81E2B] hover:bg-[#A61621] disabled:opacity-40 text-white text-xs sm:text-sm font-semibold tracking-wide transition-colors cursor-pointer tabular-nums"
                    >
                      {Number(activeProduct.quantity || 0) <= 0
                        ? "Out of Stock"
                        : `Add ${modalQty} to Cart · ${formatKes(
                            getUnitPrice(activeProduct) * modalQty
                          )}`}
                    </button>
                  </div>
                </div>
              </div>

              {/* Hairline Accordions: Specifications & Customer Reviews */}
              <div className="px-6 pb-6 border-t border-neutral-200 divide-y divide-neutral-200">
                <details open className="py-4 group">
                  <summary className="flex items-center justify-between cursor-pointer list-none text-xs font-semibold uppercase tracking-[0.12em] text-neutral-950">
                    <span>Specifications &amp; Description</span>
                    <span className="text-neutral-400 group-open:rotate-180 transition-transform">
                      ▾
                    </span>
                  </summary>
                  <div className="pt-3.5 space-y-3 text-xs text-neutral-600 leading-relaxed">
                    <p>
                      {activeProduct.description ||
                        activeProduct.about ||
                        "No detailed description provided for this item."}
                    </p>
                    <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 pt-2 border-t border-neutral-100">
                      {activeProduct.category && (
                        <div>
                          <dt className="text-[10px] uppercase tracking-wider text-neutral-400">
                            Category
                          </dt>
                          <dd className="font-medium text-neutral-900">
                            {activeProduct.category}
                          </dd>
                        </div>
                      )}
                      {activeProduct.brand && (
                        <div>
                          <dt className="text-[10px] uppercase tracking-wider text-neutral-400">
                            Brand
                          </dt>
                          <dd className="font-medium text-neutral-900">
                            {activeProduct.brand}
                          </dd>
                        </div>
                      )}
                      {activeProduct.condition && (
                        <div>
                          <dt className="text-[10px] uppercase tracking-wider text-neutral-400">
                            Condition
                          </dt>
                          <dd className="font-medium text-neutral-900">
                            {activeProduct.condition}
                          </dd>
                        </div>
                      )}
                      {activeProduct.color && (
                        <div>
                          <dt className="text-[10px] uppercase tracking-wider text-neutral-400">
                            Color
                          </dt>
                          <dd className="font-medium text-neutral-900">
                            {activeProduct.color}
                          </dd>
                        </div>
                      )}
                      {activeProduct.memory && (
                        <div>
                          <dt className="text-[10px] uppercase tracking-wider text-neutral-400">
                            Memory
                          </dt>
                          <dd className="font-medium text-neutral-900">
                            {activeProduct.memory}
                          </dd>
                        </div>
                      )}
                      {activeProduct.storage && (
                        <div>
                          <dt className="text-[10px] uppercase tracking-wider text-neutral-400">
                            Storage
                          </dt>
                          <dd className="font-medium text-neutral-900">
                            {activeProduct.storage}
                          </dd>
                        </div>
                      )}
                      {activeProduct.returnPolicy && (
                        <div className="col-span-2 sm:col-span-3">
                          <dt className="text-[10px] uppercase tracking-wider text-neutral-400">
                            Returns
                          </dt>
                          <dd className="font-medium text-neutral-900">
                            {activeProduct.returnPolicy}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </div>
                </details>

                <details open className="py-4 group">
                  <summary className="flex items-center justify-between cursor-pointer list-none text-xs font-semibold uppercase tracking-[0.12em] text-neutral-950">
                    <span className="tabular-nums">
                      Customer Reviews ({totalReviewsCount})
                    </span>
                    <span className="inline-flex items-center gap-2">
                      <span className="text-xs font-semibold text-neutral-700 tabular-nums">
                        <span className="text-[#D4A024]">★</span>{" "}
                        {Number(avgRating || 0).toFixed(1)} / 5.0
                      </span>
                      <span className="text-neutral-400 group-open:rotate-180 transition-transform">
                        ▾
                      </span>
                    </span>
                  </summary>

                  <div className="pt-4 space-y-4">
                    {reviewNotice && (
                      <div
                        className={`border-l-2 px-3 py-2 text-xs font-medium ${
                          reviewNotice.type === "ok"
                            ? "border-emerald-600 bg-emerald-50/70 text-emerald-900"
                            : "border-[#C81E2B] bg-neutral-50 text-[#C81E2B]"
                        }`}
                      >
                        {reviewNotice.text}
                      </div>
                    )}

                    {reviewLoading ? (
                      <p className="text-xs text-neutral-500">
                        Loading customer reviews...
                      </p>
                    ) : reviewItemsList.length === 0 ? (
                      <p className="text-xs text-neutral-500">
                        No reviews yet. Be the first verified shopper to share a
                        review.
                      </p>
                    ) : (
                      <div className="divide-y divide-neutral-100 max-h-44 overflow-y-auto border border-neutral-200 rounded-lg px-4">
                        {reviewItemsList.map((rev, idx) => (
                          <div
                            key={rev.id ?? idx}
                            className="py-3 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-neutral-950">
                                {rev.author ||
                                  rev.reviewerName ||
                                  "Verified Shopper"}
                              </span>
                              <span className="font-semibold text-neutral-800 tabular-nums">
                                <span className="text-[#D4A024]">★</span>{" "}
                                {rev.rating ?? 5}/5
                              </span>
                            </div>
                            <p className="text-neutral-600 leading-relaxed">
                              {rev.comment || rev.review || ""}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    {canSubmitReview ? (
                      <form
                        onSubmit={handleSubmitReview}
                        className="space-y-3 pt-2 border-t border-neutral-100"
                      >
                        <div className="flex items-center gap-3 text-xs">
                          <label className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">
                            Your Rating
                          </label>
                          <select
                            value={newRating}
                            onChange={(e) =>
                              setNewRating(Number(e.target.value))
                            }
                            className={UNDERLINE_FILTER}
                          >
                            <option value={5}>5 Stars — Excellent</option>
                            <option value={4}>4 Stars — Good</option>
                            <option value={3}>3 Stars — Average</option>
                            <option value={2}>2 Stars — Fair</option>
                            <option value={1}>1 Star — Poor</option>
                          </select>
                        </div>
                        <textarea
                          rows={2}
                          required
                          value={newComment}
                          onChange={(e) => setNewComment(e.target.value)}
                          placeholder="Share your experience with build quality, battery, or delivery..."
                          className="w-full rounded-md border border-neutral-300 focus:border-neutral-950 bg-neutral-50/50 focus:bg-white px-3 py-2 text-xs text-neutral-950 placeholder:text-neutral-400 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={submittingReview}
                          className="rounded-md bg-neutral-950 hover:bg-[#C81E2B] disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold tracking-wide transition-colors cursor-pointer"
                        >
                          {submittingReview ? "Submitting..." : "Post Review"}
                        </button>
                      </form>
                    ) : (
                      cannotReviewReason && (
                        <p className="text-xs text-neutral-500">
                          {cannotReviewReason}
                        </p>
                      )
                    )}
                  </div>
                </details>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Watchlist Slide-Over Drawer (/watchlist) */}
      {watchlistOpen && isLoggedIn && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="My Watchlist"
          onClick={() => setWatchlistOpen(false)}
          className="fixed inset-0 z-50 bg-neutral-950/35 backdrop-blur-[2px] flex justify-end"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white border-l border-neutral-200 shadow-2xl h-full flex flex-col"
          >
            <div className="px-6 py-4 border-b border-neutral-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold tracking-tight text-neutral-950">
                  My Watchlist
                </h2>
                <span className="text-xs text-neutral-400 tabular-nums">
                  ({watchlistEntries.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setWatchlistOpen(false)}
                aria-label="Close watchlist"
                className="p-1.5 -mr-1.5 rounded-full text-neutral-400 hover:text-neutral-950 hover:bg-neutral-100 transition-colors cursor-pointer"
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

            <div className="flex-1 overflow-y-auto px-6 divide-y divide-neutral-100">
              {watchlistEntries.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <p className="text-sm font-medium text-neutral-950">
                    Your watchlist is empty
                  </p>
                  <p className="text-xs text-neutral-500">
                    Click ☆ Watch on any product card to track price drops and
                    restocks.
                  </p>
                </div>
              ) : (
                watchlistEntries.map((entry, idx) => {
                  const pid = Number(
                    entry.productId ??
                      entry.productid ??
                      entry.product?.id ??
                      idx
                  );
                  const pName = entry.product?.name || `Product #${pid}`;
                  const pPrice = entry.product
                    ? getUnitPrice(entry.product)
                    : 0;
                  return (
                    <div
                      key={entry.id ?? `${pid}-${idx}`}
                      className="py-4 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-neutral-950 truncate">
                          {pName}
                        </p>
                        {pPrice > 0 && (
                          <p className="text-neutral-600 font-semibold tabular-nums mt-0.5">
                            {formatKes(pPrice)}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={watchlistBusyId === pid}
                        onClick={() => void handleToggleWatchlist(pid)}
                        className="rounded-md border border-neutral-200 hover:border-[#C81E2B] hover:text-[#C81E2B] px-2.5 py-1 text-xs font-semibold text-neutral-600 transition-colors cursor-pointer shrink-0"
                      >
                        Remove
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Dual-Rail On-Site Cart & Checkout Bottom-Sheet Drawer */}
      <CheckoutDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        justAddedToCart={justAddedToCart}
        cartLines={cartLines}
        cartItemCount={cartItemCount}
        cartSubtotal={cartSubtotal}
        cartLoading={cartLoading}
        busyProductId={busyProductId}
        cartMessage={cartMessage}
        isLoggedIn={isLoggedIn}
        userEmail={userEmail}
        userPhone={userPhone}
        userDefaultAddress={userDefaultAddress}
        deliveryZones={deliveryZones}
        checkoutOptions={checkoutOptions}
        onProfileUpdated={() => {
          syncAuthState();
        }}
        onReloadCart={() => void loadCartFromServer()}
        onLoadCheckoutConfig={() => void loadCheckoutConfig()}
        onIncrementLine={(line) => void handleIncrementCartLine(line)}
        onDecrementLine={(line) => void handleDecrementCartLine(line)}
        onRemoveLine={(productId) => void handleRemoveItem(productId)}
        onClearCart={() => void handleClearCart()}
        onOrderConfirmed={handleDrawerOrderConfirmed}
      />

      <AuthModal
        open={loginPromptOpen}
        initialMode="login"
        onClose={() => {
          setLoginPromptOpen(false);
          setPendingAdd(null);
        }}
        onSessionChange={(session, meta) => {
          const authed = Boolean(session.accessToken);
          setIsLoggedIn(authed);
          setAuthUser(session.user);
          setUserEmail(session.user?.email || null);
          setUserPhone(
            typeof session.user?.phone === "string" ? session.user.phone : ""
          );
          setUserDefaultAddress(
            typeof session.user?.defaultDeliveryAddress === "string"
              ? session.user.defaultDeliveryAddress
              : ""
          );
          if (authed) {
            setLoginPromptOpen(false);
            const shouldPromptProfile =
              meta?.authMethod === "google" &&
              needsPhoneCompletion(session.user) &&
              !isProfilePromptDismissed(session.user);
            const queued = pendingAdd;
            setPendingAdd(null);
            void claimGuestCartOnLogin(session.accessToken)
              .catch(() => null)
              .finally(() => {
                void loadWatchlistFromServer();
                if (queued) {
                  void executeAddToCart(queued.product, queued.qty);
                } else {
                  if (!shouldPromptProfile) {
                    setCartOpen(true);
                  }
                  void loadCartFromServer();
                }
                if (shouldPromptProfile) {
                  setCompleteProfileOpen(true);
                }
              });
          }
        }}
      />

      <CompleteProfileModal
        open={completeProfileOpen}
        user={authUser}
        onClose={() => setCompleteProfileOpen(false)}
        onSaved={() => {
          syncAuthState();
        }}
      />
    </div>
  );
}
