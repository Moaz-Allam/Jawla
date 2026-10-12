# XPay support brief for Leal

*Written 2026-10-10 for the owner (owner setup S1, open question Q24). Everything about XPay below comes
from its public documentation read on 2026-10-09 (`docs/specs/0004-departures-holds-payment/rationale.md`,
"XPay facts"). **I could not read XPay's account terms or live review process**, so the procedure is the
usual one for payment gateways and every item marked "(ask)" needs XPay to confirm it.*

## 1. How to use this

1. Send the opening message (section 2) first, with the questions in section 4 attached or pasted.
2. Start with the starred questions (★): they decide whether Leal can take real money at all.
3. Ask for every answer **in writing** (email or ticket) and note the date and the person's name
   (section 7 is a log to fill in).
4. Do not spend their time on section 5: we check those ourselves on the test account.

The launch date is **21 October 2026**. XPay's live review time is unknown, so ask for it in the first
message and submit the live application as early as they allow, in parallel with the build.

## 2. Opening message (paste)

**English**

> Hello XPay team,
>
> I'm building Leal, a small online marketplace for tourism day trips in Egypt (pilot launch around
> 21 October 2026, site leal.world). Tourists pick a dated trip run by a tour agency and pay
> in EGP by card or ValU on your hosted checkout. We integrate through your REST API (checkout sessions,
> webhooks, refunds) with no SDK. My account is in test mode on the Individual track.
>
> Before I submit the live application I need written answers on four things: (1) whether an Individual
> account may collect payments that belong to the tour agencies, which I then pay out to them by bank
> transfer; (2) your fees and payout schedule; (3) refunds through the API in live mode; (4) your webhook
> retry behaviour. Could you also send the full list of requirements and documents for going live and the
> usual review time, and tell me which department should answer the marketplace question?
>
> I have a list of detailed questions ready. Thank you.

**العربية**

> مرحبًا فريق XPay،
>
> أعمل على «Leal»، منصة صغيرة لحجز الرحلات السياحية داخل مصر (الإطلاق التجريبي حوالي 21 أكتوبر 2026،
> الموقع leal.world). يختار السائح رحلة بموعد محدد تنظمها شركة سياحة، ويدفع بالجنيه المصري
> بالبطاقة أو ValU عبر صفحة الدفع المستضافة لديكم. نتكامل عبر واجهة REST (جلسات الدفع، الـ webhooks،
> الاسترداد) دون SDK. حسابي في وضع الاختبار على مسار الأفراد (Individual).
>
> قبل تقديم طلب التفعيل أحتاج إجابات مكتوبة عن أربعة أمور: (1) هل يسمح حساب الأفراد بتحصيل مبالغ
> تخص شركات السياحة، على أن أحوّلها لهم لاحقًا بتحويل بنكي؟ (2) الرسوم وجدول التحويلات؟ (3) الاسترداد
> عبر الـ API في الوضع الحي؟ (4) سلوك إعادة إرسال الـ webhooks؟ وأرجو إرسال قائمة المتطلبات والمستندات
> الكاملة للتفعيل والمدة المعتادة للمراجعة، وتحديد القسم المسؤول عن سؤال المنصات (Marketplace).
>
> لديّ قائمة أسئلة تفصيلية جاهزة. شكرًا لكم.

## 3. Procedure

