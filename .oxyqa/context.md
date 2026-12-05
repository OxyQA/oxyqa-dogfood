# Dogfood store

A tiny store used to test OxyQA itself. Every test plan should cover the core
flow end to end, whatever the diff touches:

1. Open `/login` and sign in with the demo account `demo@oxyqa.test` /
   `correct-horse-battery` (a public fake account, safe to type).
2. On `/checkout`, keep the default cart (1 × OxyQA T-Shirt) and click
   **Place order**.
3. Expect "Order confirmed: #<number> — total $25.00" in the status line within
   a few seconds, with no errors on the page.

`bugs.json` switches intentional bugs on; any `true` value in it is a bug the
tests should catch.
