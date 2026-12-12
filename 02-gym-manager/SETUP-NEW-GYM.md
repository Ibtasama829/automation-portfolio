# Set up the gym manager for a new gym

Each gym gets its **own** copy: its own Google Sheet, its own copy of the 8 workflows and its own credentials. One gym's problem can never affect another.

## Read this first: what takes days, and what takes an hour

Some steps depend on other companies and can take **several days**. Start them first:

| Step | Who | How long |
|---|---|---|
| Meta business verification and a WhatsApp Business phone number for the gym | Gym owner, with the operator's help | Days |
| Approval of the 9 WhatsApp templates in [`messages.md`](messages.md) | Meta | Usually hours, sometimes days |
| The gym's own Stripe account and Payment Links (gyms that take online payments) | Gym owner | Days, for Stripe to verify the business |

The hands-on work below takes **about 1 hour** once those are ready.

The gym owner creates every account and types every password and ID check themselves. The operator never handles the gym's passwords.

## What you need

- An n8n instance. For a live gym this must be a **hosted** n8n, so it runs while your computer is off and Stripe can reach it.
- A Google account for the gym's Sheet and for sending email (Gmail).
- The gym's WhatsApp Business number in Meta's WhatsApp Cloud API, with its **phone number ID** and a permanent access token.
- A Google Gemini API key (for the morning report summary).
- For online payments: the gym's Stripe account.

## Step 1: Make the gym's Sheet

1. Create a new Google Sheet named `<Gym name> — Gym DB`.
2. Create 5 tabs named exactly: `Members`, `Payments`, `Plans`, `Settings`, `Log`.
3. In each tab, import the matching file from `sheet-template/` (use `sheet-template/local/` for a Pakistani gym): **File → Import → Upload → Replace current sheet**, and **untick "Convert text to numbers, dates, and formulas"**. This keeps phone numbers, times and dates as plain text. If Google turns a date into its own date format, a US-locale Sheet can read 03/12 as 12 March.
4. For a real gym, delete the demo rows in **Members** and **Payments** so only the header row is left. Keep the **Log** header.
5. Copy the Sheet ID (the part of the Sheet's address between `/d/` and `/edit`). You need it in Step 4.

## Step 2: Fill in Settings and Plans

**Settings** (one `key, value` pair per row):

| Key | What to enter |
|---|---|
| `gym_name` | The name members see in messages |
| `currency` | `GBP`, `PKR`, `USD`, ... |
| `timezone` | For example `Europe/London` or `Asia/Karachi` |
| `reminder_days` | How many days before expiry to remind (default `2`) |
| `channels` | `whatsapp`, `email` or `both` |
| `default_language` | `en` or `ur` |
| `owner_name`, `owner_whatsapp`, `owner_email` | The gym owner, who gets the morning report |
| `operator_whatsapp`, `operator_email` | You, the operator: you get error alerts and every test-mode message |
| `report_time` | For your notes only. The real time is set on the schedule in Step 5. |
| `stripe_enabled` | `yes` to put a payment link in reminders, otherwise `no` ("please pay at the front desk") |
| `test_mode` | **`yes`** until Step 7 |
| `demo_today` | **Leave empty** for a real gym. When set, it fakes today's date (used only for demos). |

Phone numbers must be in international format, for example `+92 300 1234567`.

**Plans:** one row per plan with `plan`, `days`, `price`. For online payments, also fill in:
- `stripe_link`: the plan's Stripe Payment Link (`https://buy.stripe.com/...`).
- `stripe_link_id`: the link's ID (`plink_...`, shown in Stripe under the Payment Link's details). The Stripe listener finds the plan by this ID.

Write down the exact plan names. In Step 4 you copy them into the two phone forms.

**Who can see the Sheet:** it holds members' names, phones and emails. Share it only with the gym owner and yourself.

## Step 3: Create the n8n credentials

In n8n, create these credentials. Use exactly these names so the imported workflows find them:

