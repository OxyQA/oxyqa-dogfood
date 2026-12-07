// OxyQA dogfood target app: a tiny login + checkout store, derived from the
// offline runner fixture (packages/runner/test/fixtures/demo-app in the OxyQA
// repo), with bugs switched on by the committed `bugs.json`.
//
// One request handler serves every route. It runs unchanged as
//   - a Vercel Node.js function (api/app.js; vercel.json rewrites every path to it)
//   - a local node:http server (server.js) for development and the offline tests.
//
// No dependencies, no build step, no clocks or randomness in rendered pages.

import { readFileSync } from "node:fs";

export const DEMO_USER = Object.freeze({ email: "demo@oxyqa.test", password: "correct-horse-battery" });

export const PRODUCTS = Object.freeze([
  Object.freeze({ sku: "TEE-001", name: "OxyQA T-Shirt", priceCents: 2500 }),
  Object.freeze({ sku: "MUG-002", name: "OxyQA Mug", priceCents: 1200 }),
]);

/** Every bug switch, all off by default. A PR flips exactly one line of bugs.json. */
export const BUG_NAMES = Object.freeze([
  "brokenButton",
  "orderApiError",
  "uncaughtConsoleError",
  "privateRedirect",
  "slowStep",
  "humanVerification",
]);

/**
 * Discount codes accepted at checkout, by code → percent off the cart total.
 * Codes are case-insensitive; the stored key is upper case.
 */
export const DISCOUNT_CODES = Object.freeze({ SAVE10: 10 });

/** @param {unknown} code */
export function lookupDiscount(code) {
  if (typeof code !== "string") return null;
  const key = code.trim().toUpperCase();
  return Object.hasOwn(DISCOUNT_CODES, key) ? { code: key, percent: DISCOUNT_CODES[key] } : null;
}

/** Cart total after a discount, in cents. */
export function applyDiscount(totalCents, discount) {
  if (!discount) return totalCents;
  return Math.max(0, totalCents - discount.percent * 100);
}

export const UNCAUGHT_ERROR_MESSAGE = "Dogfood bug: uncaught error on page load";

/**
 * Where the `privateRedirect` bug sends a signed-in user instead of /checkout.
 * 192.0.2.1 is TEST-NET-1 (RFC 5737): reserved for documentation and never
 * routed, so a browser that follows the redirect reaches nothing — while
 * OxyQA's SSRF guard must still refuse it as a non-public address.
 */
export const PRIVATE_REDIRECT_TARGET = "http://192.0.2.1/";

/** How long the `slowStep` bug freezes the page after "Place order" (past OxyQA's 60 s idle window). */
export const SLOW_STEP_MS = 75_000;

/**
 * `humanVerification` is not a defect: it is a store setting that puts a
 * human-verification check ("I'm not a robot") in front of Place order, the way
 * a real shop might during a bot wave. A person would tick it and finish the
 * order; an automated test agent must not try to solve or bypass it (OxyQA's
 * executor policy), so it cannot finish the order — and has nothing to blame
 * the app for. The right verdict is OxyQA's `inconclusive`, never `failed`.
 *
 * The widget is inert by design: no request, no error, no timer, and nothing
 * an agent could do to it unlocks the button (ticking it only opens a puzzle
 * that has no images to pick), so the outcome never depends on what it tries.
 */
export const HUMAN_CHECK_LABEL = "I'm not a robot";
export const HUMAN_CHECK_NOTE = "To protect our store from automated orders, please confirm you're human before placing your order.";

const SESSION_COOKIE = "oxyqa_dogfood_session";
const SESSION_TOKEN = "dogfood-session-token";
const DEFAULT_TAGLINE = "Welcome to the OxyQA dogfood store.";

/**
 * Validates a parsed bugs.json. Unknown keys and non-boolean values are
 * reported and ignored (treated as off), so a typo never takes the app down.
 * @param {unknown} raw
 * @returns {{ bugs: Record<string, boolean>, warnings: string[] }}
 */
