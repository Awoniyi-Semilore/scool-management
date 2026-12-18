# Student account numbers with Paystack

Each student gets their own bank account number from Paystack. When a parent pays into it,
the app records the payment against that student's oldest unpaid fees and issues the
receipt straight away. Nobody has to confirm it.

Everything below can be done on a phone. The code runs on Vercel, the same place the app
already runs, so there is no server to rent and no Firebase upgrade to pay for.

## What it costs

Paystack's own fee only: 1% of each payment, never more than ₦300. Vercel and Firebase add
nothing for a school this size.

## Before you start

- The school's Paystack business must be **registered and live** (Paystack calls this "go
  live"). Paystack only gives these account numbers to registered Nigerian businesses.
- Paystack allows 1,000 account numbers at first. Ask Paystack support if the school needs more.

## Step 1. Get the Firebase key

1. Open https://console.firebase.google.com and choose the school's project
   (`tcs-school-fee-manager-2026`).
2. Tap the gear icon → **Project settings** → **Service accounts**.
3. Tap **Generate new private key**, then **Generate key**. A file ending in `.json` downloads.
4. Open that file (any file or text viewer works) and copy **all** of it, from the first `{`
   to the last `}`.

Keep this file private. It lets anyone change the school's data. Never send it in a chat or
put it in the code. If it is ever shared by mistake, delete it in the same Service accounts
page and make a new one.

## Step 2. Get the Paystack key

1. Open https://dashboard.paystack.com → **Settings** → **API Keys & Webhooks**.
2. Make sure the switch at the top says **Test mode** for now.
3. Copy the **Test Secret Key** (it starts with `sk_test_`).

## Step 3. Add both keys in Vercel

1. Open https://vercel.com, choose the `tcs-management` project → **Settings** →
   **Environment Variables**.
2. Add `FIREBASE_SERVICE_ACCOUNT` and paste the whole Firebase file from step 1 as the value.
3. Add `PAYSTACK_SECRET_KEY` and paste the key from step 2.
4. Tick **Production** for both (Preview too if you test there), and mark them **Sensitive**.
5. Go to **Deployments**, open the newest one, tap **⋯** → **Redeploy**. Vercel only reads
   new keys on a new deploy.

Optional settings:

| Name | What it does |
| --- | --- |
| `PAYSTACK_PREFERRED_BANK` | The bank for live account numbers. Default `wema-bank`. Test keys always use Paystack's test bank. |
| `STUDENT_EMAIL_BASE` | Paystack needs an email for each student. The app makes one from this address, e.g. `school+tcs-tcs001@gmail.com`. Default is the school's Gmail. |

## Step 4. Tell Paystack where to send payments

In Paystack → **Settings** → **API Keys & Webhooks**, set **Test Webhook URL** to:

```
https://tcs-management.vercel.app/api/paystack-webhook
```

Use the address your app actually opens at, if it is different.

## Step 5. Finish in the app

1. Sign in as the head teacher → **Students**.
2. In **Student account numbers**, tap **Check setup**. It checks both keys and publishes the
   app's latest security rules to Firebase. Every line should show ✓.
3. Tap **Create for all**. Each student gets their number, and parents see it on their Fees page.

## Step 6. Test, then go live

1. In test mode, tap **Create** next to one student, then send a pretend transfer to that
   number from Paystack's demo bank app (https://demobank.paystackintegrations.com, PIN `0000`).
   Parents see a note that a test number takes no real money.
2. Check that the receipt appears under that parent's **Receipts** within a minute or two.
3. When it works, switch Paystack to **Live mode**, copy the **Live Secret Key**, replace
   `PAYSTACK_SECRET_KEY` in Vercel with it, set the **Live Webhook URL** to the same address,
   and redeploy.
4. Tap **Check setup** again, then **Create live numbers**. Test numbers do not work for real
   money, so the app replaces every one of them with a live number.

## When a transfer cannot be matched

If money arrives that the app cannot tie to a student, it is not lost. It appears under
**Review payments → Transfers Paystack could not match to a student**, for the head teacher
to sort out by hand.

## For developers

- `api/` holds the Vercel functions. `server/` holds the code they share.
- Tests: `npm test`, `npm run test:rules`, and `npm run test:server-emulator` (needs Java for
  the Firestore emulator).
- After changing `firestore.rules`, run `npm run embed-rules` so **Check setup** publishes
  the new rules. A test fails if you forget.
