# Polar and the browser edition

The app now has a Pro entry in its menu and Settings. `/api/pro/config` supplies
only public product configuration. Checkout navigates to a persistent Polar link.
After purchase the customer pastes their license key, using the same flow as the
desktop app. The browser asks Polar's public client license endpoint and checks
the exact organization, benefit, status and expiry before displaying Pro.
No seller API token is needed or shipped to the browser. The customer's key is
kept in this browser's IndexedDB, with a masked display key. It is rechecked after
12 hours; offline validation expires after seven days or the key's earlier expiry.
Removing the key affects this browser only, and does not cancel the subscription.

## Configuration and launch gate

Set these public Pages environment variables for the existing project:

* `POLAR_ORGANIZATION_ID`: the seller organization UUID.
* `POLAR_BENEFIT_ID`: the **paid Salience Pro** license-key benefit UUID.
* `POLAR_CHECKOUT_URL`: the persistent checkout link for that paid product.
* `POLAR_PORTAL_URL`: the organization's Polar customer portal.
* `POLAR_ENVIRONMENT`: `sandbox` for tests, otherwise `production`.

The configured paid checkout and Salience Pro $20/month product were inspected
in Polar. The public organization and license benefit are configured in
`app/wrangler.jsonc`. Do not substitute the older Free checkout from outreach.

Keep `POLAR_WEB_PRO_READY=false` for the current review deployment. The founder's
next phone check comes first, then the end-to-end paid test, then launch.
Browser Free has 50 messages, 25 saved memories and 5 recall moments. A verified
Pro license lifts those local limits. Excess memories and recalls are held and
written as real records on activation, with linked receipts; a held recall does
not play a fake gold event. Removing or revoking a license preserves saved data.
Automated tests cover limits, release, Undo, revoked keys and key validation.
A real checkout/activation test remains a launch requirement.

Final 2026-11-05 check: the supplied persistent link opened the live Salience Pro
checkout at $20/month with the expected license-key instructions. The payment
frame explicitly said live mode; no Subscribe action or charge was made. Polar's
public validation endpoint rejected one deliberately invalid test key with 404
and allowed the website origin via CORS. This does not prove a successful
purchase, benefit delivery, or valid-key activation. The public site therefore
still reports `available:false`; production checkout remains gated.

The published UI pass exercised phone-sized Talk/Connections/Universe,
Explore/Activity, search, chat pin/rename/copy/new-chat, tone/reply-length/name
customization, health/off-record/chat-retention/motion toggles, model chooser,
backup download and Pro entry. The downloaded fictional-profile backup was read
back successfully and contained no license key. Destructive actions, real
payments, every model download/inference and browser file import were not
certified by that pass. Chrome's local-file upload permission remains a test
environment limitation. Automated coverage: 812 web passes, one explicit
work/personal-isolation expected failure, two opt-in skips; all 107 native core
tests passed. The separately enabled 50,000-message import stress passed.

The global free AI budget and per-device daily limit apply to both tiers. This
integration does not raise those limits, change the Cloudflare plan, or create
billable inference. Selling unlimited hosted AI is incompatible with that budget.

## Verification and future automatic unlock

Use a sandbox paid product with its license benefit. Complete a sandbox purchase,
return to the site, paste the key, reload, remove the key, then verify revoked,
expired and wrong-benefit keys remain Free. No live purchase is required to test.
The launch switch is a fail-closed gate, not a substitute for that test.

For automatic unlock after checkout (without pasting a key), add authenticated web
accounts and server-side customer entitlements. Create checkout sessions with the
authenticated customer identifier; verify signed Polar webhooks and persist
idempotent subscription/benefit events. Handle revocation, refunds and expiry too.
Never grant Pro based only on a return URL, client flag or `checkout_id` parameter.
Server-hosted paid features must authorize against server-verified entitlements;
the current public-client license check protects only local client features.

References:
* https://polar.sh/docs/features/checkout/links
* https://polar.sh/docs/features/benefits/license-keys
* https://polar.sh/docs/api-reference/customer-portal/license-keys/validate
