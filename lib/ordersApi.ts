import { getStoredBearerToken } from "./productsApi";

const API_V1_BASE = (
  process.env.NEXT_PUBLIC_API_URL ||
  `${process.env.NEXT_PUBLIC_API_ORIGIN || "http://localhost:8085"}/api/kilakitu/v1`
).replace(/\/+$/, "");

export interface OrderCartLineInput {
  productId: number;
  quantity: number;
}

export interface CreateOrderFormInput {
  phone: string;
  items: OrderCartLineInput[];
  tag: "Pay on delivery" | "Mpesa" | "Deposit" | "Paystack" | "Card";
  amountpaid?: number;
  deliveryaddress: string;
  deliveryzone?: string;
  promocode?: string;
  saleagent?: string;
  offer?: number;
  platform?: string;
}

export interface OrderRecord {
  id: number;
  orderid?: string;
  totalcost?: number;
  deliveryfee?: number;
  amountpaid?: number;
  amountreceived?: number;
  balance?: number;
  status?: number;
  fulfilmentstatus?: string;
  paymenttag?: string;
  paybillref?: string;
  deliveryaddress?: string;
  deliveryzone?: string;
  orderdate?: string;
  user?: {
    id?: number;
    email?: string;
    phone?: string;
    name?: string;
  };
  orderDetails?: Array<{
    id?: number;
    quantity?: number;
    unitprice?: number;
    product?: {
      id?: number;
      name?: string;
      coverimage?: string;
    };
  }>;
}

export interface OrderPaymentStatusResponse {
  orderid: number;
  orderStatus: number;
  paymentStatus: string;
  status: string;
  message: string;
  receipt: string;
  checkoutRequestId: string;
  confirmed: boolean;
  failed: boolean;
  pending: boolean;
}

export interface OrderTrackingStep {
  status: string;
  label: string;
  reached: boolean;
  current: boolean;
  reachedat?: string | null;
}

export interface OrderTrackingResponse {
  orderid: string;
  status: string;
  statusLabel: string;
  statusMessage: string;
  complete: boolean;
  note?: string;
  deliveryaddress?: string;
  paymenttag?: string;
  totalcost?: number;
  deliveryfee?: number;
  deliveryzone?: string;
  amountpaid?: number;
  balance?: number;
  orderdate?: string;
  updatedat?: string;
  awaitingDeliveryCode?: boolean;
  steps?: OrderTrackingStep[];
  items?: Array<{
    productid: number;
    name: string;
    coverimage?: string;
    quantity: number;
    unitprice: number;
  }>;
}

export const LAST_ORDER_STORAGE_KEY = "kilakitu_last_order_v1";

export function saveLastOrderSnapshot(order: OrderRecord, phoneUsed: string) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      LAST_ORDER_STORAGE_KEY,
      JSON.stringify({
        id: order.id,
        orderid: order.orderid || "",
        paybillref: order.paybillref || "Nil",
        phone: phoneUsed || order.user?.phone || "",
        userId: order.user?.id ?? null,
      })
    );
  } catch {
    // ignore storage errors
  }
}

export function getLastOrderSnapshot(): {
  id?: number;
  orderid?: string;
  paybillref?: string;
  phone?: string;
  userId?: number | null;
} | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(LAST_ORDER_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function extractUserIdFromSession(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const rawUser = localStorage.getItem("kilakitu_auth_user");
    if (rawUser) {
      const parsed = JSON.parse(rawUser) as Record<string, unknown>;
      if (typeof parsed.id === "number") return parsed.id;
      if (typeof parsed.userId === "number") return parsed.userId;
    }
    const rawSession = localStorage.getItem("kilakitu_auth_raw");
    if (rawSession) {
      const parsed = JSON.parse(rawSession) as Record<string, unknown>;
      if (typeof parsed.id === "number") return parsed.id;
      if (typeof parsed.userId === "number") return parsed.userId;
      if (parsed.user && typeof parsed.user === "object") {
        const u = parsed.user as Record<string, unknown>;
        if (typeof u.id === "number") return u.id;
      }
    }
    const token = getStoredBearerToken();
    if (token && token.split(".").length === 3) {
      const payloadB64 = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const decoded = JSON.parse(atob(payloadB64)) as Record<string, unknown>;
      if (typeof decoded.userId === "number") return decoded.userId;
      if (typeof decoded.id === "number") return decoded.id;
      if (typeof decoded.sub === "string" && /^\d+$/.test(decoded.sub)) {
        return Number(decoded.sub);
      }
    }
  } catch {
    return null;
  }
  return null;
}