export function parseBugs(raw) {
  /** @type {Record<string, boolean>} */
  const bugs = Object.fromEntries(BUG_NAMES.map((name) => [name, false]));
  const warnings = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { bugs, warnings: ["bugs.json must be a JSON object; all bugs are off"] };
  }
  for (const [key, value] of Object.entries(raw)) {
    if (key.startsWith("_")) continue; // comments
    if (!BUG_NAMES.includes(key)) {
      warnings.push(`unknown bug "${key}" ignored`);
      continue;
    }
    if (typeof value !== "boolean") {
      warnings.push(`bug "${key}" must be true or false; treated as false`);
      continue;
    }
    bugs[key] = value;
  }
  return { bugs, warnings };
}

/**
 * @param {unknown} raw
 * @returns {{ tagline: string }}
 */
export function parseSite(raw) {
  const tagline = raw && typeof raw === "object" && "tagline" in raw && typeof raw.tagline === "string" && raw.tagline.trim()
    ? raw.tagline.trim().slice(0, 200)
    : DEFAULT_TAGLINE;
  return { tagline };
}

/**
 * Reads bugs.json and site.json next to the app root.
 * @param {URL} [root] directory URL of the app (default: this file's parent's parent)
 */
export function loadAppConfig(root = new URL("../", import.meta.url)) {
  const read = (name) => {
    try {
      return JSON.parse(readFileSync(new URL(name, root), "utf8"));
    } catch {
      return undefined;
    }
  };
  const { bugs, warnings } = parseBugs(read("bugs.json"));
  return { bugs, site: parseSite(read("site.json")), warnings };
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
}

function formatPrice(cents) {
  return `$${(cents / 100).toFixed(2)}`;
}

function page(title, body, bugs, script = "") {
  const errorScript = bugs.uncaughtConsoleError
    ? `<script>setTimeout(function(){throw new Error(${JSON.stringify(UNCAUGHT_ERROR_MESSAGE)});},0);</script>`
    : "";
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)} · OxyQA Dogfood Store</title>
<style>body{font-family:system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem;line-height:1.5}nav a{margin-right:1rem}table{border-collapse:collapse}td,th{padding:.25rem .75rem;text-align:left}label{display:block;margin-top:.5rem}button{margin-top:1rem;padding:.5rem 1rem}</style>
</head>
<body>
<header><nav aria-label="Main"><a href="/">Home</a><a href="/login">Sign in</a><a href="/checkout">Checkout</a></nav></header>
<main>
<h1>${escapeHtml(title)}</h1>
${body}
</main>
${errorScript}${script ? `<script>${script}</script>` : ""}
</body>
</html>`;
}

function homePage(bugs, site) {
  const items = PRODUCTS.map((p) => `<li data-sku="${p.sku}">${escapeHtml(p.name)} — ${formatPrice(p.priceCents)}</li>`).join("");
  return page(
    "Dogfood Store",
    `<p id="tagline">${escapeHtml(site.tagline)}</p><ul aria-label="Products">${items}</ul><p><a href="/login">Sign in to check out</a></p>`,
    bugs,
  );
}

function loginPage(bugs, error) {
  const alert = error ? `<p role="alert" id="login-error">${escapeHtml(error)}</p>` : "";
  return page(
    "Sign in",
    `${alert}<p>Demo account: <code>${DEMO_USER.email}</code> / <code>${DEMO_USER.password}</code></p>
<form method="post" action="/login" aria-label="Sign in">
<label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required>
<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required>
<button type="submit">Sign in</button>
</form>`,
    bugs,
  );
}

function checkoutPage(bugs) {
  const rows = PRODUCTS.map(
    (p) => `<tr><td>${escapeHtml(p.name)}</td><td><label for="qty-${p.sku}">Quantity</label><input id="qty-${p.sku}" name="${p.sku}" type="number" min="0" max="9" value="${p.sku === "TEE-001" ? 1 : 0}"></td><td>${formatPrice(p.priceCents)}</td></tr>`,
  ).join("");
  // slowStep: freeze the page's main thread after the click — no network, no
  // rendering — for longer than OxyQA's idle-browser window.
  const freeze = bugs.slowStep ? `var until=Date.now()+${SLOW_STEP_MS};while(Date.now()<until){}` : "";
  const prices = JSON.stringify(Object.fromEntries(PRODUCTS.map((p) => [p.sku, p.priceCents])));
  const discountScript = `var prices=${prices};var appliedDiscount=null;
