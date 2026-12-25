// PromptShelf configuration — launch-time values live here.
//
// LICENSE_PUBLIC_KEY_B64URL
//   Ed25519 PUBLIC key (32 raw bytes, base64url) that the shared Wild Canary
//   license service uses to sign WC1 keys.
//   Live production Ed25519 public key (public keys are not secret).
//
// PRO_MONTHLY_CHECKOUT_URL / PRO_LIFETIME_CHECKOUT_URL
//   Stripe Payment Links (Wild Canary, LLC).
//   Live production Stripe Payment Link URLs.
//
// STRIPE_PORTAL_URL
//   Stripe Customer Portal login URL for managing/canceling monthly subscriptions.
//   Live production Stripe Customer Portal login URL.
//
// LICENSE_CLAIM_URL_TEMPLATE
//   Optional page on the license service where a buyer who just paid can
//   retrieve their key, e.g. "https://apparel.anoutsideronthehorizon.com/license/claim?session_id={CHECKOUT_SESSION_ID}".
//   Leave empty to hide the "Get my key" link. The extension itself never
//   contacts any server; this is only a link the user may click.

export const LICENSE_PUBLIC_KEY_B64URL = "JH1Ewq7wTe36DHLjGW-DLugTQLP_MoretTDA1hqRPEo";

export const PRO_MONTHLY_CHECKOUT_URL = "https://buy.stripe.com/3cIeV6gayfOpbeU1jbdAk0e";
export const PRO_LIFETIME_CHECKOUT_URL = "https://buy.stripe.com/5kQ8wIf6u8lX96Md1TdAk0f";

export const STRIPE_PORTAL_URL = "https://billing.stripe.com/p/login/7sYaEQe2qdGhdn2d1TdAk00";

export const LICENSE_CLAIM_URL_TEMPLATE = "";

export const PRODUCT_ID = "promptshelf";
export const SUPPORT_EMAIL = "Wild_Canary@anoutsideronthehorizon.com";
export const COMPANY = "Wild Canary, LLC";

export const FREE_LIMITS = Object.freeze({ folders: 2, items: 10 });

export const PRICES = Object.freeze({ monthly: "$7/month", lifetime: "$29 one-time" });

export function isPlaceholderUrl(url) {
  return !url || typeof url !== "string" || url.includes("REPLACE_ME");
}

// Purchase terms shown beside prices on every upgrade screen.
export const MONTHLY_TERMS = `Pro monthly: $7/month, renews automatically. You'll be charged $7 today and every month until you cancel. The price includes any applicable Rhode Island sales tax. Cancel anytime online before your next billing date at ${STRIPE_PORTAL_URL}, or by emailing "Cancel PromptShelf Pro" to Wild_Canary@anoutsideronthehorizon.com. After you cancel, Pro stays on until the end of the month you've paid for. No partial-month refunds.`;
export const REFUND_NOTICE = "Refunds & disputes: If a payment is refunded (in full or in part) or disputed, your Pro license ends permanently. We won't issue, re-issue or renew a key for that purchase, and the license stays ended even if a dispute is later resolved in your favor.";
export const OFFLINE_KEY_NOTICE = "Pro keys are checked offline in your browser, so a key you already saved may keep unlocking Pro, but your right to use it ends and you agree to stop using it and delete it. All sales are final unless the law requires otherwise.";
