// المزامنة أونلاين (Firebase) — بيتحمّل بعد session.js على طول
//
// الفكرة: البرنامج بيفضل شغال على التخزين اللي على الجهاز زي ما هو (سريع ويفتح من غير نت)،
// والملف ده بيرفع أي تعديل على Firebase، وبينزّل أي تعديل اتعمل من جهاز تاني.
// كل مستخدم بياناته في users/<uid>/kv/<المفتاح> ومحدش غيره يقدر يقراها (قواعد الحماية).
// من ملف على الجهاز (file://) البرنامج بيشتغل محلي زي الأول.

const FB_CONFIG = {
  apiKey: "AIzaSyDz3QrQMUW-hYSkxuKAyQbcA067EhKOPLc",
  authDomain: "rehlat-najah-app.firebaseapp.com",
  projectId: "rehlat-najah-app",
  storageBucket: "rehlat-najah-app.firebasestorage.app",
  messagingSenderId: "359930649981",
  appId: "1:359930649981:web:ec38308fa7a5ceb3164014",
};
const CLOUD = typeof firebase !== "undefined" && location.protocol.startsWith("http");
const SYNC_SKIP = ["sidebarHidden", "backupReminded"]; // إعدادات خاصة بكل جهاز
const syncedFlag = uid => RN + "auth.synced." + uid; // الجهاز ده اتزامن مع الحساب ده قبل كده
let fbAuth = null, fbDb = null;

if (CLOUD) {
  firebase.initializeApp(FB_CONFIG);
  fbAuth = firebase.auth();
  fbDb = firebase.firestore();
  try { fbDb.enablePersistence({ synchronizeTabs: true }).catch(() => {}); } catch {}
}
const kvCol = uid => fbDb.collection("users").doc(uid).collection("kv");

// ================== رفع التعديلات ==================
// أي تعديل بيتسجل هنا حتى لو الدخول لسه بيحمّل (أول ثانية بعد فتح البرنامج)، ويترفع أول ما يجهز.
// أسامي المفاتيح اللي لسه ماترفعتش بتتحفظ كمان، عشان لو البرنامج اتقفل قبل الرفع، تترفع المرة الجاية.
const cloudPending = new Map();
let cloudTimer = null;
const pendingKey = uid => RN + "auth.pending." + uid;
function loadPendingNames(uid) { try { return JSON.parse(rawStore.get(pendingKey(uid))) || []; } catch { return []; } }
function savePendingNames(uid, names) { try { names.length ? rawStore.set(pendingKey(uid), JSON.stringify(names)) : rawStore.remove(pendingKey(uid)); } catch {} }
const cloudAuthReady = () => fbAuth.currentUser && fbAuth.currentUser.uid === CURRENT_UID;
function cloudQueue(realKey, val) {
  if (!CLOUD || !CURRENT_UID) return;
  const pre = userPrefix(CURRENT_UID);
  if (typeof realKey !== "string" || !realKey.startsWith(pre)) return;
  const name = realKey.slice(pre.length);
  if (SYNC_SKIP.includes(name)) return;
  cloudPending.set(name, val);
  const names = loadPendingNames(CURRENT_UID);
  if (!names.includes(name)) { names.push(name); savePendingNames(CURRENT_UID, names); }
  clearTimeout(cloudTimer);
  if (cloudAuthReady()) cloudTimer = setTimeout(cloudFlush, 400);
}
// بعد الدخول: نرفع أي تعديلات لسه ماترفعتش (بالقيمة الحالية اللي على الجهاز)
function cloudQueueLeftovers(uid) {
  const pre = userPrefix(uid);
  loadPendingNames(uid).forEach(n => { if (!cloudPending.has(n)) cloudPending.set(n, rawStore.get(pre + n)); });
}
function cloudFlush() {
  clearTimeout(cloudTimer);
  if (!cloudPending.size || !cloudAuthReady()) return Promise.resolve();
  const uid = CURRENT_UID, col = kvCol(uid), items = [...cloudPending]; cloudPending.clear();
  // الكتابة بتتحفظ في طابور Firebase على الجهاز فوراً (وبتترفع لما يبقى فيه نت)، فنشيلها من القائمة
  const sent = new Set(items.map(([n]) => n));
  savePendingNames(uid, loadPendingNames(uid).filter(n => !sent.has(n) || cloudPending.has(n)));
  const jobs = [];
  for (let i = 0; i < items.length; i += 400) {
    const b = fbDb.batch();
    items.slice(i, i + 400).forEach(([name, v]) => {
      const ref = col.doc(encodeURIComponent(name));
      v == null ? b.delete(ref) : b.set(ref, { v, t: Date.now() });
    });
    jobs.push(b.commit().catch(e => console.warn("cloud push", e)));
  }
  return Promise.all(jobs);
}
if (CLOUD) {
  const p = Storage.prototype, set0 = p.setItem, rem0 = p.removeItem;
  const isLS = st => { try { return st === window.localStorage; } catch { return false; } };
  p.setItem = function (key, v) { const r = set0.call(this, key, v); if (isLS(this)) cloudQueue(nsKey(key), String(v)); return r; };
  p.removeItem = function (key) { const r = rem0.call(this, key); if (isLS(this)) cloudQueue(nsKey(key), null); return r; };
  window.addEventListener("pagehide", cloudFlush);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") cloudFlush(); });
}

