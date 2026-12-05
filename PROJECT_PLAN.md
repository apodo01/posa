# Project Plan: Lottery/Ticketing POS System

## 📋 Table of Contents
1. [Project Overview](#project-overview)
2. [Architecture](#architecture)
3. [Technology Stack](#technology-stack)
4. [Project Structure](#project-structure)
5. [Core Features](#core-features)
6. [Security Architecture](#security-architecture)
7. [Data Flow](#data-flow)
8. [Development Workflow](#development-workflow)
9. [Known Issues & Critical Fixes](#known-issues--critical-fixes)
10. [Future Enhancements](#future-enhancements)

---

## Project Overview

**Project Name:** S (Lottery/Ticketing POS System)  
**Type:** React Native Mobile Application (Expo)  
**Platform:** iOS & Android  
**Purpose:** Point-of-sale system for lottery ticket management with real-time broadcasting capabilities

### Key Capabilities
- **Ticket Management**: Create, edit, delete, and print lottery tickets
- **Real-time Broadcasting**: WebSocket/HTTP-based communication for multi-device synchronization
- **User Authentication**: PIN-based authentication with local and cloud sync
- **Cloud Sync**: Supabase integration for ticket and user data synchronization
- **QR Code Generation & Scanning**: Ticket validation via QR codes
- **Bluetooth Integration**: BLE support for peripheral devices
- **Thermal Printing**: Receipt printing support

---

## Architecture

### High-Level Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    React Native App (Expo)                   │
├─────────────────────────────────────────────────────────────┤
│                                                               │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐     │
│  │   UI Layer   │  │  Services    │  │   Hooks      │     │
│  │  (Screens)   │  │  (Business)  │  │  (State)     │     │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘     │
│         │                 │                  │             │
│  ┌──────┴─────────────────┴──────────────────┴───────┐   │
│  │              State Management                       │   │
│  │  - Auth Store (SecureStore)                        │   │
│  │  - Ticket Repository (SQLite/AsyncStorage)          │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                               │
│  ┌─────────────────────────────────────────────────────┐   │
│  │              Sync Layer                              │   │
│  │  - SupabaseSync (Cloud sync)                        │   │
│  │  - BroadcastService (WebSocket/HTTP)                 │   │
│  └─────────────────────────────────────────────────────┘   │
└───────────────────────┬─────────────────────────────────────┘
                        │
        ┌───────────────┴───────────────┐
        │                               │
┌───────▼────────┐          ┌──────────▼──────────┐
│   Supabase     │          │  Broadcast Servers   │
│   (Cloud DB)   │          │  (WebSocket/HTTP)   │
└────────────────┘          └─────────────────────┘
```

### Component Layers

1. **Presentation Layer** (`app/`, `components/`)
   - Screen components using Expo Router
   - Reusable UI components
   - Themed components (ThemedText, ThemedView)

2. **Business Logic Layer** (`services/`)
   - `auth/store.ts` - Authentication & user management
   - `supabaseSync_new.ts` - Cloud synchronization
   - `cloudSync.ts` - Cloud operations wrapper
   - `ticketSyncService.ts` - Ticket synchronization
   - `broadcastService.ts` - Real-time broadcasting
   - `agendaService.ts` - Calendar/agenda management
   - `qrService.ts` - QR code generation/validation

3. **Data Layer** (`models/`, `data/`)
   - Ticket models
   - User models
   - Local storage (SecureStore, AsyncStorage)
   - SQLite (via expo-sqlite)

4. **Infrastructure Layer** (`utils/`, `hooks/`)
   - Supabase client configuration
   - Custom React hooks
   - Utility functions

---

## Technology Stack

### Frontend
- **Framework**: React Native 0.81.4 with Expo 54.0.12
- **Routing**: Expo Router 6.0.10 (file-based routing)
- **Language**: TypeScript 5.9.2
- **State Management**: React Hooks + Context (minimal)
- **UI Libraries**: 
  - Expo Vector Icons
  - React Native Reanimated
  - React Native Gesture Handler

### Backend Services
- **Database**: Supabase (PostgreSQL)
- **Authentication**: Supabase Auth + Custom PIN system
- **Real-time**: WebSocket (ws), Socket.IO, HTTP Polling

### Storage
- **Secure Storage**: Expo SecureStore (credentials, PINs)
- **Local Storage**: AsyncStorage (settings, cache)
- **Database**: SQLite (via expo-sqlite) for tickets

### Development Tools
- **Build**: Expo Dev Client
- **Testing**: Jest
- **Linting**: ESLint with Expo config
- **Type Checking**: TypeScript strict mode

### External Services
- **Backend & Database**: Supabase (PostgreSQL with RLS)
- **Printing**: Thermal printer SDKs (ESC/POS) & Expo Print
- **QR Codes**: react-native-qrcode-svg, expo-camera

---

## Project Structure

```
S/
├── app/                          # Expo Router screens
│   ├── (tabs)/                   # Tab navigation screens
│   │   ├── index.tsx             # Main ticket entry screen
│   │   ├── consulting.tsx        # Ticket consultation
│   │   ├── rn.tsx               # RN utilities (BLE/QR/WS)
│   │   ├── settings.tsx         # Settings screen
│   │   └── receiver.tsx         # Broadcast receiver
│   ├── auth/                     # Authentication
│   │   └── lock.tsx             # Lock/PIN screen
│   ├── consulting/               # Consultation features
│   ├── screens/                  # Feature screens
│   │   ├── ble.tsx              # Bluetooth manager
│   │   ├── qr.tsx               # QR scanner
│   │   └── websoket.tsx         # WebSocket test
│   └── settings/                 # Settings sub-screens
│
├── components/                   # Reusable components
│   ├── Admin/                    # Admin components
│   ├── Auth/                     # Auth components
│   ├── DailyList/                # Daily list display
│   ├── TicketDisplay/            # Ticket rendering
│   └── ui/                       # UI primitives
│
├── services/                     # Business logic
│   ├── auth/                     # Authentication
│   │   └── store.ts             # Auth store (PIN, sessions)
│   ├── supabaseSync_new.ts      # Main sync service
│   ├── cloudSync.ts             # Cloud operations
│   ├── ticketSyncService.ts     # Ticket sync
│   ├── broadcastService.ts       # Real-time broadcasting
│   └── agendaService.ts          # Calendar management
│
├── models/                       # Data models
│   ├── Ticket.ts                # Ticket model
│   ├── AgendaSettings.ts        # Calendar settings
│   └── Ra9mRabee7.ts            # Business model
│
├── utils/                        # Utilities
│   ├── supabase.ts              # Supabase client (legacy)
│   ├── supabaseClient.ts        # Supabase client (new)
│   └── ticketSync.ts            # Ticket sync helpers
│
├── hooks/                        # Custom React hooks
│   ├── useWebSocket.ts          # WebSocket hook
│   ├── useTickets.ts            # Ticket management
│   └── useThermalPrinter.ts     # Printer integration
│
├── data/                         # Data persistence
│   ├── ticketRepository.ts      # Ticket storage
│   └── syncQueue.ts             # Sync queue management
│
├── server-*.js                   # Node.js servers
│   ├── server-ws.js             # WebSocket server
│   ├── server-http.js           # HTTP polling server
│   └── server-socketio.js      # Socket.IO server
│
├── config.js                     # Server configuration
├── package.json                  # Dependencies
└── tsconfig.json                # TypeScript config
```

---

## Core Features

### 1. Authentication System
**Location**: `services/auth/store.ts`

**Features**:
- PIN-based authentication (4-digit user, 8-digit admin)
- Local-first authentication with Supabase fallback
- Session management with timeout (20 minutes)
- Device locking after 3 failed attempts
- Admin elevation within user sessions

**User Codes**:
- `001` - Admin (8-digit PIN)
- `002-099` - Regular users (4-digit PIN)

**Flow**:
1. App initialization → `authStore.init()`
2. Initial sync check → `SupabaseSync.initialize()`
3. User enters code + PIN
4. Local verification → Supabase fallback if not found
5. Session creation → RLS context set in Supabase

### 2. Ticket Management
**Location**: `app/(tabs)/index.tsx`, `models/Ticket.ts`

**Features**:
- Create tickets with numbers and prices
- Edit existing tickets
- Delete tickets
- Print tickets (thermal printer)
- QR code generation for tickets
- Daily ticket listing
- Total calculation

**Ticket Structure**:
```typescript
{
  ticketId: string;      // Unique ID (T + timestamp)
  date: string;          // YYYY-MM-DD
  time: string;          // HH:MM:SS
  code?: string;         // User code
  numbers: string[];     // Lottery numbers
  prices: string[];       // Corresponding prices
  total: string;          // Calculated total
  timestamp: number;      // Unix timestamp
}
```

### 3. Cloud Synchronization
**Location**: `services/supabaseSync_new.ts`

**Features**:
- Initial sync on first app launch (mandatory)
- User sync from Supabase to local storage
- Ticket sync to Supabase (bidirectional)
- Offline support with sync queue
- Conflict resolution (cloud takes precedence)

**Sync Flow**:
1. **Initial Sync** (first launch):
   - Check internet connectivity
   - Fetch users from Supabase
   - Store locally in SecureStore
   - Mark sync as completed

2. **User Sync**:
   - On-demand when user not found locally
   - Periodic sync on app start
   - Merge strategy: cloud overwrites local

3. **Ticket Sync**:
   - After ticket creation/update
   - Batch sync for offline tickets
   - RLS (Row Level Security) based on user code

### 4. Real-time Broadcasting
**Location**: `services/broadcastService.ts`, `server-ws.js`

**Features**:
- WebSocket server for real-time communication
- HTTP polling fallback
- Multi-channel support
- Device registration and tracking
- Message broadcasting to all connected devices

**Message Types**:
- `scanResult` - QR scan validation results
- `randomNumber` - Lottery number generation
- `liveInput` - Real-time ticket entry updates

**Transport Priority**:
1. WebSocket (primary)
2. Socket.IO (fallback)
3. HTTP Polling (last resort)

### 5. QR Code System
**Location**: `services/qrService.ts`, `app/screens/qr.tsx`

**Features**:
- QR code generation for tickets
- QR code scanning for validation
- Hash-based verification
- Ticket lookup from QR data

### 6. Bluetooth Integration
**Location**: `app/screens/ble.tsx`

**Features**:
- BLE device scanning
- Peripheral connection
- Device management

### 7. Agenda/Calendar Management
**Location**: `services/agendaService.ts`

**Features**:
- Working hours configuration
- Blocked dates management
- Holiday calendar
- Auto-adjustment for next working day
- Sunday blocking (default)

---

## Security Architecture

### Authentication Security

**Current Implementation**:
- PIN hashing using SHA-256 with salt
- Secure storage via Expo SecureStore
- Session timeout (20 minutes)
- Device locking after failed attempts

**Security**:
- Admin PINs are configured per device on first use and verified offline using a salted hash stored in SecureStore.

2. **Initial Sync Error Handling** (HIGH)
   - Location: `services/supabaseSync_new.ts:312-314`
   - Issue: Errors are swallowed, sync marked as complete
   - Risk: App proceeds without user data
   - Fix Required: Proper error propagation

3. **User Code Validation** (MEDIUM)
   - Location: `services/auth/store.ts:142`
   - Issue: Regex allows invalid codes
   - Risk: Inconsistent behavior
   - Fix Required: Strict 3-digit validation

### Data Security

- **Local Storage**: SecureStore for sensitive data (PINs, credentials)
- **Network**: HTTPS for Supabase connections
- **RLS**: Row Level Security in Supabase based on user code
- **Encryption**: PIN hashing (SHA-256), consider upgrading to Argon2/scrypt

---

## Data Flow

### Ticket Creation Flow

```
User Input → Ticket Model → Local Storage (SQLite/AsyncStorage)
                                    ↓
                            Broadcast Service
                                    ↓
                            WebSocket/HTTP Server
                                    ↓
                            Connected Devices
                                    ↓
                            Cloud Sync (Supabase)
```

### Authentication Flow

```
App Start → Check Initial Sync
                ↓
        [Not Completed] → Mandatory Sync
                ↓                    ↓
        [Completed]          Fetch Users from Supabase
                ↓                    ↓
        Load Local Users ← Store in SecureStore
                ↓
        User Enters Code + PIN
                ↓
        Check Local Storage
                ↓
        [Found] → Verify PIN → Create Session
                ↓
        [Not Found] → Fetch from Supabase
                ↓
        Verify PIN → Store Locally → Create Session
```

### Sync Flow

```
App Start → Initialize Sync Service
                ↓
        Check Initial Sync Status
                ↓
        [Required] → Perform Initial Sync
                ↓
        [Completed] → Sync Users (optional)
                ↓
        Ready for Operations
```

---

## Development Workflow

### Setup

1. **Install Dependencies**:
   ```bash
   npm install
   ```

2. **Environment Variables**:
   Create `.env` or configure in `app.json`:
   ```
   EXPO_PUBLIC_SUPABASE_URL=https://<your-project>.supabase.co
   EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_<your-publishable-key>
   ```

   Mobile builds require a publishable key. Never add a Supabase secret key to an `EXPO_PUBLIC_*` variable.

3. **Start Development Server**:
   ```bash
   npm start
   ```

4. **Start Broadcast Servers** (optional):
   ```bash
   npm run servers
   # Or individually:
   npm run server:ws
   npm run server:http
   ```

### Available Scripts

- `npm start` - Start Expo dev server
- `npm run android` - Run on Android
- `npm run ios` - Run on iOS
- `npm run lint` - Run ESLint
- `npm run tsc` - Type check
- `npm run check` - Lint + type check
- `npm test` - Run tests

### Code Organization

- **Screens**: `app/` directory (Expo Router)
- **Components**: `components/` directory
- **Business Logic**: `services/` directory
- **Models**: `models/` directory
- **Utilities**: `utils/` directory
- **Hooks**: `hooks/` directory

### Git Workflow

- Main branch: `main` or `master`
- Feature branches: `feature/description`
- Hotfix branches: `hotfix/description`

---

## Known Issues & Critical Fixes

### 🔴 Critical Priority

1. **Admin PIN recovery**
   - Admin PIN setup is per-device; resetting a configured PIN requires device-owner authentication.

2. **Initial Sync Error Handling**
   - **File**: `services/supabaseSync_new.ts`
   - **Fix**: Proper error propagation, don't mark sync complete on error
   - **Impact**: App may proceed without user data

### 🟡 High Priority

3. **User Code Validation**
   - **File**: `services/auth/store.ts:142`
   - **Fix**: Use strict regex: `/^00[1-9]|0[1-9][0-9]$/`
   - **Impact**: Inconsistent validation

4. **Error Swallowing in syncUsersFromCloud**
   - **File**: `services/supabaseSync_new.ts:312-314`
   - **Fix**: Re-throw errors or return error status
   - **Impact**: Silent failures

### 🟢 Medium Priority

5. **Type Safety Issues**
   - Multiple `as any` type assertions
   - **Files**: `services/ticketSyncService.ts`, `utils/supabaseClient.ts`
   - **Fix**: Proper TypeScript types

6. **Missing Error Boundaries**
   - **Fix**: Add React error boundaries
   - **Impact**: App crashes on errors

7. **Inconsistent Error Handling**
   - Some functions throw, others return error objects
   - **Fix**: Standardize error handling pattern

---

## Future Enhancements

### Short-term (1-3 months)

1. **Security Improvements**
   - [ ] Upgrade PIN hashing to Argon2/scrypt
   - [ ] Implement proper error boundaries
   - [ ] Add input sanitization

2. **Code Quality**
   - [ ] Fix TypeScript type assertions
   - [ ] Standardize error handling
   - [ ] Add comprehensive unit tests
   - [ ] Improve code documentation

3. **User Experience**
   - [ ] Better offline handling UI
   - [ ] Loading states for sync operations
   - [ ] Error messages for users
   - [ ] Retry mechanisms

### Medium-term (3-6 months)

4. **Features**
   - [ ] Ticket search and filtering
   - [ ] Export functionality (CSV/PDF)
   - [ ] Advanced reporting
   - [ ] Multi-language support

5. **Performance**
   - [ ] Optimize ticket list rendering
   - [ ] Implement pagination
   - [ ] Cache management
   - [ ] Background sync

6. **Infrastructure**
   - [ ] CI/CD pipeline
   - [ ] Automated testing
   - [ ] Monitoring and analytics
   - [ ] Crash reporting

### Long-term (6+ months)

7. **Advanced Features**
   - [ ] Multi-store support
   - [ ] Advanced analytics dashboard
   - [ ] Inventory management
   - [ ] Customer management
   - [ ] Payment integration

8. **Scalability**
   - [ ] Database optimization
   - [ ] Caching layer
   - [ ] CDN for assets
   - [ ] Load balancing

---

## Documentation

### Key Documents

- `README.md` - Basic project info (currently Supabase CLI docs - needs update)
- `TODO.md` - WebSocket implementation tasks
- `WEBSOCKET_GUIDE.md` - WebSocket usage guide
- `CHANGELOG.md` - Version history

### Missing Documentation

- [ ] API documentation
- [ ] Database schema documentation
- [ ] Deployment guide
- [ ] Troubleshooting guide
- [ ] User manual

---

## Dependencies Overview

### Core Dependencies
- **expo**: 54.0.12 - Expo framework
- **react-native**: 0.81.4 - React Native core
- **@supabase/supabase-js**: 2.57.0 - Supabase client
- **expo-router**: 6.0.10 - File-based routing
- **expo-secure-store**: 15.0.7 - Secure storage
- **@react-native-async-storage/async-storage**: 2.2.0 - Local storage

### Server Dependencies
- **ws**: 8.18.3 - WebSocket server
- **express**: 5.1.0 - HTTP server
- **socket.io**: 4.8.1 - Socket.IO server

### Development Dependencies
- **typescript**: 5.9.2 - TypeScript compiler
- **eslint**: 9.33.0 - Linting
- **jest**: 29.7.0 - Testing framework

---

## Conclusion

This project is a comprehensive lottery/ticketing POS system with real-time broadcasting capabilities. The architecture is well-structured with clear separation of concerns. However, there are critical security issues that must be addressed before production deployment.

**Immediate Action Items**:
1. Fix initial sync error handling
2. Improve user code validation
3. Add proper error boundaries

**Next Steps**:
1. Review and address all critical issues
2. Implement comprehensive testing
3. Update documentation
4. Prepare for production deployment

---

*Last Updated: [Current Date]*  
*Version: 1.0.0*
