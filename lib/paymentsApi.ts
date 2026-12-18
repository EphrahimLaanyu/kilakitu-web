import { getStoredBearerToken } from "./productsApi";
import { OrderRecord } from "./ordersApi";

const API_V1_BASE = (
  process.env.NEXT_PUBLIC_API_URL ||
  `${process.env.NEXT_PUBLIC_API_ORIGIN || "http://localhost:8085"}/api/kilakitu/v1`
).replace(/\/+$/, "");

export const PAYSTACK_PUBLIC_KEY = (
  process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY || ""
).trim();

export function hasConfiguredPaystackPublicKey(): boolean {
  return (
    PAYSTACK_PUBLIC_KEY.startsWith("pk_") &&
    !PAYSTACK_PUBLIC_KEY.includes("<") &&
    PAYSTACK_PUBLIC_KEY.length > 12
  );
}

export function normalizeKenyanPhone(raw: string): string {
  const cleaned = raw.replace(/[\s()-]+/g, "").trim();
  if (cleaned.startsWith("+254")) {
    return cleaned.slice(1);
  }
  return cleaned;
}

export function isValidKenyanPhone(raw: string): boolean {
  const normalized = normalizeKenyanPhone(raw);
  return /^(?:0[17]\d{8}|254[17]\d{8})$/.test(normalized);
}

/**
 * Matches backend com.nawiri.rentpesa.engine.dto.paystack.PaystackDtos.InitializeRequest:
 *   { orderId: Integer (> 0), email?: String, paybillRef?: String }
 * Payable amount & channels=["card"] are computed strictly server-side from the persisted Order.
 */
export interface PaystackInitializePayload {
  orderId: number;
  email?: string;
  paybillRef?: string;
}

/**
 * Matches backend PaystackDtos.InitializeResponse.
 */
export interface PaystackInitializeResponse {
  access_code: string;
  reference: string;
  amount: number;
  amountSubunits?: number;
  currency: string;
  authorization_url?: string;
  orderId: number;
  orderRef?: string;
  order?: OrderRecord;
  raw: unknown;
}

/**
 * Matches backend PaystackDtos.VerifyResponse.
 */
export interface PaystackVerifyResponse {
  verified: boolean;
  paid: boolean;
  status: string;
  reference: string;
  orderId: number;
  orderRef?: string;
  orderStatus?: number;
  amount?: number;
  currency?: string;
  channel?: string;
  gatewayResponse?: string;
  message?: string;
  order?: OrderRecord;
  raw: unknown;
}

function authHeaders(hasJsonBody = false): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (hasJsonBody) headers["Content-Type"] = "application/json";
  const token = getStoredBearerToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function pickString(
  obj: Record<string, unknown> | null,
  keys: string[]
): string | undefined {
  if (!obj) return undefined;
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === "string" && v.trim().length > 0) {
      return v.trim();
    }
  }
  return undefined;
}

function pickNumber(
  obj: Record<string, unknown> | null,
  keys: string[]
): number | undefined {
  if (!obj) return undefined;
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === "number" && Number.isFinite(v)) {
      return v;
    }
    if (typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim())) {
      return Number(v.trim());
    }
  }
  return undefined;
}

async function parsePaymentResponse<T = unknown>(res: Response): Promise<T> {
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }

  if (!res.ok) {
    const root = asRecord(parsed);
    const nested = asRecord(root?.data);
    const msg =
      pickString(root, ["message", "error", "detail"]) ||
      pickString(nested, ["message", "error"]) ||
      (typeof parsed === "string" && parsed.trim()) ||
      `Payment request failed (HTTP ${res.status})`;
    throw new Error(msg);
  }

  return parsed as T;
}

