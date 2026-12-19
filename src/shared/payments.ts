export function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:";
  } catch {
    return false;
  }
}

export function publicPaymentUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || value.length > 500) return null;
  return isHttpsUrl(value) ? value : null;
}

export function publicStcPayInfo(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 80);
  return value || null;
}

export interface PaymentConfig {
  stripe: string | null;
  paypal: string | null;
  moyasar: string | null;
  buyMeACoffee: string | null;
  stcPay: string | null;
}