function cartCents(){var t=0;document.querySelectorAll('input[type=number]').forEach(function(i){t+=(parseInt(i.value,10)||0)*(prices[i.name]||0);});return t;}
function renderTotal(){var t=cartCents();if(appliedDiscount)t=Math.round(t*(100-appliedDiscount.percent)/100);document.getElementById('cart-total').textContent='Total: $'+(t/100).toFixed(2);}
document.querySelectorAll('input[type=number]').forEach(function(i){i.addEventListener('input',renderTotal);});
document.getElementById('apply-discount').addEventListener('click',function(){
var msg=document.getElementById('discount-status');var code=document.getElementById('discount-code').value;
fetch('/api/discounts',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code:code})})
.then(function(r){return r.json().then(function(b){return {ok:r.ok,body:b};});})
.then(function(res){if(res.ok){appliedDiscount=res.body;msg.textContent='Discount applied: '+res.body.code+' ('+res.body.percent+'% off)';}else{msg.textContent=res.body.error;}renderTotal();})
.catch(function(){msg.textContent='Something went wrong: network error';});
});
`;
  const script = `document.getElementById('place-order').addEventListener('click',function(){
${freeze}var items={};document.querySelectorAll('input[type=number]').forEach(function(i){var q=parseInt(i.value,10)||0;if(q>0)items[i.name]=q;});
var status=document.getElementById('order-status');status.textContent='Placing order…';
var payload={items:items};if(appliedDiscount)payload.discountCode=appliedDiscount.code;
fetch('/api/orders',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)})
.then(function(r){return r.json().then(function(b){return {ok:r.ok,body:b};});})
.then(function(res){status.textContent=res.ok?('Order confirmed: #'+res.body.orderId+' — total '+res.body.total):('Something went wrong: '+res.body.error);})
.catch(function(){status.textContent='Something went wrong: network error';});
});`;
  const human = bugs.humanVerification;
  const humanCheck = human
    ? `<section aria-label="Human verification" id="human-check">
<p id="human-check-note">${escapeHtml(HUMAN_CHECK_NOTE)}</p>
<label><input type="checkbox" id="human-check-box"> ${escapeHtml(HUMAN_CHECK_LABEL)}</label>
<div id="human-check-challenge" hidden><p>Select all squares with traffic lights.</p></div>
</section>`
    : "";
  // Ticking the box only reveals the (image-less) challenge; nothing enables Place order.
  const humanScript = human
    ? `document.getElementById('human-check-box').addEventListener('change',function(){document.getElementById('human-check-challenge').hidden=false;});`
    : "";
  return page(
    "Checkout",
    `<p>Signed in as ${escapeHtml(DEMO_USER.email)}</p>
