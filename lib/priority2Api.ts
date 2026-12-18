import { getStoredBearerToken, ProductRecord } from "./productsApi";

const API_V1_BASE = (
  process.env.NEXT_PUBLIC_API_URL ||
  `${process.env.NEXT_PUBLIC_API_ORIGIN || "http://localhost:8085"}/api/kilakitu/v1`
).replace(/\/+$/, "");

export interface ActiveDealRecord {
  id: number;
  title?: string;
  name?: string;
  productId?: number;
  productid?: number;
  productName?: string;
  dealPrice?: number;
  regularPrice?: number;
  discountPercent?: number;
  startsAt?: string;
  endsAt?: string;
  product?: ProductRecord;
}

export interface ActiveDealsResponse {
  now?: string;
  active?: ActiveDealRecord[];
  upcoming?: ActiveDealRecord[];
  deals?: ActiveDealRecord[];
}

export interface ReviewItemRecord {
  id?: number;
  rating?: number;
  comment?: string;
  review?: string;
  author?: string;
  reviewerName?: string;
  createdAt?: string;
  date?: string;
}

export interface ReviewSummaryResponse {
  averageRating?: number;
  average?: number;
  totalReviews?: number;
  count?: number;
  breakdown?: Record<string, number>;
  can_review?: boolean;
  canReview?: boolean;
  cannot_review_reason?: string;
  cannotReviewReason?: string;
  reviews?: ReviewItemRecord[];
  items?: ReviewItemRecord[];
}

export interface WatchlistEntry {
  id?: number;
  productId?: number;
  productid?: number;
  product?: ProductRecord;
}

export interface ClassificationRecord {
  id: number;
  name: string;
  status?: number;
}

function authHeaders(hasJsonBody = false): Record<string, string> {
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

export async function fetchActiveDeals(): Promise<ActiveDealsResponse> {
  const res = await fetch(`${API_V1_BASE}/deal/active`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  const data = await parseJson<unknown>(res);
  if (Array.isArray(data)) {
    return { active: data as ActiveDealRecord[], upcoming: [] };
  }
  const obj = (data || {}) as ActiveDealsResponse;
  return {
    now: obj.now,
    active: Array.isArray(obj.active)
      ? obj.active
      : Array.isArray(obj.deals)
      ? obj.deals
      : [],
    upcoming: Array.isArray(obj.upcoming) ? obj.upcoming : [],
  };
}

export async function fetchReviewSummary(
  productId: number
): Promise<ReviewSummaryResponse> {
  const params = new URLSearchParams({ productId: String(productId) });
  const res = await fetch(`${API_V1_BASE}/review/summary?${params.toString()}`, {
    method: "GET",
    headers: authHeaders(false),
  });
  return parseJson<ReviewSummaryResponse>(res);
}

export async function submitProductReview(payload: {
  productId: number;
  rating: number;
  comment: string;
}): Promise<unknown> {
  const res = await fetch(`${API_V1_BASE}/review/save`, {
    method: "POST",
    headers: authHeaders(true),
    body: JSON.stringify({
      productId: payload.productId,
      productid: payload.productId,
      rating: payload.rating,
      comment: payload.comment.trim(),
      review: payload.comment.trim(),
    }),
  });
  return parseJson<unknown>(res);
}

export async function fetchWatchlist(): Promise<WatchlistEntry[]> {
  const res = await fetch(`${API_V1_BASE}/watchlist`, {
    method: "GET",
    headers: authHeaders(false),
  });
  const data = await parseJson<unknown>(res);
  if (Array.isArray(data)) return data as WatchlistEntry[];
  if (data && typeof data === "object") {
    const obj = data as { items?: WatchlistEntry[]; watchlist?: WatchlistEntry[] };
    return obj.items || obj.watchlist || [];
  }
  return [];
}

export async function addToWatchlist(productId: number): Promise<unknown> {
  const res = await fetch(`${API_V1_BASE}/watchlist`, {
    method: "POST",
    headers: authHeaders(true),
    body: JSON.stringify({ productId, productid: productId }),
  });
  return parseJson<unknown>(res);
}

export async function removeFromWatchlist(productId: number): Promise<unknown> {
  const res = await fetch(
    `${API_V1_BASE}/watchlist/${encodeURIComponent(String(productId))}`,
    {
      method: "DELETE",
      headers: authHeaders(false),
    }
  );
  return parseJson<unknown>(res);
}

export async function fetchActiveClassifications(): Promise<ClassificationRecord[]> {
  const res = await fetch(`${API_V1_BASE}/classification/findAllByStatus?status=1`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  const data = await parseJson<unknown>(res);
  return Array.isArray(data) ? (data as ClassificationRecord[]) : [];
}