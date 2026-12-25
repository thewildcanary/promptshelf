// Hosted PromptShelf landing + privacy pages (served from apparel.anoutsideronthehorizon.com/digitals/promptshelf/).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ORIGIN = "https://apparel.anoutsideronthehorizon.com";
const P = "/digitals/promptshelf";
const landing = fs.readFileSync("web/index.html", "utf8");
const privacy = fs.readFileSync("web/privacy/index.html", "utf8");
const FUNNEL = [`${P.replace("promptshelf", "browsertools")}/`, "/digitals", `${ORIGIN}/`, "https://anoutsideronthehorizon.com/", "https://about.anoutsideronthehorizon.com/"];

test("privacy page copy in web/ matches store/privacy.html", () => {
  assert.equal(privacy, fs.readFileSync("store/privacy.html", "utf8"));
});

test("canonical URLs point at the apparel /digitals/promptshelf/ paths", () => {
  assert.ok(landing.includes(`<link rel="canonical" href="${ORIGIN}${P}/" />`));
  assert.ok(privacy.includes(`<link rel="canonical" href="${ORIGIN}${P}/privacy/" />`));
});

test("funnel cross-links present on both pages", () => {
  for (const html of [landing, privacy]) for (const href of FUNNEL) assert.ok(html.includes(`href="${href}"`), `missing ${href}`);
  assert.ok(landing.includes(`href="${P}/privacy/"`));
});

test("every local asset/link resolves inside web/ (nothing falls through to the apparel SPA fallback)", () => {
  for (const html of [landing, privacy]) {
    const refs = [...html.matchAll(/(?:src|href)="(\/digitals\/promptshelf[^"#?]*)"/g)].map((m) => m[1]);
    assert.ok(refs.length >= 5);
    for (const ref of refs) {
      const rel = ref.slice(P.length);
      const target = rel === "" || rel === "/" ? "web/index.html" : rel.endsWith("/") ? path.join("web", rel, "index.html") : path.join("web", rel);
      assert.ok(fs.existsSync(target), `broken ${ref} -> ${target}`);
    }
    // no root-relative apparel assets (e.g. /assets/, /fonts/) and no external scripts
    for (const [, ref] of html.matchAll(/(?:src|href)="(\/[^"]*)"/g)) assert.ok(ref === "/digitals" || ref.startsWith("/digitals/"), "root-relative link outside /digitals: " + ref);
    assert.doesNotMatch(html, /<script/i);
  }
});

test("landing shows coming-soon state without a fake Chrome Web Store link, plus approved plan/refund copy", () => {
  assert.ok(landing.includes("Chrome Web Store listing coming soon"));
  assert.doesNotMatch(landing, /chromewebstore\.google\.com|chrome\.google\.com\/webstore/);
  assert.doesNotMatch(landing, /buy\.stripe\.com/);
  assert.ok(landing.includes("Pro monthly: $7/month, renews automatically."));
  assert.ok(landing.includes("Price includes any applicable Rhode Island sales tax."));
  assert.ok(landing.includes("U.S. billing addresses only."));
  assert.ok(landing.includes("billing.stripe.com/p/login/"));
  for (const html of [landing, privacy]) {
    assert.ok(html.includes("All sales are final unless the law requires otherwise."));
    assert.ok(html.includes("If a payment is refunded (in full or in part) or disputed, your Pro license ends permanently."));
  }
  assert.ok(privacy.includes("shortened coded form of it that is included in your license key"));
  assert.ok(landing.includes("$29") && landing.includes("$7"));
});

test("hosted privacy page matches store/privacy.html", () => {
  assert.equal(fs.readFileSync("web/privacy/index.html", "utf8"), fs.readFileSync("store/privacy.html", "utf8"));
});

test("web pages contain no internal refs", () => {
  for (const f of ["web/index.html", "web/privacy/index.html", "web/site.css"]) {
    const s = fs.readFileSync(f, "utf8");
    assert.doesNotMatch(s, /acct_|\/workspace|legal review|billing link/i, f);
  }
});
