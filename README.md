# AWRA (Emeter POS Lottery System)

A React Native mobile point-of-sale (POS) application built with Expo SDK 58.1, designed for lottery ticket management, winning number distribution, thermal receipt printing, ticket image/PDF exports, and real-time cross-device broadcasting.

---

## 📱 System Architecture

The ecosystem consists of two synchronized terminals:

1. **Device A — Emitter (Main POS Terminal)**:
   - **Ticket Entry Table**: Fast matrix input for lottery numbers and corresponding prices in Moroccan Dirhams (DH).
   - **Ticket Management & Export**: Create, edit, delete, duplicate tickets (`3awdom`), and export/share tickets as PNG images (via ViewShot) or PDF documents.
   - **Thermal & PDF Printing**: Native 58mm ESC/POS thermal printing with automatic fallback to standard PDF printing.
   - **QR Code Engine**: Ticket hashing, validation, and real-time win/payout calculation upon camera scan.
   - **Price Distribution**: Breakdown of ticket denominations (2, 2.5, 3, 3.5, 4, 5, 10, 20, 50 DH).
   - **Winning Number (Ra9m Rabee7)**: Daily and monthly lottery calendar management.

2. **Device B — Receiver (Customer Display)**:
   - Synchronized display screen showing real-time updates over WebSocket, Socket.IO, or HTTP polling:
     - Scanned ticket results (Win / Loss / Payout in DH).
     - Live input updates as tickets are typed.
     - Winning numbers as drawn.
   - Android phones can also pair directly over BLE: choose **Start emitter** on Device A and **Find emitter** on Device B from the Receiver tab, then select the emitter. This needs no computer, router, or internet; install the app on both phones and keep both apps open in the foreground while using the link.

3. **Backend & Cloud Sync**:
   - **Local Storage**: `expo-sqlite` (tickets) and `expo-secure-store` (PINs, auth tokens).
   - **Cloud Database**: Supabase (PostgreSQL) accessed directly with the publishable key.
   - **Relay Servers**: Dedicated Node.js WebSocket and Socket.IO broadcast relays.

---

## 🚀 Getting Started

### Prerequisites

- Node.js >= 20 (Compatible with Node 20, 22, and 24+)
- npm >= 10
- Expo Dev Client / EAS CLI (for native peripheral modules like ESC/POS printers)

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment

Copy `.env.example` to `.env` and set your Supabase URL and publishable key:

```env
EXPO_PUBLIC_SUPABASE_URL=https://<your-project>.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_<your-publishable-key>
```

The mobile app requires a Supabase publishable key and rejects legacy anon keys and secret keys. Never put a Supabase secret key in an `EXPO_PUBLIC_*` variable, the mobile app, or source control. Configure the publishable key in each local and deployed build environment.

### 3. Database Setup

In the Supabase Dashboard SQL Editor, apply migrations 001 through 008 in numeric order when creating a new database. For an existing database with the app schema already installed, apply migration 008 only.

Ticket and user sync run directly from the app to `public.tickets` and `public.users`; no Edge Function deployment or Supabase secret key is required. The publishable key is the only Supabase key used by the app.

### 4. Run Relay Servers (For Cross-Device Sync)

Start all local broadcast servers concurrently:

```bash
npm run servers
```

Or run individual servers:

```bash
npm run server:ws        # WebSocket server on port 8080
npm run server:socketio  # Socket.IO server on port 8081
npm run server:http      # HTTP polling server on port 3000
```

### 5. Launch the Mobile App

```bash
npm start           # Starts Expo dev server
npm run android     # Run on Android emulator / connected device
npm run ios         # Run on iOS simulator / connected device
```

Phone-to-phone BLE requires the native Android build (`npm run android` or an EAS development build); it is not available in Expo Go. Only one receiver is notified by an emitter at a time.

---

## 🔒 Security & Roles

- **Admin (Code `001`)**: Accesses user administration, user codes, permissions, and system resets using an 8-digit PIN configured on each device at first use. The PIN is verified locally from SecureStore, so admin sign-in works offline. Resetting a configured PIN requires device-owner authentication.
- **Regular Users (Codes `002`-`099`)**: Accesses ticket selling and consulting using a 4-digit PIN.
- **Lockout Policy**: Device locks automatically after 3 consecutive failed PIN attempts.
- **Direct sync security trade-off**: Migration 008 grants the client broad access to `tickets` and `users`; RLS does not enforce per-user ownership. PIN checks and ticket filtering happen in app code and can be bypassed by anyone with the publishable key. The `users` table includes PIN salts and hashes, so this setup is not appropriate when database-enforced access control or protection from offline PIN guessing is required.

---

## 🧪 Testing & Verification

```bash
npm test            # Run Jest automated test suite
npm run tsc         # Run TypeScript typecheck
npm run check       # Run linter and typecheck
```

---

## 📄 License

Proprietary — All Rights Reserved.