| # | Step | Who | Notes |
|---|---|---|---|
| 0 | Gather what a gateway asks for: national ID, payout bank account (IBAN, name must match the ID), phone, email, a short business description, expected monthly volume and average booking value, the site URL | Owner | Expect to be asked for it (ask) |
| 1 | Sign up at app.xpay.app, stay in test mode | Owner | S1 |
| 2 | Send the opening message and the section 4 questions; get the answers in writing | Owner | Do this before step 5 |
| 3 | Register the webhook endpoint `https://leal.world/api/webhooks/xpay` with the seven events in section 9.2; copy the `whsec_` secret straight into Vercel and `.env.local`, never into chat | Owner | After slice 05 merges the route exists; XPay may check it answers |
| 4 | Put `XPAY_SECRET_KEY` (test), `XPAY_WEBHOOK_SECRET`, `PAYMENT_PROVIDER=xpay` in Vercel | Owner | Also `CRON_SECRET` |
| 5 | Run the test mode checks in section 5 | Claude, with the owner | Settles what the docs leave open |
| 6 | Publish the legal pages XPay asks for (terms, privacy, refund and cancellation policy, contact; Q22) | Owner decides who writes them | Not in the brief; gateways usually require them (ask) |
| 7 | Submit the live application (Individual track, or whatever A1 says) with the documents from step 0 | Owner | Keep the application copy and reference number |
| 8 | Review: they may ask for a test purchase, the live site, or more documents | Owner | Ask for a named contact |
| 9 | Live keys: swap `XPAY_SECRET_KEY` to `sk_live_`, register the **live** webhook endpoint (new `whsec_`), set the Turnstile and env values for production | Owner | At gate G3, with the paid plans |
| 10 | One small real payment and one real refund through the API, then check the XPay dashboard, the `payment_events` row, and the payout | Owner and Claude | Before any tourist pays |

## 4. Questions only XPay can answer

★ = ask first. "We rely on" says what in the code or the plan depends on the answer.

### A. Can Leal take money that belongs to agencies? (Q24, the top risk)

| # | Question | We rely on |
|---|---|---|
| A1 ★ | Our model: tourists pay us in EGP; we receive the full amount in our XPay account; later we pay the tour agency its share by bank transfer outside XPay; we may keep a commission (0% in the pilot, configurable). Is this allowed on an **Individual** account? If not, exactly what is required (company, commercial register, tax card, another product)? | The whole launch |
| A2 ★ | Is it acceptable in your terms that the money in our account belongs to third parties (agencies)? Please confirm in writing, with the clause. | Legal risk of a frozen balance |
| A3 | Do you offer a marketplace or split payment feature where each agency is onboarded and paid directly by XPay? Availability, requirements for agencies, fees. | Position 11 (settlement) alternative |
| A4 ★ | Individual account limits: per transaction, per day, per month. What raises them, and how do we move from Individual to Business without changing keys or webhook endpoints? | Pilot volume, growth |
| A5 | Who is the merchant of record and what appears on the cardholder's statement? Can the descriptor be "Leal"? | Tourist trust, disputes |
| A6 ★ | Is travel and tourism (service delivered weeks after payment) a restricted or higher risk category? Any rolling reserve, holdback, or delayed payout for it? | Cash flow, agency payouts |

### B. Fees and payouts

| # | Question | We rely on |
|---|---|---|
| B1 ★ | Full fee schedule per method (local card, foreign card, ValU, Apple Pay): percentage, fixed amount, VAT included or extra? | Margin; we never add a fee to the tourist's total (rule 2) |
| B2 | Are fees taken from each payout or billed separately? Do you issue invoices for the fees? | Accounting, tax |
| B3 ★ | Payout schedule per method (T+n days, weekends, holidays), minimum payout, payout fee, payout currency, can we choose the day or trigger a payout? | When we can pay agencies |
| B4 | Is a fee returned when we refund a customer? Any fee on failed, expired, or abandoned sessions or on API calls? | Cost of refunds and holds |
| B5 | Settlement and transaction reports: where, what format, do they carry our `metadata` (booking reference, booking id, payment id)? | Reconciliation (position 11) |

### C. Refunds (we refund automatically in some cases)

| # | Question | We rely on |
|---|---|---|
| C1 ★ | Are refunds through `POST /refunds` available in **live** mode on our account type? Full and partial, several partial refunds up to the captured amount? | Automatic refund of late or duplicate payments (AC-24, AC-26) |
| C2 | Time window: how many days after payment can a refund be made? How long until it shows `succeeded` and until the cardholder sees it? Any difference for ValU? | Refund messages and the recheck |
| C3 ★ | If we already paid out the balance, where does the refund come from: negative balance, deducted from the next payout, or must we top up? | Cash planning |
| C4 | Do refunds made by hand in the dashboard produce `charge.refunded` or `refund.created` webhooks tied to the payment intent? | We mark manual refunds `REFUNDED` from the event |
| C5 | How is a failed refund reported (status `failed`, a webhook, an email)? Common reasons? | Alert path |
| C6 | Is there an endpoint to list refunds for a payment intent? | Safe retry of a refund request (spec: list first, then request again) |
| C7 | Idempotency: same `Idempotency-Key` with a different body, what happens? Is 24 hours firm? | Refund retry rule |