function authHeader(includeBearer = true): Record<string, string> {
  if (!includeBearer) return {};
  const token = getStoredBearerToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function parseOrderResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  if (!res.ok) {
    const errObj =
      parsed && typeof parsed === "object"
        ? (parsed as { message?: string; error?: string })
        : null;
    const msg =
      errObj?.message ||
      errObj?.error ||
      (typeof parsed === "string" && parsed) ||
      `Order request failed (${res.status})`;
    throw new Error(`${res.status}: ${msg}`);
  }
  return parsed as T;
}

export async function createOrderFromForm(
  input: CreateOrderFormInput,
  sendAuthToken = true
): Promise<OrderRecord> {
  const isCash = input.tag === "Pay on delivery";
  const endpoint = isCash ? "/order/saveIncognitoCash" : "/order/saveIncognito";

  const params = new URLSearchParams();
  params.set("phone", input.phone.trim());
  for (const item of input.items) {
    params.append("productid", `${item.productId}:${item.quantity}`);
  }
  params.set("totalcost", "0");
  params.set("amountpaid", String(isCash ? 0 : input.amountpaid ?? 0));
  params.set("balance", "0");
  params.set("tag", input.tag);
  params.set("saleagent", input.saleagent || "storefront");
  if (!isCash) {
    params.set("offer", String(input.offer ?? 0));
  }
  params.set("deliveryaddress", input.deliveryaddress.trim() || "Nairobi");
  if (input.deliveryzone && input.deliveryzone.trim()) {
    params.set("deliveryzone", input.deliveryzone.trim());
  }
  params.set("platform", input.platform || "WEB");
  if (input.promocode && input.promocode.trim()) {
    params.set("promocode", input.promocode.trim());
  }

  const res = await fetch(`${API_V1_BASE}${endpoint}`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
      ...authHeader(sendAuthToken),
    },
    body: params.toString(),
  });

  const created = await parseOrderResponse<OrderRecord>(res);
  saveLastOrderSnapshot(created, input.phone.trim());
  return created;
}

export async function getOrderPaymentStatus(
  numericOrderId: number,
  paybillref: string
): Promise<OrderPaymentStatusResponse> {
  const qs = new URLSearchParams({
    orderid: String(numericOrderId),
    paybillref,
  });
  const res = await fetch(`${API_V1_BASE}/order/paymentstatus?${qs.toString()}`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  return parseOrderResponse<OrderPaymentStatusResponse>(res);
}

export async function trackOrderByRef(
  orderRef: string,
  phone: string
): Promise<OrderTrackingResponse> {
  const qs = new URLSearchParams({
    orderid: orderRef.trim(),
    phone: phone.trim(),
  });
  const res = await fetch(`${API_V1_BASE}/order/track?${qs.toString()}`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  return parseOrderResponse<OrderTrackingResponse>(res);
}

export async function getMyOrdersByUserId(userId: number): Promise<OrderRecord[]> {
  const qs = new URLSearchParams({ userid: String(userId) });
  const res = await fetch(
    `${API_V1_BASE}/order/findAllByUserId?${qs.toString()}`,
    {
      method: "GET",
      headers: {
        Accept: "application/json",
        ...authHeader(true),
      },
    }
  );
  const data = await parseOrderResponse<unknown>(res);
  return Array.isArray(data) ? (data as OrderRecord[]) : [];
}