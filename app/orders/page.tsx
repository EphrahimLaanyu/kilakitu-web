"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Navbar from "../../components/Navbar";
import Footer from "../../components/Footer";
import { getStoredTokens } from "../../lib/authApi";
import {
  extractUserIdFromSession,
  getLastOrderSnapshot,
  getMyOrdersByUserId,
  getOrderPaymentStatus,
  OrderPaymentStatusResponse,
  OrderRecord,
  OrderTrackingResponse,
  OrderTrackingStep,
  trackOrderByRef,
} from "../../lib/ordersApi";
import {
  fetchMyPaymentsByUserId,
  UserPaymentRecord,
} from "../../lib/priority3Api";
import { resolveProductImageUrl } from "../../lib/productsApi";

const ORDER_STATUS_LABELS: Record<number, string> = {
  1: "1 · Awaiting Full Payment",
  2: "2 · Pay on Delivery",
  3: "3 · Awaiting Deposit",
  4: "4 · Payment Received",
  5: "5 · Credit Pending",
  6: "6 · Credit Approved",
  [-1]: "-1 · Payment Failed / Expired",
};

const CANONICAL_STEPS = [
  { status: "PLACED", label: "Placed" },
  { status: "CONFIRMED", label: "Confirmed" },
  { status: "PACKED", label: "Packed" },
  { status: "DISPATCHED", label: "Dispatched" },
  { status: "DELIVERED", label: "Delivered" },
] as const;

function formatKes(amount: number): string {
  return `KES ${Number(amount || 0).toLocaleString("en-KE")}`;
}

function buildFulfilmentSteps(tracking: OrderTrackingResponse): OrderTrackingStep[] {
  if (Array.isArray(tracking.steps) && tracking.steps.length > 0) {
    return tracking.steps;
  }
  const normalized = (tracking.status || "PLACED").toUpperCase();
  const currentIdx = Math.max(
    0,
    CANONICAL_STEPS.findIndex((s) => s.status === normalized)
  );
  return CANONICAL_STEPS.map((step, idx) => ({
    status: step.status,
    label: step.label,
    reached: idx <= currentIdx,
    current: idx === currentIdx,
    reachedat: null,
  }));
}

const UNDERLINE_INPUT =
  "w-full border-b border-neutral-300 focus:border-neutral-950 bg-transparent py-1.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none transition-colors";

const FIELD_LABEL =
  "block text-[11px] font-medium uppercase tracking-wider text-neutral-500 mb-0.5";

