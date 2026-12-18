export interface ProductRecord {
  id: number;
  name: string;
  brand?: string;
  category?: string;
  subcategory?: string;
  classification?: string;
  color?: string;
  memory?: string;
  storage?: string;
  condition?: string;
  cost: number;
  discount?: number;
  quantity: number;
  rating?: number;
  description?: string;
  about?: string;
  warranty?: string;
  deliveryEstimate?: string;
  returnPolicy?: string;
  coverimage?: string;
  images?: Array<string | { name?: string; url?: string }>;
  status?: number;
}

export interface SubcategoryRecord {
  id: number;
  name: string;
  productcategoryfk?: number;
  productCategoryFk?: number;
  status?: number;
}

export interface CategoryRecord {
  id: number;
  name: string;
  status?: number;
  productSubCategories?: SubcategoryRecord[];
}

export interface PaginatedProductsResponse {
  content?: ProductRecord[];
  properties?: ProductRecord[];
  elements?: ProductRecord[];
}

export interface CartItem {
  product: ProductRecord;
  qty: number;
}

const API_ORIGIN = (
  process.env.NEXT_PUBLIC_API_ORIGIN || "http://localhost:8085"
).replace(/\/+$/, "");

const RAW_BASE =
  process.env.NEXT_PUBLIC_API_URL || `${API_ORIGIN}/api/kilakitu/v1`;

export const API_V1_BASE = RAW_BASE.replace(/\/+$/, "");
export const MEDIA_BASE = `${API_V1_BASE}/media`;

export function getStoredBearerToken(): string | null {
  if (typeof window === "undefined") return null;
  const direct =
    localStorage.getItem("kilakitu_access_token") ||
    localStorage.getItem("kilakitu_admin_access_token") ||
    localStorage.getItem("kilakitu_token") ||
    localStorage.getItem("access_token");
  if (direct) return direct;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k) continue;
    const v = localStorage.getItem(k);
    if (v && v.startsWith("eyJ") && v.split(".").length === 3) {
      return v;
    }
  }
  return null;
}

export function resolveProductImageUrl(imageName?: string | null): string | null {
  if (!imageName) return null;
  const trimmed = imageName.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  const cleanName = trimmed.replace(/^\/+/, "");
  if (cleanName.startsWith("api/kilakitu/v1/media/")) {
    return `${API_ORIGIN}/${cleanName}`;
  }
  return `${MEDIA_BASE}/${encodeURIComponent(cleanName)}`;
}

export function getUnitPrice(p: ProductRecord): number {
  const cost = Number(p.cost || 0);
  const discount = Number(p.discount || 0);
  return Math.max(0, cost - discount);
}

export function extractProductList(
  payload: ProductRecord[] | PaginatedProductsResponse | null | undefined
): ProductRecord[] {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.content)) return payload.content;
  if (Array.isArray(payload.properties)) return payload.properties;
  if (Array.isArray(payload.elements)) return payload.elements;
  return [];
}

export async function catalogFetch<T>(
  path: string,
  useAuthToken = false
): Promise<{ data: T; status: number; url: string }> {
  const url = `${API_V1_BASE}${path}`;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (useAuthToken) {
    const token = getStoredBearerToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(url, { method: "GET", headers });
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
      `Request failed (${res.status})`;
    throw new Error(`${msg} [${url}]`);
  }
  return { data: parsed as T, status: res.status, url };
}

export async function submitOrder(
  payload: Record<string, unknown>,
  useAuthToken = true
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (useAuthToken) {
    const token = getStoredBearerToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_V1_BASE}/order/create`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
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
      errObj?.message || errObj?.error || `Order failed (${res.status})`
    );
  }
  return parsed;
}