// src/lib/safeListService.js
// Manages the "people I'm watching" list for each user.
//
// Data model:
//   /users/{uid}/safeList/{contactUid}
//     addedAt:     Timestamp
//     displayName: string   (snapshot — avoids a join on read)
//     username:    string
//
// The safe list is one-directional:
//   Alice adds Bob → Alice sees Bob's lastOK.
//   Bob doesn't automatically see Alice (he must add her too).

import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
  getDoc,
} from 'firebase/firestore';
import { db } from './firebase';
import { getUserProfile } from './userService';

// ─── REFS ─────────────────────────────────────────────────────────────────────

const safeListRef = (uid)              => collection(db, 'users', uid, 'safeList');
const contactRef  = (uid, contactUid)  => doc(db, 'users', uid, 'safeList', contactUid);

// ─── ADD CONTACT ──────────────────────────────────────────────────────────────

/**
 * Add a user to your safe list.
 * @param {string} myUid
 * @param {string} contactUid  UID of the person to watch
 */
export async function addToSafeList(myUid, contactUid) {
  if (myUid === contactUid) throw new Error('CANNOT_ADD_SELF');

  // Check not already added
  const existing = await getDoc(contactRef(myUid, contactUid));
  if (existing.exists()) throw new Error('ALREADY_IN_LIST');

  // Fetch their current profile for the snapshot fields
  const profile = await getUserProfile(contactUid);
  if (!profile) throw new Error('USER_NOT_FOUND');

  await setDoc(contactRef(myUid, contactUid), {
    uid:         contactUid,
    displayName: profile.displayName,
    username:    profile.username,
    addedAt:     serverTimestamp(),
  });
}

// ─── REMOVE CONTACT ───────────────────────────────────────────────────────────

export async function removeFromSafeList(myUid, contactUid) {
  await deleteDoc(contactRef(myUid, contactUid));
}

// ─── REAL-TIME SAFE LIST ──────────────────────────────────────────────────────

/**
 * Subscribe to your safe list + each contact's lastOK status in real time.
 *
 * Strategy:
 *   1. Listen to /users/{uid}/safeList  → gives us who's on the list.
 *   2. For each contact, listen to /users/{contactUid}  → gives us lastOK.
 *   We merge both streams and call onUpdate with the combined array.
 *
 * @param {string}   uid        Current user's UID
 * @param {function} onUpdate   Called with Array<ContactWithStatus>
 * @returns {function}          Unsubscribe all listeners
 */
export function subscribeToSafeList(uid, onUpdate) {
  // Map of contactUid → { listEntry, profile }
  const listEntries = new Map();
  const profileUnsubs = new Map();

  function emitUpdate() {
    const result = Array.from(listEntries.values())
      .map(({ entry, profile }) => ({
        uid:         entry.uid,
        displayName: profile?.displayName ?? entry.displayName,
        username:    profile?.username    ?? entry.username,
        lastOK:      profile?.lastOK      ?? null,
        addedAt:     entry.addedAt,
      }))
      .sort((a, b) => {
        // Safe contacts first, then alphabetical
        if (!!a.lastOK !== !!b.lastOK) return a.lastOK ? -1 : 1;
        return a.displayName.localeCompare(b.displayName, 'he');
      });
    onUpdate(result);
  }

  function subscribeToProfile(contactUid) {
    if (profileUnsubs.has(contactUid)) return;
    const unsub = onSnapshot(doc(db, 'users', contactUid), snap => {
      const entry = listEntries.get(contactUid);
      if (entry) {
        entry.profile = snap.exists() ? snap.data() : null;
        emitUpdate();
      }
    });
    profileUnsubs.set(contactUid, unsub);
  }

  // Listen to the safe list itself
  const listUnsub = onSnapshot(
    query(safeListRef(uid), orderBy('addedAt', 'desc')),
    snap => {
      // Handle additions
      snap.docChanges().forEach(change => {
        const contactUid = change.doc.id;
        if (change.type === 'added' || change.type === 'modified') {
          const existing = listEntries.get(contactUid) ?? { profile: null };
          listEntries.set(contactUid, { entry: change.doc.data(), profile: existing.profile });
          subscribeToProfile(contactUid);
        }
        if (change.type === 'removed') {
          listEntries.delete(contactUid);
          profileUnsubs.get(contactUid)?.();
          profileUnsubs.delete(contactUid);
        }
      });
      emitUpdate();
    }
  );

  // Return a single unsubscribe function
  return () => {
    listUnsub();
    profileUnsubs.forEach(fn => fn());
  };
}
