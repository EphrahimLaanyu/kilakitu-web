import { getStoredBearerToken, ProductRecord } from "./productsApi";

const API_V1_BASE = (
  process.env.NEXT_PUBLIC_API_URL ||
  `${process.env.NEXT_PUBLIC_API_ORIGIN || "http://localhost:8085"}/api/kilakitu/v1`
).replace(/\/+$/, "");

const GUEST_CART_TOKEN_KEY = "kilakitu_guest_cart_token";

export interface BackendCartLine {
  productId?: number;
  productid?: number;
  productFk?: number;
  productfk?: number;
  id?: number;
  name?: string;
  productName?: string;
  coverImage?: string | null;
  coverimage?: string | null;
  unitPrice?: number;
  unitprice?: number;
  price?: number;
  cost?: number;
  discount?: number;
  quantity?: number;
  qty?: number;
  lineTotal?: number;
  available?: number;
  inStock?: boolean;
  stillSold?: boolean;
  product?: Partial<ProductRecord>;
}

export interface BackendCartPayload {
  cartToken?: string | null;
  lines?: BackendCartLine[];
  items?: BackendCartLine[];
  cartItems?: BackendCartLine[];
  orderDetails?: BackendCartLine[];
  itemCount?: number;
  subtotal?: number;
  hasUnavailableLines?: boolean;
  cart?: BackendCartPayload;
  data?: BackendCartPayload | BackendCartLine[];
  result?: BackendCartPayload | BackendCartLine[];
}

export interface CartLineItem {
  productId: number;
  name: string;
  coverImage: string | null;
  unitPrice: number;
  discount: number;
  quantity: number;
  lineTotal: number;
  available: number | null;
  inStock: boolean;
}

export function getGuestCartToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(GUEST_CART_TOKEN_KEY);
}

export function saveGuestCartToken(token: string | null | undefined) {
  if (typeof window === "undefined") return;
  if (token && token.trim()) {
    localStorage.setItem(GUEST_CART_TOKEN_KEY, token.trim());
  }
}

export function clearGuestCartToken() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(GUEST_CART_TOKEN_KEY);
}

function authHeaders(hasBody = false): Record<string, string> {
  const token = getStoredBearerToken();
  const guestToken = getGuestCartToken();
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (hasBody) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  } else if (guestToken) {
    headers["X-Cart-Token"] = guestToken;
  }
  return headers;
}

async function parseResponse<T>(res: Response): Promise<T> {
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
      `Cart request failed (${res.status})`;
    throw new Error(`${res.status}: ${msg}`);
  }
  if (parsed && typeof parsed === "object") {
    const obj = parsed as BackendCartPayload;
    if (obj.cartToken) {
      saveGuestCartToken(obj.cartToken);
    }
  }
  return parsed as T;
}

export async function fetchMyCart(): Promise<unknown> {
  const res = await fetch(`${API_V1_BASE}/cart`, {
    method: "GET",
    headers: authHeaders(false),
  });
  return parseResponse<unknown>(res);
}

export async function addCartItem(
  productId: number,
  quantity = 1
): Promise<unknown> {
  const cleanQty = Math.max(1, Math.floor(Number(quantity) || 1));
  const res = await fetch(`${API_V1_BASE}/cart/items`, {
    method: "POST",
    headers: authHeaders(true),
    body: JSON.stringify({
      productId,
      productid: productId,
      quantity: cleanQty,
    }),
  });
  return parseResponse<unknown>(res);
}

export async function removeCartItem(productId: number): Promise<unknown> {
  const res = await fetch(
    `${API_V1_BASE}/cart/items/${encodeURIComponent(String(productId))}`,
    {
      method: "DELETE",
      headers: authHeaders(false),
    }
  );
  return parseResponse<unknown>(res);
}