export async function initializePaystackPayment(
  payload: PaystackInitializePayload
): Promise<PaystackInitializeResponse> {
  const numericOrderId = Number(payload.orderId);
  if (!Number.isInteger(numericOrderId) || numericOrderId <= 0) {
    throw new Error(
      "Cannot start card payment: a valid persisted orderId is required."
    );
  }

  const body: { orderId: number; email?: string; paybillRef?: string } = {
    orderId: numericOrderId,
  };

  if (payload.email && payload.email.trim().length > 0) {
    body.email = payload.email.trim();
  }
  if (
    payload.paybillRef &&
    payload.paybillRef.trim().length > 0 &&
    payload.paybillRef.trim().toLowerCase() !== "nil"
  ) {
    body.paybillRef = payload.paybillRef.trim();
  }

  const res = await fetch(`${API_V1_BASE}/payment/paystack/initialize`, {
    method: "POST",
    headers: authHeaders(true),
    body: JSON.stringify(body),
  });

  const parsed = await parsePaymentResponse<unknown>(res);
  const root = asRecord(parsed);
  const nested = asRecord(root?.data);

  const accessCode =
    pickString(root, ["access_code", "accessCode"]) ||
    pickString(nested, ["access_code", "accessCode"]);
  const reference =
    pickString(root, ["reference", "ref", "trxref"]) ||
    pickString(nested, ["reference", "ref", "trxref"]);

  if (!accessCode || !reference) {
    throw new Error(
      "Paystack initialization did not return an access_code and reference."
    );
  }

  const orderObj = asRecord(root?.order) || asRecord(nested?.order);
  const resolvedOrderId =
    pickNumber(root, ["orderId", "order_id"]) ??
    pickNumber(nested, ["orderId", "order_id"]) ??
    pickNumber(orderObj, ["id"]) ??
    numericOrderId;
  const orderRef =
    pickString(root, ["orderRef", "orderid", "order_number"]) ||
    pickString(nested, ["orderRef", "orderid", "order_number"]) ||
    pickString(orderObj, ["orderid"]);

  return {
    access_code: accessCode,
    reference,
    amount:
      pickNumber(root, ["amount"]) ?? pickNumber(nested, ["amount"]) ?? 0,
    amountSubunits:
      pickNumber(root, ["amountSubunits"]) ??
      pickNumber(nested, ["amountSubunits"]),
    currency:
      pickString(root, ["currency"]) ||
      pickString(nested, ["currency"]) ||
      "KES",
    authorization_url:
      pickString(root, ["authorization_url", "authorizationUrl"]) ||
      pickString(nested, ["authorization_url", "authorizationUrl"]),
    orderId: resolvedOrderId,
    orderRef,
    order: (orderObj as unknown as OrderRecord) || undefined,
    raw: parsed,
  };
}

export async function verifyPaystackPayment(
  reference: string
): Promise<PaystackVerifyResponse> {
  if (!reference || !reference.trim()) {
    throw new Error("A Paystack reference is required to verify payment.");
  }

  const qs = new URLSearchParams({ reference: reference.trim() });
  const res = await fetch(
    `${API_V1_BASE}/payment/paystack/verify?${qs.toString()}`,
    {
      method: "GET",
      headers: authHeaders(false),
    }
  );

  const parsed = await parsePaymentResponse<unknown>(res);
  const root = asRecord(parsed);
  const nested = asRecord(root?.data);

  const statusText = (
    pickString(root, ["status", "paymentStatus", "payment_status"]) ||
    pickString(nested, ["status", "paymentStatus", "payment_status"]) ||
    ""
  ).toLowerCase();

  const explicitPaid =
    typeof root?.paid === "boolean"
      ? root.paid
      : typeof root?.verified === "boolean"
      ? root.verified
      : typeof root?.confirmed === "boolean"
      ? root.confirmed
      : typeof nested?.paid === "boolean"
      ? nested.paid
      : typeof nested?.verified === "boolean"
      ? nested.verified
      : null;

  const paid =
    explicitPaid !== null
      ? explicitPaid
      : statusText === "success" ||
        statusText === "paid" ||
        statusText === "confirmed" ||
        statusText === "completed";

  const orderObj = asRecord(root?.order) || asRecord(nested?.order);
  const orderId =
    pickNumber(root, ["orderId", "order_id"]) ??
    pickNumber(nested, ["orderId", "order_id"]) ??
    pickNumber(orderObj, ["id"]) ??
    0;
  const orderRef =
    pickString(root, ["orderRef", "orderid", "order_number"]) ||
    pickString(nested, ["orderRef", "orderid", "order_number"]) ||
    pickString(orderObj, ["orderid"]);

  return {
    verified: paid,
    paid,
    status: statusText || (paid ? "success" : "failed"),
    reference:
      pickString(root, ["reference", "trxref"]) ||
      pickString(nested, ["reference", "trxref"]) ||
      reference.trim(),
    orderId,
    orderRef,
    orderStatus:
      pickNumber(root, ["orderStatus"]) ?? pickNumber(nested, ["orderStatus"]),
    amount:
      pickNumber(root, ["amount", "amountPaid", "totalcost"]) ??
      pickNumber(nested, ["amount"]),
    currency:
      pickString(root, ["currency"]) || pickString(nested, ["currency"]),
    channel: pickString(root, ["channel"]) || pickString(nested, ["channel"]),
    gatewayResponse:
      pickString(root, ["gatewayResponse", "gateway_response"]) ||
      pickString(nested, ["gatewayResponse", "gateway_response"]),
    message:
      pickString(root, ["message", "gatewayResponse", "gateway_response"]) ||
      pickString(nested, ["message", "gatewayResponse", "gateway_response"]),
    order: (orderObj as unknown as OrderRecord) || undefined,
    raw: parsed,
  };
}