### D. Disputes, chargebacks, fraud

| # | Question | We rely on |
|---|---|---|
| D1 ★ | Chargeback process: notification (email, webhook event?), deadline, evidence format, fee, who bears the cost, is 3-D Secure liability shift applied? | Not built yet; decides whether we need a dispute record |
| D2 | What fraud screening is on by default? Do you throttle repeated declines per card or per IP? We allow 3 payment attempts per booking and use Turnstile. | Card testing exposure |
| D3 | Can we send or receive a risk score or block list? | Optional |

### E. Payment methods and foreign tourists

| # | Question | We rely on |
|---|---|---|
| E1 ★ | Which methods will be enabled for our live account? Confirm that sending `paymentMethodTypes` = `card`, `valu` never shows Fawry. | Fawry pays later at a kiosk, which breaks the 10 minute hold |
| E2 ★ | Do foreign Visa and Mastercard cards work in EGP? Is 3-D Secure mandatory? Any extra fee, decline behaviour, or conversion notice shown to the tourist? | Most buyers are tourists |
| E3 | Apple Pay and Google Pay: availability, requirements (domain verification)? Meeza? | Later option |
| E4 | ValU: minimum and maximum order, approval time (our session lasts 30 minutes), is payment confirmed synchronously, does it settle like cards? | Hold and session timing |
| E5 | Hosted page: Arabic and English, can it show our name and logo, does it show our line items? Does XPay email the customer its own receipt, and can that be turned off? | Duplicate emails, brand |
| E6 | Other currencies (USD) later: possible on the same account? | Not now |

### F. API and webhooks (what the adapter depends on)

| # | Question | We rely on |
|---|---|---|
| F1 ★ | Webhook retry policy: how many attempts, what schedule, over how long, which response codes and timeouts count as failure? | We assumed it may never retry and recheck every 10 minutes |
| F2 | Ordering and duplicates: are events delivered in order, can the same event arrive twice, is there a delivery log and a "resend" button in the dashboard? | Idempotency by event id |
| F3 | Source IP addresses for an optional allowlist? | Hardening |
| F4 ★ | Webhook endpoints: how many per environment, separate secrets for test and live, can we register previews and a later staging site? | One production URL today; previews share the database |
| F5 | Does `GET /checkout/sessions/{id}` return the paid amount and currency, or must we read the payment intent? Is `paymentStatus` final once `paid`? | A lookup without an amount never confirms |
| F6 ★ | `POST /checkout/sessions/{id}/expire` while the customer is on the bank's 3-D Secure step: is there a window where the session is expired but the payment is captured? How is it reported? | Cancel and retry race (AC-16, AC-21) |
| F7 | Session `metadata` limits (number of keys, length) and is it included in every event, including refunds? | We send reference, booking id, payment id |
| F8 | API rate limits and recommended polling interval? | Return page lookups, recheck |
| F9 | Versioning, deprecation notice, and where the changelog is? | Maintenance |
| F10 | Is the 30 minute minimum session expiry firm in live? Can it be shorter? | A slow payer can pay after the 10 minute hold |
| F11 | Return and cancel URLs: https only? domain allowlist? does `{CHECKOUT_SESSION_ID}` work in live? | Return page |
| F12 | Is there a list endpoint (payments or sessions by date) for daily reconciliation? | Safety net beyond the 10 minute recheck |

### G. Live review and compliance

| # | Question | We rely on |
|---|---|---|
| G1 ★ | The exact steps and documents for the live application on our track, and the usual review time. Is a selfie, proof of address, or bank letter needed? | Launch date |
| G2 ★ | Our domain is `leal.world`: does it need anything from you (for example Apple Pay domain verification)? Must the site be public with real trips during review? | S5 domain |
| G3 ★ | Which legal pages must exist (terms, privacy, refund and cancellation policy, contact) and what must they state? Templates? | Q22 |
| G4 | What do reviewers check (a test purchase, the checkout flow, product descriptions)? Can we go live with a low limit first? | Pilot rollout |
| G5 | Contract: grounds for suspension or holding funds, notice period, how funds are released if the account is closed. | Risk |
| G6 | Tax: what do you report to the authorities for Individual accounts? Withholding? Does the owner need a tax registration for these payments? (Also ask an accountant: XPay cannot advise on this.) | Owner's legal and tax position |
| G7 | PCI: confirm hosted checkout keeps us at the lightest level (SAQ A). What personal data of tourists do you store, for how long, and where? Do you send us name or email in webhooks? | Privacy (rule 3), EU tourists |

