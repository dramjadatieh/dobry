// Shares progress between his devices: same Firebase project and sign-in as Jaybti, Nafas, Daftar.
// One document: users/<uid>/apps/dobry. The merge itself is in core.js; the app works fully without this file.
import { initializeApp } from './firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, sendPasswordResetEmail, signOut } from './firebase-auth.js';
import { getFirestore, doc, onSnapshot, setDoc } from './firebase-firestore.js';
import { firebaseConfig } from './config.js';

const fb = initializeApp(firebaseConfig), auth = getAuth(fb), db = getFirestore(fb);
let ref = null, remote = null, stop = null, timer = null;
const ERR = { 'auth/invalid-credential': 'الإيميل أو كلمة السر غلط', 'auth/wrong-password': 'كلمة السر غلط', 'auth/user-not-found': 'ما في حساب بهالإيميل', 'auth/invalid-email': 'الإيميل مش مكتوب صح',
  'auth/missing-password': 'اكتب كلمة السر', 'auth/network-request-failed': 'ما في إنترنت. اتصل وجرّب كمان مرة', 'auth/too-many-requests': 'محاولات كثير، استنى شوي وجرّب' };
const why = e => ERR[e.code] || 'ما زبط. جرّب كمان مرة';
const failed = () => window.App.link('error');

function flush() {
  clearTimeout(timer); timer = null; if (!ref || !remote) return;
  const patch = window.Core.patch(window.App.progress(), remote);
  if (patch) { window.App.link('saving'); setDoc(ref, patch, { merge: true }).catch(failed); }
}
window.Sync = {
  push() { if (ref && remote && !timer) timer = setTimeout(flush, 1000); },
  async login(email, pass) { try { await signInWithEmailAndPassword(auth, email, pass); return ''; } catch (e) { return why(e); } },
  async reset(email) { try { await sendPasswordResetEmail(auth, email); return ''; } catch (e) { return why(e); } },
  logout: () => { flush(); return signOut(auth); },
};
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
onAuthStateChanged(auth, user => {
  if (stop) stop(); stop = ref = remote = null; clearTimeout(timer); timer = null;
  if (!user) return window.App.link('out');
  window.App.owner(user.uid); window.App.link('waiting', user.email || '');
  ref = doc(db, 'users', user.uid, 'apps', 'dobry');
  stop = onSnapshot(ref, { includeMetadataChanges: true }, s => {
    if (s.metadata.fromCache) return window.App.link('offline'); // no internet: keep working, compare later
    const r = s.exists() ? s.data() : {};
    if (!window.App.take(r)) { remote = null; return failed(); } // unreadable: never write over it
    remote = r; window.App.link(s.metadata.hasPendingWrites ? 'saving' : 'on'); flush();
  }, failed);
});
