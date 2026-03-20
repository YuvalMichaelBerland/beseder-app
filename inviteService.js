// src/lib/inviteService.js
// Creates time-limited invite links.
//
// Flow:
//   Alice opens /invite/:inviteId
//   → If she's not registered, she registers first (redirected back after)
//   → App calls acceptInvite(inviteId, aliceUid)
//   → Both Alice and Bob are added to each other's safe list (mutual)
//
// Invite document lives at /invites/{inviteId}
//   fromUid:          string
//   fromUsername:     string
//   fromDisplayName:  string
//   createdAt:        Timestamp
//   expiresAt:        Timestamp  (72h by default)
//   usedBy:           string[]   (UIDs that accepted — for future multi-use)

import {
  doc,
  setDoc,
  getDoc,
  updateDoc,
  arrayUnion,
  Timestamp,
} from 'firebase/firestore';
import { db } from './firebase';
import { addToSafeList } from './safeListService';

const INVITE_TTL_HOURS = 72;

// ─── CREATE INVITE ────────────────────────────────────────────────────────────

/**
 * Generate a new invite link for the current user.
 * Returns the full shareable URL.
 *
 * @param {{ uid, username, displayName }} currentUser
 * @returns {{ inviteId: string, url: string }}
 */
export async function createInvite(currentUser) {
  const inviteId = crypto.randomUUID();
  const now      = Timestamp.now();
  const expires  = Timestamp.fromMillis(now.toMillis() + INVITE_TTL_HOURS * 3_600_000);

  await setDoc(doc(db, 'invites', inviteId), {
    fromUid:         currentUser.uid,
    fromUsername:    currentUser.username,
    fromDisplayName: currentUser.displayName,
    createdAt:       now,
    expiresAt:       expires,
    usedBy:          [],
  });

  const url = `${window.location.origin}/invite/${inviteId}`;
  return { inviteId, url };
}

// ─── GET INVITE ───────────────────────────────────────────────────────────────

/**
 * Fetch invite metadata (to show "X invited you" on the landing page).
 * Returns null if not found or expired.
 */
export async function getInvite(inviteId) {
  const snap = await getDoc(doc(db, 'invites', inviteId));
  if (!snap.exists()) return null;

  const data = snap.data();
  if (data.expiresAt.toMillis() < Date.now()) return null; // expired

  return data;
}

// ─── ACCEPT INVITE ────────────────────────────────────────────────────────────

/**
 * Accept an invite — mutually adds both users to each other's safe lists.
 *
 * @param {string} inviteId
 * @param {string} acceptorUid
 */
export async function acceptInvite(inviteId, acceptorUid) {
  const invite = await getInvite(inviteId);
  if (!invite)                          throw new Error('INVITE_INVALID_OR_EXPIRED');
  if (invite.fromUid === acceptorUid)   throw new Error('CANNOT_ACCEPT_OWN_INVITE');
  if (invite.usedBy?.includes(acceptorUid)) throw new Error('ALREADY_ACCEPTED');

  // Mutual add — both parties watch each other
  await Promise.all([
    addToSafeList(invite.fromUid, acceptorUid).catch(e => {
      if (e.message !== 'ALREADY_IN_LIST') throw e;
    }),
    addToSafeList(acceptorUid, invite.fromUid).catch(e => {
      if (e.message !== 'ALREADY_IN_LIST') throw e;
    }),
  ]);

  // Mark invite as used
  await updateDoc(doc(db, 'invites', inviteId), {
    usedBy: arrayUnion(acceptorUid),
  });
}

// ─── SHARE VIA WHATSAPP ───────────────────────────────────────────────────────

/**
 * Open WhatsApp with a pre-written message containing the invite link.
 * @param {{ url, fromDisplayName }} options
 * @param {'he'|'en'} lang
 */
export function shareViaWhatsApp({ url, fromDisplayName }, lang = 'he') {
  const msg = lang === 'he'
    ? `היי! אני משתמש ב-בסדר — אפליקציה שמאפשרת לאנשים שלי לדעת שאני בסדר אחרי אזעקה 🛡️\nהצטרף דרך הלינק הזה:\n${url}`
    : `Hey! I use B'seder — an app so the people I care about know I'm safe after an alert 🛡️\nJoin via this link:\n${url}`;
  window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
}