### H. Operations and support

| # | Question | We rely on |
|---|---|---|
| H1 | Support channel and hours for payment incidents, an emergency contact, and a response time target? | Launch week |
| H2 | Status page and maintenance notices? | Alerts |
| H3 | Can the account have several dashboard users with roles (owner, developer, read only)? | Safe access |
| H4 | Key rotation, and what to do if a secret key leaks? | Incident plan |
| H5 | Is test mode identical to live for flows, timing, refunds, and webhooks? Known differences? | Confidence in the test results |
| H6 | Can transactions be exported (CSV) from the dashboard? | Manual refunds and support |

### If you only have time for eight questions

A1, A2, A6, B1, B3, C3, E2, G1 (the public docs answered F1 and most of C1: see section 9).

## 5. Checked on the test account (do not ask support)

These are answered by running the adapter against test mode once slice 05 exists. I will not see your
keys; you put them in Vercel and `.env.local`.

| Fact | How we check |
|---|---|
| Fields returned by a paid session (amount, currency, payment intent) | Pay with test card `5123 4500 0000 0008`, expiry `01/39`, then read the session through the adapter |
| Declined, insufficient funds, and timeout outcomes | Expiry `05/39`, `01/27`, `08/28` |
| Whether refunds complete in test mode, and the `charge.refunded` event | Refund a test payment through the API |
| Whether refunds can be listed by payment intent | Call the list endpoint |
| Webhook retry behaviour in test mode (a hint only, ask F1 anyway) | Make our endpoint return 500 once and watch the dashboard and `payment_events` |
| `metadata` echoed in events | Inspect the first test webhook |
| Fawry absent from the hosted page | Open the session URL |
| `{CHECKOUT_SESSION_ID}` replaced in the return URL | Complete a test payment |
| Expiring an open session and the status afterwards | Call `expire`, then read the session |

## 6. Rules for the conversation

- **Never send a secret key, a `whsec_` secret, or a password**, even if asked. Support does not need
  them; they can see your account. Public values (publishable key, endpoint URL) are fine.
- **Describe the model accurately** (section 4, A1). A misleading description is the usual reason for a
  frozen account with funds held.
- **Written answers only.** A phone answer to A1, A2, or C3 is worth nothing until it is in an email;
  reply to it with a one line summary and ask them to confirm.
- Ask for the clause or documentation link behind every answer.
- Note the person's name, the ticket number, and the date in section 7.
- XPay cannot give legal or tax advice. A1, A2, and G6 also go to an accountant or lawyer.

## 7. After the answers (decision guide)

| Answer | What it means |
|---|---|
| A1 yes, fees and payouts workable | Go ahead: steps 5 to 10; slice 05 needs no change |
| A1 no, a company is required | Owner decision on timing: register, or use another provider behind the same adapter (Paymob is possible later), or each agency collects directly. The launch date moves; tell me and I will reorder the build plan |
| A3 yes (split payments) | Better fit for rule 3 and position 11; changes the adapter and settlement design: tell me before slice 05 goes live |
| C3 negative balance not allowed | Keep a float in the XPay balance until trips depart; agencies are paid after departure anyway (no automatic payouts, rule 6) |
| F1 no retries | The 10 minute recheck is already the safety net; keep it |
| E2 foreign cards not accepted | Launch blocker for tourists: raise it with XPay before anything else |

## 8. Answer log

The public docs already answer F1 (webhook retries) and part of C1 (refunds in live); see section 9.

**2026-10-12:** the owner emailed XPay support. No reply yet. Fill the table below as written answers arrive, and keep Q24 open until A1 and A2 are answered in writing.

