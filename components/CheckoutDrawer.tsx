"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CartLineItem } from "../lib/cartApi";
import {
  createOrderFromForm,
  getOrderPaymentStatus,
  OrderPaymentStatusResponse,
  OrderRecord,
  saveLastOrderSnapshot,
} from "../lib/ordersApi";
import {
  CheckoutOptionsResponse,
  DeliveryZoneRecord,
  PromoQuoteResponse,
  quotePromoCode,
} from "../lib/storefrontExtrasApi";
import {
  hasConfiguredPaystackPublicKey,
  initializePaystackPayment,
  isValidKenyanPhone,
  normalizeKenyanPhone,
  verifyPaystackPayment,
} from "../lib/paymentsApi";
import {
  AuthSession,
  normalizeKenyanMobile,
  updateUserProfile,
} from "../lib/authApi";
import { resolveProductImageUrl } from "../lib/productsApi";

type DrawerStep =
  | "cart"
  | "checkout"
  | "mpesa-polling"
  | "paystack-verifying"
  | "confirmed";

type PaymentRail = "mpesa" | "card" | "cod";

interface CheckoutDrawerProps {
  open: boolean;
  onClose: () => void;
  justAddedToCart: boolean;
  cartLines: CartLineItem[];
  cartItemCount: number;
  cartSubtotal: number;
  cartLoading: boolean;
  busyProductId: number | null;
  cartMessage: { type: "ok" | "err"; text: string } | null;
  isLoggedIn: boolean;
  userEmail: string | null;
  userPhone: string;
  userDefaultAddress?: string;
  deliveryZones: DeliveryZoneRecord[];
  checkoutOptions: CheckoutOptionsResponse;
  onProfileUpdated?: (session: AuthSession) => void;
  onReloadCart: () => void;
  onLoadCheckoutConfig: () => void;
  onIncrementLine: (line: CartLineItem) => void;
  onDecrementLine: (line: CartLineItem) => void;
  onRemoveLine: (productId: number) => void;
  onClearCart: () => void;
  onOrderConfirmed: (
    order: OrderRecord,
    meta: {
      methodLabel: string;
      receipt?: string;
      bannerText: string;
      phoneUsed?: string;
    }
  ) => void;
}

const MAX_MPESA_POLLS = 30; // 30 x 3s = 90 seconds
const MPESA_POLL_INTERVAL_MS = 3000;

const CHECKOUT_INPUT =
  "w-full border-b border-neutral-300 focus:border-neutral-950 bg-transparent py-1.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none transition-colors";

const FIELD_LABEL =
  "block text-[11px] font-medium uppercase tracking-wider text-neutral-500 mb-0.5";

function formatKes(amount: number): string {
  return `KES ${Number(amount || 0).toLocaleString("en-KE")}`;
}