// ================== أول مزامنة للجهاز مع الحساب ==================
async function cloudUploadAll(uid) {
  const pre = userPrefix(uid);
  const keys = rawStore.keys().filter(k => k && k.startsWith(pre) && !SYNC_SKIP.includes(k.slice(pre.length)));
  for (let i = 0; i < keys.length; i += 400) {
    const b = fbDb.batch();
    keys.slice(i, i + 400).forEach(k => b.set(kvCol(uid).doc(encodeURIComponent(k.slice(pre.length))), { v: rawStore.get(k), t: Date.now() }));
    await b.commit();
  }
}
function cloudApplySnapshot(uid, snap) {
  const pre = userPrefix(uid), seen = new Set();
  snap.forEach(d => { const name = decodeURIComponent(d.id); seen.add(name); rawStore.set(pre + name, d.data().v); });
  rawStore.keys().filter(k => k && k.startsWith(pre)).forEach(k => { const n = k.slice(pre.length); if (!seen.has(n) && !SYNC_SKIP.includes(n)) rawStore.remove(k); });
}
async function cloudInitialSync(uid) {
  const pre = userPrefix(uid);
  const local = rawStore.keys().filter(k => k && k.startsWith(pre) && !SYNC_SKIP.includes(k.slice(pre.length)));
  const snap = await kvCol(uid).get({ source: "server" });
  const cloudNames = snap.docs.map(d => decodeURIComponent(d.id)), localNames = new Set(local.map(k => k.slice(pre.length)));
  if (snap.empty || cloudNames.every(n => localNames.has(n))) await cloudUploadAll(uid); // الجهاز عنده كل اللي أونلاين وأكتر (مثلاً رفع اتقطع)
  else if (!local.length) cloudApplySnapshot(uid, snap);
  else {
    // فيه بيانات على الجهاز وفيه بيانات أونلاين: نسأل يمشي بأنهي واحدة
    const useCloud = confirm("فيه بيانات متسجلة على الجهاز ده، وفيه بيانات تانية محفوظة أونلاين لنفس الحساب.\n\n" +
      "• OK = استخدم البيانات اللي أونلاين (وبيانات الجهاز تتحفظ نسخة احتياطية)\n• إلغاء = ارفع بيانات الجهاز ده وتبقى هي الأساس");
    if (useCloud) {
      const bak = {}; local.forEach(k => { bak[k.slice(pre.length)] = rawStore.get(k); });
      try { rawStore.set(RN + "auth.devicebackup." + uid, JSON.stringify({ on: new Date().toISOString(), data: bak })); } catch {}
      cloudApplySnapshot(uid, snap);
    } else {
      const b = fbDb.batch(); snap.forEach(d => b.delete(d.ref)); await b.commit();
      await cloudUploadAll(uid);
    }
  }
  rawStore.set(syncedFlag(uid), "1");
}