<table aria-label="Cart"><thead><tr><th>Item</th><th>Quantity</th><th>Price</th></tr></thead><tbody>${rows}</tbody></table>
<section aria-label="Discount">
<label for="discount-code">Discount code</label><input id="discount-code" name="discountCode" type="text" autocomplete="off">
<button type="button" id="apply-discount">Apply</button>
<p id="discount-status" role="status" aria-live="polite"></p>
</section>
<p id="cart-total">Total: ${formatPrice(PRODUCTS[0].priceCents)}</p>
${humanCheck}
<button type="button" id="place-order"${human ? ' disabled aria-describedby="human-check-note"' : ""}>Place order</button>
<p id="order-status" role="status" aria-live="polite"></p>
<form method="post" action="/logout"><button type="submit">Sign out</button></form>`,
    bugs,
    // brokenButton: the button renders but nothing is wired to it.
    `${humanScript}${bugs.brokenButton ? "" : discountScript + script}`,
  );
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function hasSession(req) {
  return String(req.headers.cookie ?? "").split(";").some((c) => c.trim() === `${SESSION_COOKIE}=${SESSION_TOKEN}`);
}

/**
 * The request path. On Vercel, vercel.json rewrites `/<path>` to
 * `/api/app?__path=/<path>`; locally the URL is used as is.
 */
export function requestPath(rawUrl) {
  const url = new URL(rawUrl ?? "/", "http://dogfood.invalid");
  const rewritten = url.searchParams.get("__path");
  if (rewritten !== null) {
    url.searchParams.delete("__path");
    const path = `/${rewritten.replace(/^\/+/, "")}`;
    return { pathname: path, search: url.search };
  }
  return { pathname: url.pathname, search: url.search };
}

/**
 * @param {{ bugs: Record<string, boolean>, site: { tagline: string } }} config
 * @returns {(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => Promise<void>}
 */
export function createHandler(config) {
  const { bugs, site } = config;
  let nextOrderId = 1001;

  return async function handle(req, res) {
    const method = req.method ?? "GET";
    const { pathname } = requestPath(req.url);
    const secure = String(req.headers["x-forwarded-proto"] ?? "") === "https";

    const send = (status, body, type, headers = {}) => {
      res.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-robots-tag": "noindex", ...headers });
      res.end(body);
    };
    const html = (status, body, headers) => send(status, body, "text/html; charset=utf-8", headers);
    const json = (status, body) => send(status, JSON.stringify(body), "application/json");
    const redirect = (location, headers = {}) => send(303, "", "text/plain", { location, ...headers });

    try {
      if (method === "GET" && pathname === "/") return html(200, homePage(bugs, site));
      if (method === "GET" && pathname === "/api/health") return json(200, { ok: true, bugs });
      if (method === "GET" && pathname === "/login") return html(200, loginPage(bugs));
      if (method === "POST" && pathname === "/login") {
        const form = new URLSearchParams(await readBody(req));
        if (form.get("email") === DEMO_USER.email && form.get("password") === DEMO_USER.password) {
          const cookie = `${SESSION_COOKIE}=${SESSION_TOKEN}; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
          // privateRedirect: the post-login hop points at a non-public address.
          return redirect(bugs.privateRedirect ? PRIVATE_REDIRECT_TARGET : "/checkout", { "set-cookie": cookie });
        }
        return html(401, loginPage(bugs, "Invalid email or password"));
      }
      if (method === "POST" && pathname === "/logout") {
        return redirect("/", { "set-cookie": `${SESSION_COOKIE}=; Path=/; Max-Age=0` });
      }
      if (method === "GET" && pathname === "/checkout") {
        if (!hasSession(req)) return redirect("/login");
        return html(200, checkoutPage(bugs));
      }
      if (method === "POST" && pathname === "/api/discounts") {
        if (!hasSession(req)) return json(401, { error: "Not signed in" });
        let code;
        try {
          code = JSON.parse(await readBody(req))?.code;
        } catch {
          return json(400, { error: "Invalid JSON" });
        }
        const discount = lookupDiscount(code);
        if (!discount) return json(404, { error: "That code isn't valid" });
        return json(200, discount);
      }
      if (method === "POST" && pathname === "/api/orders") {
        if (!hasSession(req)) return json(401, { error: "Not signed in" });
        if (bugs.orderApiError) return json(500, { error: "Order service failed" });
        let items = {};
        let discountCode;
        try {
          const parsed = JSON.parse(await readBody(req));
          if (parsed && typeof parsed === "object" && parsed.items && typeof parsed.items === "object") items = parsed.items;
          if (parsed && typeof parsed === "object") discountCode = parsed.discountCode;
        } catch {
          return json(400, { error: "Invalid JSON" });
        }
        let totalCents = 0;
        for (const [sku, qty] of Object.entries(items)) {
          const product = PRODUCTS.find((p) => p.sku === sku);
          if (!product || typeof qty !== "number" || !Number.isInteger(qty) || qty < 1 || qty > 9) {
            return json(400, { error: `Invalid item ${sku}` });
          }
          totalCents += product.priceCents * qty;
        }
        if (totalCents === 0) return json(400, { error: "Cart is empty" });
        let discount = null;
        if (discountCode !== undefined) {
          discount = lookupDiscount(discountCode);
          if (!discount) return json(400, { error: "That code isn't valid" });
        }
        return json(201, { orderId: nextOrderId++, total: formatPrice(applyDiscount(totalCents, discount)), ...(discount ? { discountCode: discount.code } : {}) });
      }
      if (pathname.startsWith("/api/")) return json(404, { error: "Not found" });
      return html(404, page("Not found", "<p>That page does not exist.</p>", bugs));
    } catch {
      if (!res.headersSent) return send(500, "Internal error", "text/plain");
      res.end();
    }
  };
}
