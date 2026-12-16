import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

setPersistence(auth, browserLocalPersistence).catch(() => {
  // Fallback safely if browser storage persistence is restricted (e.g. strict iframe)
});

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function isGooglePopupSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.protocol === 'https:' || window.location.protocol === 'http:';
}

export function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const raw = err instanceof Error ? err.message : String(err || '');

  switch (code) {
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/user-disabled':
      return 'This account has been disabled in Firebase Authentication.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password. Please verify your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many authentication attempts. Wait a moment before trying again.';
    case 'auth/network-request-failed':
      return 'Network connection error while contacting Firebase Authentication.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completion.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by the browser. Allow popups or use Email & Password.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication -> Sign-in method -> Email/Password).';
    case 'auth/requires-recent-login':
      return 'Please sign out and sign back in recently before completing this sensitive account action.';
    default:
      if (/operation-not-allowed/i.test(raw)) {
        return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication -> Sign-in method -> Email/Password).';
      }
      return raw || 'Authentication failed.';
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Firebase client appears offline. Check configuration.');
      return false;
    }
    return true;
  }
}

export function subscribeFirebaseAuth(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

export async function getFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

export async function signUpWithEmail(params: {
  displayName: string;
  email: string;
  password: string;
  defaultModel?: string;
}): Promise<User> {
  const cleanEmail = params.email.trim();
  const cleanName = params.displayName.trim() || cleanEmail.split('@')[0] || 'IRNIX User';
  const cred = await createUserWithEmailAndPassword(auth, cleanEmail, params.password);
  try {
    await updateProfile(cred.user, { displayName: cleanName.slice(0, 100) });
  } catch {
    // Non-fatal profile name update
  }
  await syncUserProfile(cred.user, params.defaultModel || 'gemini-4-hydrogen').catch(() => undefined);
  sendEmailVerification(cred.user).catch(() => undefined);
  return cred.user;
}

export async function signInWithEmail(
  email: string,
  password: string,
  defaultModel = 'gemini-4-hydrogen'
): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  await syncUserProfile(cred.user, defaultModel).catch(() => undefined);
  return cred.user;
}

export async function sendPasswordReset(email: string): Promise<void> {
  const cleanEmail = email.trim();
  if (!cleanEmail) {
    throw new Error('Enter your account email address first.');
  }
  await sendPasswordResetEmail(auth, cleanEmail);
}

export async function resendVerificationEmail(): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Sign in first to send a verification email.');
  }
  await sendEmailVerification(auth.currentUser);
}

export async function signInWithGoogle(defaultModel = 'gemini-4-hydrogen'): Promise<User> {
  if (!isGooglePopupSupported()) {
    throw new Error(
      'Google OAuth popups require an HTTPS/HTTP origin and cannot run from file:// desktop pages. Sign in using Email & Password instead.'
    );
  }
  const cred = await signInWithPopup(auth, googleProvider);
  await syncUserProfile(cred.user, defaultModel).catch(() => undefined);
  return cred.user;
}

export async function switchGoogleAccount(defaultModel = 'gemini-4-hydrogen'): Promise<User> {
  await signOut(auth);
  return signInWithGoogle(defaultModel);
}

export async function reauthenticateGoogleUser(): Promise<User> {
  if (!auth.currentUser) {
    return signInWithGoogle();
  }
  const cred = await reauthenticateWithPopup(auth.currentUser, googleProvider);
  return cred.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export async function deleteCurrentFirebaseAccount(): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const userPath = `users/${user.uid}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid));
  } catch {
    // Profile may not exist yet or require recent login
  }
  try {
    await deleteUser(user);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/requires-recent-login' && isGooglePopupSupported()) {
      await reauthenticateWithPopup(user, googleProvider);
      await deleteDoc(doc(db, 'users', user.uid)).catch(() => undefined);
      await deleteUser(user);
      return;
    }
    handleFirestoreError(err, OperationType.DELETE, userPath);
  }
}

export async function syncUserProfile(user: User, defaultModel = 'gemini-4-hydrogen'): Promise<void> {
  if (!user.uid || !user.email) return;
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const email = user.email.slice(0, 254);
  const displayName = (user.displayName || email.split('@')[0] || 'IRNIX User').slice(0, 100);
  const safeModel = defaultModel.slice(0, 80);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email,
        displayName,
        defaultModel: safeModel,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(
        ref,
        {
          email,
          displayName,
          defaultModel: safeModel,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export interface SyncedAgentRecord {
  id: string;
  ownerId: string;
  name: string;
  roleSummary: string;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  enabled: boolean;
}

export async function syncCustomAgentToCloud(agent: {
  id: string;
  name: string;
  roleSummary: string;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  enabled: boolean;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const safeId = agent.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `users/${user.uid}/agents/${safeId}`;
  const ref = doc(db, 'users', user.uid, 'agents', safeId);

  try {
    const existing = await getDoc(ref);
    const payload = {
      ownerId: user.uid,
      name: agent.name.trim().slice(0, 80) || 'Custom Agent',
      roleSummary: agent.roleSummary.trim().slice(0, 300) || 'Custom workflow agent',
      riskLevel: agent.riskLevel,
      enabled: Boolean(agent.enabled),
      updatedAt: serverTimestamp(),
    };
    if (!existing.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    } else {
      await setDoc(ref, payload, { merge: true });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listCloudSyncedAgents(): Promise<SyncedAgentRecord[]> {
  const user = auth.currentUser;
  if (!user) return [];
  const path = `users/${user.uid}/agents`;
  try {
    const q = query(
      collection(db, 'users', user.uid, 'agents'),
      where('ownerId', '==', user.uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || user.uid),
        name: String(data.name || ''),
        roleSummary: String(data.roleSummary || ''),
        riskLevel: (data.riskLevel || 'LOW') as 'LOW' | 'MEDIUM' | 'HIGH',
        enabled: Boolean(data.enabled),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export const firebasePublicConfig = {
  projectId: firebaseConfig.projectId,
  apiKey: firebaseConfig.apiKey,
  authDomain: firebaseConfig.authDomain,
  oAuthClientId: firebaseConfig.oAuthClientId,
};
