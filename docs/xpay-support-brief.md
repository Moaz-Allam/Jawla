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
| 3 | Register the webhook endpoint `https://leal.world/api/webhooks/xpay` with the six events in spec 0004; copy the `whsec_` secret straight into Vercel and `.env.local`, never into chat | Owner | After slice 05 merges the route exists; XPay may check it answers |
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

A1, A2, A6, B3, C1, E2, F1, G1.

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