export async function clearMyCart(): Promise<unknown> {
  const res = await fetch(`${API_V1_BASE}/cart`, {
    method: "DELETE",
    headers: authHeaders(false),
  });
  return parseResponse<unknown>(res);
}

export async function claimGuestCartOnLogin(
  bearerToken?: string | null
): Promise<unknown> {
  const guestToken = getGuestCartToken();
  const token = bearerToken || getStoredBearerToken();
  if (!guestToken || !token) return null;

  const res = await fetch(`${API_V1_BASE}/cart/claim`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
      "X-Cart-Token": guestToken,
    },
  });
  const data = await parseResponse<unknown>(res);
  clearGuestCartToken();
  return data;
}

function unwrapCartObject(payload: unknown): BackendCartPayload | null {
  if (!payload || typeof payload !== "object") return null;
  const obj = payload as BackendCartPayload;
  if (
    Array.isArray(obj.lines) ||
    Array.isArray(obj.items) ||
    Array.isArray(obj.cartItems) ||
    Array.isArray(obj.orderDetails)
  ) {
    return obj;
  }
  if (obj.cart && typeof obj.cart === "object") {
    return unwrapCartObject(obj.cart);
  }
  if (obj.data && typeof obj.data === "object" && !Array.isArray(obj.data)) {
    return unwrapCartObject(obj.data);
  }
  if (obj.result && typeof obj.result === "object" && !Array.isArray(obj.result)) {
    return unwrapCartObject(obj.result);
  }
  return obj;
}

export function normalizeCartPayload(payload: unknown): {
  lines: CartLineItem[];
  itemCount: number;
  subtotal: number;
} {
  const container = unwrapCartObject(payload);
  if (!container) {
    return { lines: [], itemCount: 0, subtotal: 0 };
  }

  const rawLines: BackendCartLine[] = Array.isArray(container.lines)
    ? container.lines
    : Array.isArray(container.items)
    ? container.items
    : Array.isArray(container.cartItems)
    ? container.cartItems
    : Array.isArray(container.orderDetails)
    ? container.orderDetails
    : [];

  const lines: CartLineItem[] = rawLines
    .map((line, idx) => {
      const productId = Number(
        line.productId ??
          line.productid ??
          line.productFk ??
          line.productfk ??
          line.product?.id ??
          line.id ??
          idx + 1
      );
      const name =
        line.name ||
        line.productName ||
        line.product?.name ||
        `Product #${productId}`;
      const coverImage =
        line.coverImage ?? line.coverimage ?? line.product?.coverimage ?? null;
      const unitPrice = Number(
        line.unitPrice ??
          line.unitprice ??
          line.price ??
          line.cost ??
          line.product?.cost ??
          0
      );
      const discount = Number(line.discount ?? line.product?.discount ?? 0);
      const quantity = Number(line.quantity ?? line.qty ?? 1);
      const effectiveUnit = Math.max(0, unitPrice - discount);
      const lineTotal =
        line.lineTotal !== undefined
          ? Number(line.lineTotal)
          : effectiveUnit * quantity;
      const available =
        line.available !== undefined && line.available !== null
          ? Number(line.available)
          : null;

      return {
        productId,
        name,
        coverImage,
        unitPrice: Number.isFinite(unitPrice) ? unitPrice : 0,
        discount: Number.isFinite(discount) ? discount : 0,
        quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 1,
        lineTotal: Number.isFinite(lineTotal) ? lineTotal : 0,
        available: available !== null && Number.isFinite(available) ? available : null,
        inStock: line.inStock !== false,
      };
    })
    .filter((l) => l.productId > 0 && l.quantity > 0);

  const computedCount = lines.reduce((sum, l) => sum + l.quantity, 0);
  const computedSubtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);

  return {
    lines,
    itemCount:
      typeof container.itemCount === "number"
        ? container.itemCount
        : computedCount,
    subtotal:
      typeof container.subtotal === "number"
        ? container.subtotal
        : computedSubtotal,
  };
}