export default function OrdersTrackingPage() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userIdInput, setUserIdInput] = useState<string>("");

  const [trackRefInput, setTrackRefInput] = useState("");
  const [trackPhoneInput, setTrackPhoneInput] = useState("");
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [trackingResult, setTrackingResult] =
    useState<OrderTrackingResponse | null>(null);

  const [payOrderIdInput, setPayOrderIdInput] = useState("");
  const [paybillRefInput, setPaybillRefInput] = useState("");
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentResult, setPaymentResult] =
    useState<OrderPaymentStatusResponse | null>(null);

  const [myOrders, setMyOrders] = useState<OrderRecord[]>([]);
  const [myPayments, setMyPayments] = useState<UserPaymentRecord[]>([]);
  const [myOrdersLoading, setMyOrdersLoading] = useState(false);
  const [myOrdersError, setMyOrdersError] = useState<string | null>(null);

  const runTrackLookup = useCallback(async (orderRef: string, phone: string) => {
    if (!orderRef.trim() || !phone.trim()) return;
    setTrackingLoading(true);
    setTrackingError(null);
    try {
      const data = await trackOrderByRef(orderRef, phone);
      setTrackingResult(data);
    } catch (err: unknown) {
      setTrackingResult(null);
      setTrackingError(
        err instanceof Error ? err.message : "Could not track order"
      );
    } finally {
      setTrackingLoading(false);
    }
  }, []);

  const runPaymentLookup = useCallback(
    async (numericId: number, paybillref: string) => {
      if (!numericId || !paybillref.trim()) return;
      setPaymentLoading(true);
      setPaymentError(null);
      try {
        const data = await getOrderPaymentStatus(numericId, paybillref.trim());
        setPaymentResult(data);
      } catch (err: unknown) {
        setPaymentResult(null);
        setPaymentError(
          err instanceof Error ? err.message : "Could not check payment status"
        );
      } finally {
        setPaymentLoading(false);
      }
    },
    []
  );

  const loadUserOrdersAndPayments = useCallback(async (uid: number) => {
    if (!uid || uid <= 0) return;
    setMyOrdersLoading(true);
    setMyOrdersError(null);
    try {
      const [ordersList, paymentsList] = await Promise.all([
        getMyOrdersByUserId(uid),
        fetchMyPaymentsByUserId(uid).catch(() => [] as UserPaymentRecord[]),
      ]);
      setMyOrders(ordersList);
      setMyPayments(paymentsList);
    } catch (err: unknown) {
      setMyOrdersError(
        err instanceof Error ? err.message : "Failed to load account history"
      );
    } finally {
      setMyOrdersLoading(false);
    }
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const session = getStoredTokens();
      const authed = Boolean(session.accessToken);
      setIsLoggedIn(authed);
      setUserEmail(session.user?.email || null);

      const lastSnap = getLastOrderSnapshot();
      const sessionPhone =
        (typeof session.user?.phone === "string" && session.user.phone) ||
        lastSnap?.phone ||
        "";
      if (sessionPhone) setTrackPhoneInput(sessionPhone);

      const params =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search)
          : null;
      const qpOrderId = params?.get("orderid") || lastSnap?.orderid || "";
      const qpPhone = params?.get("phone") || sessionPhone;

      if (qpOrderId) setTrackRefInput(qpOrderId);
      if (qpPhone) setTrackPhoneInput(qpPhone);
      if (qpOrderId && qpPhone) {
        void runTrackLookup(qpOrderId, qpPhone);
      }

      if (lastSnap?.id) {
        setPayOrderIdInput(String(lastSnap.id));
        setPaybillRefInput(lastSnap.paybillref || "Nil");
      }

      const detectedUid =
        extractUserIdFromSession() ?? lastSnap?.userId ?? null;
      if (detectedUid) {
        setUserIdInput(String(detectedUid));
        if (authed) {
          void loadUserOrdersAndPayments(detectedUid);
        }
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [loadUserOrdersAndPayments, runTrackLookup]);

  const timelineSteps = trackingResult
    ? buildFulfilmentSteps(trackingResult)
    : [];

  return (
    <div className="min-h-screen bg-white text-neutral-950 flex flex-col">
      <Navbar
        onAuthSessionChange={(session) => {
          const authed = Boolean(session.accessToken);
          setIsLoggedIn(authed);
          setUserEmail(session.user?.email || null);
          if (authed) {
            const uid = extractUserIdFromSession();
            if (uid) {
              setUserIdInput(String(uid));
              void loadUserOrdersAndPayments(uid);
            }
          } else {
            setMyOrders([]);
            setMyPayments([]);
          }
        }}
      />

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-8 pt-8 sm:pt-10 pb-20 space-y-8">
        {/* Editorial Page Header */}
        <div className="pb-6 border-b border-neutral-200 flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#C81E2B]">
              Order Fulfilment &amp; Receipts
            </p>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-neutral-950">
              Orders, Payments &amp; Live Tracking
            </h1>
            <p className="text-xs text-neutral-500">
              Track any order with reference + phone, check live M-Pesa payment
              status, or review your account order history.
            </p>
          </div>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 hover:border-neutral-950 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-900 transition-colors"
          >
            <span>← Back to Catalog</span>
          </Link>
        </div>

        {/* Live Tracking + Payment Status Split */}
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Track Order Card */}
          <section className="lg:col-span-7 rounded-xl bg-white border border-neutral-200 p-6 space-y-5">
            <div className="space-y-1">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#D4A024]">
                Live Fulfilment
              </p>
              <h2 className="text-base font-semibold tracking-tight text-neutral-950">
                Track Order
              </h2>
              <p className="text-xs text-neutral-500">
                Enter your customer order reference (e.g. KK8F3A21) and phone
                number.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runTrackLookup(trackRefInput, trackPhoneInput);
              }}
              className="grid sm:grid-cols-3 gap-4 items-end"
            >
              <div>
                <label className={FIELD_LABEL}>Order Ref</label>
                <input
                  required
                  placeholder="KK8F3A21"
                  value={trackRefInput}
                  onChange={(e) => setTrackRefInput(e.target.value)}
                  className={`${UNDERLINE_INPUT} font-mono uppercase`}
                />
              </div>
              <div>
                <label className={FIELD_LABEL}>Phone</label>
                <input
                  required
                  placeholder="0712345678"
                  value={trackPhoneInput}
                  onChange={(e) => setTrackPhoneInput(e.target.value)}
                  className={`${UNDERLINE_INPUT} tabular-nums`}
                />
              </div>
              <button
                type="submit"
                disabled={trackingLoading}
                className="w-full py-2.5 px-4 rounded-md bg-[#C81E2B] hover:bg-[#A61621] disabled:opacity-50 text-white text-xs font-semibold tracking-wide transition-colors cursor-pointer"
              >
                {trackingLoading ? "Tracking..." : "Track Order"}
              </button>
            </form>

            {trackingError && (
              <div
                role="alert"
                className="border-l-2 border-[#C81E2B] bg-neutral-50 px-3.5 py-2.5 text-xs text-[#C81E2B] font-medium"
              >
                {trackingError}
              </div>
            )}

            {trackingResult && (
              <div className="rounded-lg bg-neutral-50/70 border border-neutral-200 p-5 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-neutral-200">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-neutral-900 border border-[#D4A024] font-mono">
                        {trackingResult.orderid}
                      </span>
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-white text-neutral-800 border border-neutral-200">
                        {trackingResult.statusLabel || trackingResult.status}
                      </span>
                    </div>
                    {trackingResult.statusMessage && (
                      <p className="text-xs text-neutral-600 pt-1">
                        {trackingResult.statusMessage}
                      </p>
                    )}
                  </div>

                  <div className="text-left sm:text-right text-xs space-y-0.5 tabular-nums">
                    <p className="text-sm font-semibold text-neutral-950">
                      {formatKes(Number(trackingResult.totalcost || 0))}
                    </p>
                    <p className="text-neutral-500">
                      Paid {formatKes(Number(trackingResult.amountpaid || 0))} ·
                      Bal {formatKes(Number(trackingResult.balance || 0))}
                    </p>
                    <p className="text-neutral-500">
                      {trackingResult.paymenttag || "Standard"} · Zone:{" "}
                      {trackingResult.deliveryzone || "—"}
                    </p>
                  </div>
                </div>

                {trackingResult.awaitingDeliveryCode && (
                  <div className="rounded-lg bg-amber-50 border border-[#D4A024] px-3.5 py-2.5 text-xs text-neutral-900 flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-[#D4A024] shrink-0" />
                    <span className="font-medium">
                      Out for delivery — handover delivery PIN is required at
                      collection.
                    </span>
                  </div>
                )}

                {/* Horizontal 5-Step Fulfilment Timeline */}
                {timelineSteps.length > 0 && (
                  <div className="space-y-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
                      Fulfilment Timeline
                    </p>
                    <ol className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                      {timelineSteps.map((step, index) => (
                        <li
                          key={step.status}
                          className={`rounded-lg border p-2.5 text-xs transition-colors ${
                            step.current
                              ? "bg-amber-50 border-[#D4A024] text-neutral-950"
                              : step.reached
                              ? "bg-emerald-50/70 border-emerald-200 text-emerald-900"
                              : "bg-white border-neutral-200 text-neutral-400"
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`h-2 w-2 rounded-full shrink-0 ${
                                step.current
                                  ? "bg-[#C81E2B]"
                                  : step.reached
                                  ? "bg-emerald-600"
                                  : "bg-neutral-300"
                              }`}
                            />
                            <span className="text-[10px] font-mono tabular-nums opacity-70">
                              0{index + 1}
                            </span>
                          </div>
                          <p className="font-semibold mt-1 truncate">
                            {step.label || step.status}
                          </p>
                          <p className="text-[10px] mt-0.5 tabular-nums opacity-75 truncate">
                            {step.reachedat ||
                              (step.current
                                ? "In progress"
                                : step.reached
                                ? "Completed"
                                : "Pending")}
                          </p>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}

                {/* Tracked Items */}
                {Array.isArray(trackingResult.items) &&
                  trackingResult.items.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-neutral-400">
                        Order Items
                      </p>
                      <div className="bg-white border border-neutral-200 rounded-lg divide-y divide-neutral-100">
                        {trackingResult.items.map((item) => {
                          const thumb = resolveProductImageUrl(item.coverimage);
                          return (
                            <div
                              key={`${item.productid}-${item.name}`}
                              className="flex items-center justify-between gap-3 p-3 text-xs"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                {thumb && (
                                  <div className="h-10 w-10 rounded-md bg-[#F7F7F7] border border-neutral-200/70 p-1 shrink-0 flex items-center justify-center overflow-hidden">
                                    <img
                                      src={thumb}
                                      alt={item.name}
                                      onError={(e) => {
                                        e.currentTarget.style.display = "none";
                                      }}
                                      className="w-full h-full object-contain"
                                    />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <p className="font-medium text-neutral-950 truncate">
                                    {item.name}
                                  </p>
                                  <p className="text-[11px] text-neutral-500 tabular-nums">
                                    Qty {item.quantity} ×{" "}
                                    {formatKes(Number(item.unitprice || 0))}
                                  </p>
                                </div>
                              </div>
                              <span className="font-semibold text-neutral-950 tabular-nums shrink-0">
                                {formatKes(
                                  Number(item.unitprice || 0) *
                                    Number(item.quantity || 1)
                                )}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
              </div>
            )}
          </section>

          {/* Payment Status Card */}
          <section className="lg:col-span-5 rounded-xl bg-white border border-neutral-200 p-6 space-y-5">
            <div className="space-y-1">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#C81E2B]">
                M-Pesa &amp; Settlement
              </p>
              <h2 className="text-base font-semibold tracking-tight text-neutral-950">
                Payment Status
              </h2>
              <p className="text-xs text-neutral-500">
                Uses numeric Order ID (PK) and Paybill Ref (or &ldquo;Nil&rdquo;
                for Pay on delivery).
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runPaymentLookup(Number(payOrderIdInput), paybillRefInput);
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className={FIELD_LABEL}>Numeric Order ID</label>
                  <input
                    required
                    type="number"
                    min="1"
                    placeholder="e.g. 12"
                    value={payOrderIdInput}
                    onChange={(e) => setPayOrderIdInput(e.target.value)}
                    className={`${UNDERLINE_INPUT} tabular-nums`}
                  />
                </div>
                <div>
                  <label className={FIELD_LABEL}>Paybill Ref</label>
                  <input
                    required
                    placeholder="AB12CD or Nil"
                    value={paybillRefInput}
                    onChange={(e) => setPaybillRefInput(e.target.value)}
                    className={`${UNDERLINE_INPUT} font-mono`}
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={paymentLoading}
                className="w-full py-2.5 px-4 rounded-md bg-neutral-950 hover:bg-[#C81E2B] disabled:opacity-50 text-white text-xs font-semibold tracking-wide transition-colors cursor-pointer"
              >
                {paymentLoading ? "Checking..." : "Check Payment Status"}
              </button>
            </form>

            {paymentError && (
              <div
                role="alert"
                className="border-l-2 border-[#C81E2B] bg-neutral-50 px-3.5 py-2.5 text-xs text-[#C81E2B] font-medium"
              >
                {paymentError}
              </div>
            )}

            {paymentResult && (
              <div className="rounded-lg bg-neutral-50/70 border border-neutral-200 p-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-neutral-200">
                  <span className="font-semibold text-neutral-950 tabular-nums">
                    Order #{paymentResult.orderid}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${
                      paymentResult.confirmed
                        ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                        : paymentResult.failed
                        ? "bg-rose-50 text-[#C81E2B] border-[#C81E2B]/40"
                        : "bg-amber-50 text-neutral-900 border-[#D4A024]"
                    }`}
                  >
                    {paymentResult.confirmed
                      ? "CONFIRMED"
                      : paymentResult.failed
                      ? "FAILED"
                      : paymentResult.paymentStatus || "PENDING"}
                  </span>
                </div>
                <p className="text-neutral-700 font-medium">
                  {paymentResult.message}
                </p>
                <p className="text-neutral-500">
                  Order Status:{" "}
                  <span className="text-neutral-900 font-medium">
                    {ORDER_STATUS_LABELS[paymentResult.orderStatus] ||
                      paymentResult.orderStatus}
                  </span>
                </p>
                {paymentResult.receipt && (
                  <p className="text-neutral-500">
                    Receipt:{" "}
                    <span className="font-mono font-semibold text-neutral-950">
                      {paymentResult.receipt}
                    </span>
                  </p>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Account Order & Payment History */}
        <section className="rounded-xl bg-white border border-neutral-200 p-6 space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-neutral-100">
            <div className="space-y-1">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#D4A024]">
                Account History
              </p>
              <h2 className="text-base font-semibold tracking-tight text-neutral-950">
                My Orders &amp; Payment Receipts
              </h2>
              <p className="text-xs text-neutral-500">
                {isLoggedIn
                  ? `Signed in as ${userEmail || "authenticated user"}`
                  : "Sign in via the top Account menu to load your saved orders and M-Pesa receipts."}
              </p>
            </div>

            {isLoggedIn && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadUserOrdersAndPayments(Number(userIdInput));
                }}
                className="flex items-end gap-3"
              >
                <div className="w-28">
                  <label className={FIELD_LABEL}>User ID</label>
                  <input
                    type="number"
                    min="1"
                    required
                    placeholder="User ID"
                    value={userIdInput}
                    onChange={(e) => setUserIdInput(e.target.value)}
                    className={`${UNDERLINE_INPUT} tabular-nums`}
                  />
                </div>
                <button
                  type="submit"
                  disabled={myOrdersLoading}
                  className="rounded-md bg-neutral-950 hover:bg-[#C81E2B] disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold tracking-wide transition-colors cursor-pointer"
                >
                  {myOrdersLoading ? "Loading..." : "Load History"}
                </button>
              </form>
            )}
          </div>

          {myOrdersError && (
            <div
              role="alert"
              className="border-l-2 border-[#C81E2B] bg-neutral-50 px-3.5 py-2.5 text-xs text-[#C81E2B] font-medium"
            >
              {myOrdersError}
            </div>
          )}

          {!isLoggedIn ? (
            <p className="text-xs text-neutral-500 py-4">
              Use <strong className="text-neutral-900">Account → Sign In</strong>{" "}
              in the header to view your order history and payment receipts.
            </p>
          ) : (
            <div className="space-y-8">
              {/* My Orders Table */}
              <div className="space-y-3">
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400 tabular-nums">
                  My Orders ({myOrders.length})
                </h3>

                {myOrders.length === 0 ? (
                  <p className="text-xs text-neutral-500 py-4">
                    No orders loaded yet. Enter your User ID and click Load
                    History.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-neutral-200 text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-400">
                        <tr>
                          <th className="py-2.5 pr-4">Order Ref / ID</th>
                          <th className="py-2.5 pr-4">Date</th>
                          <th className="py-2.5 pr-4">Payment</th>
                          <th className="py-2.5 pr-4">Total / Paid / Bal</th>
                          <th className="py-2.5 pr-4">Fulfilment</th>
                          <th className="py-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {myOrders.map((o) => {
                          const isPaid = o.status === 4 || o.status === 6;
                          return (
                            <tr
                              key={o.id}
                              className="hover:bg-neutral-50/60 transition-colors"
                            >
                              <td className="py-3.5 pr-4">
                                <p className="font-semibold text-neutral-950 font-mono">
                                  {o.orderid || `#${o.id}`}
                                </p>
                                <p className="text-[11px] text-neutral-400 tabular-nums">
                                  PK #{o.id} · Ref: {o.paybillref || "Nil"}
                                </p>
                              </td>
                              <td className="py-3.5 pr-4 text-neutral-600 tabular-nums">
                                {o.orderdate || "—"}
                              </td>
                              <td className="py-3.5 pr-4">
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                                    isPaid
                                      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                      : "bg-neutral-50 text-neutral-700 border-neutral-200"
                                  }`}
                                >
                                  {o.paymenttag || "Standard"}
                                </span>
                                <p className="text-[11px] text-neutral-500 mt-1">
                                  {ORDER_STATUS_LABELS[o.status ?? 0] ||
                                    `Status ${o.status}`}
                                </p>
                              </td>
                              <td className="py-3.5 pr-4 tabular-nums">
                                <p className="font-semibold text-neutral-950">
                                  {formatKes(Number(o.totalcost || 0))}
                                </p>
                                <p className="text-[11px] text-neutral-500">
                                  Paid {formatKes(Number(o.amountpaid || 0))} ·
                                  Bal {formatKes(Number(o.balance || 0))}
                                </p>
                              </td>
                              <td className="py-3.5 pr-4">
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-neutral-900 border border-[#D4A024]">
                                  {o.fulfilmentstatus || "PLACED"}
                                </span>
                              </td>
                              <td className="py-3.5 text-right">
                                <div className="inline-flex items-center gap-2">
                                  {o.orderid && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setTrackRefInput(o.orderid || "");
                                        const ph =
                                          o.user?.phone || trackPhoneInput;
                                        if (ph) setTrackPhoneInput(ph);
                                        if (o.orderid && ph) {
                                          void runTrackLookup(o.orderid, ph);
                                        }
                                      }}
                                      className="rounded-md border border-neutral-300 hover:border-neutral-950 bg-white px-2.5 py-1 text-[11px] font-semibold text-neutral-900 transition-colors cursor-pointer"
                                    >
                                      Track
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPayOrderIdInput(String(o.id));
                                      setPaybillRefInput(o.paybillref || "Nil");
                                      void runPaymentLookup(
                                        o.id,
                                        o.paybillref || "Nil"
                                      );
                                    }}
                                    className="rounded-md border border-neutral-300 hover:border-[#C81E2B] hover:text-[#C81E2B] bg-white px-2.5 py-1 text-[11px] font-semibold text-neutral-900 transition-colors cursor-pointer"
                                  >
                                    Payment
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Payment Receipts Table */}
              <div className="space-y-3 pt-4 border-t border-neutral-100">
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400 tabular-nums">
                  Payment Receipts ({myPayments.length})
                </h3>

                {myPayments.length === 0 ? (
                  <p className="text-xs text-neutral-500 py-4">
                    No payment records found for this account yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-neutral-200 text-[10px] font-semibold uppercase tracking-[0.12em] text-neutral-400">
                        <tr>
                          <th className="py-2.5 pr-4">Payment ID</th>
                          <th className="py-2.5 pr-4">Order FK</th>
                          <th className="py-2.5 pr-4">Amount</th>
                          <th className="py-2.5 pr-4">Phone</th>
                          <th className="py-2.5 pr-4">Receipt</th>
                          <th className="py-2.5 pr-4">Status</th>
                          <th className="py-2.5">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {myPayments.map((pay) => {
                          const rawReceipt =
                            pay.mpesaexpressreceiptnumber ||
                            pay.paymentreceipt ||
                            "";
                          const cleanReceipt =
                            rawReceipt.toLowerCase() === "nil"
                              ? "—"
                              : rawReceipt || "—";
                          const statusLower = (
                            pay.paymentstatus || ""
                          ).toLowerCase();
                          const isConfirmed =
                            statusLower.includes("confirm") ||
                            statusLower.includes("paid") ||
                            statusLower.includes("success") ||
                            statusLower.includes("complete");

                          return (
                            <tr
                              key={pay.id}
                              className="hover:bg-neutral-50/60 transition-colors"
                            >
                              <td className="py-3 pr-4 font-semibold text-neutral-950 tabular-nums">
                                #{pay.id}
                              </td>
                              <td className="py-3 pr-4 text-neutral-600 tabular-nums">
                                {pay.orderfk ? `#${pay.orderfk}` : "—"}
                              </td>
                              <td className="py-3 pr-4 font-semibold text-neutral-950 tabular-nums">
                                {formatKes(Number(pay.amount || 0))}
                              </td>
                              <td className="py-3 pr-4 text-neutral-600 tabular-nums">
                                {pay.payerphone || "—"}
                              </td>
                              <td className="py-3 pr-4 font-mono text-neutral-900">
                                {cleanReceipt}
                              </td>
                              <td className="py-3 pr-4">
                                <span
                                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                                    isConfirmed
                                      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                      : "bg-amber-50 text-neutral-900 border-[#D4A024]"
                                  }`}
                                >
                                  {pay.paymentstatus || "—"}
                                </span>
                              </td>
                              <td className="py-3 text-neutral-500 tabular-nums">
                                {pay.processingdate || "—"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </main>

      <Footer />
    </div>
  );
}
