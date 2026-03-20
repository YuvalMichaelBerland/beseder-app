// src/lib/userService.js
// All Firestore reads/writes that touch user profiles and the username index.

import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  collection,
  query,
  where,
  getDocs,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';

// ─── HELPERS ──────────────────────────────────────────────────────────────────

const userRef  = (uid)      => doc(db, 'users', uid);
const unameRef = (username) => doc(db, 'usernames', username.toLowerCase());

// ─── USERNAME ─────────────────────────────────────────────────────────────────

/**
 * Returns true if the username is already taken.
 */
export async function usernameExists(username) {
  const snap = await getDoc(unameRef(username));
  return snap.exists();
}

// ─── CREATE PROFILE ───────────────────────────────────────────────────────────

/**
 * Atomically create the user doc + username index entry.
 * Called once after phone OTP + username choice.
 *
 * @param {string} uid
 * @param {object} data  { displayName, username, phone }
 */
export async function createUserProfile(uid, { displayName, username, phone }) {
  const batch = writeBatch(db);

  // 1. User document
  batch.set(userRef(uid), {
    uid,
    displayName,
    username:  username.toLowerCase(),
    phone,
    createdAt: serverTimestamp(),
    lastOK:    null,           // timestamp of last "I'm OK" tap
  });

  // 2. Username → uid index (for uniqueness + search)
  batch.set(unameRef(username), { uid, displayName });

  await batch.commit();
}

// ─── READ PROFILE ─────────────────────────────────────────────────────────────

/**
 * Fetch a user's public profile by UID.
 * Returns null if not found.
 */
export async function getUserProfile(uid) {
  const snap = await getDoc(userRef(uid));
  return snap.exists() ? snap.data() : null;
}

/**
 * Fetch a user by username (case-insensitive).
 * Returns null if not found.
 */
export async function getUserByUsername(username) {
  const idxSnap = await getDoc(unameRef(username));
  if (!idxSnap.exists()) return null;
  const { uid } = idxSnap.data();
  return getUserProfile(uid);
}

// ─── SEARCH USERS ─────────────────────────────────────────────────────────────

/**
 * Prefix-search usernames.
 * Firestore doesn't support LIKE queries, so we use range trick:
 * username >= query && username < query + '\uf8ff'
 *
 * @param {string} prefix  at least 2 chars
 * @param {number} limit
 * @returns {Array<{uid, username, displayName}>}
 */
export async function searchUsersByUsername(prefix, limit = 8) {
  const q = query(
    collection(db, 'usernames'),
    where('__name__', '>=', prefix.toLowerCase()),
    where('__name__', '<=', prefix.toLowerCase() + '\uf8ff'),
  );
  const snap = await getDocs(q);
  return snap.docs.slice(0, limit).map(d => ({ username: d.id, ...d.data() }));
}

// ─── UPDATE LAST OK ───────────────────────────────────────────────────────────

/**
 * Record an "I'm OK" tap for the current user.
 * This is the hot path — called every time the big button is pressed.
 *
 * @param {string} uid
 */
export async function reportOK(uid) {
  await updateDoc(userRef(uid), {
    lastOK: serverTimestamp(),
  });
}

// ─── UPDATE DISPLAY NAME ──────────────────────────────────────────────────────

export async function updateDisplayName(uid, displayName) {
  const batch = writeBatch(db);
  batch.update(userRef(uid), { displayName });
  // Also update the username index snapshot
  const profile = await getUserProfile(uid);
  if (profile?.username) {
    batch.update(unameRef(profile.username), { displayName });
  }
  await batch.commit();
}