| # | Date | Who at XPay | Channel, ticket | Answer (short) | Confirmed in writing |
|---|---|---|---|---|---|
| A1 | | | | | ☐ |
| A2 | | | | | ☐ |
| A6 | | | | | ☐ |
| B3 | | | | | ☐ |
| C1 | | | | | ☐ |
| E2 | | | | | ☐ |
| F1 | | | | | ☐ |
| G1 | | | | | ☐ |

## 9. Answered by XPay's public documentation (read 2026-10-12)

Source: `https://docs.xpay.app/llms-full.txt` (61 guide pages) and `https://docs.xpay.app/openapi.json`
(16 endpoint paths), both public. Key: ✅ answered by the docs, ◐ answered in part (the gap is named),
❓ the docs say nothing, so it still goes to XPay. Account terms, fees, and limits are not in the public
docs, so the money questions stay open.

### 9.1 Answers per question

| # | Status | What the docs say | What it means for Leal |
|---|---|---|---|
| A1 ★ | ❓ | Nothing about collecting money that belongs to others. The Individual track is for "a person, freelancer, or sole owner"; Business asks for a commercial registry and tax card | Still the top risk. Ask in writing |
| A2 ★ | ❓ | Not covered | Ask |
| A3 | ◐ | No split payment, connected account, or transfer endpoint exists in the API (only account, checkout sessions, customers, payment links, products, prices, webhook endpoints, refunds). A "direct settlement" setting routes some methods straight to the merchant's bank, set by XPay for the account | Assume no marketplace feature; confirm |
| A4 ★ | ◐ | Account limits are not published. Each payment method has amount limits that the session response lists, and `GET /account` returns chargeable currencies and live status | Read the per method limits in test mode; ask for account limits |
| A5 | ❓ | Nothing on the cardholder statement name or merchant of record. Display name and logo show on the hosted page, receipts, and invoices | Ask |
| A6 ★ | ◐ | "Reserve hold" and "reserve release" ledger entries exist for "a risk review or rolling reserve"; XPay says it contacts you before applying one | Ask whether travel triggers one |
| B1 ★ | ❓ | No fee schedule. By default the fee is taken from the payout; passing fees to the customer needs XPay's approval; an international card fee tier exists | We keep the default, so the tourist's total never grows (rule 2). Ask for the numbers |
| B2 | ◐ | Fees are deducted per payout batch (the batch shows charges, refunds, charge fees, payout fee, net) | Invoices for fees: ask |
| B3 ★ | ◐ | The schedule is set per merchant by XPay operations and cannot be edited in the dashboard: Manual (a "Pay out funds" button) or automatic on set weekdays or month days. Each pending entry shows an "Available on" date. A payout fee applies "when applicable". One currency per settlement method; changes to the bank account go through review | Ask for our actual schedule and payout fee |
| B4 | ✅ | The fee on the original payment is not returned on refund, and XPay adds no fee on the refund itself | Refunds cost the original fee |
| B5 | ◐ | Every charge, refund, fee, and payout is a balance transaction; a payout batch lists its charges and refunds; our `metadata` is copied to the payment intent and every charge | A CSV export is not mentioned |
| C1 ★ | ◐ | `POST /refunds` is the same API in test and live; full refunds, and several partial ones up to the captured amount. Whether a method can be refunded is per method: the session response carries "refund support" for each, and the dashboard hides Refund when a method refunds out of band | Check card and ValU refund support in test; ask only whether live differs |
| C2 | ◐ | The refund hits the XPay ledger at once; card refunds take 7 to 14 days to show on the cardholder's statement. The API answer is normally `succeeded` in the same call | Maximum days after payment, and ValU timing: not stated. The refund email should say 7 to 14 days |
| C3 ★ | ◐ | A refund debits the available balance immediately. The dashboard can refuse with "Insufficient merchant balance to process this refund" | Treat refunds as needing available balance. Keep money in the XPay balance until trips depart, then pay agencies. Ask whether pending balance counts |
| C4 | ✅ | `refund.created` fires for both API and dashboard refunds; `charge.refunded` fires too | Already handled |
| C5 | ✅ | A rejected refund returns `status: "failed"`, leaves the balance untouched, and fires `refund.failed` | We alert on it (add this event to the endpoint, see 9.2) |
| C6 | ✅ | `GET /refunds` filters by `chargeId` only, with `limit` (max 100) and `offset` | Spec already amended to list by the session's charge |
| C7 | ✅ | Same key and same request replays the first answer (`Idempotent-Replayed: true`). Same key with a different request is `400 idempotency_key_in_use`. A request still running gives `409` with `Retry-After`. Keys last 24 hours; only definitive results are stored | Matches the adapter and the 24 hour retry rule |
| D1 ★ | ◐ | Disputes are "not yet self serve". When a customer disputes with the bank, XPay "reaches out directly". An "adjustment" ledger entry covers chargeback handling. There is no dispute event or endpoint | Deadline, evidence, fee, and who bears the cost: ask |
| D2 | ◐ | 3D Secure 2 runs inside the hosted checkout. The dashboard shows customer signals (retries, several cards, cross border). Card testing throttles on XPay's side are not described | Our own Pay limit and Turnstile stay |
| D3 | ❓ | No risk score or block list endpoint | Not needed |
| E1 ★ | ✅ | `paymentMethodTypes: ["card","valu"]` limits one session. Every type must already be enabled on the account or the create call fails with `parameter_invalid`. Fawry is "available on every account", so the restriction is what keeps it off. Cards and ValU complete with `paymentStatus: "paid"` | ValU must be enabled on our account, or checkout creation fails. Check Settings, Payment methods, and ask XPay |
| E2 ★ | ◐ | The card flow runs 3D Secure 2; an international fee tier and an international test card (USD) exist; settlement is in EGP | Whether foreign cards work on our live account, and the fee: ask |
| E3 | ✅ | Apple Pay works on hosted checkout once XPay turns it on (contact support, no domain setup for hosted). Google Pay and Meeza are not listed (the type list is `card`, `fawry`, `valu`, `apple_pay`) | Later option |
| E4 | ◐ | ValU needs a session total of at least EGP 50 or it is not shown; it completes as `paid` in the same completed event (not asynchronous); test number `01222728511`, code `123456` | Maximum amount, approval time, and settlement timing: not stated |
| E5 | ✅ | The hosted page is English or Arabic (`locale`), shows line items, and takes the logo, display name, and colours from Branding or per session. XPay also sends customers email receipts with that logo | Turning receipts off is not documented: ask, since we send our own |
| E6 | ✅ | A price can be in another currency; the session locks an exchange rate and settles in EGP. One currency per session | Not needed now |
| F1 ★ | ✅ | A delivery fails on any non 2xx, a timeout of 30 seconds, or a connection error. Live: 13 attempts over about 3 days (1 min, 5 min, 30 min, 1 h, 2 h, 4 h, 8 h, then 12 h each). Test: 5 attempts over about 2 h 35 min. After the last failure XPay emails owners (live only) and a fully dark endpoint is disabled | Confirms the plan: answer 200 only once the database committed; the 10 minute recheck stays as the net |
| F2 | ✅ | The same event can arrive again and order is not guaranteed. The Workbench Events tab keeps 90 days and has a Resend button; every retry has the same `event.id` and a fresh signature time | Matches idempotency by event id |
| F3 | ❓ | No source IP list | Ask, or skip the allowlist |
| F4 ★ | ◐ | Test and live endpoints are separate lists with separate `whsec_` secrets; one endpoint per URL; no count limit stated; the secret cannot be rotated (delete and recreate) | Register previews only when needed; keep one production endpoint |
| F5 | ✅ | `GET /checkout/sessions/{id}` returns `status` and `paymentStatus` (`paid`, `unpaid`, `no_payment_required`); fulfil only on `paid` | Matches the adapter |
| F6 ★ | ◐ | Expiring a completed session is refused with 409 (`resource_invalid_state`). Paying again while the last attempt is confirming gives 409 `payment_still_confirming`, and `payment_already_completed` when it succeeded. Nothing describes an expire racing a 3D Secure step | Our design (expire, then look up, and a FAILED payment may still become PAID) stays. Prove it in test mode |
| F7 | ◐ | `metadata` is a free map kept as is, copied to the payment intent and every charge and present in `checkout.session.completed`; strings are advised; key and length limits are not stated | We send three short strings |
| F8 | ◐ | Rate limit answer is `429` `rate_limit_error` with exponential backoff advised; no numbers | Our lookups are throttled to one per 5 seconds per payment |
| F9 | ◐ | Events carry `api_version` (3.1.0 in the sample). No changelog or deprecation policy found | Ask |
| F10 ★ | ✅ | `expiresAfterMinutes` has a minimum of 30 and a default of 1440; it is locked at creation | Sessions last 30 minutes, longer than the 10 minute hold, which is why late payments are handled |
| F11 | ✅ | The return URL must be https on a domain we control (`localhost` only in test mode). `{CHECKOUT_SESSION_ID}` is replaced and nothing else is appended | Matches `links.ts` |
| F12 | ✅ | There is no list endpoint for sessions or payments, only for refunds | The recheck by stored session id is the right net |
| G1 ★ | ◐ | Individual track steps: Type, Representative, Payout, Review. Needed: national ID front and back, the representative's details, a payout bank account (holder, bank, account number, IBAN, SWIFT) or a card. Review "usually a few business days"; states: Under review, Changes requested, Activated, Suspended. No selfie or proof of address is listed | Submit now, in parallel with the build. Get the review time in writing |
| G2 ★ | ◐ | No domain step for hosted checkout. A website is asked for only on the Business track | Whether the site must be public during review: ask |
| G3 ★ | ❓ | No legal page requirement stated | Ask (Q22) |
| G4 | ❓ | Not covered | Ask |
| G5 | ❓ | Only "Suspended: rare, contact support" | Ask for the contract |
| G6 | ❓ | Not covered | Ask an accountant too |
| G7 | ◐ | Card details are entered on XPay's hosted page or iframe. No PCI level is named. Event bodies carry the customer's email and phone | We store no event body (already so) |
| H1 | ❓ | Notifications go by email and WhatsApp per role; support hours not stated | Ask |
| H2 | ❓ | No status page mentioned | Ask |
| H3 | ✅ | Seven roles: Super Administrator, Administrator, Accountant, Support Agent, Developer, Sales Representative, View Only; invited by phone | Use Developer and Accountant roles for helpers |
| H4 | ✅ | A key can be rolled in one click and the old value stops at once; restricted keys have None, Read, or Write per resource; the webhook secret is replaced by deleting and recreating the endpoint | Use a restricted key limited to checkout sessions and refunds |
| H5 | ◐ | Test mirrors live: same API, payloads, dashboard. Differences: separate keys and data, 5 retries not 13, no failure emails, simulated payouts, Fawry and ValU run on their providers' test systems | Run the section 5 checks in test mode |
| H6 | ❓ | A CSV export is not mentioned | Ask |

