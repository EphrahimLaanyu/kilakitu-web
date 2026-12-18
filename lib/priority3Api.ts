import { getStoredBearerToken } from "./productsApi";

const API_V1_BASE = (
  process.env.NEXT_PUBLIC_API_URL ||
  `${process.env.NEXT_PUBLIC_API_ORIGIN || "http://localhost:8085"}/api/kilakitu/v1`
).replace(/\/+$/, "");

export interface UserPaymentRecord {
  id: number;
  orderfk?: number;
  userfk?: number;
  amount?: number;
  paymenttag?: string;
  payerphone?: string;
  paymentreceipt?: string;
  mpesaexpressreceiptnumber?: string;
  mpesaexpresscheckoutrequestid?: string;
  paymentstatus?: string;
  status?: number;
  processingdate?: string;
}

export interface BlogPostRecord {
  id: number;
  title?: string;
  heading?: string;
  summary?: string;
  content?: string;
  body?: string;
  author?: string;
  category?: string;
  coverimage?: string;
  image?: string;
  datecreated?: string;
  createdAt?: string;
  status?: number;
}

export interface LipaMdogoRecord {
  id?: number;
  phone?: string;
  nationalId?: string;
  idnumber?: string;
  occupation?: string;
  monthlyIncome?: number;
  monthlyincome?: number;
  status?: number;
  remarks?: string;
  reason?: string;
  datecreated?: string;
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

export async function fetchMyPaymentsByUserId(
  userId: number
): Promise<UserPaymentRecord[]> {
  const qs = new URLSearchParams({ id: String(userId) });
  const res = await fetch(`${API_V1_BASE}/payment/findAllById?${qs.toString()}`, {
    method: "GET",
    headers: authHeaders(false),
  });
  const data = await parseJson<unknown>(res);
  return Array.isArray(data) ? (data as UserPaymentRecord[]) : [];
}

export async function fetchApprovedBlogs(): Promise<BlogPostRecord[]> {
  const res = await fetch(`${API_V1_BASE}/blog/findAllApproved`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  const data = await parseJson<unknown>(res);
  return Array.isArray(data) ? (data as BlogPostRecord[]) : [];
}

export async function fetchBlogById(id: number): Promise<BlogPostRecord> {
  const qs = new URLSearchParams({ id: String(id) });
  const res = await fetch(`${API_V1_BASE}/blog/findById?${qs.toString()}`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  return parseJson<BlogPostRecord>(res);
}

export async function fetchLipaMdogoByPhone(
  phone: string
): Promise<LipaMdogoRecord | LipaMdogoRecord[] | null> {
  const qs = new URLSearchParams({ phone: phone.trim() });
  const res = await fetch(
    `${API_V1_BASE}/lipamdogo/findByPhone?${qs.toString()}`,
    {
      method: "GET",
      headers: authHeaders(false),
    }
  );
  return parseJson<LipaMdogoRecord | LipaMdogoRecord[] | null>(res);
}

export async function submitLipaMdogoApplication(
  formData: FormData
): Promise<unknown> {
  const token = getStoredBearerToken();
  const headers: Record<string, string> = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_V1_BASE}/lipamdogo/save`, {
    method: "POST",
    headers,
    body: formData,
  });
  return parseJson<unknown>(res);
}