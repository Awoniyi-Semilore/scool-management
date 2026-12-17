# Paystack account numbers for each student

Every student can have their own bank account number, issued by Paystack. When a parent
(or anyone) transfers money into it:

1. Paystack tells the school portal straight away.
2. The portal asks Paystack to confirm the transfer is real.
3. The money is put against that student's oldest unpaid fees first
   (balance brought forward, then the earliest term).
4. The receipt is issued at once, with the balance still owed, and every guardian linked
   to the student can download it under **Receipts**.
5. Anything paid beyond the fees is held as advance money for that student.

Nobody has to confirm these payments by hand. The old "Make a payment" form still works
for parents who pay into the school's main account.

## What it costs

- **Paystack:** 1% of each payment, capped at ₦300 (Paystack's dedicated account fee, checked
  December 2026). There was no charge per account number.
- **Firebase:** the Paystack code runs as two small Cloud Functions in the same Firebase
  project. Cloud Functions need the pay-as-you-go **Blaze** plan, but a school this size stays
  inside the free monthly allowance (2 million calls), so the bill should be ₦0. Set a budget
  alert anyway (step 2).

## What the school needs first

- A **registered business** on Paystack that has finished **go-live** (dedicated accounts are
  only for registered Nigerian businesses).
- Dedicated accounts switched on for the business. If the Paystack dashboard has no
  "Dedicated Virtual Accounts" option, ask Paystack support to enable it.
- Paystack allows 1,000 account numbers per business. Ask support to raise it if the school
  will need more.

## Setup steps

Do these on the computer you use to deploy the portal, signed in to the Firebase CLI
(`npx firebase login`).

1. **Upgrade to Blaze.** Firebase console → project `tcs-school-fee-manager-2026` →
   Usage and billing → Modify plan → Blaze.
2. **Set a budget alert.** Google Cloud console → Billing → Budgets & alerts → a budget of
   $1 with email alerts. This only warns; it does not stop anything.
3. **Store the Paystack secret key.** Never paste it into the code, a chat or a document.
   ```
   npx firebase functions:secrets:set PAYSTACK_SECRET_KEY
   ```
   Paste the key when asked. Use the **test** key (`sk_test_…`) first.
4. **Choose the bank for the accounts** (optional). The default is Wema Bank. For testing with a
   test key, create `functions/.env.tcs-school-fee-manager-2026` with:
   ```
   PAYSTACK_PREFERRED_BANK=test-bank
   STUDENT_EMAIL_BASE=treasurecornerschool1@gmail.com
   ```
   Change it to `wema-bank` (or `titan-paystack`) when you switch to the live key.
5. **Install and deploy.**
   ```
   npm --prefix functions install
   npm run build
   npx firebase deploy --only functions,firestore:rules,hosting
   ```
6. **Give Paystack the webhook address.** The deploy prints the address of `paystackWebhook`.
   It looks like `https://europe-west1-tcs-school-fee-manager-2026.cloudfunctions.net/paystackWebhook`.
   Paystack dashboard → Settings → API Keys & Webhooks → **Webhook URL** → paste it → Save.
   Use the test webhook box while on the test key, and the live box later.
7. **Create the account numbers.** In the portal: **Pupils** → *Student account numbers* →
   **Create for all**, or **Create** on one student's row. The school's phone number is used
   for every student unless you change it. Students who have no email are registered under
   the school's inbox with a tag, e.g. `treasurecornerschool1+tcs-tcs001@gmail.com`; mail to
   those addresses arrives in the school's inbox.
8. **Test it.** In test mode, send money to a test account number from the Paystack
   dashboard's test tools. Within a minute the student's fee should show as paid and a receipt
   should appear for the parent.
9. **Go live.** Repeat steps 3, 4 and 6 with the live key, bank and webhook box, deploy
   again, and create the accounts again (test-mode accounts don't carry over).

## If something goes wrong

- **A transfer can't be matched to a student** (for example, an account that was later
  removed): it is listed at the top of **Review payments** with the sender's name. Record it
  for the right student, then press **Mark handled**.
- **Paystack refuses to create an account:** the message Paystack gives is shown on the Pupils
  page. The usual causes are dedicated accounts not yet enabled, or the account limit reached.
- **Logs:** Firebase console → Functions → Logs.

## For developers

- Code: `functions/src/index.ts` (the two functions), `functions/src/allocate.ts` (where the
  money goes), `functions/src/paystack.ts` (Paystack calls and the webhook signature check).
- Tests: `npm --prefix functions test`, and against the Firestore emulator
  `npm --prefix functions run test:emulator`. Security rules: `npm run test:rules`.
- Every webhook's signature is checked with the secret key, the transfer is re-read from
  Paystack before anything is recorded, and each Paystack reference is recorded once only,
  so a repeated webhook changes nothing.
- Only Cloud Functions can set a student's account number; the rules stop anyone setting it
  from the app.
