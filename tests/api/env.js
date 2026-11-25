// Point every Firebase SDK at the emulators; no real keys, no real data.
process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "demo-pickem";
process.env.NEXT_PUBLIC_FIREBASE_API_KEY = "demo-key";
process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN = "demo-pickem.firebaseapp.com";
process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = "demo-pickem.appspot.com";
process.env.NEXT_PUBLIC_FIREBASE_APP_ID = "demo-app";
process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
delete process.env.FIREBASE_PRIVATE_KEY;
delete process.env.FIREBASE_CLIENT_EMAIL;