### 9.2 What changes for Leal

1. **Register seven webhook events, not six.** Add `refund.failed` to the six in spec 0004
   (`checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`,
   `checkout.session.async_payment_failed`, `charge.refunded`, `refund.created`). The adapter reads it and
   raises an alert.
2. **ValU must be enabled on the XPay account**, or session creation fails with `parameter_invalid`
   because we send `paymentMethodTypes: ["card","valu"]`. Check it before the first test payment.
3. **A trip total under EGP 50 hides ValU** (a card still works).
4. **Refunds need available balance.** Do not pay agencies before departure, and do one real refund early
   (step 10 of the procedure).
5. **The hosted page has no Cancel or Back button.** `cancelUrl` fires only when an attempt fails, not when the
   tourist closes the tab. The Cancel button on the local fake page is only a convenience; a real abandoned
   payment ends when the session expires or the tourist returns to our checkout page and it settles.
6. **A bank verification can take over the whole tab.** The tourist then comes back to the return URL whatever
   the result, so the return page must say "confirming", never "failed". It already does.
7. **Email receipts from XPay** may reach tourists in addition to ours. Ask whether they can be turned off.

### 9.3 Still to ask XPay

The eight questions to send first are now: A1, A2, A6, B1, B3, C3, E2, G1 (F1 and C1 are answered or
mostly answered above). After those: A4, A5, D1, E5 (receipts), F3, F9, G2 to G6, H1, H2, H6.
