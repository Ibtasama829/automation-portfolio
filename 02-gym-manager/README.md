# Gym membership manager

An n8n system that runs the day-to-day admin of a small gym from one Google Sheet. It records new members and payments from phone forms, sends expiry reminders by WhatsApp and email, takes online payments through Stripe, and emails the owner a short report every morning.

It is built once and set up per gym by filling in a Settings tab. The same workflows run a UK gym (GBP, English, Stripe on) and a Pakistani gym (PKR, Roman Urdu, cash at the front desk).

## Problem

Small gyms often track members in a paper diary or a messy spreadsheet. They miss expiry dates, forget who has paid, chase members by hand, and lose money every month.

## Solution

One Google Sheet per gym (tabs: Members, Payments, Plans, Settings, Log) and 8 n8n workflows:

```
 Phone form ──> GM Add Member ─────┐
 Phone form ──> GM Record Payment ─┼──> GM Apply Payment ──> Payments row, new expiry, status active
 Stripe ──────> GM Stripe Listener ┘          │
                                              ▼
 09:00 ───────> GM Daily Check ──────> GM Send Message ──> WhatsApp (official Cloud API) and/or Gmail
 08:00 ───────> GM Morning Report ──┘          │
                  └── Gemini summary            ▼
                                            Log tab
 Any failure ─> GM Error Handler ──> Log tab + email to the operator
```

| Workflow | What it does |
|---|---|
| **GM Add Member** | Phone form: name, phone, email, plan, start date, language, consent, first payment. Creates the member ID and the Members row, records the first payment, and sends a welcome message if the member agreed. |
| **GM Record Payment** | Phone form for payments taken at the gym (cash, card or bank; JazzCash and Easypaisa can be added to the list). A payment below the plan price still counts but is marked `underpaid`. |
| **GM Stripe Listener** | Receives Stripe `checkout.session.completed`. Finds the member from the payment link's `client_reference_id` and the plan from the link ID. Ignores an event it has already recorded. Unknown members are logged and emailed to the operator. |
| **GM Apply Payment** | Shared step used by the three above. Writes the Payments row, extends the expiry (renewal before expiry keeps the remaining days), sets the member `active` and sends a payment-received message. |
| **GM Daily Check** | Every morning: marks members `expiring` or `expired`, sends **one** reminder per expiry and **one** expired notice, guarded by two columns so nobody is messaged twice. A bad row is logged and the rest still run. |
| **GM Morning Report** | Counts active, expiring this week, unpaid, "consider marking as left", money collected yesterday and this month, and underpaid members. Gemini writes a 3-5 line summary from those numbers only. Full report by email, short version by WhatsApp. |
| **GM Send Message** | Shared sender: picks the WhatsApp template and email text in English or Urdu, follows the gym's channel setting, applies test mode, falls back to email if WhatsApp fails, and logs every attempt. |
| **GM Error Handler** | Any workflow failure is written to the Log tab and emailed to the operator. |

`GM-Test-Send-Message.json` is a small test harness used by checklist 7.4. It is not part of a live setup.

The date, money and selection rules (expiry maths, who gets a reminder, the report counts) live in one file, [`logic/gym-logic.js`](logic/gym-logic.js). They are unit-tested there and pasted unchanged into the workflows' Code nodes. A test checks that every pasted copy matches the file.

## Tools

n8n (self-hosted), Google Sheets, WhatsApp Cloud API (Meta, official), Gmail, Stripe (Payment Links), Google Gemini (`gemini-3-flash-preview`).

## What's in this folder

| Path | Contents |
|---|---|
| `workflows/` | The 8 workflows plus the test harness, ready to import. No secrets: IDs are `PASTE_...` placeholders and credentials are named references only. |
| `sheet-template/` | CSVs for every tab, with the fictional **Iron Oak Fitness** gym (UK). `sheet-template/local/` has the fictional **Shaheen Fitness Club** (Pakistan). |
| `logic/` | `gym-logic.js` and its unit tests. |
| `messages.md` | The 9 WhatsApp templates (English and Roman Urdu) and the email subjects. |
| `checklists/` | The live test checklists, one per workflow. |
| `tests/` | Structure and behaviour tests for every workflow file. |
| [`SETUP-NEW-GYM.md`](SETUP-NEW-GYM.md) | How to set the system up for a new gym. |

## Test results

**Automated:** 52 logic tests and 201 workflow tests pass (`node --test`).

**Live:** every workflow was run in n8n against the demo Sheets in test mode, using the written checklists. Every case passed. Each workflow was also checked by separate spec, code and (where there is maths) math reviews.

| Checklist | Cases | What they prove |
|---|---|---|
| 7.4 / 7.4b Send Message + Error Handler | A-I | English and Urdu templates; a local number without a country code is refused; WhatsApp failure falls back to email; email-only member; a broken Sheet ID reaches the Error Handler |
| 7.5 Apply + Record Payment | A-F | Renewal keeps remaining days; an expired member restarts from today; plan change; underpaid is flagged; unknown member and a bad amount save nothing |
| 7.6 Add Member | A-F | Consent yes and no; local phone format; first payment recorded once; bad input saves nothing |
| 7.7 Daily Check | A-E | 6 reminders + 1 expired notice; a second run sends **0**; one bad date is logged and the rest still run; the Pakistani gym gets Urdu and "pay at the front desk"; no guard is set when nothing could be sent |
| 7.8 Stripe Listener | A-C | A test-card payment renews the member; the same Stripe event sent again is skipped; an unknown member is logged and emailed |
| 7.9 Morning Report | A-C | Exact counts and money; underpaid member listed; if Gemini fails the report still arrives ("Summary unavailable today.") and the error is logged |

## Safety

- **Test mode is on by default.** While `test_mode` is anything other than `no`, every member and owner message goes to the operator instead, marked `[TEST to: name]`.
- **Consent.** Members who did not agree get no messages.
- **No spam.** One reminder per member per expiry date, and one expired notice, each guarded by a Sheet column. Expired notices stop after 30 days.
- **No double payments.** A Stripe event already in the Payments tab is skipped.
- **Official WhatsApp only.** Meta's WhatsApp Cloud API with approved templates. No WhatsApp Web bots.
- **Nothing fails silently.** Every message, skip and error is written to the Log tab. Workflow failures are also emailed to the operator.
- **No secrets in the repo.** API keys and tokens live only in n8n credentials. Demo data is fictional.

## Known limits (version 1)

- No web dashboard or login. The Sheet and the phone forms are the interface.
- No check-in or attendance tracking.
- Stripe takes one-off payments per renewal, not automatic recurring billing.
- No two-way WhatsApp chat. Member replies are not read.
- One branch per gym. No staff accounts, refunds, discounts or membership freezes.
- Local payments (JazzCash, Easypaisa, bank) are recorded by hand; they are not detected automatically.
- The payment form has no protection against being submitted twice.
- The listener trusts that a completed Stripe checkout is paid. That holds for card Payment Links; slower payment methods would need an extra check.
