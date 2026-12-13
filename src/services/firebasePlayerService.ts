import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged,
  updateProfile,
  type User,
  type NextOrObserver,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { INITIAL_COINS, type ProgressState } from '../game/progress/levelProgress';
import { auth, db } from './firebaseConfig';

export type AccountTier = 'GUEST' | 'REGISTERED' | 'PREMIUM';

export interface CloudPlayerProfile extends ProgressState {
  username: string;
  isAdFree: boolean;
  updatedAt: number;
}

let pendingRegistration: { email: string; username: string } | null = null;

export function resolveAccountTier(isLoggedIn: boolean, isAdFree: boolean): AccountTier {
  if (!isLoggedIn) return 'GUEST';
  return isAdFree ? 'PREMIUM' : 'REGISTERED';
}

export function subscribeToAuthState(callback: NextOrObserver<User | null>) {
  return onAuthStateChanged(auth, callback);
}

export async function loadOrCreatePlayerProfile(
  user: User,
  preferredUsername?: string
): Promise<CloudPlayerProfile> {
  const playerRef = doc(db, 'players', user.uid);
  const snapshot = await getDoc(playerRef);

  const pendingMatch =
    pendingRegistration &&
    user.email?.toLowerCase() === pendingRegistration.email
      ? pendingRegistration.username
      : undefined;

  const resolvedPreferred = preferredUsername?.trim() || pendingMatch;

  const fallbackUsername =
    resolvedPreferred ||
    user.displayName?.trim() ||
    user.email?.split('@')[0] ||
    'Jugador';

  if (!snapshot.exists()) {
    const initialProfile: CloudPlayerProfile = {
      username: fallbackUsername,
      unlockedLevel: 1,
      completedLevels: [],
      coins: INITIAL_COINS,
      isAdFree: false,
      updatedAt: Date.now(),
    };
    await setDoc(playerRef, initialProfile);
    return initialProfile;
  }

  const raw = snapshot.data() as Partial<CloudPlayerProfile>;
  return {
    username:
      resolvedPreferred ||
      (typeof raw.username === 'string' && raw.username.trim()
        ? raw.username.trim()
        : fallbackUsername),
    unlockedLevel: typeof raw.unlockedLevel === 'number' ? raw.unlockedLevel : 1,
    completedLevels: Array.isArray(raw.completedLevels) ? raw.completedLevels : [],
    coins: typeof raw.coins === 'number' ? raw.coins : INITIAL_COINS,
    isAdFree: Boolean(raw.isAdFree),
    updatedAt: Date.now(),
  };
}

export async function loginWithEmail(email: string, password: string): Promise<{
  user: User;
  profile: CloudPlayerProfile;
}> {
  const credential = await signInWithEmailAndPassword(auth, email, password);
  const profile = await loadOrCreatePlayerProfile(credential.user);
  return { user: credential.user, profile };
}

export async function registerWithEmail(
  email: string,
  password: string,
  username: string
): Promise<{
  user: User;
  profile: CloudPlayerProfile;
}> {
  const cleanUsername = username.trim() || 'Jugador';
  pendingRegistration = {
    email: email.trim().toLowerCase(),
    username: cleanUsername,
  };

  try {
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(credential.user, { displayName: cleanUsername }).catch(() => {});
    const profile = await loadOrCreatePlayerProfile(credential.user, cleanUsername);
    return { user: credential.user, profile };
  } finally {
    pendingRegistration = null;
  }
}

export async function resetPlayerPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email);
}

export async function logoutFromFirebase(): Promise<void> {
  await signOut(auth);
}

export async function savePlayerProgressToCloud(
  uid: string,
  username: string,
  progress: ProgressState
): Promise<void> {
  const playerRef = doc(db, 'players', uid);
  await setDoc(
    playerRef,
    {
      username,
      unlockedLevel: progress.unlockedLevel,
      completedLevels: progress.completedLevels,
      coins: progress.coins,
      updatedAt: Date.now(),
    },
    { merge: true }
  );
}

export async function setPlayerAdFreeInCloud(uid: string, isAdFree: boolean): Promise<void> {
  const playerRef = doc(db, 'players', uid);
  await updateDoc(playerRef, {
    isAdFree,
    updatedAt: Date.now(),
  });
}