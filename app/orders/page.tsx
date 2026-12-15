"use client";

import React, { useCallback, useEffect, useState } from "react";
import Navbar from "../../components/Navbar";
import { getStoredTokens } from "../../lib/authApi";
import {
  extractUserIdFromSession,
  getLastOrderSnapshot,
  getMyOrdersByUserId,
  getOrderPaymentStatus,
  OrderPaymentStatusResponse,
  OrderRecord,
  OrderTrackingResponse,
  trackOrderByRef,
} from "../../lib/ordersApi";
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

export default function OrdersTrackingPage() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userIdInput, setUserIdInput] = useState<string>("");

  // Public Order Tracker (/order/track)
  const [trackRefInput, setTrackRefInput] = useState("");
  const [trackPhoneInput, setTrackPhoneInput] = useState("");
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [trackingResult, setTrackingResult] =
    useState<OrderTrackingResponse | null>(null);

  // Payment Status Checker (/order/paymentstatus)
  const [payOrderIdInput, setPayOrderIdInput] = useState("");
  const [paybillRefInput, setPaybillRefInput] = useState("");
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentResult, setPaymentResult] =
    useState<OrderPaymentStatusResponse | null>(null);

  // Signed-in User Orders (/order/findAllByUserId)
  const [myOrders, setMyOrders] = useState<OrderRecord[]>([]);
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

  const loadUserOrders = useCallback(async (uid: number) => {
    if (!uid || uid <= 0) return;
    setMyOrdersLoading(true);
    setMyOrdersError(null);
    try {
      const list = await getMyOrdersByUserId(uid);
      setMyOrders(list);
    } catch (err: unknown) {
      setMyOrdersError(
        err instanceof Error ? err.message : "Failed to load user orders"
      );
    } finally {
      setMyOrdersLoading(false);
    }
  }, []);

  useEffect(() => {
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

    const detectedUid = extractUserIdFromSession() ?? lastSnap?.userId ?? null;
    if (detectedUid) {
      setUserIdInput(String(detectedUid));
      if (authed) {
        void loadUserOrders(detectedUid);
      }
    }
  }, [loadUserOrders, runTrackLookup]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="border-b border-slate-800 pb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-white">
              Orders &amp; Live Tracking
            </h1>
            <p className="text-xs text-slate-400">
              Track any order with reference + phone, check payment status, or view your account orders.
            </p>
          </div>
          <a
            href="/"
            className="rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-200"
          >
            ← Back to Products
          </a>
        </div>

        {/* 1. Public Order Tracker + Payment Status */}
        <div className="grid lg:grid-cols-12 gap-6">
          <section className="lg:col-span-7 rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-4">
            <div>
              <h2 className="text-base font-bold text-white">
                Track Order (GET /order/track)
              </h2>
              <p className="text-xs text-slate-400">
                Enter your customer order reference (e.g. KK8F3A21) and phone number.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runTrackLookup(trackRefInput, trackPhoneInput);
              }}
              className="grid sm:grid-cols-3 gap-2.5"
            >
              <input
                required
                placeholder="Order Ref (e.g. KK8F3A21)"
                value={trackRefInput}
                onChange={(e) => setTrackRefInput(e.target.value)}
                className="rounded bg-slate-800 border border-slate-700 px-3 py-2 text-xs"
              />
              <input
                required
                placeholder="Phone (e.g. 0712345678)"
                value={trackPhoneInput}
                onChange={(e) => setTrackPhoneInput(e.target.value)}
                className="rounded bg-slate-800 border border-slate-700 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={trackingLoading}
                className="rounded bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 px-4 py-2 text-xs font-bold"
              >
                {trackingLoading ? "Tracking..." : "Track Order"}
              </button>
            </form>

            {trackingError && (
              <div className="rounded border border-rose-700 bg-rose-950/60 p-3 text-xs text-rose-200">
                {trackingError}
              </div>
            )}

            {trackingResult && (
              <div className="rounded-lg bg-slate-950 border border-slate-800 p-4 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-800 pb-3">
                  <div>
                    <p className="text-xs text-amber-400 font-bold">
                      Order {trackingResult.orderid}
                    </p>
                    <h3 className="text-lg font-bold text-white">
                      {trackingResult.statusLabel || trackingResult.status}
                    </h3>
                    <p className="text-xs text-slate-400">
                      {trackingResult.statusMessage}
                    </p>
                  </div>
                  <div className="text-right text-xs space-y-0.5">
                    <p className="font-bold text-white">
                      Total: KES{" "}
                      {Number(trackingResult.totalcost || 0).toLocaleString()}
                    </p>
                    <p className="text-slate-400">
                      Paid: KES{" "}
                      {Number(trackingResult.amountpaid || 0).toLocaleString()} ·
                      Bal: KES{" "}
                      {Number(trackingResult.balance || 0).toLocaleString()}
                    </p>
                    <p className="text-slate-400">
                      {trackingResult.paymenttag} · Zone:{" "}
                      {trackingResult.deliveryzone || "-"}
                    </p>
                  </div>
                </div>

                {trackingResult.awaitingDeliveryCode && (
                  <div className="rounded border border-amber-600/50 bg-amber-950/40 p-2.5 text-xs text-amber-200">
                    Out for delivery — customer 6-digit delivery code is required at handover.
                  </div>
                )}

                {Array.isArray(trackingResult.steps) &&
                  trackingResult.steps.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-slate-300">
                        Fulfilment Timeline
                      </p>
                      <div className="grid sm:grid-cols-5 gap-2">
                        {trackingResult.steps.map((step) => (
                          <div
                            key={step.status}
                            className={`rounded border p-2.5 text-xs ${
                              step.current
                                ? "bg-amber-400/15 border-amber-400 text-amber-200"
                                : step.reached
                                ? "bg-emerald-950/40 border-emerald-700/70 text-emerald-200"
                                : "bg-slate-900 border-slate-800 text-slate-500"
                            }`}
                          >
                            <p className="font-bold">{step.label || step.status}</p>
                            <p className="text-[10px] mt-1">
                              {step.reachedat || (step.reached ? "Completed" : "Pending")}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                {Array.isArray(trackingResult.items) &&
                  trackingResult.items.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-slate-300">
                        Order Items
                      </p>
                      <div className="space-y-2">
                        {trackingResult.items.map((item) => {
                          const thumb = resolveProductImageUrl(item.coverimage);
                          return (
                            <div
                              key={`${item.productid}-${item.name}`}
                              className="flex items-center justify-between gap-3 rounded bg-slate-900 border border-slate-800 p-2.5 text-xs"
                            >
                              <div className="flex items-center gap-2.5">
                                {thumb && (
                                  <img
                                    src={thumb}
                                    alt={item.name}
                                    onError={(e) => {
                                      e.currentTarget.style.display = "none";
                                    }}
                                    className="h-10 w-10 rounded object-cover bg-slate-800"
                                  />
                                )}
                                <div>
                                  <p className="font-semibold text-white">
                                    {item.name}
                                  </p>
                                  <p className="text-[11px] text-slate-400">
                                    Qty {item.quantity} × KES{" "}
                                    {Number(item.unitprice || 0).toLocaleString()}
                                  </p>
                                </div>
                              </div>
                              <span className="font-bold text-amber-400">
                                KES{" "}
                                {(
                                  Number(item.unitprice || 0) *
                                  Number(item.quantity || 1)
                                ).toLocaleString()}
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

          <section className="lg:col-span-5 rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-4">
            <div>
              <h2 className="text-base font-bold text-white">
                Payment Status (GET /order/paymentstatus)
              </h2>
              <p className="text-xs text-slate-400">
                Uses numeric DB Order ID (PK) and Paybill Ref (or &quot;Nil&quot; for Pay on delivery).
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runPaymentLookup(Number(payOrderIdInput), paybillRefInput);
              }}
              className="space-y-2.5"
            >
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  required
                  type="number"
                  min="1"
                  placeholder="Numeric Order ID (e.g. 12)"
                  value={payOrderIdInput}
                  onChange={(e) => setPayOrderIdInput(e.target.value)}
                  className="rounded bg-slate-800 border border-slate-700 px-3 py-2 text-xs"
                />
                <input
                  required
                  placeholder="Paybill Ref (e.g. AB12CD or Nil)"
                  value={paybillRefInput}
                  onChange={(e) => setPaybillRefInput(e.target.value)}
                  className="rounded bg-slate-800 border border-slate-700 px-3 py-2 text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={paymentLoading}
                className="w-full rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 px-4 py-2 text-xs font-bold text-white"
              >
                {paymentLoading ? "Checking..." : "Check Payment Status"}
              </button>
            </form>

            {paymentError && (
              <div className="rounded border border-rose-700 bg-rose-950/60 p-3 text-xs text-rose-200">
                {paymentError}
              </div>
            )}

            {paymentResult && (
              <div className="rounded-lg bg-slate-950 border border-slate-800 p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">
                    Order #{paymentResult.orderid}
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 font-bold ${
                      paymentResult.confirmed
                        ? "bg-emerald-950 border border-emerald-700 text-emerald-300"
                        : paymentResult.failed
                        ? "bg-rose-950 border border-rose-700 text-rose-300"
                        : "bg-amber-950 border border-amber-700 text-amber-300"
                    }`}
                  >
                    {paymentResult.confirmed
                      ? "CONFIRMED"
                      : paymentResult.failed
                      ? "FAILED"
                      : paymentResult.paymentStatus || "PENDING"}
                  </span>
                </div>
                <p className="text-slate-300">{paymentResult.message}</p>
                <p className="text-slate-400">
                  Order Status:{" "}
                  {ORDER_STATUS_LABELS[paymentResult.orderStatus] ||
                    paymentResult.orderStatus}
                </p>
                {paymentResult.receipt && (
                  <p className="text-slate-400">
                    Receipt: {paymentResult.receipt}
                  </p>
                )}
              </div>
            )}
          </section>
        </div>

        {/* 2. Signed-in User Order History (GET /order/findAllByUserId) */}
        <section className="rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-white">
                My Orders History (GET /order/findAllByUserId)
              </h2>
              <p className="text-xs text-slate-400">
                {isLoggedIn
                  ? `Signed in as ${userEmail || "authenticated user"}`
                  : "Sign in via the navbar to load your account order history."}
              </p>
            </div>

            {isLoggedIn && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadUserOrders(Number(userIdInput));
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="number"
                  min="1"
                  required
                  placeholder="User ID"
                  value={userIdInput}
                  onChange={(e) => setUserIdInput(e.target.value)}
                  className="w-28 rounded bg-slate-800 border border-slate-700 px-3 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={myOrdersLoading}
                  className="rounded bg-amber-400 hover:bg-amber-300 text-slate-950 px-3.5 py-1.5 text-xs font-bold"
                >
                  {myOrdersLoading ? "Loading..." : "Load My Orders"}
                </button>
              </form>
            )}
          </div>

          {myOrdersError && (
            <div className="rounded border border-rose-700 bg-rose-950/60 p-3 text-xs text-rose-200">
              {myOrdersError}
            </div>
          )}

          {!isLoggedIn ? (
            <p className="text-xs text-slate-400">
              Use the Sign In button in the top bar to view your saved orders, or use the public Order Tracker above with your order reference and phone number.
            </p>
          ) : myOrders.length === 0 ? (
            <p className="text-xs text-slate-400">
              No orders loaded yet. Enter your User ID (auto-filled after placing an order) and click Load My Orders.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400 uppercase">
                  <tr>
                    <th className="py-2 pr-4">Order Ref / ID</th>
                    <th className="py-2 pr-4">Date</th>
                    <th className="py-2 pr-4">Payment</th>
                    <th className="py-2 pr-4">Total / Paid / Bal</th>
                    <th className="py-2 pr-4">Fulfilment</th>
                    <th className="py-2 pr-4">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {myOrders.map((o) => (
                    <tr key={o.id}>
                      <td className="py-3 pr-4 font-bold text-white">
                        {o.orderid || `#${o.id}`}
                        <div className="text-[11px] font-normal text-slate-400">
                          PK #{o.id} · Ref: {o.paybillref || "Nil"}
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-slate-300">
                        {o.orderdate || "-"}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-slate-200">
                          {o.paymenttag || "-"}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {ORDER_STATUS_LABELS[o.status ?? 0] ||
                            `Status ${o.status}`}
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        KES {Number(o.totalcost || 0).toLocaleString()} /{" "}
                        {Number(o.amountpaid || 0).toLocaleString()} / Bal{" "}
                        {Number(o.balance || 0).toLocaleString()}
                      </td>
                      <td className="py-3 pr-4">
                        <span className="rounded bg-slate-800 px-2 py-0.5 font-semibold text-amber-300">
                          {o.fulfilmentstatus || "PLACED"}
                        </span>
                      </td>
                      <td className="py-3 pr-4">
                        <div className="flex gap-2">
                          {o.orderid && (
                            <button
                              type="button"
                              onClick={() => {
                                setTrackRefInput(o.orderid || "");
                                const ph = o.user?.phone || trackPhoneInput;
                                if (ph) setTrackPhoneInput(ph);
                                if (o.orderid && ph) {
                                  void runTrackLookup(o.orderid, ph);
                                }
                              }}
                              className="rounded bg-slate-800 hover:bg-slate-700 px-2.5 py-1 font-semibold"
                            >
                              Track
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setPayOrderIdInput(String(o.id));
                              setPaybillRefInput(o.paybillref || "Nil");
                              void runPaymentLookup(o.id, o.paybillref || "Nil");
                            }}
                            className="rounded bg-slate-800 hover:bg-slate-700 px-2.5 py-1 font-semibold"
                          >
                            Payment
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}