# בסדר / B'seder

A minimal "I'm OK" check-in PWA — tap a button to let your people know you're safe. Built as a single HTML file with Firebase on the backend.

---

## Stack

| Layer       | Technology                          |
|-------------|-------------------------------------|
| Frontend    | Vanilla HTML/CSS/JS (single file)   |
| Auth        | Firebase Auth — Email + Password    |
| Database    | Firestore (NoSQL, real-time)        |
| Hosting     | Firebase Hosting                    |
| Language    | Bilingual — Hebrew (RTL) + English  |

---

## Features

- **"I'm OK" button** — one tap updates your `lastOK` timestamp, visible to everyone following you
- **Following list** — real-time, sorted by most recent check-in on top
- **Followers list** — see who is watching your status
- **Profile photo** — upload and resize to 128×128 base64, stored in Firestore
- **User search** — prefix search by username; results show profile photos
- **Invite links** — generate a 72-hour invite URL to share via WhatsApp; accepting it adds both users to each other's list mutually
- **Bilingual UI** — toggle between Hebrew (RTL) and English at any time

---

## Firestore Data Model

```
/users/{uid}
  ├── uid:          string
  ├── displayName:  string
  ├── username:     string       (lowercase, unique)
  ├── email:        string
  ├── createdAt:    Timestamp
  ├── lastOK:       Timestamp | null
  └── photoURL:     string | null   (base64 data URI, 128×128)

  └── /safeList/{contactUid}         ← subcollection (people this user follows)
        ├── uid:          string
        ├── displayName:  string     (snapshot for fast reads)
        ├── username:     string
        └── addedAt:      Timestamp

/usernames/{username}                ← uniqueness index + search
  ├── uid:          string
  └── displayName:  string

/invites/{inviteId}                  ← time-limited invite links
  ├── fromUid:          string
  ├── fromUsername:     string
  ├── fromDisplayName:  string
  ├── createdAt:        Timestamp
  ├── expiresAt:        Timestamp    (72h TTL)
  └── usedBy:           string[]     (UIDs who accepted)
```

---

## Auth Flow

```
1. User enters email + password
2. createUserWithEmailAndPassword() → Firebase creates account
   (or signInWithEmailAndPassword() for returning users)
3. isNewUser === true → show display name + username picker
4. completeRegistration() → creates /users/{uid} + /usernames/{username}
5. → Home screen
```

---

## Real-Time Following List

The following list uses two nested real-time listeners:

```
subscribeToContacts(uid, onUpdate)
  │
  ├── onSnapshot(/users/{uid}/safeList)
  │     Fires when contacts are added/removed
  │     For each contact, opens:
  │
  └── onSnapshot(/users/{contactUid})   [one per contact]
        Fires when their lastOK / photoURL changes
        → merges all state → sorts by lastOK desc → calls onUpdate([...])
```

No polling. The list updates live.

---

## Invite Flow

```
Alice                              Bob
  │                                 │
  ├── createInvite()                │
  │   → /invites/{id} (72h TTL)    │
  │   → generates URL              │
  │                                 │
  ├── shares URL via WhatsApp ─────►│
  │                                 │
  │                        ├── opens /invite/:id
  │                        ├── if not registered → register first
  │                        └── acceptInvite(id, bobUid)
  │                              ├── addToSafeList(alice, bob)
  │                              └── addToSafeList(bob, alice)  ← mutual
  │
  └── Alice's list updates live ✓
```

---

## Username Search

Firestore doesn't support full-text search. We use a range query on the `/usernames` collection:

```js
query(
  collection(db, 'usernames'),
  where('__name__', '>=', prefix),
  where('__name__', '<=', prefix + '\uf8ff')
)
```

Prefix-search only (e.g. "yuv" matches "yuval123"). After matching, each result's profile is fetched to include the profile photo in results.

---

## Getting Started

### 1. Create a Firebase project
1. Go to [console.firebase.google.com](https://console.firebase.google.com)
2. Create project → enable **Firestore** and **Authentication** (Email/Password)
3. Add a Web app → copy the config values

### 2. Configure the app
Open `index.html` and replace the `firebaseConfig` object near the top of the `<script>` block with your project's values.

### 3. Deploy Firestore rules
```bash
npm install -g firebase-tools
firebase login
firebase use --add   # select your project
firebase deploy --only firestore:rules
```

### 4. Deploy to Firebase Hosting
```bash
firebase deploy --only hosting
```

---

## Security Notes

- **Emails** are stored but only readable by the owner (Firestore rules enforce this)
- **lastOK timestamps** are readable by any authenticated user — by design (your contacts need to see them)
- **photoURL** (base64) is readable by any authenticated user — needed to display avatars
- **Username index** is readable by any authenticated user — needed for search
- **Invites** expire after 72 hours (enforced in rules via `expiresAt`)
- Users cannot update each other's data — only their own `lastOK`, `displayName`, and `photoURL`

---

## Potential Next Steps

| Feature                      | How                                                                 |
|-----------------------------|----------------------------------------------------------------------|
| Push notifications          | FCM — store `fcmToken` on user, Cloud Function triggers on `lastOK` write |
| Alert integration           | Webhook from Pikud HaOref API → Cloud Function → mark recent alerts  |
| Rate limiting the OK button | Cloud Function to throttle writes per user                           |
| Delete account + GDPR       | Cloud Function to cascade-delete all user data                       |
| Username change             | Batch: update user doc + rename username doc                         |
| Full-text search            | Algolia or Typesense for fuzzy username search                       |
