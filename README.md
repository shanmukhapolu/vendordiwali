# Carmel Diwali Vendor Portal

A Next.js + Firebase application for Carmel Diwali vendor interest, invitation-based registration, committee approvals, agreement signing, and registration tracking.

## Application routes

### Public
- `/` — Festival/vendor landing page.
- `/interest` — Initial vendor interest application.
- `/register/[token]` — Private, one-time vendor registration invitation.

### Committee
- `/admin` — Dashboard and live registration summaries.
- `/admin/vendors` — Vendor directory and invitation management.
- `/admin/vendors/[id]` — Vendor profile, registration responses, signed agreement, payment acknowledgment, invitation, and activity.
- `/admin/approvals` — Review interest applications and issue registration invitations.
- `/admin/settings` — Event, registration, contract, fee, and email configuration.

## Local development

Requirements:
- Node.js 22
- pnpm 12.3.4
- Firebase project access

Install and run:

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm dev
```

The Firebase web configuration is in `lib/firebase.ts`. Firebase web API keys are public client configuration, not authorization. Firestore Security Rules and callable Cloud Functions enforce access.

## Firebase services

The project uses:
- Firebase Authentication for committee accounts and passwordless vendor email-link verification.
- Cloud Firestore for vendor, application, invitation, contract, settings, and activity records.
- Cloud Functions in `functions/` for trusted writes, invitation validation/redemption, approval decisions, and email delivery.
- Firebase App Hosting for the Next.js application.

### Authentication setup

In Firebase Console → Authentication → Sign-in method:
1. Enable Email/Password for committee administrator sign-in.
2. Enable Email link (passwordless sign-in) for vendor email verification.
3. Add the production application host to Authorized domains. The domain used in the email-link continue URL must be authorized.

The vendor flow does not ask vendors to create a password. A secure Firebase email sign-in link verifies the invitation email and creates/uses the Firebase Auth identity needed by the registration submission function.

### Firestore and Cloud Functions

Deploy the Firestore rules and Cloud Functions:

```bash
firebase use vendordiwali
firebase deploy --only firestore:rules,functions
```

Build the functions locally before deploying:

```bash
npm --prefix functions install --include=dev
npm --prefix functions run build
```

### Email delivery through Google Apps Script

Cloud Functions call a deployed Google Apps Script web app. Configure the two Functions secrets:

```bash
firebase functions:secrets:set APPS_SCRIPT_ENDPOINT
firebase functions:secrets:set APPS_SCRIPT_TOKEN
```

- `APPS_SCRIPT_ENDPOINT`: the deployed Apps Script web-app URL ending in `/exec`.
- `APPS_SCRIPT_TOKEN`: a long random shared token. Set the same value in the Apps Script project's Script Properties as `CARMEL_EMAIL_TOKEN`.

Deploy the Apps Script web app to execute as the committee-owned account and grant the required mail-sending permission. The script should only accept requests carrying the shared token. Never place the endpoint token in frontend code or commit it to Git.

After setting or rotating secrets, deploy the Functions again. Email status and delivery errors are recorded on the related application, invitation, or vendor record.

## Contract and registration behavior

- Contract content and required initialed provisions are managed in Settings.
- A signed registration stores a snapshot of the exact contract version shown to the vendor.
- The vendor must scroll to the end of the contract, acknowledge it, enter required initials, draw a signature, and provide explicit electronic-signature consent.
- The signed agreement can be downloaded as a PDF from the vendor profile.
- Payment is currently an external link plus vendor self-attestation. A checked box is not proof of payment; committee verification is stored separately.
- Invitation tokens are random, stored as SHA-256 hashes, expire, can be revoked, and are consumed atomically on successful registration.
- Registration drafts are saved in the vendor's browser so they can return after email verification.

The committee should have the final agreement and electronic-signature procedure reviewed before using it as a legally binding contract.

## Hosting note

This repository contains `apphosting.yaml` and is structured for **Firebase App Hosting**, which is the Firebase product intended for dynamic Next.js applications. The current `firebase.json` configures Firestore and Functions; it does not configure classic Firebase Hosting.

Therefore, do not assume `vendordiwali.web.app` will serve this Next.js app just because the Firebase project is named `vendordiwali`. App Hosting has its own backend domain and supports custom domains. The `.web.app` subdomain belongs to a Firebase Hosting site. Choose and configure one hosting route in the Firebase Console before sending vendor links, then set `registrationBaseUrl` in Admin → Settings to the actual production origin.

The root package currently pins Next.js `16.4.6`. Check the current Firebase App Hosting framework support schedule before production rollout: versions newer than the active supported release can be treated as preview/best-effort. If the App Hosting build adapter rejects this version, pin a supported Next.js release and regenerate `pnpm-lock.yaml` together; do not edit only `package.json`.

## Build checks

```bash
pnpm build
npm --prefix functions install --include=dev
npm --prefix functions run build
```
