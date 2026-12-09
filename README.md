# MyFarm

A family farm manager for tracking farms, crop cycles, watering and fertilizer reminders, shared tasks, and weather. Works on phones as an installable web app (PWA) with English and Marathi.

## Status

**Phase 1 (in progress):** farm records, crop cycles, watering and fertilizer tracking with overdue alerts, shared task board, weather, family accounts.

**Planned:** expenses from land preparation to broker sale, harvest and sales records, reports, labour and machinery logs, WhatsApp/SMS alerts.

## Setup

1. Create a free Firebase project at https://console.firebase.google.com (Spark plan).
2. Enable **Authentication > Email/Password**.
3. Create a **Firestore Database** and paste the contents of `firestore.rules` into its Rules tab.
4. Copy your web app config into `firebase-config.js`.
5. Host the folder free on Firebase Hosting, GitHub Pages, or Netlify, then open the link on each family phone and tap "Add to Home Screen".

## Privacy

Farm data lives only in your Firebase project and is visible only to family accounts that belong to the same family code. Firebase config keys in this repo are public by design; access is enforced by the security rules.

## License

MIT. See [LICENSE](LICENSE).