// ================== الحسابات (بدل الحسابات المحلية لما البرنامج يكون أونلاين) ==================
const CLOUD_ERR = {
  "auth/network-request-failed": "مفيش نت — الدخول أول مرة على الجهاز محتاج إنترنت",
  "auth/too-many-requests": "محاولات كتير غلط — استنى شوية وجرّب تاني",
  "auth/weak-password": "الباسورد ضعيف — خليه 6 حروف أو أكتر",
  "auth/invalid-email": "الإيميل مش مكتوب صح",
  "auth/email-already-in-use": "الإيميل ده متسجّل قبل كده — جرّب تدخل بيه",
  "auth/operation-not-allowed": "الدخول بالإيميل لسه مش متفعّل في Firebase",
  "auth/unauthorized-domain": "الموقع ده لسه مش مسموح له في إعدادات Firebase",
};
const cloudErr = (e, fallback) => new Error(CLOUD_ERR[e && e.code] || fallback || (e && e.message) || "حصلت مشكلة — جرّب تاني");
// نخلي فيه سجل محلي للحساب (عشان الإيميل يظهر في البروفايل)
function cloudLocalRecord(fbUser) {
  const users = loadUsers(), e = fbUser.email.toLowerCase();
  let u = users.find(x => x.id === fbUser.uid);
  const old = users.find(x => x.email === e && x.id !== fbUser.uid);
  // حساب محلي قديم بنفس الإيميل: بياناته تتنقل للحساب الأونلاين
  if (old) {
    const from = userPrefix(old.id), to = userPrefix(fbUser.uid);
    if (!rawStore.keys().some(k => k && k.startsWith(to))) {
      rawStore.keys().filter(k => k && k.startsWith(from)).forEach(k => { rawStore.set(to + k.slice(from.length), rawStore.get(k)); rawStore.remove(k); });
    }
    users.splice(users.indexOf(old), 1);
  }
  if (!u) { u = { id: fbUser.uid, email: e, cloud: true, createdOn: new Date().toISOString() }; users.push(u); }
  u.email = e;
  saveUsers(users);
  return u;
}

if (CLOUD) {
  // تسجيل حساب جديد
  registerUser = async function (email, password) {
    let cred;
    try { cred = await fbAuth.createUserWithEmailAndPassword(String(email).trim().toLowerCase(), password); }
    catch (e) { throw cloudErr(e); }
    return cloudLocalRecord(cred.user); // أول مرة يفتح بعد كده هيرفع بياناته
  };
  // الدخول (ولو عنده حساب محلي قديم على الجهاز ده بنفس الإيميل والباسورد، بنعمله حساب أونلاين وننقل بياناته)
  verifyLogin = async function (email, password) {
    const e = String(email).trim().toLowerCase();
    let cred;
    try { cred = await fbAuth.signInWithEmailAndPassword(e, password); }
    catch (err) {
      if (!/user-not-found|invalid-credential|invalid-login-credentials|wrong-password/.test(err.code || "")) throw cloudErr(err);
      const local = findUserByEmail(e);
      if (!local || local.cloud || !local.hash || (await hashPassword(password, local.salt, local.iter)) !== local.hash)
        throw new Error("الإيميل أو الباسورد غلط — لو أول مرة، سجّل حساب جديد");
      try { cred = await fbAuth.createUserWithEmailAndPassword(e, password); }
      catch (e2) { throw cloudErr(e2, e2.code === "auth/email-already-in-use" ? "الباسورد غلط" : undefined); }
    }
    const u = cloudLocalRecord(cred.user);
    // لو الحساب لسه مستني موافقة المدير، بيدخل على شاشة الانتظار (والمزامنة بتحصل بعد الموافقة)
    if ((await cloudApproval(cred.user)) !== "approved") return u;
    try { await cloudInitialSync(u.id); } catch (ex) { console.warn(ex); throw new Error("ما قدرناش نجيب بياناتك من النت — اتأكد من الإنترنت وجرّب تاني"); }
    return u;
  };
  changePassword = async function (oldPw, newPw) {
    const fu = fbAuth.currentUser;
    if (!fu) throw new Error("مش داخل بحساب");
    try { await fu.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(fu.email, oldPw)); }
    catch (e) { throw cloudErr(e, "الباسورد الحالي غلط"); }
    try { await fu.updatePassword(newPw); } catch (e) { throw cloudErr(e); }
  };
  changeEmail = function () {
    throw new Error("تغيير إيميل الدخول مش متاح دلوقتي — سيب الإيميل زي ما هو");
  };
  logout = function () {
    cloudFlush().finally(() => fbAuth.signOut().finally(() => { rawStore.remove(AUTH_SESSION_KEY); location.hash = ""; location.reload(); }));
  };
}
async function cloudResetPassword(email) {
  if (!CLOUD) throw new Error("استرجاع الباسورد بيشتغل في النسخة الأونلاين بس");
  try { await fbAuth.sendPasswordResetEmail(String(email).trim().toLowerCase()); }
  catch (e) { if (!/user-not-found/.test(e.code || "")) throw cloudErr(e); }
}

