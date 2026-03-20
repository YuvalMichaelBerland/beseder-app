// src/lib/authService.js
// Handles all authentication flows: phone OTP, Google SSO

import {
  signInWithPhoneNumber,
  RecaptchaVerifier,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
} from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import { createUserProfile, usernameExists } from './userService';

// ─── reCAPTCHA ────────────────────────────────────────────────────────────────
// Call once on the page that has the sign-in button.
// containerId = id of an empty <div> in the DOM.
export function initRecaptcha(containerId) {
  if (window._recaptchaVerifier) return window._recaptchaVerifier;
  window._recaptchaVerifier = new RecaptchaVerifier(auth, containerId, {
    size: 'invisible',
    callback: () => {},
  });
  return window._recaptchaVerifier;
}

// ─── PHONE OTP ────────────────────────────────────────────────────────────────

/**
 * Step 1 — send SMS code
 * @param {string} phoneNumber  E.164 format, e.g. "+972501234567"
 * @param {string} recaptchaContainerId
 * @returns {ConfirmationResult} store this and pass to verifyOTP
 */
export async function sendOTP(phoneNumber, recaptchaContainerId) {
  const verifier = initRecaptcha(recaptchaContainerId);
  const confirmationResult = await signInWithPhoneNumber(auth, phoneNumber, verifier);
  return confirmationResult;
}

/**
 * Step 2 — verify the 6-digit code
 * @param {ConfirmationResult} confirmationResult  from sendOTP
 * @param {string} code  6-digit SMS code
 * @returns {UserCredential}
 */
export async function verifyOTP(confirmationResult, code) {
  return confirmationResult.confirm(code);
}

// ─── GOOGLE SSO ───────────────────────────────────────────────────────────────

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

// ─── REGISTRATION FLOW ────────────────────────────────────────────────────────
// After phone auth succeeds the user still needs to pick a username.
// Call this once to finalize the profile.

/**
 * @param {User}   firebaseUser
 * @param {object} profileData  { displayName, username, phone }
 */
export async function completeRegistration(firebaseUser, profileData) {
  const taken = await usernameExists(profileData.username);
  if (taken) throw new Error('USERNAME_TAKEN');
  await createUserProfile(firebaseUser.uid, profileData);
}

// ─── SIGN OUT ─────────────────────────────────────────────────────────────────

export function logout() {
  return signOut(auth);
}

// ─── AUTH STATE LISTENER ──────────────────────────────────────────────────────

/**
 * Subscribe to auth state changes.
 * @param {function} callback  receives (user | null)
 * @returns unsubscribe function
 */
export function onAuth(callback) {
  return onAuthStateChanged(auth, callback);
}
