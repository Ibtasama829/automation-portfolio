# Gym Manager: message texts

This file lists every message the gym manager sends. WhatsApp uses approved **templates** with fixed text. Email uses the same text.

## Rules for every message

- **Dates:** `17 Dec 2026` format.
- **Amounts:** the number, a space, then the currency code, e.g. `40 GBP` or `3000 PKR`.
- **Test mode:** every email body starts with the prefix `[TEST to: <member name>] `, and goes to the operator instead of the member. WhatsApp templates can't carry a prefix, so in test mode they go to the operator's number unchanged; the Log row records who it was meant for.
- **Owner report:** always in English.
- **Tone:** short, polite, no pressure.

## WhatsApp templates

Create all of these in WhatsApp Manager. For each one:
- **Category:** Utility.
- **Name and language:** exactly as written below.

If Meta rejects the Roman Urdu ones under language `ur`, resubmit them under `en` with the same names.

### 1. `gym_welcome_en` (English)

```
Hi {{1}}, welcome to {{2}}! Your {{3}} membership is active until {{4}}. See you at the gym.
```

| Variable | Meaning | Sample for Meta |
|---|---|---|
| `{{1}}` | first name | `Oliver` |
| `{{2}}` | gym name | `Iron Oak Fitness` |
| `{{3}}` | plan | `Monthly` |
| `{{4}}` | expiry date | `17 Dec 2026` |

### 2. `gym_welcome_ur` (Urdu)

```
Assalam o Alaikum {{1}}, {{2}} mein khush aamdeed! Aap ki {{3}} membership {{4}} tak active hai.
```

| Variable | Meaning | Sample for Meta |
|---|---|---|
| `{{1}}` | first name | `Ali` |
| `{{2}}` | gym name | `Shaheen Fitness Club` |
| `{{3}}` | plan | `Monthly` |
| `{{4}}` | expiry date | `17 Dec 2026` |

### 3. `gym_reminder_en` (English)

```
Hi {{1}}, your {{2}} membership ends on {{3}}. The renewal fee is {{4}}. {{5}} Thank you!
```

| Variable | Meaning | Sample for Meta |
|---|---|---|
| `{{1}}` | first name | `Oliver` |
| `{{2}}` | gym name | `Iron Oak Fitness` |
| `{{3}}` | expiry date | `17 Dec 2026` |
| `{{4}}` | fee | `40 GBP` |
| `{{5}}` | how to pay | `Please pay at the front desk.` |

`{{5}}` is one of these:
- with Stripe on: `Pay online: <link>?client_reference_id=<member ID>`
- otherwise: `Please pay at the front desk.`

### 4. `gym_reminder_ur` (Urdu)

```
Assalam o Alaikum {{1}}, aap ki {{2}} membership {{3}} ko khatam ho rahi hai. Renewal fee {{4}} hai. {{5}} Shukriya!
```

| Variable | Meaning | Sample for Meta |
|---|---|---|
| `{{1}}` | first name | `Ali` |
| `{{2}}` | gym name | `Shaheen Fitness Club` |
| `{{3}}` | expiry date | `17 Dec 2026` |
| `{{4}}` | fee | `3000 PKR` |
| `{{5}}` | how to pay | `Fee front desk par jama karwayein.` |

`{{5}}` is one of these:
- with Stripe on: `Pay online: <link>?client_reference_id=<member ID>`
- otherwise: `Fee front desk par jama karwayein.`

### 5. `gym_expired_en` (English)

```
Hi {{1}}, your {{2}} membership ended on {{3}}. To renew, please visit the front desk.
```

| Variable | Meaning | Sample for Meta |
|---|---|---|
| `{{1}}` | first name | `Mia` |
| `{{2}}` | gym name | `Iron Oak Fitness` |
| `{{3}}` | expiry date | `14 Dec 2026` |

### 6. `gym_expired_ur` (Urdu)

```
Assalam o Alaikum {{1}}, aap ki {{2}} membership {{3}} ko khatam ho gayi hai. Renew karne ke liye front desk par tashreef laayen.
```

| Variable | Meaning | Sample for Meta |
|---|---|---|
| `{{1}}` | first name | `Ayesha` |
| `{{2}}` | gym name | `Shaheen Fitness Club` |
| `{{3}}` | expiry date | `14 Dec 2026` |

### 7. `gym_payment_en` (English)

```
Hi {{1}}, thank you! We received {{2}} for your {{3}} membership. It is now active until {{4}}.
```

| Variable | Meaning | Sample for Meta |
|---|---|---|
| `{{1}}` | first name | `Ryan` |
| `{{2}}` | amount | `40 GBP` |
| `{{3}}` | plan | `Monthly` |
| `{{4}}` | new expiry date | `28 Jan 2027` |

### 8. `gym_payment_ur` (Urdu)

```
Assalam o Alaikum {{1}}, shukriya! Aap ki {{3}} membership ke liye {{2}} mil gaye hain. Ab yeh {{4}} tak active hai.
```

| Variable | Meaning | Sample for Meta |
|---|---|---|
| `{{1}}` | first name | `Ali` |
| `{{2}}` | amount | `3000 PKR` |
| `{{3}}` | plan | `Monthly` |
| `{{4}}` | new expiry date | `16 Jan 2027` |

Note: `{{3}}` comes before `{{2}}` in this sentence because of Urdu word order. The workflow still sends the values in the same order as the English one.

### 9. `gym_owner_report_en` (English, owner only)

```
Good morning {{1}}: {{2}} active, {{3}} expiring this week, {{4}} unpaid. Full report in your email.
```

| Variable | Meaning | Sample for Meta |
|---|---|---|
| `{{1}}` | owner name | `Sam` |
| `{{2}}` | active members | `15` |
| `{{3}}` | expiring in the next 7 days | `10` |
| `{{4}}` | unpaid (expired, not left) | `4` |

## Email subjects

Each email uses the same text as its WhatsApp template, in the member's language. Test mode adds the prefix to the start of the body.

| Message | Subject (English) | Subject (Urdu) |
|---|---|---|
| welcome | `Welcome to <gym name>` | `<gym name> mein khush aamdeed` |
| reminder | `Your <gym name> membership ends on <expiry>` | `Aap ki <gym name> membership <expiry> ko khatam ho rahi hai` |
| expired | `Your <gym name> membership has ended` | `Aap ki <gym name> membership khatam ho gayi hai` |
| payment | `Payment received — <gym name>` | `Payment mil gayi — <gym name>` |
| owner report | `Morning report — <gym name> — <today>` | (always English) |

The owner report email is longer than its WhatsApp message. It has the counts, the names of members to consider marking as left and of underpaid members, and a short AI summary. If the AI is down, the summary line reads `Summary unavailable today.`