// ================== لما البرنامج يفتح وفيه حد داخل ==================
let cloudReloadWanted = false;
function cloudReloadSoon() {
  const busy = () => { const a = document.activeElement; return (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) || document.querySelector("dialog[open], .modal.open, .modal:not([hidden])"); };
  if (busy()) { if (!cloudReloadWanted) { cloudReloadWanted = true; document.addEventListener("focusout", () => setTimeout(() => { cloudReloadWanted = false; cloudReloadSoon(); }, 600), { once: true }); } return; }
  // أمان: مايعملش reload أكتر من مرة كل 10 ثواني، ولو اتكرر كتير (3 مرات في دقيقتين) يبطّل ويطلب Refresh يدوي
  let hist = []; try { hist = JSON.parse(sessionStorage.getItem("rnCloudReloads") || "[]").filter(t => Date.now() - t < 120000); } catch {}
  if (hist.length >= 3) { if (!cloudReloadSoon.warned) { cloudReloadSoon.warned = true; toast("☁️ فيه تحديثات جت من جهاز تاني — اعمل Refresh عشان تشوفها"); } return; }
  const wait = (hist[hist.length - 1] || 0) + 10000 - Date.now();
  if (wait > 0) { clearTimeout(cloudReloadSoon.t); cloudReloadSoon.t = setTimeout(cloudReloadSoon, wait); return; }
  try { sessionStorage.setItem("rnCloudReloads", JSON.stringify([...hist, Date.now()])); } catch {}
  cloudFlush().finally(() => location.reload());
}
if (CLOUD && CURRENT_UID) {
  const uid = CURRENT_UID;
  const off = fbAuth.onAuthStateChanged(async fu => {
    off();
    if (!fu || fu.uid !== uid) { rawStore.remove(AUTH_SESSION_KEY); location.reload(); return; } // لازم يدخل بالحساب الأونلاين
    const st = await cloudApproval(fu);
    if (st === "pending" || st === "rejected") { showApprovalGate(fu, st); return; }
    if (isAdminUid(uid)) cloudAdminInit();
    try { if (!rawStore.get(syncedFlag(uid))) { await cloudInitialSync(uid); location.reload(); return; } } catch (e) { console.warn(e); }
    // التعديلات اللي اتعملت قبل ما الدخول يجهز (أو قبل ما البرنامج يتقفل آخر مرة) تترفع الأول، عشان ماترجعش للقيمة القديمة
    cloudQueueLeftovers(uid);
    await cloudFlush();
    const pre = userPrefix(uid);
    kvCol(uid).onSnapshot(snap => {
      let changed = false;
      snap.docChanges().forEach(ch => {
        if (ch.doc.metadata.hasPendingWrites) return;
        const name = decodeURIComponent(ch.doc.id), k = pre + name;
        if (SYNC_SKIP.includes(name) || cloudPending.has(name)) return;
        if (ch.type === "removed") { if (rawStore.get(k) != null) { rawStore.remove(k); changed = true; } }
        else { const v = ch.doc.data().v; if (rawStore.get(k) !== v) { rawStore.set(k, v); changed = true; } }
      });
      if (changed) cloudReloadSoon(); // تعديلات جت من جهاز تاني ← نعرضها
    }, e => console.warn("cloud listen", e));
  });
}