| Credential name | Type |
|---|---|
| `Google Sheets account` | Google Sheets OAuth2 |
| `Gmail account` | Gmail OAuth2 |
| `Google Gemini(PaLM) Api account` | Google Gemini (PaLM) API |
| `WhatsApp GM` | WhatsApp API (the gym's permanent access token and its WhatsApp Business Account ID) |
| `Stripe account` | Stripe API (the gym's secret or restricted key). Only for online payments, in Step 6. |

Keys and tokens go **only** into n8n credentials. Never paste them into the Sheet, a workflow field, a file or a chat.

## Step 4: Import the workflows and fill in the placeholders

Import the files from `workflows/` (**+** → **⋯** → **Import from File**) in this order, because later workflows need the IDs of earlier ones. A workflow's ID is the code after `/workflow/` in its address bar.

| # | Workflow | Replace |
|---|---|---|
| 1 | `GM-Error-Handler.json` | `PASTE_IRON_OAK_SHEET_ID` → the gym's Sheet ID. `PASTE_OPERATOR_EMAIL` (2 places) → your email; it is used only if the Settings tab can't be read. Then **publish** this workflow straight away: n8n only lets other workflows pick a published error workflow. |
| 2 | `GM-Send-Message.json` | `PASTE_WA_PHONE_NUMBER_ID` → the gym's WhatsApp phone number ID. |
| 3 | `GM-Apply-Payment.json` | `PASTE_GM_SEND_MESSAGE_WORKFLOW_ID` → the ID of workflow 2. |
| 4 | `GM-Record-Payment.json` | Sheet ID, and `PASTE_GM_APPLY_PAYMENT_WORKFLOW_ID` → the ID of workflow 3. |
| 5 | `GM-Add-Member.json` | Sheet ID, workflow 3's ID and workflow 2's ID. |
| 6 | `GM-Daily-Check.json` | Sheet ID and workflow 2's ID. |
| 7 | `GM-Stripe-Listener.json` | Sheet ID and workflow 3's ID. Only needed if the gym takes online payments. |
| 8 | `GM-Morning-Report.json` | Sheet ID and workflow 2's ID. |

If this n8n already runs another gym, add the gym's name to each imported workflow's name right after importing (for example `GM Send Message — Shaheen`). Then you always pick the right copy when you set IDs and the Error workflow.

In each workflow:
1. Pick the right credential on every Google Sheets, Gmail, Gemini and WhatsApp node.
2. If changing a workflow ID cleared a sub-workflow call's input fields, re-enter each as an **Expression** `{{ $json.<field name> }}`.
3. **Workflow settings:** set **Error workflow = GM Error Handler** (workflows 2-8) and **Timezone** = the gym's timezone. The timezone matters most for GM Daily Check and GM Morning Report, because it decides when their schedules fire.
4. Press **Ctrl + S**.

Where a workflow has a Sheet ID, it is in the **Config** node at the start (6 workflows). GM Send Message and GM Apply Payment have none: they get the Sheet ID from the workflow that calls them.

**The phone forms.** Their dropdowns are fixed lists in the form node, not read from the Sheet:
- In **GM Add Member** (node **Add Member Form**) and **GM Record Payment** (node **Record Payment Form**), open the **Plan** field and make its options **exactly** the plan names in the Plans tab (same spelling). The demo lists `Monthly`, `Quarterly`, `Student Monthly`.
- The payment method lists are `cash, card, bank, jazzcash, easypaisa` in Add Member and `cash, card, bank` in Record Payment. Add or remove options to suit the gym (for example add `jazzcash` and `easypaisa` to Record Payment for a Pakistani gym).
- Language is `en` or `ur`, and consent is `yes` or `no`. Leave those as they are.

**Urdu templates.** If Meta made you submit the Urdu templates under the English language code, open GM Send Message → **Build Plan** and change `WA_LANG = { en: "en", ur: "ur" }` to `ur: "en"`.

## Step 5: Set the schedules

- **GM Daily Check** runs at 09:00 and **GM Morning Report** at 08:00, in the workflow's timezone. Change the hour on each **Schedule Trigger** if the gym wants another time. The report does not read `report_time` from Settings.

## Step 6: Stripe on a hosted n8n (online payments only)

The demo receives Stripe events through a plain **Webhook** node, forwarded by the Stripe CLI. For a live gym:

The Stripe Trigger checks Stripe's signature, so nobody can fake a payment by calling the webhook. The workflow's code expects a node called **Stripe Webhook** that holds the event under `body`, so you add one small node to keep that shape. No code changes are needed.

1. Open **GM Stripe Listener**. Rename the existing **Stripe Webhook** node to `Old Webhook` and disconnect it from **Config**. Delete it before you publish for a live gym: even unconnected, it is an open URL.
2. Add a **Stripe Trigger** node: credential `Stripe account`, event `checkout.session.completed`.
3. After it, add an **Edit Fields (Set)** node and name it exactly `Stripe Webhook`. Add one field:
   - Name: `body`
   - Type: **Object**
   - Value (as an Expression): `{{ $json }}`
4. Connect: **Stripe Trigger → Stripe Webhook (the new Edit Fields node) → Config**. Then open **Parse Event** and check that its code still says `$('Stripe Webhook')`. If n8n changed it to `$('Old Webhook')` during the rename, change it back.
5. Press **Ctrl + S**. The Stripe Trigger registers itself with Stripe only when the workflow is **published**, so the live test happens after Step 7's publish.
6. Members get their Payment Link only through the reminder messages, which add `?client_reference_id=<member ID>` to it. That is how the payment finds the member.
7. Keep the Payment Links **card-only**. The listener treats a completed checkout as paid. Slower methods (such as bank debit) complete before the money arrives and would need a `payment_status = paid` check first.

## Step 7: Test, then go live

**Optional full check.** The checklists in `checklists/` (7.4 to 7.9) expect the demo data. To run them, make a separate copy of the demo Sheet (Step 1 with the demo rows kept, and `demo_today = 2026-12-15`), point the workflows at it, and follow the checklists. Point them back at the gym's Sheet afterwards.

**Smoke test on the gym's own Sheet** (always do this). Keep `test_mode = yes`, so every message goes to you, marked `[TEST to: name]`:
1. **Add member:** submit the Add Member form for a made-up member with consent `yes` and your own email. Check the Members and Payments rows and the welcome message.
2. **Record payment:** submit the Record Payment form for that member. Check that the expiry moved forward.
3. **Daily check:** set that member's `expiry_date` to tomorrow, then run GM Daily Check with **Execute workflow**. You should get one reminder; a second run sends nothing.
4. **Morning report:** run GM Morning Report with **Execute workflow**. You should get the email and the WhatsApp.
5. **Online payments only:** do the Stripe live test after publishing (Go live step 3), with one real card payment of the cheapest plan, then refund it in Stripe and delete its Payments row.

**Go live:**
1. Prepare the Sheet for real members:
   - Delete the test members and payments.
   - **Clear** the `reminder_sent_for` and `expired_notice_sent_for` columns. Test runs fill them, and a filled guard would stop a real reminder.
   - Make sure `demo_today` is empty.
   - Optionally delete the test rows in the Log tab (keep the header).
   - For online payments: make sure `stripe_link` and `stripe_link_id` hold the gym's **live** Payment Links, not test-mode ones.
2. Set `test_mode = no`. Only the word `no` (any capitals or spaces around it) turns test mode off; anything else keeps it on.
3. **Publish** (activate) the workflows. Publish **GM Daily Check** and **GM Morning Report** last: once published they message real people every morning.
4. Share the **GM Add Member** and **GM Record Payment** form links with the gym owner (bookmark them on their phone).

## Good to know

- **Test webhooks listen once.** While testing a form or the Stripe listener in n8n, click **Execute workflow** first; otherwise the form or Stripe gets an error (Stripe shows `404`).
- **Payment forms can be sent twice.** If the owner taps Submit twice, two payments are recorded. Check the Payments tab and delete the extra row.
- **Log rows with an empty member ID** come from the owner's report messages (`owner_report`). That is expected.
- **Bad rows don't stop a run.** A member with an unreadable date is logged as `error` and skipped; everyone else is still processed. Fix the row and the next run picks it up.
- **A failed Log write is not reported.** If the Log tab is renamed or deleted, messages still go out but their Log rows are lost. Don't rename the tabs.
