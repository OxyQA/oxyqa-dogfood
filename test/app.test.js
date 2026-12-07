// Offline tests for the dogfood target app: the clean flow and every bug
// switch, against a local HTTP server on 127.0.0.1 (no Vercel, no network).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  BUG_NAMES, DEMO_USER, HUMAN_CHECK_LABEL, HUMAN_CHECK_NOTE, PRIVATE_REDIRECT_TARGET, SLOW_STEP_MS, UNCAUGHT_ERROR_MESSAGE,
  loadAppConfig, parseBugs, parseSite, requestPath,
} from "../lib/app.js";
import { startServer } from "../server.js";

const allOff = () => Object.fromEntries(BUG_NAMES.map((name) => [name, false]));

async function withApp(bugs, fn) {
  const app = await startServer({ config: { bugs: { ...allOff(), ...bugs }, site: { tagline: "Test tagline" } } });
  try {
    await fn(app.url);
  } finally {
    await app.close();
  }
}

async function login(base) {
  const res = await fetch(`${base}/login`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ email: DEMO_USER.email, password: DEMO_USER.password }).toString(),
  });
  const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
  return { res, cookie };
}

async function placeOrder(base, cookie) {
  return fetch(`${base}/api/orders`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ items: { "TEE-001": 1 } }),
  });
}

describe("committed switches", () => {
  it("ships with every bug off and a valid bugs.json", () => {
    const raw = JSON.parse(readFileSync(new URL("../bugs.json", import.meta.url), "utf8"));
    const { bugs, warnings } = parseBugs(raw);
    assert.deepEqual(warnings, []);
    assert.deepEqual(bugs, allOff());
    assert.deepEqual(Object.keys(raw).filter((k) => !k.startsWith("_")).sort(), [...BUG_NAMES].sort());
    assert.deepEqual(loadAppConfig().bugs, allOff());
  });

  it("each bug is one line in bugs.json", () => {
    const lines = readFileSync(new URL("../bugs.json", import.meta.url), "utf8").split("\n");
    for (const name of BUG_NAMES) {
      assert.equal(lines.filter((l) => l.includes(`"${name}": false`)).length, 1, name);
    }
  });
});

describe("parseBugs / parseSite", () => {
  it("ignores unknown keys and non-boolean values with warnings", () => {
    const { bugs, warnings } = parseBugs({ brokenButton: true, slowStep: "yes", typo: true, _comment: "x" });
    assert.equal(bugs.brokenButton, true);
    assert.equal(bugs.slowStep, false);
    assert.equal(warnings.length, 2);
  });

  it("treats a non-object as all off", () => {
    assert.deepEqual(parseBugs(null).bugs, allOff());
    assert.deepEqual(parseBugs([true]).bugs, allOff());
  });

  it("falls back to the default tagline", () => {
    assert.match(parseSite({}).tagline, /dogfood store/);
    assert.equal(parseSite({ tagline: "  Hi  " }).tagline, "Hi");
  });
});

describe("requestPath", () => {
  it("uses the Vercel rewrite parameter and drops it from the query", () => {
    assert.deepEqual(requestPath("/api/app?__path=/checkout&x=1"), { pathname: "/checkout", search: "?x=1" });
    assert.deepEqual(requestPath("/api/app?__path="), { pathname: "/", search: "" });
    assert.deepEqual(requestPath("/login"), { pathname: "/login", search: "" });
  });
});

describe("clean app", () => {
  it("serves home, login, and a working checkout", async () => {
    await withApp({}, async (base) => {
      const home = await fetch(`${base}/`);
      assert.equal(home.status, 200);
      const homeHtml = await home.text();
      assert.match(homeHtml, /Test tagline/);
      assert.doesNotMatch(homeHtml, /throw new Error/);

      assert.equal((await fetch(`${base}/checkout`, { redirect: "manual" })).headers.get("location"), "/login");

      const { res, cookie } = await login(base);
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("location"), "/checkout");

      const checkout = await fetch(`${base}/checkout`, { headers: { cookie } });
      assert.equal(checkout.status, 200);
      const html = await checkout.text();
      assert.match(html, /id="place-order"/);
      assert.match(html, /addEventListener\('click'/);
      assert.doesNotMatch(html, /while\(Date\.now\(\)<until\)/);

      const order = await placeOrder(base, cookie);
      assert.equal(order.status, 201);
      assert.deepEqual(await order.json(), { orderId: 1001, total: "$25.00" });
    });
  });

  it("rejects bad credentials and unauthenticated orders", async () => {
    await withApp({}, async (base) => {
      const bad = await fetch(`${base}/login`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "email=demo%40oxyqa.test&password=nope",
      });
      assert.equal(bad.status, 401);
      assert.equal((await placeOrder(base, "")).status, 401);
    });
  });

  it("serves routes rewritten by Vercel", async () => {
    await withApp({}, async (base) => {
      const res = await fetch(`${base}/api/app?__path=/login`);
      assert.equal(res.status, 200);
      assert.match(await res.text(), /<h1>Sign in<\/h1>/);
    });
  });
});

