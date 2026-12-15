export type MoneyValue = number | { value: number; currency?: string };

export interface MonidPrice {
  type?: string;
  default?: string;
  amount?: MoneyValue;
  unit?: string;
  per?: number;
  period?: string;
  flatFee?: MoneyValue;
  currency?: string;
  label?: string;
  [key: string]: unknown;
}

export interface DiscoverAlternative {
  label?: string;
  price?: MonidPrice;
  tags?: string[];
  description?: string;
  [key: string]: unknown;
}

export interface DiscoverResult {
  provider: string;
  providerName?: string;
  endpoint: string;
  description?: string;
  price?: MonidPrice;
  score?: number;
  tags?: string[];
  label?: string;
  limits?: unknown;
  alternatives?: DiscoverAlternative[];
  metrics?: {
    status?: string;
    runTimeMs?: {
      p50?: number;
      p95?: number;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
}

export interface InspectResponse {
  provider?: string;
  providerName?: string;
  endpoint?: string;
  description?: string;
  summary?: string;
  method?: string;
  price?: MonidPrice;
  docUrl?: string;
  notes?: string[];
  offer?: unknown;
  alternatives?: DiscoverAlternative[];
  tags?: string[];
  input?: {
    body?: Record<string, unknown>;
    queryParams?: Record<string, unknown>;
    pathParams?: Record<string, unknown>;
  };
  inputSchema?: {
    body?: Record<string, unknown>;
    queryParams?: Record<string, unknown>;
    pathParams?: Record<string, unknown>;
  };
  [key: string]: unknown;
}

export interface WalletBalance {
  balance: MoneyValue;
  held?: MoneyValue;
  topup?: unknown;
}

export const MONID_BASE_URL = "https://api.monid.ai";

export function extractMoneyValue(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (val && typeof val === "object" && "value" in val) {
    const v = (val as { value?: unknown }).value;
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return null;
}

export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount)) return "$0.00";
  if (amount === 0) return "$0.00";
  if (amount < 0.01) return `$${Number(amount.toFixed(6)).toString()}`;
  return `$${amount.toFixed(4).replace(/0+$/, "").replace(/\.$/, "")}`;
}

export function getNumericPrice(price?: MonidPrice | null): number | null {
  if (!price || typeof price !== "object") return null;
  const amt = extractMoneyValue(price.amount);
  if (amt !== null) return amt;
  const flat = extractMoneyValue(price.flatFee);
  if (flat !== null) return flat;
  return null;
}

export function formatPrice(
  price?: MonidPrice | null,
  tags?: string[],
  itemLabel?: string,
): string {
  const tagSet = new Set((tags ?? []).map((t) => t.toLowerCase()));
  const amount = getNumericPrice(price);

  if (amount === 0 || tagSet.has("free")) {
    return "Free";
  }

  const label = price?.label || itemLabel;
  if (label && typeof label === "string" && amount === null) {
    return label;
  }

  if (amount !== null) {
    const usd = formatUsd(amount);
    const kind = String(price?.type ?? price?.default ?? "").toUpperCase();
    const unit = price?.unit ? String(price.unit) : "";
    const per = typeof price?.per === "number" && price.per > 1 ? price.per : null;

    if (per && unit) {
      const perLabel = per >= 1000 && per % 1000 === 0 ? `${per / 1000}k` : String(per);
      const plural = unit.endsWith("s") ? unit : `${unit}s`;
      return `${usd} / ${perLabel} ${plural}`;
    }
    if (kind === "PER_RESULT" || unit === "result") {
      return `${usd} / result`;
    }
    if (kind === "PER_CALL") {
      return `${usd} / call`;
    }
    if (unit) {
      return `${usd} / ${unit}`;
    }
    return `${usd} / call`;
  }

  if (label && typeof label === "string") {
    return label;
  }

  return "See details";
}

export async function monidFetch(
  path: string,
  init?: RequestInit,
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const apiKey = process.env.MONID_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      status: 401,
      data: {
        error: "MONID_API_KEY is missing. Add MONID_API_KEY to openui-app/.env.local and restart.",
      },
    };
  }

  const res = await fetch(`${MONID_BASE_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { message: text };
  }

  return { ok: res.ok, status: res.status, data };
}
