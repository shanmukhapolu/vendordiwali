# Carmel Diwali Vendor Portal

Next.js application using Firebase Authentication and Cloud Firestore. The repository intentionally has no Cloud Functions. The app is hosted on Vercel, which builds and deploys from the `main` branch. Firebase is used only for Authentication and Cloud Firestore.

## Routes
- `/` — Vendor interest form.
- `/register/[token]` — Private vendor registration invitation.
- `/admin` — Committee dashboard.
- `/admin/vendors` — Vendor directory and invitation management.
- `/admin/vendors/[id]` — Vendor record, agreement, payment, and activity.
- `/admin/approvals` — Review public interest submissions.
- `/admin/settings` — Festival settings, contract, and committee access.

## Firebase setup
1. Enable Email/Password in Firebase Authentication for committee accounts.
2. Create committee accounts from the admin sign-in screen. Each new profile is written to `committeeUsers/{uid}` with `admin: "disabled"`.
3. To grant committee access, edit that document in Firestore and set `admin` to the exact string `"enabled"`. Set it back to `"disabled"` to revoke access. Do not allow users to edit their own admin field.
4. Deploy Firestore rules with `firebase deploy --only firestore:rules`.
5. Keep Vercel connected to the repository and set the production branch to `main`. No Firebase Hosting or App Hosting deployment is required.

## Vendor invitations
Invitations use a cryptographically random bearer token. Only its SHA-256 hash is stored in Firestore. The raw token appears only in the generated URL. Links expire based on the setting in the committee portal, can be revoked or replaced, and can be redeemed once. Vendors do not create accounts and are not asked to verify their email address. Anyone with the private link can complete the registration, so share it only with the intended vendor.

## Firestore architecture
Public visitors can create interest applications. Enabled committee accounts can read and manage applications, vendors, invitations, contracts, settings, activity, and committee profiles. A vendor with an active private invitation can read the limited invitation/vendor information needed to register and submit the agreement. Firestore Security Rules enforce the allowed operations.

## Important limitations
- There are no server-side functions or trusted email-delivery service. Invitation and application emails must be sent manually by the committee using the copied link and the vendor's email client.
- Public interest submissions are validated by Firestore Rules but do not have server-side IP throttling or CAPTCHA.
- The payment checkbox is a vendor self-attestation. It does not confirm that a payment was received.
- The signature is stored with the submitted agreement as a record of the vendor's electronic acknowledgment. Have the committee review the agreement and signature process before relying on it legally.

## Local development
Node.js 22 and pnpm 12.3.4 are used by CI.

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm dev
```

```bash
pnpm build
firebase deploy --only firestore:rules
```