export default function CheckoutDrawer({
  open,
  onClose,
  justAddedToCart,
  cartLines,
  cartItemCount,
  cartSubtotal,
  cartLoading,
  busyProductId,
  cartMessage,
  isLoggedIn,
  userEmail,
  userPhone,
  userDefaultAddress = "",
  deliveryZones,
  checkoutOptions,
  onProfileUpdated,
  onReloadCart,
  onLoadCheckoutConfig,
  onIncrementLine,
  onDecrementLine,
  onRemoveLine,
  onClearCart,
  onOrderConfirmed,
}: CheckoutDrawerProps) {
  const [step, setStep] = useState<DrawerStep>("cart");
  const [rail, setRail] = useState<PaymentRail>("mpesa");
  const [mpesaMode, setMpesaMode] = useState<"Mpesa" | "Deposit">("Mpesa");

  const [phoneInput, setPhoneInput] = useState("");
  const [emailInput, setEmailInput] = useState("");
  const [addressInput, setAddressInput] = useState("");
  const [addressTouched, setAddressTouched] = useState(false);
  const [saveProfileOnCheckout, setSaveProfileOnCheckout] = useState(true);
  const [savingInlineProfile, setSavingInlineProfile] = useState(false);
  const [zoneInput, setZoneInput] = useState("");
  const [depositAmount, setDepositAmount] = useState("");

  const [promoInput, setPromoInput] = useState("");
  const [promoQuote, setPromoQuote] = useState<PromoQuoteResponse | null>(null);
  const [quotingPromo, setQuotingPromo] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [isInitializing, setIsInitializing] = useState(false);
  const [paystackPopupActive, setPaystackPopupActive] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkoutNotice, setCheckoutNotice] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  // Persisted Card Order State (reused on retry so we never create duplicate orders)
  const [pendingCardOrder, setPendingCardOrder] = useState<OrderRecord | null>(
    null
  );
  const [pendingCardSignature, setPendingCardSignature] = useState<string>("");

  // M-Pesa STK Polling State
  const [mpesaOrder, setMpesaOrder] = useState<OrderRecord | null>(null);
  const [mpesaPollState, setMpesaPollState] = useState<
    "polling" | "failed" | "timeout"
  >("polling");
  const [mpesaPollMessage, setMpesaPollMessage] = useState("");
  const [mpesaPollAttempts, setMpesaPollAttempts] = useState(0);
  const [mpesaManualChecking, setMpesaManualChecking] = useState(false);

  // Paystack Verify State
  const [paystackRef, setPaystackRef] = useState("");

  // Confirmed Screen State
  const [confirmedOrder, setConfirmedOrder] = useState<OrderRecord | null>(
    null
  );
  const [confirmedMethodLabel, setConfirmedMethodLabel] = useState("");
  const [confirmedReceipt, setConfirmedReceipt] = useState<string | null>(null);

  // Effective defaults derived cleanly without cascading effects
  const effectivePhone = phoneInput || userPhone;
  const effectiveEmail = emailInput || userEmail || "";
  const effectiveAddress = addressTouched
    ? addressInput
    : addressInput || userDefaultAddress || "";
  const missingSavedPhone = isLoggedIn && !userPhone.trim();
  const effectiveZoneCode =
    zoneInput && deliveryZones.some((z) => z.code === zoneInput)
      ? zoneInput
      : deliveryZones[0]?.code || zoneInput;

  const selectedZoneObj =
    deliveryZones.find((z) => z.code === effectiveZoneCode) || null;

  const canPayOnDelivery =
    checkoutOptions.payOnDeliveryEnabled &&
    !(selectedZoneObj && selectedZoneObj.payondelivery === false);

  const effectiveRail: PaymentRail =
    rail === "cod" && !canPayOnDelivery ? "mpesa" : rail;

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
  const minDepositKes = Math.max(1, Math.ceil(estimatedGrandTotal * 0.2));

  const effectiveChargeAmount =
    effectiveRail === "mpesa" && mpesaMode === "Deposit" && depositAmount
      ? Math.max(minDepositKes, Number(depositAmount) || minDepositKes)
      : estimatedGrandTotal;

  const handleCloseDrawer = useCallback(() => {
    if (paystackPopupActive) return;
    inFlightRef.current = false;
    setStep("cart");
    setCheckoutError(null);
    setCheckoutNotice(null);
    setSubmitting(false);
    setIsInitializing(false);
    setMpesaPollAttempts(0);
    onClose();
  }, [onClose, paystackPopupActive]);

  // Escape key closes drawer unless Paystack popup is open
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !paystackPopupActive) {
        handleCloseDrawer();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, paystackPopupActive, handleCloseDrawer]);

  const finishOrderConfirmed = useCallback(
    (
      order: OrderRecord,
      methodLabel: string,
      receipt: string | undefined,
      phoneUsed: string
    ) => {
      saveLastOrderSnapshot(order, phoneUsed);
      inFlightRef.current = false;
      setConfirmedOrder(order);
      setConfirmedMethodLabel(methodLabel);
      setConfirmedReceipt(receipt || null);
      setPendingCardOrder(null);
      setPendingCardSignature("");
      setPromoQuote(null);
      setStep("confirmed");
      setSubmitting(false);
      setIsInitializing(false);
      setPaystackPopupActive(false);

      const bannerText = `Order confirmed: ${
        order.orderid || `#${order.id}`
      } · ${methodLabel}${receipt ? ` · Ref ${receipt}` : ""} · Total ${formatKes(
        Number(order.totalcost || estimatedGrandTotal)
      )}`;

      onOrderConfirmed(order, {
        methodLabel,
        receipt,
        bannerText,
        phoneUsed,
      });
    },
    [estimatedGrandTotal, onOrderConfirmed]
  );

  // Single M-Pesa status check helper
  const checkMpesaStatusOnce = useCallback(
    async (
      order: OrderRecord,
      attemptNumber: number
    ): Promise<"confirmed" | "failed" | "pending"> => {
      try {
        const st: OrderPaymentStatusResponse = await getOrderPaymentStatus(
          order.id,
          order.paybillref || "Nil"
        );
        if (st.confirmed) {
          const updatedOrder: OrderRecord = {
            ...order,
            status: st.orderStatus ?? order.status ?? 4,
            paybillref: st.receipt || order.paybillref,
          };
          finishOrderConfirmed(
            updatedOrder,
            mpesaMode === "Deposit" ? "M-Pesa Deposit Paid" : "M-Pesa Paid",
            st.receipt || order.paybillref,
            normalizeKenyanPhone(effectivePhone)
          );
          return "confirmed";
        }
        if (st.failed) {
          setMpesaPollState("failed");
          setMpesaPollMessage(
            st.message ||
              "M-Pesa payment was cancelled or failed. You can retry the prompt or switch to Card."
          );
          return "failed";
        }
        setMpesaPollAttempts(attemptNumber);
        setMpesaPollMessage(
          st.message || "Waiting for you to enter your M-Pesa PIN..."
        );
        return "pending";
      } catch (err: unknown) {
        setMpesaPollAttempts(attemptNumber);
        setMpesaPollMessage(
          err instanceof Error
            ? `Checking payment status (${err.message})...`
            : "Checking M-Pesa confirmation..."
        );
        return "pending";
      }
    },
    [effectivePhone, finishOrderConfirmed, mpesaMode]
  );

  // Automatic polling on /order/paymentstatus while in mpesa-polling state
  useEffect(() => {
    if (
      !open ||
      step !== "mpesa-polling" ||
      mpesaPollState !== "polling" ||
      !mpesaOrder
    ) {
      return;
    }

    let cancelled = false;
    let attempts = 0;

    const timer = window.setInterval(() => {
      if (cancelled) return;
      attempts += 1;

      if (attempts > MAX_MPESA_POLLS) {
        window.clearInterval(timer);
        setMpesaPollState("timeout");
        setMpesaPollMessage(
          "We haven't received confirmation from M-Pesa yet. If you already entered your PIN, tap Check Status Again—otherwise retry the prompt."
        );
        return;
      }

      void checkMpesaStatusOnce(mpesaOrder, attempts).then((outcome) => {
        if (outcome !== "pending") {
          window.clearInterval(timer);
        }
      });
    }, MPESA_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open, step, mpesaPollState, mpesaOrder, checkMpesaStatusOnce]);

  async function handleApplyPromoCode() {
    if (!promoInput.trim() || cartLines.length === 0) return;
    setQuotingPromo(true);
    setCheckoutError(null);
    try {
      const quote = await quotePromoCode({
        code: promoInput.trim(),
        phone: effectivePhone ? normalizeKenyanPhone(effectivePhone) : undefined,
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

  async function handleSaveInlineProfile() {
    if (savingInlineProfile || !isLoggedIn) return;
    const normalizedPhone = normalizeKenyanMobile(effectivePhone);
    if (!normalizedPhone) {
      setCheckoutError(
        "Enter a valid Kenyan mobile number first (e.g. 0712345678 or +254712345678)."
      );
      return;
    }

    setSavingInlineProfile(true);
    setCheckoutError(null);
    setCheckoutNotice(null);
    try {
      const updated = await updateUserProfile({
        phone: normalizedPhone,
        ...(effectiveAddress.trim()
          ? { defaultDeliveryAddress: effectiveAddress.trim() }
          : {}),
      });
      setPhoneInput(normalizedPhone);
      onProfileUpdated?.(updated);
      setCheckoutNotice("Phone number saved to your KilaKitu profile.");
    } catch (err: unknown) {
      setCheckoutError(
        err instanceof Error
          ? err.message
          : "Could not save phone number to your profile."
      );
    } finally {
      setSavingInlineProfile(false);
    }
  }

  function syncMissingPhoneToProfileBestEffort(cleanPhone: string) {
    if (!missingSavedPhone || !saveProfileOnCheckout) return;
    const normalized = normalizeKenyanMobile(cleanPhone);
    if (!normalized) return;
    void updateUserProfile({
      phone: normalized,
      ...(effectiveAddress.trim()
        ? { defaultDeliveryAddress: effectiveAddress.trim() }
        : {}),
    })
      .then((updated) => onProfileUpdated?.(updated))
      .catch(() => null);
  }

  async function triggerMpesaStkOrder() {
    if (inFlightRef.current) return;
    const cleanPhone = normalizeKenyanPhone(effectivePhone);
    if (!isValidKenyanPhone(cleanPhone)) {
      setCheckoutError(
        "Enter a valid Kenyan M-Pesa number (e.g. 0712345678, 0112345678, or +254712345678)."
      );
      return;
    }
    if (!effectiveAddress.trim()) {
      setCheckoutError("Please enter your delivery address or pickup notes.");
      return;
    }

    syncMissingPhoneToProfileBestEffort(cleanPhone);

    const validatedCode =
      promoQuote?.valid && promoQuote.code
        ? promoQuote.code
        : promoInput.trim();

    inFlightRef.current = true;
    setSubmitting(true);
    setCheckoutError(null);
    setCheckoutNotice(null);

    try {
      const created = await createOrderFromForm(
        {
          phone: cleanPhone,
          items: cartLines.map((l) => ({
            productId: l.productId,
            quantity: l.quantity,
          })),
          tag: mpesaMode,
          amountpaid:
            mpesaMode === "Deposit" && depositAmount
              ? Number(depositAmount)
              : 0,
          deliveryaddress: effectiveAddress.trim(),
          deliveryzone: effectiveZoneCode || undefined,
          promocode: checkoutOptions.promoCodesEnabled ? validatedCode : "",
          platform: "WEB",
        },
        isLoggedIn
      );

      setMpesaOrder(created);
      setMpesaPollState("polling");
      setMpesaPollAttempts(0);
      setMpesaPollMessage(
        "STK push sent. Check your phone screen and enter your M-Pesa PIN."
      );
      setStep("mpesa-polling");
    } catch (err: unknown) {
      setCheckoutError(
        err instanceof Error ? err.message : "Could not send M-Pesa prompt."
      );
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  }

  async function triggerPaystackCardCheckout() {
    if (inFlightRef.current || isInitializing) return;

    const trimmedEmail = effectiveEmail.trim();
    const cleanPhone = normalizeKenyanPhone(effectivePhone);

    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setCheckoutError("Enter a valid email address for your card receipt.");
      return;
    }
    if (!isValidKenyanPhone(cleanPhone)) {
      setCheckoutError(
        "Enter a valid Kenyan phone number (e.g. 0712345678, 0112345678, or +254712345678) for delivery updates."
      );
      return;
    }
    if (!effectiveAddress.trim()) {
      setCheckoutError("Please enter your delivery address or pickup notes.");
      return;
    }

    syncMissingPhoneToProfileBestEffort(cleanPhone);

    const validatedCode =
      promoQuote?.valid && promoQuote.code
        ? promoQuote.code
        : promoInput.trim();

    const currentSignature = JSON.stringify({
      items: cartLines.map((l) => `${l.productId}:${l.quantity}`),
      zone: effectiveZoneCode,
      address: effectiveAddress.trim(),
      promo: checkoutOptions.promoCodesEnabled ? validatedCode : "",
      phone: cleanPhone,
    });

    inFlightRef.current = true;
    setSubmitting(true);
    setIsInitializing(true);
    setCheckoutError(null);
    setCheckoutNotice(null);

    try {
      // Step 1: Ensure we have a valid persisted DB order (numeric orderId > 0)
      let orderForCard: OrderRecord | null = null;

      if (
        pendingCardOrder &&
        pendingCardSignature === currentSignature &&
        Number.isInteger(Number(pendingCardOrder.id)) &&
        Number(pendingCardOrder.id) > 0 &&
        pendingCardOrder.status !== -1
      ) {
        orderForCard = pendingCardOrder;
      } else if (
        mpesaOrder &&
        Number.isInteger(Number(mpesaOrder.id)) &&
        Number(mpesaOrder.id) > 0 &&
        mpesaOrder.status !== -1 &&
        mpesaOrder.status !== 4
      ) {
        orderForCard = mpesaOrder;
      } else {
        orderForCard = await createOrderFromForm(
          {
            phone: cleanPhone,
            items: cartLines.map((l) => ({
              productId: l.productId,
              quantity: l.quantity,
            })),
            tag: "Paystack",
            amountpaid: 0,
            deliveryaddress: effectiveAddress.trim(),
            deliveryzone: effectiveZoneCode || undefined,
            promocode: checkoutOptions.promoCodesEnabled ? validatedCode : "",
            platform: "WEB",
          },
          isLoggedIn
        );
      }

      const persistedOrderId = Number(orderForCard?.id);
      if (
        !orderForCard ||
        !Number.isInteger(persistedOrderId) ||
        persistedOrderId <= 0
      ) {
        throw new Error(
          "Could not obtain a valid orderId from the server before starting card payment. Please try again."
        );
      }

      setPendingCardOrder(orderForCard);
      setPendingCardSignature(currentSignature);
      saveLastOrderSnapshot(orderForCard, cleanPhone);

      // Step 2: Initialize Paystack card-only transaction with exact persisted orderId
      const initRes = await initializePaystackPayment({
        orderId: persistedOrderId,
        email: trimmedEmail,
        paybillRef: orderForCard.paybillref,
      });

      const { default: PaystackPop } = await import("@paystack/inline-js");
      const popup = new PaystackPop();
      setPaystackPopupActive(true);
      setIsInitializing(false);

      const activeOrderSnapshot = orderForCard;

      popup.resumeTransaction(initRes.access_code, {
        onLoad: () => {
          setPaystackPopupActive(true);
        },
        onSuccess: (transaction) => {
          const ref = transaction?.reference || initRes.reference;
          setPaystackPopupActive(false);
          setPaystackRef(ref);
          setStep("paystack-verifying");

          void verifyPaystackPayment(ref)
            .then((verified) => {
              if (!verified.paid) {
                inFlightRef.current = false;
                setStep("checkout");
                setSubmitting(false);
                setCheckoutError(
                  verified.message ||
                    `Card payment (${ref}) could not be verified yet. Please contact support or retry.`
                );
                return;
              }

              const confirmed: OrderRecord = verified.order || {
                ...activeOrderSnapshot,
                id: verified.orderId || initRes.orderId || persistedOrderId,
                orderid:
                  verified.orderRef ||
                  initRes.orderRef ||
                  activeOrderSnapshot.orderid ||
                  ref,
                totalcost:
                  verified.amount ??
                  initRes.amount ??
                  activeOrderSnapshot.totalcost ??
                  estimatedGrandTotal,
                amountpaid:
                  verified.amount ??
                  initRes.amount ??
                  activeOrderSnapshot.totalcost ??
                  estimatedGrandTotal,
                balance: 0,
                status: verified.orderStatus ?? 4,
                paymenttag: "Card (Paystack)",
                paybillref: verified.reference || ref,
                deliveryaddress:
                  activeOrderSnapshot.deliveryaddress ||
                  effectiveAddress.trim(),
                deliveryzone:
                  activeOrderSnapshot.deliveryzone ||
                  selectedZoneObj?.name ||
                  effectiveZoneCode,
              };

              finishOrderConfirmed(
                confirmed,
                "Card Paid (Paystack)",
                verified.reference || ref,
                cleanPhone
              );
            })
            .catch((verifyErr: unknown) => {
              inFlightRef.current = false;
              setStep("checkout");
              setSubmitting(false);
              setCheckoutError(
                verifyErr instanceof Error
                  ? `Verification failed: ${verifyErr.message}`
                  : "Could not verify card payment. Please retry."
              );
            });
        },
        onCancel: () => {
          inFlightRef.current = false;
          setPaystackPopupActive(false);
          setSubmitting(false);
          setIsInitializing(false);
          setCheckoutNotice(
            `Card popup closed before completion (Order ${
              activeOrderSnapshot.orderid || `#${persistedOrderId}`
            } is saved). You can retry Card payment right away.`
          );
        },
        onError: (err) => {
          inFlightRef.current = false;
          setPaystackPopupActive(false);
          setSubmitting(false);
          setIsInitializing(false);
          setCheckoutError(
            err?.message ||
              "Could not open the Paystack card popup. Please try again."
          );
        },
      });
    } catch (err: unknown) {
      inFlightRef.current = false;
      setPaystackPopupActive(false);
      setSubmitting(false);
      setIsInitializing(false);
      setCheckoutError(
        err instanceof Error
          ? err.message
          : "Could not initialize Paystack card payment."
      );
    }
  }

  async function triggerPayOnDeliveryOrder() {
    if (inFlightRef.current) return;
    const cleanPhone = normalizeKenyanPhone(effectivePhone);
    if (!isValidKenyanPhone(cleanPhone)) {
      setCheckoutError(
        "Enter a valid Kenyan phone number (e.g. 0712345678, 0112345678, or +254712345678)."
      );
      return;
    }
    if (!effectiveAddress.trim()) {
      setCheckoutError("Please enter your delivery address or pickup notes.");
      return;
    }

    syncMissingPhoneToProfileBestEffort(cleanPhone);

    const validatedCode =
      promoQuote?.valid && promoQuote.code
        ? promoQuote.code
        : promoInput.trim();

    inFlightRef.current = true;
    setSubmitting(true);
    setCheckoutError(null);
    setCheckoutNotice(null);

    try {
      const created = await createOrderFromForm(
        {
          phone: cleanPhone,
          items: cartLines.map((l) => ({
            productId: l.productId,
            quantity: l.quantity,
          })),
          tag: "Pay on delivery",
          amountpaid: 0,
          deliveryaddress: effectiveAddress.trim(),
          deliveryzone: effectiveZoneCode || undefined,
          promocode: checkoutOptions.promoCodesEnabled ? validatedCode : "",
          platform: "WEB",
        },
        isLoggedIn
      );

      finishOrderConfirmed(
        created,
        "Pay on Delivery",
        created.paybillref && created.paybillref !== "Nil"
          ? created.paybillref
          : undefined,
        cleanPhone
      );
    } catch (err: unknown) {
      inFlightRef.current = false;
      setCheckoutError(
        err instanceof Error ? err.message : "Order creation failed."
      );
      setSubmitting(false);
    }
  }

  function handleCheckoutSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (
      cartLines.length === 0 ||
      submitting ||
      isInitializing ||
      inFlightRef.current
    ) {
      return;
    }
    if (effectiveRail === "mpesa") {
      void triggerMpesaStkOrder();
    } else if (effectiveRail === "card") {
      void triggerPaystackCardCheckout();
    } else {
      void triggerPayOnDeliveryOrder();
    }
  }

  async function handleManualMpesaRecheck() {
    if (!mpesaOrder || mpesaManualChecking) return;
    setMpesaManualChecking(true);
    try {
      const outcome = await checkMpesaStatusOnce(
        mpesaOrder,
        mpesaPollAttempts + 1
      );
      if (outcome === "pending" && mpesaPollState === "timeout") {
        setMpesaPollMessage(
          "Still awaiting M-Pesa confirmation. You can check again or retry the prompt."
        );
      }
    } finally {
      setMpesaManualChecking(false);
    }
  }

  if (!open || !isLoggedIn) return null;

  const headerTitle =
    step === "cart"
      ? justAddedToCart
        ? "Added to Cart"
        : "Shopping Cart"
      : step === "checkout"
      ? "On-Site Checkout"
      : step === "mpesa-polling"
      ? "M-Pesa STK Push"
      : step === "paystack-verifying"
      ? "Verifying Card Payment"
      : "Order Confirmed";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={headerTitle}
      onClick={handleCloseDrawer}
      className="fixed inset-0 z-40 flex items-end justify-center bg-neutral-950/35 backdrop-blur-[2px] sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-up w-full sm:max-w-xl max-h-[88vh] bg-white rounded-t-3xl sm:rounded-2xl border-t sm:border border-neutral-200 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Mobile Drag Handle */}
        <div className="flex justify-center pt-2.5 pb-0.5 sm:hidden">
          <span className="h-1 w-9 rounded-full bg-neutral-200" />
        </div>

        {/* Sheet Header */}
        <div className="px-5 sm:px-6 pt-3 pb-3.5 sm:py-4 border-b border-neutral-200 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {((step === "cart" && justAddedToCart) ||
              step === "confirmed") && (
              <span
                className={`inline-flex h-4 w-4 items-center justify-center rounded-full border shrink-0 ${
                  step === "confirmed"
                    ? "border-emerald-600 text-emerald-600"
                    : "border-[#D4A024] text-[#D4A024]"
                }`}
              >
                <svg
                  className="h-2.5 w-2.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              </span>
            )}
            <h2 className="text-sm sm:text-base font-semibold tracking-tight text-neutral-950 truncate">
              {headerTitle}
            </h2>
            {step === "cart" && (
              <span className="text-xs text-neutral-400 tabular-nums shrink-0">
                ({cartItemCount} {cartItemCount === 1 ? "item" : "items"})
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {step === "cart" && (
              <button
                type="button"
                onClick={onReloadCart}
                className="text-xs font-medium text-neutral-500 hover:text-neutral-950 underline underline-offset-4 cursor-pointer"
              >
                Sync
              </button>
            )}
            <button
              type="button"
              onClick={handleCloseDrawer}
              disabled={paystackPopupActive}
              aria-label="Close checkout drawer"
              className="p-1.5 -mr-1.5 rounded-full text-neutral-400 hover:text-neutral-950 hover:bg-neutral-100 disabled:opacity-30 transition-colors cursor-pointer"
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

        {/* Sheet Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-4">
          {cartMessage && step === "cart" && (
            <div
              className={`mb-3 border-l-2 px-3 py-2 text-xs font-medium ${
                cartMessage.type === "ok"
                  ? "border-emerald-600 bg-emerald-50/70 text-emerald-900"
                  : "border-[#C81E2B] bg-neutral-50 text-[#C81E2B]"
              }`}
            >
              {cartMessage.text}
            </div>
          )}

          {/* STEP 1: CART */}
          {step === "cart" && (
            <>
              {cartLoading && cartLines.length === 0 ? (
                <p className="text-xs text-neutral-500 py-8 text-center">
                  Syncing your cart...
                </p>
              ) : cartLines.length === 0 ? (
                <div className="py-10 text-center space-y-2.5">
                  <p className="text-sm font-medium text-neutral-950">
                    Your cart is empty
                  </p>
                  <p className="text-xs text-neutral-500">
                    Explore phones, laptops, audio, and electronics in the
                    catalog.
                  </p>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={handleCloseDrawer}
                      className="px-4 py-2 rounded-lg border border-neutral-300 hover:border-neutral-950 text-xs font-semibold text-neutral-950 transition-colors cursor-pointer"
                    >
                      Continue Shopping
                    </button>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-neutral-100">
                  {cartLines.map((line) => {
                    const thumb = resolveProductImageUrl(line.coverImage);
                    const lineBusy = busyProductId === line.productId;
                    const atStockLimit =
                      line.available !== null &&
                      line.quantity >= line.available;

                    return (
                      <div key={line.productId} className="py-3.5 flex gap-3.5">
                        <div className="h-16 w-16 bg-[#F7F7F7] border border-neutral-200/80 rounded-xl flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={line.name}
                              onError={(e) => {
                                e.currentTarget.style.display = "none";
                              }}
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <span className="text-[10px] text-neutral-400">
                              No img
                            </span>
                          )}
                        </div>

                        <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-medium text-neutral-950 truncate leading-snug">
                                {line.name}
                              </p>
                              <p className="text-[11px] text-neutral-500 tabular-nums mt-0.5">
                                {formatKes(line.unitPrice)} each
                                {line.available !== null
                                  ? ` · Max ${line.available}`
                                  : ""}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={cartLoading || lineBusy}
                              onClick={() => onRemoveLine(line.productId)}
                              aria-label={`Remove ${line.name}`}
                              className="text-neutral-400 hover:text-[#C81E2B] p-1 shrink-0 cursor-pointer transition-colors disabled:opacity-40"
                            >
                              <svg
                                className="h-3.5 w-3.5"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.75"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="M3 6h18" />
                                <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                                <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                              </svg>
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-3">
                            <div className="inline-flex items-center border border-neutral-200 rounded-lg bg-white">
                              <button
                                type="button"
                                disabled={cartLoading || lineBusy}
                                onClick={() => onDecrementLine(line)}
                                aria-label="Decrease quantity"
                                className="px-2.5 py-1 text-xs font-medium text-neutral-600 hover:text-neutral-950 disabled:opacity-35 cursor-pointer"
                              >
                                −
                              </button>
                              <span className="px-2.5 text-xs font-semibold text-neutral-950 tabular-nums">
                                {line.quantity}
                              </span>
                              <button
                                type="button"
                                disabled={
                                  cartLoading || lineBusy || atStockLimit
                                }
                                onClick={() => onIncrementLine(line)}
                                aria-label="Increase quantity"
                                className="px-2.5 py-1 text-xs font-medium text-neutral-600 hover:text-neutral-950 disabled:opacity-35 cursor-pointer"
                              >
                                +
                              </button>
                            </div>

                            <span className="text-xs sm:text-sm font-semibold text-neutral-950 tabular-nums">
                              {formatKes(line.lineTotal)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* STEP 2: DUAL-RAIL ON-SITE CHECKOUT */}
          {step === "checkout" && (
            <form
              id="kilakitu-checkout-form"
              onSubmit={handleCheckoutSubmit}
              className="space-y-5"
            >
              {checkoutError && (
                <div
                  role="alert"
                  className="border-l-2 border-[#C81E2B] bg-neutral-50 px-3.5 py-2.5 text-xs text-[#C81E2B] font-medium"
                >
                  {checkoutError}
                </div>
              )}

              {checkoutNotice && (
                <div
                  role="status"
                  className="border-l-2 border-[#D4A024] bg-amber-50/70 px-3.5 py-2.5 text-xs text-neutral-900 font-medium"
                >
                  {checkoutNotice}
                </div>
              )}

              {missingSavedPhone && (
                <div className="rounded-lg border border-[#D4A024]/70 bg-amber-50/50 px-3.5 py-3 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#D4A024]">
                        Profile Phone Missing
                      </p>
                      <p className="text-xs text-neutral-700 leading-relaxed">
                        Add your Kenyan phone number below so M-Pesa prompts and
                        delivery handover PINs reach you seamlessly.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={savingInlineProfile || !effectivePhone.trim()}
                      onClick={() => void handleSaveInlineProfile()}
                      className="rounded-md border border-neutral-900 hover:bg-neutral-950 hover:text-white disabled:opacity-40 bg-white px-3 py-1.5 text-[11px] font-semibold text-neutral-950 transition-colors cursor-pointer shrink-0"
                    >
                      {savingInlineProfile ? "Saving..." : "Save to Profile"}
                    </button>
                  </div>
                  <label className="inline-flex items-center gap-2 text-[11px] text-neutral-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={saveProfileOnCheckout}
                      onChange={(e) =>
                        setSaveProfileOnCheckout(e.target.checked)
                      }
                      className="h-3.5 w-3.5 accent-[#C81E2B] rounded border-neutral-300 cursor-pointer"
                    />
                    <span>
                      Save this phone number &amp; delivery address to my
                      account
                    </span>
                  </label>
                </div>
              )}

              {/* Payment Rail Selector */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-500">
                    Choose Payment Method
                  </p>
                  <span className="text-[11px] text-neutral-400">
                    Pay right here · No redirects
                  </span>
                </div>

                <div
                  className={`grid gap-2.5 ${
                    canPayOnDelivery ? "grid-cols-3" : "grid-cols-2"
                  }`}
                >
                  {/* Rail 1: M-Pesa */}
                  <button
                    type="button"
                    onClick={() => {
                      setRail("mpesa");
                      setCheckoutError(null);
                      setCheckoutNotice(null);
                    }}
                    className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                      effectiveRail === "mpesa"
                        ? "border-[#C81E2B] bg-neutral-50/90 ring-1 ring-[#C81E2B]/20"
                        : "border-neutral-200 hover:border-neutral-400 bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-neutral-950">
                        M-Pesa
                      </span>
                      <span
                        className={`h-2 w-2 rounded-full ${
                          effectiveRail === "mpesa"
                            ? "bg-emerald-600"
                            : "bg-neutral-300"
                        }`}
                      />
                    </div>
                    <p className="text-[11px] text-neutral-500 mt-1 leading-snug">
                      Local STK Push
                    </p>
                  </button>

                  {/* Rail 2: Card (Paystack Inline) */}
                  <button
                    type="button"
                    onClick={() => {
                      setRail("card");
                      setCheckoutError(null);
                      setCheckoutNotice(null);
                    }}
                    className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                      effectiveRail === "card"
                        ? "border-[#C81E2B] bg-neutral-50/90 ring-1 ring-[#C81E2B]/20"
                        : "border-neutral-200 hover:border-neutral-400 bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-neutral-950">
                        Card
                      </span>
                      <span
                        className={`h-2 w-2 rounded-full ${
                          effectiveRail === "card"
                            ? "bg-[#C81E2B]"
                            : "bg-neutral-300"
                        }`}
                      />
                    </div>
                    <p className="text-[11px] text-neutral-500 mt-1 leading-snug">
                      Paystack Inline
                    </p>
                  </button>

                  {/* Rail 3: Pay on Delivery (when enabled) */}
                  {canPayOnDelivery && (
                    <button
                      type="button"
                      onClick={() => {
                        setRail("cod");
                        setCheckoutError(null);
                        setCheckoutNotice(null);
                      }}
                      className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                        effectiveRail === "cod"
                          ? "border-neutral-950 bg-neutral-50/90 ring-1 ring-neutral-950/15"
                          : "border-neutral-200 hover:border-neutral-400 bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-neutral-950">
                          On Delivery
                        </span>
                        <span
                          className={`h-2 w-2 rounded-full ${
                            effectiveRail === "cod"
                              ? "bg-[#D4A024]"
                              : "bg-neutral-300"
                          }`}
                        />
                      </div>
                      <p className="text-[11px] text-neutral-500 mt-1 leading-snug">
                        At handover
                      </p>
                    </button>
                  )}
                </div>

                {/* Active Rail Contextual Panel */}
                {effectiveRail === "mpesa" && (
                  <div className="rounded-lg bg-neutral-50/80 border border-neutral-200 p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-medium text-neutral-900">
                        Safaricom M-Pesa STK Push
                      </p>
                      <div className="inline-flex rounded-md border border-neutral-200 bg-white p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setMpesaMode("Mpesa")}
                          className={`px-2.5 py-1 rounded font-semibold transition-colors cursor-pointer ${
                            mpesaMode === "Mpesa"
                              ? "bg-neutral-950 text-white"
                              : "text-neutral-600 hover:text-neutral-950"
                          }`}
                        >
                          Full
                        </button>
                        <button
                          type="button"
                          onClick={() => setMpesaMode("Deposit")}
                          className={`px-2.5 py-1 rounded font-semibold transition-colors cursor-pointer ${
                            mpesaMode === "Deposit"
                              ? "bg-neutral-950 text-white"
                              : "text-neutral-600 hover:text-neutral-950"
                          }`}
                        >
                          Deposit 20%+
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className={FIELD_LABEL}>
                        M-Pesa Phone Number (07xx / 01xx / +254...)
                      </label>
                      <input
                        required
                        type="tel"
                        value={effectivePhone}
                        onChange={(e) => setPhoneInput(e.target.value)}
                        placeholder="0712345678 or +254712345678"
                        className={`${CHECKOUT_INPUT} tabular-nums`}
                      />
                    </div>

                    {mpesaMode === "Deposit" && (
                      <div>
                        <label className={FIELD_LABEL}>
                          Deposit Amount (Min 20% = {formatKes(minDepositKes)})
                        </label>
                        <input
                          type="number"
                          min={minDepositKes}
                          max={estimatedGrandTotal}
                          required
                          value={depositAmount}
                          onChange={(e) => setDepositAmount(e.target.value)}
                          placeholder={String(minDepositKes)}
                          className={`${CHECKOUT_INPUT} tabular-nums`}
                        />
                      </div>
                    )}
                  </div>
                )}

                {effectiveRail === "card" && (
                  <div className="rounded-lg bg-neutral-50/80 border border-neutral-200 p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-medium text-neutral-900">
                        Visa / Mastercard · Card Only
                      </p>
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-neutral-600">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#D4A024]" />
                        <span>Inline Paystack Popup</span>
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className={FIELD_LABEL}>
                          Receipt Email Address
                        </label>
                        <input
                          required
                          type="email"
                          value={effectiveEmail}
                          onChange={(e) => setEmailInput(e.target.value)}
                          placeholder="you@example.com"
                          className={CHECKOUT_INPUT}
                        />
                      </div>
                      <div>
                        <label className={FIELD_LABEL}>
                          Delivery Contact Phone
                        </label>
                        <input
                          required
                          type="tel"
                          value={effectivePhone}
                          onChange={(e) => setPhoneInput(e.target.value)}
                          placeholder="0712345678"
                          className={`${CHECKOUT_INPUT} tabular-nums`}
                        />
                      </div>
                    </div>

                    {!hasConfiguredPaystackPublicKey() && (
                      <p className="text-[11px] text-[#D4A024] font-medium">
                        Note: Add NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY in .env.local
                        if your environment requires a client key.
                      </p>
                    )}
                  </div>
                )}

                {effectiveRail === "cod" && (
                  <div className="rounded-lg bg-neutral-50/80 border border-neutral-200 p-3.5 space-y-3">
                    <p className="text-xs text-neutral-600">
                      Pay in cash or M-Pesa when your order is handed over with
                      your delivery PIN.
                    </p>
                    <div>
                      <label className={FIELD_LABEL}>
                        Delivery Phone Number
                      </label>
                      <input
                        required
                        type="tel"
                        value={effectivePhone}
                        onChange={(e) => setPhoneInput(e.target.value)}
                        placeholder="0712345678"
                        className={`${CHECKOUT_INPUT} tabular-nums`}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Delivery Details */}
              <div className="space-y-4 pt-2 border-t border-neutral-100">
                <div>
                  <label className={FIELD_LABEL}>Delivery Zone</label>
                  {deliveryZones.length > 0 ? (
                    <select
                      value={effectiveZoneCode}
                      onChange={(e) => setZoneInput(e.target.value)}
                      className={CHECKOUT_INPUT}
                    >
                      {deliveryZones.map((z) => (
                        <option key={z.id} value={z.code}>
                          {z.name} — {formatKes(Number(z.fee || 0))}
                          {z.freedeliveryabove && z.freedeliveryabove > 0
                            ? ` (Free ≥ ${formatKes(z.freedeliveryabove)})`
                            : ""}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      value={zoneInput}
                      onChange={(e) => setZoneInput(e.target.value)}
                      placeholder="nairobi"
                      className={CHECKOUT_INPUT}
                    />
                  )}
                  {selectedZoneObj?.estimate && (
                    <p className="text-[11px] text-neutral-500 mt-1">
                      ETA: {selectedZoneObj.estimate}
                    </p>
                  )}
                </div>

                <div>
                  <label className={FIELD_LABEL}>
                    Delivery Address / Pickup Notes
                  </label>
                  <input
                    required
                    value={effectiveAddress}
                    onChange={(e) => {
                      setAddressTouched(true);
                      setAddressInput(e.target.value);
                    }}
                    placeholder="e.g. Westlands, Nairobi · Gate / Building"
                    className={CHECKOUT_INPUT}
                  />
                </div>

                {checkoutOptions.promoCodesEnabled && (
                  <div className="space-y-1.5">
                    <label className={FIELD_LABEL}>Promo Code</label>
                    <div className="flex items-end gap-2.5">
                      <input
                        value={promoInput}
                        onChange={(e) => {
                          setPromoInput(e.target.value);
                          if (promoQuote) setPromoQuote(null);
                        }}
                        placeholder="Enter code (e.g. SAVE10)"
                        className={`${CHECKOUT_INPUT} flex-1 uppercase`}
                      />
                      <button
                        type="button"
                        disabled={quotingPromo || !promoInput.trim()}
                        onClick={() => void handleApplyPromoCode()}
                        className="rounded-md border border-neutral-300 hover:border-neutral-950 disabled:opacity-40 bg-white px-3.5 py-1.5 text-xs font-semibold text-neutral-950 transition-colors cursor-pointer shrink-0"
                      >
                        {quotingPromo ? "..." : "Apply"}
                      </button>
                    </div>

                    {promoQuote && (
                      <div
                        className={`border-l-2 px-3 py-1.5 text-[11px] font-medium ${
                          promoQuote.valid
                            ? "border-emerald-600 bg-emerald-50/70 text-emerald-900"
                            : "border-[#C81E2B] bg-neutral-50 text-[#C81E2B]"
                        }`}
                      >
                        {promoQuote.valid
                          ? `${
                              promoQuote.message || "Promo applied"
                            }: -${formatKes(Number(promoQuote.discount || 0))}${
                              promoQuote.description
                                ? ` (${promoQuote.description})`
                                : ""
                            }`
                          : promoQuote.message || "Invalid promo code"}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </form>
          )}

          {/* STEP 3: IN-PAGE M-PESA STK POLLING PANEL */}
          {step === "mpesa-polling" && (
            <div className="py-4 space-y-5">
              <div className="rounded-xl border border-neutral-200 bg-neutral-50/60 p-5 text-center space-y-3">
                {mpesaPollState === "polling" ? (
                  <div className="mx-auto h-11 w-11 rounded-full border-2 border-[#D4A024] bg-amber-50 flex items-center justify-center">
                    <span className="h-3 w-3 rounded-full bg-[#C81E2B] animate-ping" />
                  </div>
                ) : mpesaPollState === "failed" ? (
                  <div className="mx-auto h-11 w-11 rounded-full border-2 border-[#C81E2B] bg-rose-50 flex items-center justify-center text-[#C81E2B] font-bold">
                    !
                  </div>
                ) : (
                  <div className="mx-auto h-11 w-11 rounded-full border-2 border-[#D4A024] bg-amber-50 flex items-center justify-center text-[#D4A024] font-bold">
                    ⏱
                  </div>
                )}

                <div className="space-y-1">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#C81E2B]">
                    {mpesaPollState === "polling"
                      ? "Awaiting PIN Entry"
                      : mpesaPollState === "failed"
                      ? "Payment Not Completed"
                      : "Confirmation Timed Out"}
                  </p>
                  <h3 className="text-base font-semibold tracking-tight text-neutral-950">
                    {mpesaPollState === "polling"
                      ? "Enter your M-Pesa PIN on your phone"
                      : mpesaPollState === "failed"
                      ? "M-Pesa prompt failed or was cancelled"
                      : "Still waiting for M-Pesa confirmation"}
                  </h3>
                  <p className="text-xs text-neutral-600 max-w-sm mx-auto leading-relaxed">
                    {mpesaPollMessage}
                  </p>
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-center gap-2 text-xs tabular-nums">
                  {mpesaOrder && (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-50 border border-[#D4A024] text-neutral-900 font-mono font-semibold">
                      {mpesaOrder.orderid || `#${mpesaOrder.id}`}
                    </span>
                  )}
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-white border border-neutral-200 text-neutral-800 font-semibold">
                    {formatKes(effectiveChargeAmount)}
                  </span>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-white border border-neutral-200 text-neutral-600 font-mono">
                    {normalizeKenyanPhone(effectivePhone)}
                  </span>
                </div>

                {mpesaPollState === "polling" && (
                  <p className="text-[11px] text-neutral-400 tabular-nums pt-1">
                    Auto-checking payment status ({mpesaPollAttempts}/
                    {MAX_MPESA_POLLS})...
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={mpesaManualChecking}
                  onClick={() => void handleManualMpesaRecheck()}
                  className="flex-1 py-2.5 px-3.5 rounded-xl border border-neutral-300 hover:border-neutral-950 bg-white text-neutral-900 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {mpesaManualChecking ? "Checking..." : "Check Status Now"}
                </button>

                {mpesaPollState !== "polling" && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void triggerMpesaStkOrder()}
                    className="flex-1 py-2.5 px-3.5 rounded-xl bg-[#C81E2B] hover:bg-[#A61621] text-white text-xs font-semibold tracking-wide transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {submitting ? "Sending..." : "Retry M-Pesa Prompt"}
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-neutral-100 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setRail("card");
                    setCheckoutError(null);
                    setCheckoutNotice(null);
                    setStep("checkout");
                  }}
                  className="font-semibold text-neutral-700 hover:text-[#C81E2B] underline underline-offset-4 cursor-pointer"
                >
                  Pay with Card instead
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCheckoutError(null);
                    setStep("checkout");
                  }}
                  className="text-neutral-500 hover:text-neutral-950 cursor-pointer"
                >
                  Edit details
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: PAYSTACK VERIFYING */}
          {step === "paystack-verifying" && (
            <div className="py-10 text-center space-y-3">
              <div className="mx-auto h-10 w-10 rounded-full border-2 border-[#C81E2B] border-t-transparent animate-spin" />
              <div className="space-y-1">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#C81E2B]">
                  Securing Confirmation
                </p>
                <h3 className="text-base font-semibold text-neutral-950">
                  Verifying your card payment...
                </h3>
                <p className="text-xs text-neutral-500 font-mono">
                  Ref: {paystackRef}
                </p>
              </div>
            </div>
          )}

          {/* STEP 5: ORDER CONFIRMATION SCREEN */}
          {step === "confirmed" && confirmedOrder && (
            <div className="py-4 space-y-5">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                    <span className="h-2 w-2 rounded-full bg-emerald-600" />
                    <span>{confirmedMethodLabel}</span>
                  </span>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-neutral-900 border border-[#D4A024] font-mono">
                    {confirmedOrder.orderid || `#${confirmedOrder.id}`}
                  </span>
                </div>

                <h3 className="text-lg font-semibold tracking-tight text-neutral-950">
                  Thank you — your order is confirmed.
                </h3>
                <p className="text-xs text-neutral-600 leading-relaxed">
                  Track live fulfilment steps, handover PINs, and payment
                  receipts anytime from your Orders page.
                </p>
              </div>

              <dl className="rounded-lg border border-neutral-200 bg-white divide-y divide-neutral-100 text-xs">
                <div className="px-4 py-2.5 flex justify-between gap-4">
                  <dt className="text-neutral-500">Order Reference</dt>
                  <dd className="font-mono font-semibold text-neutral-950">
                    {confirmedOrder.orderid || `#${confirmedOrder.id}`}
                  </dd>
                </div>
                {confirmedReceipt && (
                  <div className="px-4 py-2.5 flex justify-between gap-4">
                    <dt className="text-neutral-500">Payment Reference</dt>
                    <dd className="font-mono font-semibold text-neutral-950">
                      {confirmedReceipt}
                    </dd>
                  </div>
                )}
                <div className="px-4 py-2.5 flex justify-between gap-4">
                  <dt className="text-neutral-500">Order Total</dt>
                  <dd className="font-semibold text-neutral-950 tabular-nums">
                    {formatKes(
                      Number(confirmedOrder.totalcost ?? estimatedGrandTotal)
                    )}
                  </dd>
                </div>
                <div className="px-4 py-2.5 flex justify-between gap-4">
                  <dt className="text-neutral-500">Delivery</dt>
                  <dd className="font-medium text-neutral-900 text-right">
                    {selectedZoneObj?.name || effectiveZoneCode || "Standard"} ·{" "}
                    {addressInput || confirmedOrder.deliveryaddress || "Nairobi"}
                  </dd>
                </div>
              </dl>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleCloseDrawer}
                  className="py-2.5 px-3.5 rounded-xl border border-neutral-300 hover:border-neutral-950 bg-white text-neutral-900 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Continue Shopping
                </button>
                <Link
                  href={`/orders${
                    confirmedOrder.orderid
                      ? `?orderid=${encodeURIComponent(
                          confirmedOrder.orderid
                        )}&phone=${encodeURIComponent(
                          normalizeKenyanPhone(effectivePhone)
                        )}`
                      : ""
                  }`}
                  onClick={handleCloseDrawer}
                  className="py-2.5 px-3.5 rounded-xl bg-[#C81E2B] hover:bg-[#A61621] text-white text-xs font-semibold tracking-wide text-center transition-colors"
                >
                  Track Order
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Sheet Footer (Cart & Checkout Steps) */}
        {(step === "cart" || step === "checkout") && cartLines.length > 0 && (
          <div className="px-5 sm:px-6 py-4 border-t border-neutral-200 bg-neutral-50/60 space-y-3 shrink-0">
            <div className="space-y-1 text-xs">
              <div className="flex justify-between text-neutral-600">
                <span>Items Subtotal</span>
                <span className="tabular-nums font-medium text-neutral-900">
                  {formatKes(cartSubtotal)}
                </span>
              </div>
              {appliedPromoDiscount > 0 && (
                <div className="flex justify-between text-emerald-700 font-medium">
                  <span>Promo Discount ({promoQuote?.code})</span>
                  <span className="tabular-nums">
                    -{formatKes(appliedPromoDiscount)}
                  </span>
                </div>
              )}
              {step === "checkout" && (
                <div className="flex justify-between text-neutral-600">
                  <span>
                    Delivery ({selectedZoneObj?.name || effectiveZoneCode || "Zone"})
                  </span>
                  <span className="tabular-nums font-medium text-neutral-900">
                    {estimatedDeliveryFee === 0
                      ? "FREE"
                      : formatKes(estimatedDeliveryFee)}
                  </span>
                </div>
              )}
              <div className="flex items-baseline justify-between pt-2 border-t border-neutral-200">
                <span className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                  {step === "checkout" ? "Total Due" : "Cart Subtotal"}
                </span>
                <span className="text-base font-semibold text-neutral-950 tabular-nums">
                  {formatKes(
                    step === "checkout" ? estimatedGrandTotal : cartSubtotal
                  )}
                </span>
              </div>
            </div>

            {step === "cart" ? (
              <div className="flex gap-2.5">
                <button
                  type="button"
                  disabled={cartLoading}
                  onClick={onClearCart}
                  className="py-2.5 px-3.5 rounded-xl border border-neutral-300 hover:border-[#C81E2B] hover:text-[#C81E2B] disabled:opacity-40 bg-white text-neutral-700 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={cartLoading}
                  onClick={() => {
                    setCheckoutError(null);
                    setCheckoutNotice(null);
                    setStep("checkout");
                    onLoadCheckoutConfig();
                  }}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-[#C81E2B] hover:bg-[#A61621] disabled:opacity-50 text-white text-xs font-semibold tracking-wide transition-colors cursor-pointer"
                >
                  Proceed to Checkout
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  disabled={submitting || isInitializing}
                  onClick={() => {
                    setCheckoutError(null);
                    setCheckoutNotice(null);
                    setStep("cart");
                  }}
                  className="py-2.5 px-3 rounded-xl border border-neutral-300 hover:border-neutral-950 disabled:opacity-40 bg-white text-neutral-900 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  form="kilakitu-checkout-form"
                  disabled={submitting || isInitializing}
                  className={`col-span-2 py-2.5 px-4 rounded-xl disabled:opacity-50 text-white text-xs font-semibold tracking-wide transition-colors cursor-pointer tabular-nums ${
                    effectiveRail === "cod"
                      ? "bg-neutral-950 hover:bg-[#C81E2B]"
                      : "bg-[#C81E2B] hover:bg-[#A61621]"
                  }`}
                >
                  {submitting || isInitializing
                    ? effectiveRail === "mpesa"
                      ? "Sending M-Pesa Prompt..."
                      : effectiveRail === "card"
                      ? isInitializing
                        ? "Preparing Order & Card Popup..."
                        : "Opening Card Popup..."
                      : "Placing Order..."
                    : effectiveRail === "mpesa"
                    ? `Send M-Pesa Prompt · ${formatKes(effectiveChargeAmount)}`
                    : effectiveRail === "card"
                    ? `Pay with Card · ${formatKes(estimatedGrandTotal)}`
                    : `Confirm Order · ${formatKes(estimatedGrandTotal)}`}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
