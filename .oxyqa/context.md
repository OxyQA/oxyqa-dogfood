# Dogfood store

A tiny store used to test OxyQA itself. Every live run starts **already signed
in**: OxyQA signs in before the cases run (see `.oxyqa/auth.yml`), so tests must
not open `/login` or type any credentials. Every test plan should cover the
core flow end to end, whatever the diff touches:

1. Open `/checkout` (it shows "Signed in as …" for a signed-in user).
2. Keep the default cart (1 × OxyQA T-Shirt) and click **Place order**.
3. Expect "Order confirmed: #<number> — total $25.00" in the status line within
   a few seconds, with no errors on the page.

`bugs.json` is a repo-only switch file that turns intentional bugs on; any
`true` value in it is a bug the tests should catch. The app does **not** serve
it (requesting it returns 404), so never open or inspect it in a test. Its
effects only show up in the running app — through the checkout flow above and
the rest of the UI — and that is what tests should exercise.
