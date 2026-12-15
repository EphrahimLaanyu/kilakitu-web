"use client";

import React, { useCallback, useEffect, useState } from "react";
import Navbar from "./Navbar";
import AuthModal from "./AuthModal";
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
  createOrderFromForm,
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
  PromoQuoteResponse,
  quotePromoCode,
} from "../lib/storefrontExtrasApi";
import { getStoredTokens } from "../lib/authApi";
import {
  API_V1_BASE,
  catalogFetch,
  CategoryRecord,
  getUnitPrice,
  ProductRecord,
  resolveProductImageUrl,
  SubcategoryRecord,
} from "../lib/productsApi";

export default function StorefrontCatalog() {
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [subcategories, setSubcategories] = useState<SubcategoryRecord[]>([]);
  const [facets, setFacets] = useState<BrowseFacets | null>(null);

  // Server-side /product/browse query & filter state
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [selectedSubcategory, setSelectedSubcategory] = useState("");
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

  const [activeProduct, setActiveProduct] = useState<ProductRecord | null>(null);

  const [cardQuantities, setCardQuantities] = useState<Record<number, number>>({});
  const [modalQty, setModalQty] = useState(1);

  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userPhone, setUserPhone] = useState<string>("");
  const [loginPromptOpen, setLoginPromptOpen] = useState(false);
  const [pendingAdd, setPendingAdd] = useState<{
    product: ProductRecord;
    qty: number;
  } | null>(null);

  const [cartLines, setCartLines] = useState<CartLineItem[]>([]);
  const [cartItemCount, setCartItemCount] = useState(0);
  const [cartSubtotal, setCartSubtotal] = useState(0);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartLoading, setCartLoading] = useState(false);
  const [busyProductId, setBusyProductId] = useState<number | null>(null);
  const [cartMessage, setCartMessage] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const [deliveryZones, setDeliveryZones] = useState<DeliveryZoneRecord[]>([]);
  const [checkoutOptions, setCheckoutOptions] = useState<CheckoutOptionsResponse>({
    payOnDeliveryEnabled: true,
    promoCodesEnabled: true,
  });
  const [promoQuote, setPromoQuote] = useState<PromoQuoteResponse | null>(null);
  const [quotingPromo, setQuotingPromo] = useState(false);

  const [checkoutMode, setCheckoutMode] = useState(false);
  const [phoneInput, setPhoneInput] = useState("");
  const [addressInput, setAddressInput] = useState("");
  const [zoneInput, setZoneInput] = useState("");
  const [promoInput, setPromoInput] = useState("");
  const [paymentTag, setPaymentTag] = useState<"Pay on delivery" | "Mpesa" | "Deposit">(
    "Pay on delivery"
  );
  const [depositAmount, setDepositAmount] = useState("");
  const [placingOrder, setPlacingOrder] = useState(false);

  const [lastOrder, setLastOrder] = useState<OrderRecord | null>(null);
  const [paymentStatusInfo, setPaymentStatusInfo] =
    useState<OrderPaymentStatusResponse | null>(null);
  const [trackingInfo, setTrackingInfo] = useState<OrderTrackingResponse | null>(null);
  const [orderBanner, setOrderBanner] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const syncAuthState = useCallback(() => {
    const session = getStoredTokens();
    const logged = Boolean(session.accessToken);
    setIsLoggedIn(logged);
    setUserEmail(session.user?.email || null);
    const phone =
      typeof session.user?.phone === "string" ? session.user.phone : "";
    setUserPhone(phone);
    if (phone && !phoneInput) setPhoneInput(phone);
    return logged;
  }, [phoneInput]);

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

    if (activeZones.length > 0) {
      setZoneInput((prev) => {
        if (prev && activeZones.some((z) => z.code === prev)) return prev;
        return activeZones[0].code;
      });
    }
  }, []);

  const loadTaxonomy = useCallback(async () => {
    const [catRes, subRes] = await Promise.all([
      catalogFetch<CategoryRecord[]>("/productcategory/findAll", false).catch(
        () => ({ data: [], status: 200, url: "" })
      ),
      catalogFetch<SubcategoryRecord[]>(
        "/productcategory/findAllSubcategories",
        false
      ).catch(() => ({ data: [], status: 200, url: "" })),
    ]);
    setCategories(Array.isArray(catRes.data) ? catRes.data : []);
    setSubcategories(Array.isArray(subRes.data) ? subRes.data : []);
  }, []);

  const loadBrowsedProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await browseProducts({
        q: search,
        category: selectedCategory,
        subcategory: selectedSubcategory,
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
    void loadTaxonomy();
    void loadCartFromServer();
    void loadCheckoutConfig();
  }, [loadTaxonomy, loadCartFromServer, loadCheckoutConfig]);

  useEffect(() => {
    void loadBrowsedProducts();
  }, [loadBrowsedProducts]);

  useEffect(() => {
    setPromoQuote(null);
  }, [cartLines]);

  const selectedZoneObj =
    deliveryZones.find((z) => z.code === zoneInput) || null;

  const canPayOnDelivery =
    checkoutOptions.payOnDeliveryEnabled &&
    !(selectedZoneObj && selectedZoneObj.payondelivery === false);

  useEffect(() => {
    if (!canPayOnDelivery && paymentTag === "Pay on delivery") {
      setPaymentTag("Mpesa");
    }
  }, [canPayOnDelivery, paymentTag]);

  const appliedPromoDiscount = promoQuote?.valid
    ? Math.max(0, Number(promoQuote.discount || 0))
    : 0;
  const itemsAfterDiscount = Math.max(0, cartSubtotal - appliedPromoDiscount);
  const estimatedDeliveryFee = (() => {
    if (!selectedZoneObj) return 0;
    const baseFee = Math.max(0, Number(selectedZoneObj.fee || 0));
    const freeAbove = Number(selectedZoneObj.freedeliveryabove || 0);
    if (freeAbove > 0 && itemsAfterDiscount >= freeAbove) return 0;
    return baseFee;
  })();
  const estimatedGrandTotal = itemsAfterDiscount + estimatedDeliveryFee;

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
      setCartOpen(true);
      setCartMessage({
        type: "ok",
        text: `Added ${cleanQty} × "${product.name}" to your cart.`,
      });
    } catch (err: unknown) {
      setCartOpen(true);
      setCartMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to add item to cart",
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
    setCartOpen(true);
    void loadCartFromServer();
    void loadCheckoutConfig();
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
        text:
          err instanceof Error ? err.message : "Failed to update quantity",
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
        text: `Removed product #${productId} from cart.`,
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
      setPromoQuote(null);
      setPromoInput("");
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

  async function handleApplyPromoCode() {
    if (!promoInput.trim() || cartLines.length === 0) return;
    setQuotingPromo(true);
    setCartMessage(null);
    try {
      const quote = await quotePromoCode({
        code: promoInput.trim(),
        phone: phoneInput || userPhone || undefined,
        items: cartLines.map((l) => ({
          productId: l.productId,
          quantity: l.quantity,
        })),
      });
      setPromoQuote(quote);
    } catch (err: unknown) {
      setPromoQuote({
        valid: false,
        code: promoInput.trim(),
        message:
          err instanceof Error ? err.message : "Could not validate promo code",
      });
    } finally {
      setQuotingPromo(false);
    }
  }

  async function handlePlaceOrder(e: React.FormEvent) {
    e.preventDefault();
    if (cartLines.length === 0) return;
    setPlacingOrder(true);
    setOrderBanner(null);
    setPaymentStatusInfo(null);
    setTrackingInfo(null);

    const validatedCode =
      promoQuote?.valid && promoQuote.code
        ? promoQuote.code
        : promoInput.trim();

    try {
      const created = await createOrderFromForm(
        {
          phone: phoneInput || userPhone || "0712345678",
          items: cartLines.map((l) => ({
            productId: l.productId,
            quantity: l.quantity,
          })),
          tag: paymentTag,
          amountpaid:
            paymentTag === "Deposit" && depositAmount
              ? Number(depositAmount)
              : 0,
          deliveryaddress: addressInput,
          deliveryzone: zoneInput || undefined,
          promocode: checkoutOptions.promoCodesEnabled ? validatedCode : "",
          platform: "WEB",
        },
        isLoggedIn
      );

      setLastOrder(created);
      setCheckoutMode(false);
      setCartOpen(false);
      setPromoQuote(null);
      setOrderBanner({
        type: "ok",
        text: `Order created: ${created.orderid || `#${created.id}`} (PK #${
          created.id
        }) · Total KES ${Number(created.totalcost || 0).toLocaleString()} · Status ${
          created.status ?? "-"
        }`,
      });

      if (isLoggedIn) {
        await loadCartFromServer();
      }
      await loadBrowsedProducts();
    } catch (err: unknown) {
      setOrderBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Order creation failed",
      });
    } finally {
      setPlacingOrder(false);
    }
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
        phoneInput || userPhone || "0712345678"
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
    setSelectedBrand("");
    setSelectedCondition("");
    setMinPrice("");
    setMaxPrice("");
    setInStockOnly(false);
    setDealsOnly(false);
    setSortBy("featured");
    setPage(0);
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <Navbar
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(0);
        }}
        cartCount={isLoggedIn ? cartItemCount : 0}
        onOpenCart={handleOpenCartClick}
        onRefreshCatalog={() => {
          void loadTaxonomy();
          void loadBrowsedProducts();
          void loadCheckoutConfig();
          if (syncAuthState()) void loadCartFromServer();
        }}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold text-white">KilaKitu Products</h1>
            <p className="text-xs text-slate-400">
              {isLoggedIn
                ? `Logged in as ${userEmail || "authenticated user"} · Browse via /product/browse`
                : "Browsing as guest · Log in required to view or modify cart"}
              {totalItems > 0 ? ` · ${totalItems} matching items` : ""}
              {typeof facets?.liveDeals === "number" && facets.liveDeals > 0
                ? ` · ${facets.liveDeals} live deals`
                : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedCategory}
              onChange={(e) => {
                setSelectedCategory(e.target.value);
                setSelectedSubcategory("");
                setPage(0);
              }}
              className="rounded bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={selectedSubcategory}
              onChange={(e) => {
                setSelectedSubcategory(e.target.value);
                setPage(0);
              }}
              className="rounded bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs"
            >
              <option value="">All Subcategories</option>
              {subcategories.map((sc) => (
                <option key={sc.id} value={sc.name}>
                  {sc.name}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setPage(0);
              }}
              className="rounded bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs"
            >
              <option value="featured">Sort: Featured</option>
              <option value="price-low">Price: Low to High</option>
              <option value="price-high">Price: High to Low</option>
              <option value="discount">Biggest Discount</option>
              <option value="newest">Newest</option>
              <option value="name">Name (A-Z)</option>
            </select>
          </div>
        </div>

        {/* Faceted filter bar */}
        <div className="rounded-lg bg-slate-900/80 border border-slate-800 p-3 flex flex-wrap items-center gap-2.5 text-xs">
          {facets?.brands && facets.brands.length > 0 && (
            <select
              value={selectedBrand}
              onChange={(e) => {
                setSelectedBrand(e.target.value);
                setPage(0);
              }}
              className="rounded bg-slate-800 border border-slate-700 px-2.5 py-1.5"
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
              value={selectedCondition}
              onChange={(e) => {
                setSelectedCondition(e.target.value);
                setPage(0);
              }}
              className="rounded bg-slate-800 border border-slate-700 px-2.5 py-1.5"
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
            placeholder={
              facets?.priceMin !== undefined ? `Min KES (${facets.priceMin})` : "Min KES"
            }
            value={minPrice}
            onChange={(e) => {
              setMinPrice(e.target.value);
              setPage(0);
            }}
            className="w-28 rounded bg-slate-800 border border-slate-700 px-2.5 py-1.5"
          />

          <input
            type="number"
            min="0"
            placeholder={
              facets?.priceMax !== undefined ? `Max KES (${facets.priceMax})` : "Max KES"
            }
            value={maxPrice}
            onChange={(e) => {
              setMaxPrice(e.target.value);
              setPage(0);
            }}
            className="w-28 rounded bg-slate-800 border border-slate-700 px-2.5 py-1.5"
          />

          <label className="inline-flex items-center gap-1.5 cursor-pointer px-2 py-1">
            <input
              type="checkbox"
              checked={inStockOnly}
              onChange={(e) => {
                setInStockOnly(e.target.checked);
                setPage(0);
              }}
            />
            <span>In Stock</span>
          </label>

          <label className="inline-flex items-center gap-1.5 cursor-pointer px-2 py-1">
            <input
              type="checkbox"
              checked={dealsOnly}
              onChange={(e) => {
                setDealsOnly(e.target.checked);
                setPage(0);
              }}
            />
            <span>Active Deals</span>
          </label>

          <button
            type="button"
            onClick={resetBrowseFilters}
            className="ml-auto rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1.5 font-medium"
          >
            Reset Filters
          </button>
        </div>

        {orderBanner && (
          <div
            className={`rounded border p-3 text-xs flex items-center justify-between ${
              orderBanner.type === "ok"
                ? "bg-emerald-950/60 border-emerald-700 text-emerald-200"
                : "bg-rose-950/60 border-rose-700 text-rose-200"
            }`}
          >
            <span>{orderBanner.text}</span>
            <button
              type="button"
              onClick={() => setOrderBanner(null)}
              className="underline ml-3"
            >
              Dismiss
            </button>
          </div>
        )}

        {lastOrder && (
          <div className="rounded-lg bg-slate-900 border border-slate-800 p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-bold text-amber-400">
                  Latest Order: {lastOrder.orderid || `#${lastOrder.id}`}
                </span>{" "}
                <span className="text-slate-400">
                  (ID #{lastOrder.id} · Ref {lastOrder.paybillref || "Nil"} · Total
                  KES {Number(lastOrder.totalcost || 0).toLocaleString()} · Paid KES{" "}
                  {Number(lastOrder.amountpaid || 0).toLocaleString()} · Bal KES{" "}
                  {Number(lastOrder.balance || 0).toLocaleString()})
                </span>
              </div>
              <div className="flex gap-2">
                <a
                  href="/orders"
                  className="rounded bg-amber-400 text-slate-950 px-3 py-1 font-bold"
                >
                  Open Orders Page
                </a>
                <button
                  type="button"
                  onClick={() => void handleCheckPaymentStatus()}
                  className="rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1 font-semibold"
                >
                  Check Payment Status
                </button>
                <button
                  type="button"
                  onClick={() => void handleTrackOrder()}
                  className="rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1 font-semibold"
                >
                  Track Order
                </button>
              </div>
            </div>

            {paymentStatusInfo && (
              <pre className="rounded bg-slate-950 border border-slate-800 p-2.5 text-[11px] overflow-auto">
                {JSON.stringify(paymentStatusInfo, null, 2)}
              </pre>
            )}

            {trackingInfo && (
              <pre className="rounded bg-slate-950 border border-slate-800 p-2.5 text-[11px] overflow-auto">
                {JSON.stringify(trackingInfo, null, 2)}
              </pre>
            )}
          </div>
        )}

        {error && (
          <div className="rounded border border-rose-700 bg-rose-950/60 p-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        {loading ? (
          <p className="text-sm text-slate-400">Loading products...</p>
        ) : products.length === 0 ? (
          <p className="text-sm text-slate-400">No products match your filters.</p>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {products.map((p) => {
                const unitPrice = getUnitPrice(p);
                const imgUrl = resolveProductImageUrl(p.coverimage);
                const maxStock = Math.max(0, Number(p.quantity || 0));
                const outOfStock = maxStock <= 0;
                const qty = getCardQty(p);
                const isBusy = busyProductId === p.id;

                return (
                  <div
                    key={p.id}
                    className="rounded-lg bg-slate-900 border border-slate-800 p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="aspect-[4/3] w-full rounded bg-slate-800 overflow-hidden flex items-center justify-center text-xs text-slate-500">
                        {imgUrl ? (
                          <img
                            src={imgUrl}
                            alt={p.name}
                            onError={(e) => {
                              e.currentTarget.style.display = "none";
                            }}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span>No image</span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400">
                        #{p.id} · {p.category || "Uncategorized"} · Stock: {maxStock}
                      </p>
                      <h2 className="font-bold text-sm text-white">{p.name}</h2>
                      <p className="text-sm font-bold text-amber-400">
                        KES {unitPrice.toLocaleString()}
                      </p>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex items-center rounded bg-slate-800 border border-slate-700">
                          <button
                            type="button"
                            disabled={outOfStock || qty <= 1}
                            onClick={() => setCardQty(p, qty - 1)}
                            className="px-2.5 py-1 text-xs font-bold disabled:opacity-40"
                          >
                            -
                          </button>
                          <span className="px-2.5 text-xs font-semibold">{qty}</span>
                          <button
                            type="button"
                            disabled={outOfStock || qty >= maxStock}
                            onClick={() => setCardQty(p, qty + 1)}
                            className="px-2.5 py-1 text-xs font-bold disabled:opacity-40"
                          >
                            +
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setModalQty(qty);
                            setActiveProduct(p);
                          }}
                          className="rounded bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-xs"
                        >
                          Details
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={outOfStock || isBusy}
                        onClick={() => handleAddToCartClick(p, qty)}
                        className="w-full rounded bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 px-3 py-1.5 text-xs font-bold"
                      >
                        {isBusy
                          ? "Adding..."
                          : outOfStock
                          ? "Out of Stock"
                          : `Add ${qty} to Cart (KES ${(unitPrice * qty).toLocaleString()})`}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-2 text-xs">
                <span className="text-slate-400">
                  Page {page + 1} of {totalPages} ({totalItems} items)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page <= 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    className="rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 px-3 py-1.5 font-semibold"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page + 1 >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 px-3 py-1.5 font-semibold"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </main>

      <footer className="border-t border-slate-800 py-4 text-center text-xs text-slate-500">
        KilaKitu · {API_V1_BASE}
      </footer>

      {activeProduct && (
        <div className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl bg-slate-900 border border-slate-700 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-white">{activeProduct.name}</h3>
              <button
                type="button"
                onClick={() => setActiveProduct(null)}
                className="text-xs text-slate-400 hover:text-white"
              >
                Close
              </button>
            </div>
            <p className="text-sm font-bold text-amber-400">
              KES {getUnitPrice(activeProduct).toLocaleString()} each
            </p>
            <p className="text-xs text-slate-300">
              {activeProduct.description || activeProduct.about || "No description"}
            </p>
            <p className="text-xs text-slate-400">
              Category: {activeProduct.category || "-"} | Subcategory:{" "}
              {activeProduct.subcategory || "-"} | Stock: {activeProduct.quantity}
            </p>

            <div className="flex items-center justify-between pt-2">
              <span className="text-xs text-slate-300">Quantity:</span>
              <div className="inline-flex items-center rounded bg-slate-800 border border-slate-700">
                <button
                  type="button"
                  disabled={modalQty <= 1}
                  onClick={() => setModalQty((q) => Math.max(1, q - 1))}
                  className="px-3 py-1 text-xs font-bold disabled:opacity-40"
                >
                  -
                </button>
                <span className="px-3 text-xs font-semibold">{modalQty}</span>
                <button
                  type="button"
                  disabled={
                    modalQty >= Math.max(1, Number(activeProduct.quantity || 1))
                  }
                  onClick={() =>
                    setModalQty((q) =>
                      Math.min(
                        Math.max(1, Number(activeProduct.quantity || 1)),
                        q + 1
                      )
                    )
                  }
                  className="px-3 py-1 text-xs font-bold disabled:opacity-40"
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
              className="w-full rounded bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 py-2 text-xs font-bold"
            >
              Add {modalQty} to Cart (KES{" "}
              {(getUnitPrice(activeProduct) * modalQty).toLocaleString()})
            </button>
          </div>
        </div>
      )}

      {cartOpen && isLoggedIn && (
        <div className="fixed inset-0 z-40 bg-black/75 flex justify-end">
          <div className="w-full max-w-md bg-slate-900 border-l border-slate-800 h-full p-5 flex flex-col justify-between">
            <div className="space-y-3 overflow-y-auto pr-1">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <h2 className="font-bold text-base text-white">
                  {checkoutMode
                    ? "Checkout"
                    : `Cart (${cartItemCount} item${cartItemCount === 1 ? "" : "s"})`}
                </h2>
                <div className="flex items-center gap-3">
                  {!checkoutMode && (
                    <button
                      type="button"
                      onClick={() => void loadCartFromServer()}
                      className="text-xs text-amber-400 hover:underline"
                    >
                      Reload
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setCheckoutMode(false);
                      setCartOpen(false);
                    }}
                    className="text-xs text-slate-400 hover:text-white"
                  >
                    Close
                  </button>
                </div>
              </div>

              {cartMessage && (
                <div
                  className={`rounded border p-2.5 text-xs ${
                    cartMessage.type === "ok"
                      ? "bg-emerald-950/60 border-emerald-700 text-emerald-200"
                      : "bg-rose-950/60 border-rose-700 text-rose-200"
                  }`}
                >
                  {cartMessage.text}
                </div>
              )}

              {!checkoutMode ? (
                cartLoading && cartLines.length === 0 ? (
                  <p className="text-xs text-slate-400">Syncing cart...</p>
                ) : cartLines.length === 0 ? (
                  <p className="text-xs text-slate-400 py-6">Your cart is empty.</p>
                ) : (
                  <div className="space-y-2.5">
                    {cartLines.map((line) => {
                      const thumb = resolveProductImageUrl(line.coverImage);
                      const lineBusy = busyProductId === line.productId;
                      const atStockLimit =
                        line.available !== null && line.quantity >= line.available;

                      return (
                        <div
                          key={line.productId}
                          className="rounded-lg bg-slate-800 border border-slate-700 p-3 space-y-2.5"
                        >
                          <div className="flex items-center gap-3">
                            {thumb && (
                              <img
                                src={thumb}
                                alt={line.name}
                                onError={(e) => {
                                  e.currentTarget.style.display = "none";
                                }}
                                className="h-12 w-12 rounded object-cover bg-slate-900 shrink-0"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-white truncate">
                                {line.name}
                              </p>
                              <p className="text-[11px] text-slate-400">
                                KES {line.unitPrice.toLocaleString()} each
                                {line.available !== null
                                  ? ` · Max ${line.available}`
                                  : ""}
                              </p>
                              <p className="text-xs font-semibold text-amber-400">
                                Line Total: KES {line.lineTotal.toLocaleString()}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-1 border-t border-slate-700/70">
                            <div className="inline-flex items-center rounded bg-slate-900 border border-slate-700">
                              <button
                                type="button"
                                disabled={cartLoading || lineBusy}
                                onClick={() => void handleDecrementCartLine(line)}
                                className="px-2.5 py-1 text-xs font-bold disabled:opacity-40"
                              >
                                -
                              </button>
                              <span className="px-2.5 text-xs font-semibold">
                                {line.quantity}
                              </span>
                              <button
                                type="button"
                                disabled={cartLoading || lineBusy || atStockLimit}
                                onClick={() => void handleIncrementCartLine(line)}
                                className="px-2.5 py-1 text-xs font-bold disabled:opacity-40"
                              >
                                +
                              </button>
                            </div>

                            <button
                              type="button"
                              disabled={cartLoading || lineBusy}
                              onClick={() => void handleRemoveItem(line.productId)}
                              className="rounded bg-rose-950 hover:bg-rose-900 border border-rose-700 px-2.5 py-1 text-xs text-rose-200 disabled:opacity-40"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : (
                <form
                  id="order-checkout-form"
                  onSubmit={handlePlaceOrder}
                  className="space-y-3"
                >
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Phone (Kenyan format e.g. 0712345678 or 254712345678)
                    </label>
                    <input
                      required
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="0712345678"
                      className="w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Delivery Zone (GET /delivery/zones)
                    </label>
                    {deliveryZones.length > 0 ? (
                      <select
                        value={zoneInput}
                        onChange={(e) => setZoneInput(e.target.value)}
                        className="w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 text-xs"
                      >
                        {deliveryZones.map((z) => (
                          <option key={z.id} value={z.code}>
                            {z.name} — KES {Number(z.fee || 0).toLocaleString()}
                            {z.freedeliveryabove && z.freedeliveryabove > 0
                              ? ` (Free ≥ KES ${z.freedeliveryabove.toLocaleString()})`
                              : ""}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        value={zoneInput}
                        onChange={(e) => setZoneInput(e.target.value)}
                        placeholder="nairobi"
                        className="w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 text-xs"
                      />
                    )}
                    {selectedZoneObj?.estimate && (
                      <p className="text-[11px] text-slate-400 mt-1">
                        {selectedZoneObj.estimate}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Delivery Address / Pickup Notes
                    </label>
                    <input
                      required
                      value={addressInput}
                      onChange={(e) => setAddressInput(e.target.value)}
                      placeholder="Westlands, Nairobi"
                      className="w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Payment Option
                    </label>
                    <select
                      value={paymentTag}
                      onChange={(e) =>
                        setPaymentTag(
                          e.target.value as "Pay on delivery" | "Mpesa" | "Deposit"
                        )
                      }
                      className="w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 text-xs"
                    >
                      {canPayOnDelivery && (
                        <option value="Pay on delivery">
                          Pay on delivery (/saveIncognitoCash)
                        </option>
                      )}
                      <option value="Mpesa">M-Pesa STK (/saveIncognito)</option>
                      <option value="Deposit">Deposit 20%+ (/saveIncognito)</option>
                    </select>
                    {!canPayOnDelivery && (
                      <p className="text-[11px] text-amber-300 mt-1">
                        Pay on delivery is disabled for this shop or selected delivery zone.
                      </p>
                    )}
                  </div>

                  {paymentTag === "Deposit" && (
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Deposit Amount (min 20% = KES{" "}
                        {Math.ceil(estimatedGrandTotal * 0.2).toLocaleString()})
                      </label>
                      <input
                        type="number"
                        min={Math.max(1, Math.ceil(estimatedGrandTotal * 0.2))}
                        max={estimatedGrandTotal}
                        required
                        value={depositAmount}
                        onChange={(e) => setDepositAmount(e.target.value)}
                        placeholder={String(Math.ceil(estimatedGrandTotal * 0.2))}
                        className="w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 text-xs"
                      />
                    </div>
                  )}

                  {checkoutOptions.promoCodesEnabled && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] text-slate-400">
                        Promo Code (POST /promo/quote)
                      </label>
                      <div className="flex gap-2">
                        <input
                          value={promoInput}
                          onChange={(e) => {
                            setPromoInput(e.target.value);
                            if (promoQuote) setPromoQuote(null);
                          }}
                          placeholder="Enter code (e.g. SAVE10)"
                          className="flex-1 rounded bg-slate-800 border border-slate-700 px-3 py-2 text-xs"
                        />
                        <button
                          type="button"
                          disabled={quotingPromo || !promoInput.trim()}
                          onClick={() => void handleApplyPromoCode()}
                          className="rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 px-3 py-2 text-xs font-semibold"
                        >
                          {quotingPromo ? "..." : "Apply"}
                        </button>
                      </div>

                      {promoQuote && (
                        <div
                          className={`rounded border p-2 text-[11px] ${
                            promoQuote.valid
                              ? "bg-emerald-950/60 border-emerald-700 text-emerald-200"
                              : "bg-rose-950/60 border-rose-700 text-rose-200"
                          }`}
                        >
                          {promoQuote.valid
                            ? `${promoQuote.message || "Promo applied"}: -KES ${Number(
                                promoQuote.discount || 0
                              ).toLocaleString()}${
                                promoQuote.description
                                  ? ` (${promoQuote.description})`
                                  : ""
                              }`
                            : promoQuote.message || "Invalid promo code"}
                        </div>
                      )}
                    </div>
                  )}
                </form>
              )}
            </div>

            {cartLines.length > 0 && (
              <div className="border-t border-slate-800 pt-3 space-y-2">
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between text-slate-300">
                    <span>Items Subtotal</span>
                    <span>KES {cartSubtotal.toLocaleString()}</span>
                  </div>
                  {appliedPromoDiscount > 0 && (
                    <div className="flex justify-between text-emerald-400">
                      <span>Promo Discount ({promoQuote?.code})</span>
                      <span>-KES {appliedPromoDiscount.toLocaleString()}</span>
                    </div>
                  )}
                  {checkoutMode && (
                    <div className="flex justify-between text-slate-300">
                      <span>
                        Delivery ({selectedZoneObj?.name || zoneInput || "Default"})
                      </span>
                      <span>
                        {estimatedDeliveryFee === 0
                          ? "FREE"
                          : `KES ${estimatedDeliveryFee.toLocaleString()}`}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm font-bold pt-1 border-t border-slate-800">
                    <span>{checkoutMode ? "Estimated Total" : "Subtotal"}</span>
                    <span className="text-amber-400">
                      KES{" "}
                      {(checkoutMode
                        ? estimatedGrandTotal
                        : cartSubtotal
                      ).toLocaleString()}
                    </span>
                  </div>
                </div>

                {!checkoutMode ? (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={cartLoading}
                      onClick={() => void handleClearCart()}
                      className="rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 px-3 py-2 text-xs font-semibold"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      disabled={cartLoading}
                      onClick={() => {
                        setCheckoutMode(true);
                        void loadCheckoutConfig();
                      }}
                      className="flex-1 rounded bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 py-2 text-xs font-bold"
                    >
                      Proceed to Order
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setCheckoutMode(false)}
                      className="w-1/3 rounded bg-slate-800 hover:bg-slate-700 py-2 text-xs font-semibold"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      form="order-checkout-form"
                      disabled={placingOrder}
                      className="w-2/3 rounded bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 py-2 text-xs font-bold"
                    >
                      {placingOrder ? "Submitting Order..." : "Place Order"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <AuthModal
        open={loginPromptOpen}
        initialMode="login"
        onClose={() => {
          setLoginPromptOpen(false);
          setPendingAdd(null);
        }}
        onSessionChange={(session) => {
          const authed = Boolean(session.accessToken);
          setIsLoggedIn(authed);
          setUserEmail(session.user?.email || null);
          if (authed) {
            setLoginPromptOpen(false);
            const queued = pendingAdd;
            setPendingAdd(null);
            void claimGuestCartOnLogin(session.accessToken).finally(() => {
              if (queued) {
                void executeAddToCart(queued.product, queued.qty);
              } else {
                setCartOpen(true);
                void loadCartFromServer();
              }
            });
          }
        }}
      />
    </div>
  );
}