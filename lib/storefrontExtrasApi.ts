import { getStoredBearerToken, ProductRecord } from "./productsApi";

const API_V1_BASE = (
  process.env.NEXT_PUBLIC_API_URL ||
  `${process.env.NEXT_PUBLIC_API_ORIGIN || "http://localhost:8085"}/api/kilakitu/v1`
).replace(/\/+$/, "");

export interface FacetBucket {
  value: string;
  count: number;
}

export interface BrowseFacets {
  brands?: FacetBucket[];
  storage?: FacetBucket[];
  colors?: FacetBucket[];
  memory?: FacetBucket[];
  conditions?: FacetBucket[];
  categories?: FacetBucket[];
  priceMin?: number;
  priceMax?: number;
  liveDeals?: number;
}

export interface BrowsePageResponse {
  items?: ProductRecord[];
  total?: number;
  page?: number;
  size?: number;
  pages?: number;
  facets?: BrowseFacets;
}

export interface DeliveryZoneRecord {
  id: number;
  code: string;
  name: string;
  fee: number;
  estimate?: string;
  freedeliveryabove?: number;
  status?: number;
  priority?: number;
  payondelivery?: boolean;
}

export interface CheckoutOptionsResponse {
  payOnDeliveryEnabled: boolean;
  promoCodesEnabled: boolean;
}

export interface PromoQuoteResponse {
  valid: boolean;
  code?: string;
  discount?: number;
  itemsTotal?: number;
  itemsAfterDiscount?: number;
  message?: string;
  description?: string;
}

function bearerHeaders(hasJsonBody = false): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (hasJsonBody) headers["Content-Type"] = "application/json";
  const token = getStoredBearerToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function parseJson<T>(res: Response): Promise<T> {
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
    throw new Error(
      errObj?.message ||
        errObj?.error ||
        (typeof parsed === "string" && parsed) ||
        `Request failed (${res.status})`
    );
  }
  return parsed as T;
}

export async function browseProducts(query: {
  q?: string;
  category?: string;
  subcategory?: string;
  classification?: number | "";
  brand?: string;
  condition?: string;
  minPrice?: number | "";
  maxPrice?: number | "";
  inStock?: boolean;
  deals?: boolean;
  sort?: string;
  page?: number;
  size?: number;
}): Promise<BrowsePageResponse> {
  const params = new URLSearchParams();
  if (query.q?.trim()) params.set("q", query.q.trim());
  if (query.category) params.set("category", query.category);
  if (query.subcategory) params.set("subcategory", query.subcategory);
  if (query.classification !== undefined && query.classification !== "") {
    params.set("classification", String(query.classification));
  }
  if (query.brand) params.set("brand", query.brand);
  if (query.condition) params.set("condition", query.condition);
  if (query.minPrice !== undefined && query.minPrice !== "") {
    params.set("minPrice", String(query.minPrice));
  }
  if (query.maxPrice !== undefined && query.maxPrice !== "") {
    params.set("maxPrice", String(query.maxPrice));
  }
  if (query.inStock) params.set("inStock", "true");
  if (query.deals) params.set("deals", "true");
  if (query.sort) params.set("sort", query.sort);
  params.set("page", String(query.page ?? 0));
  params.set("size", String(query.size ?? 24));

  const res = await fetch(`${API_V1_BASE}/product/browse?${params.toString()}`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  return parseJson<BrowsePageResponse>(res);
}

export async function fetchProductById(id: number): Promise<ProductRecord> {
  const res = await fetch(
    `${API_V1_BASE}/product/findById?id=${encodeURIComponent(String(id))}`,
    { method: "GET", headers: { Accept: "application/json" } }
  );
  return parseJson<ProductRecord>(res);
}

export async function fetchRelatedProducts(
  excludeId: number,
  category: string
): Promise<ProductRecord[]> {
  const params = new URLSearchParams({
    id: String(excludeId),
    category,
  });
  const res = await fetch(
    `${API_V1_BASE}/product/findAllByCategoryExcludingId?${params.toString()}`,
    { method: "GET", headers: { Accept: "application/json" } }
  );
  const data = await parseJson<unknown>(res);
  return Array.isArray(data) ? (data as ProductRecord[]) : [];
}

export async function fetchDeliveryZones(): Promise<DeliveryZoneRecord[]> {
  const res = await fetch(`${API_V1_BASE}/delivery/zones`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  const data = await parseJson<unknown>(res);
  return Array.isArray(data) ? (data as DeliveryZoneRecord[]) : [];
}

export async function fetchCheckoutOptions(): Promise<CheckoutOptionsResponse> {
  const res = await fetch(`${API_V1_BASE}/checkout/options`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  const data = await parseJson<Partial<CheckoutOptionsResponse>>(res);
  return {
    payOnDeliveryEnabled: data?.payOnDeliveryEnabled !== false,
    promoCodesEnabled: data?.promoCodesEnabled !== false,
  };
}

export async function quotePromoCode(payload: {
  code: string;
  phone?: string;
  items: Array<{ productId: number; quantity: number }>;
}): Promise<PromoQuoteResponse> {
  const res = await fetch(`${API_V1_BASE}/promo/quote`, {
    method: "POST",
    headers: bearerHeaders(true),
    body: JSON.stringify({
      code: payload.code.trim(),
      phone: payload.phone?.trim() || undefined,
      items: payload.items,
    }),
  });
  return parseJson<PromoQuoteResponse>(res);
}

export async function claimGuestCartWithToken(
  guestCartToken: string
): Promise<unknown> {
  const res = await fetch(`${API_V1_BASE}/cart/claim`, {
    method: "POST",
    headers: {
      ...bearerHeaders(false),
      "X-Cart-Token": guestCartToken,
    },
  });
  return parseJson<unknown>(res);
}