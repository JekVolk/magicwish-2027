/**
 * MagicWish 2027: Local IndexedDB storage wrapper (`magicwish_2027`).
 * Strictly local on the visitor's device: zero uploads, zero external tracking.
 */

const DB_NAME = 'magicwish_2027';
const DB_VERSION = 1;
const STORE_NAME = 'kv';

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  if (!('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { db.close(); dbPromise = null; };
        db.onclose = () => { dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => { dbPromise = null; resolve(null); };
      req.onblocked = () => { dbPromise = null; resolve(null); };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

export async function idbGet(key) {
  const db = await openDb();
  if (!db) {
    try {
      const raw = localStorage.getItem(`mw27_${key}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbSet(key, value) {
  const db = await openDb();
  if (!db) {
    if (
      value === undefined ||
      value instanceof Blob ||
      (value && typeof value === 'object' && value.blob instanceof Blob)
    ) {
      return false;
    }
    try {
      localStorage.setItem(`mw27_${key}`, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function idbDelete(key) {
  const db = await openDb();
  if (!db) {
    try {
      localStorage.removeItem(`mw27_${key}`);
      return true;
    } catch {
      return false;
    }
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

// High-level helpers
export const saveVoiceWish = (blob, durationSec) =>
  idbSet('voice_wish', { blob, durationSec, savedAt: Date.now(), type: blob.type || 'audio/webm' });
export const loadVoiceWish = () => idbGet('voice_wish');
export const deleteVoiceWish = () => idbDelete('voice_wish');

const CAPSULE_LS_KEY = 'magicwish_2027_capsule';
export async function saveCapsuleMeta(meta) {
  const payload = { ...meta, updatedAt: Date.now() };
  try { localStorage.setItem(CAPSULE_LS_KEY, JSON.stringify(payload)); } catch { /* ignore */ }
  return idbSet('time_capsule_meta', payload);
}
export async function loadCapsuleMeta() {
  const fromIdb = await idbGet('time_capsule_meta');
  let fromLs = null;
  try {
    const raw = localStorage.getItem(CAPSULE_LS_KEY);
    fromLs = raw ? JSON.parse(raw) : null;
  } catch {
    fromLs = null;
  }
  if (fromIdb && fromLs) {
    return (fromLs.updatedAt || 0) > (fromIdb.updatedAt || 0) ? fromLs : fromIdb;
  }
  return fromIdb || fromLs || null;
}
export async function deleteCapsuleMeta() {
  try { localStorage.removeItem(CAPSULE_LS_KEY); } catch { /* ignore */ }
  return idbDelete('time_capsule_meta');
}

export const savePersonalPhoto = (payload) => idbSet('personal_photo', payload);
export const loadPersonalPhoto = () => idbGet('personal_photo');
export const deletePersonalPhoto = () => idbDelete('personal_photo');

export const saveDraft = (draft) => idbSet('greeting_draft', draft);
export const loadDraft = () => idbGet('greeting_draft');

let achievementQueue = Promise.resolve();

export function unlockAchievement(id, label) {
  const run = async () => {
    const current = (await idbGet('achievements')) || {};
    if (current[id]) return { unlocked: false, all: current };
    const next = { ...current, [id]: { label, unlockedAt: Date.now() } };
    const ok = await idbSet('achievements', next);
    if (!ok) return { unlocked: false, all: current };
    return { unlocked: true, all: next };
  };
  const p = achievementQueue.then(run, run);
  achievementQueue = p.catch(() => {});
  return p;
}

export async function loadAchievements() {
  return (await idbGet('achievements')) || {};
}