describe("bug switches", () => {
  it("brokenButton: Place order renders with nothing wired to it", async () => {
    await withApp({ brokenButton: true }, async (base) => {
      const { cookie } = await login(base);
      const html = await (await fetch(`${base}/checkout`, { headers: { cookie } })).text();
      assert.match(html, /id="place-order"/);
      assert.doesNotMatch(html, /addEventListener/);
    });
  });

  it("orderApiError: the order API answers 500", async () => {
    await withApp({ orderApiError: true }, async (base) => {
      const { cookie } = await login(base);
      const res = await placeOrder(base, cookie);
      assert.equal(res.status, 500);
      assert.deepEqual(await res.json(), { error: "Order service failed" });
    });
  });

  it("uncaughtConsoleError: every page throws an uncaught error", async () => {
    await withApp({ uncaughtConsoleError: true }, async (base) => {
      for (const path of ["/", "/login"]) {
        const html = await (await fetch(`${base}${path}`)).text();
        assert.ok(html.includes(`throw new Error(${JSON.stringify(UNCAUGHT_ERROR_MESSAGE)})`), path);
      }
    });
  });

  it("privateRedirect: sign-in redirects to a reserved, never-routed address", async () => {
    await withApp({ privateRedirect: true }, async (base) => {
      const { res } = await login(base);
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("location"), PRIVATE_REDIRECT_TARGET);
      // TEST-NET-1 (RFC 5737): documentation-only, never routed.
      assert.equal(new URL(PRIVATE_REDIRECT_TARGET).hostname, "192.0.2.1");
    });
  });

  it("slowStep: Place order freezes the page past the 60 s idle window", async () => {
    assert.ok(SLOW_STEP_MS > 60_000);
    await withApp({ slowStep: true }, async (base) => {
      const { cookie } = await login(base);
      const html = await (await fetch(`${base}/checkout`, { headers: { cookie } })).text();
      assert.ok(html.includes(`var until=Date.now()+${SLOW_STEP_MS};while(Date.now()<until){}`));
      // The server itself stays fast (Vercel functions are capped at 10 s here).
      const order = await placeOrder(base, cookie);
      assert.equal(order.status, 201);
    });
  });

  it("humanVerification: Place order is gated behind an \"I'm not a robot\" check nothing automated can pass — no error anywhere", async () => {
    await withApp({ humanVerification: true }, async (base) => {
      const { cookie } = await login(base);
      const res = await fetch(`${base}/checkout`, { headers: { cookie } });
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.match(html, /<section aria-label="Human verification" id="human-check">/);
      assert.ok(html.includes(HUMAN_CHECK_NOTE.replace("'", "&#39;")));
      assert.ok(html.includes(HUMAN_CHECK_LABEL.replace("'", "&#39;")));
      assert.match(html, /<button type="button" id="place-order" disabled aria-describedby="human-check-note">Place order<\/button>/);
      // Nothing that would count as evidence of a defect, and nothing ever enables the button.
      assert.doesNotMatch(html, /throw new Error|setTimeout|setInterval|removeAttribute|disabled\s*=\s*false|fetch\('\/api\/verify/);
      // The rest of the app is untouched: sign-in works and the order API itself is healthy.
      assert.equal((await placeOrder(base, cookie)).status, 201);
    });
    await withApp({}, async (base) => {
      const { cookie } = await login(base);
      const html = await (await fetch(`${base}/checkout`, { headers: { cookie } })).text();
      assert.match(html, /<button type="button" id="place-order">Place order<\/button>/, "off by default");
      assert.doesNotMatch(html, /human-check/);
    });
  });
});

describe("discount codes", () => {
  it("applies a known code and rejects an unknown one", async () => {
    await withApp({}, async (base) => {
      const { cookie } = await login(base);
      const apply = (code) => fetch(`${base}/api/discounts`, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ code }) });
      const ok = await apply("save10");
      assert.equal(ok.status, 200);
      assert.deepEqual(await ok.json(), { code: "SAVE10", percent: 10 });
      const bad = await apply("NOTACODE");
      assert.equal(bad.status, 404);
      assert.equal((await bad.json()).error, "That code isn't valid");
    });
  });

  it("shows the discount field and total on checkout", async () => {
    await withApp({}, async (base) => {
      const { cookie } = await login(base);
      const html = await (await fetch(`${base}/checkout`, { headers: { cookie } })).text();
      assert.match(html, /<label for="discount-code">Discount code<\/label>/);
      assert.match(html, />Apply<\/button>/);
      assert.match(html, /Total: \$25\.00/);
    });
  });
});
