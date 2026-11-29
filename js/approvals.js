// موافقة المدير على الحسابات الجديدة — بيتحمّل بعد cloud.js
// أي حد يسجّل بيبقى "مستني" لحد ما المدير يوافق — قبل كده مش بيقدر يدخل البرنامج ولا يحفظ أونلاين
// (قواعد الحماية في Firebase بتمنع أي بيانات لحساب مش متوافق عليه)

const ADMIN_UID = "A5RELAPRzugXmzAGqwq586Y77g02";
const isAdminUid = uid => uid === ADMIN_UID;
const apprRef = uid => fbDb.collection("approvals").doc(uid);
const apprKey = uid => RN + "auth.appr." + uid;
const escA = s => String(s || "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function cloudApproval(fu) {
  if (isAdminUid(fu.uid)) return "approved";
  let d;
  try { d = await apprRef(fu.uid).get(); }
  catch { return rawStore.get(apprKey(fu.uid)) || "unknown"; } // من غير نت: آخر حالة نعرفها
  if (!d.exists) {
    let name = "";
    try { name = String(JSON.parse(rawStore.get(userPrefix(fu.uid) + "profile") || "{}").name || "").slice(0, 80); } catch {}
    try { await apprRef(fu.uid).set({ email: fu.email, name, status: "pending", on: new Date().toISOString() }); } catch (e) { console.warn(e); }
    rawStore.set(apprKey(fu.uid), "pending");
    return "pending";
  }
  const st = d.data().status;
  rawStore.set(apprKey(fu.uid), st);
  return st;
}

// شاشة "مستني موافقة المدير" / "الحساب مش مفعّل"
function showApprovalGate(fu, st) {
  document.documentElement.classList.add("auth-locked");
  document.getElementById("authGate")?.remove();
  const g = document.createElement("div");
  g.id = "authGate";
  g.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-brand"><span class="auth-logo">🧭</span><h1>رحلة نجاح</h1></div>
      <div class="card auth-card appr-card">
        ${st === "rejected"
          ? `<div class="appr-ico">⛔</div><h2>الحساب ده مش مفعّل</h2><p>المدير ما وافقش على الحساب ده أو وقّفه. لو شايف إن ده غلط كلّم المدير.</p>`
          : `<div class="appr-ico">⏳</div><h2>حسابك مستني موافقة المدير</h2><p>اتعمل حسابك بنجاح ✅<br>أول ما المدير يوافق، البرنامج هيفتح لوحده.</p>`}
        <p class="muted" dir="ltr">${escA(fu.email)}</p>
        <div class="appr-actions">
          <button type="button" class="btn btn-primary" id="apprRetry">🔄 اتأكد تاني</button>
          <button type="button" class="btn" id="apprOut">خروج</button>
        </div>
      </div>
      <p class="auth-note auth-copy">© 2026 <strong>Mohamed Mahmoud</strong> — رحلة نجاح. جميع الحقوق محفوظة.</p>
    </div>`;
  document.body.appendChild(g);
  g.querySelector("#apprRetry").addEventListener("click", () => location.reload());
  g.querySelector("#apprOut").addEventListener("click", () => logout());
  // أول ما المدير يوافق، يفتح لوحده
  apprRef(fu.uid).onSnapshot(d => {
    if (d.exists && d.data().status === "approved") { rawStore.set(apprKey(fu.uid), "approved"); location.reload(); }
  }, () => {});
}

// ================== شاشة المدير: المستخدمين وطلبات الانضمام ==================
let apprList = [];
function cloudAdminInit() {
  const hdr = document.getElementById("hdrArchive");
  if (hdr && !document.getElementById("hdrAppr")) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "hdr-btn"; b.id = "hdrAppr"; b.title = "المستخدمين وطلبات الانضمام";
    b.innerHTML = `👥 <span>المستخدمين</span><b class="appr-badge" hidden></b>`;
    hdr.parentNode.insertBefore(b, hdr);
    b.addEventListener("click", openApprovals);
  }
  fbDb.collection("approvals").onSnapshot(snap => {
    apprList = snap.docs.map(d => ({ uid: d.id, ...d.data() }));
    const n = apprList.filter(a => a.status === "pending").length;
    const badge = document.querySelector("#hdrAppr .appr-badge");
    if (badge) { badge.hidden = !n; badge.textContent = n; }
    if (n && !sessionStorage.getItem("rnApprToast")) { sessionStorage.setItem("rnApprToast", "1"); toast(`👥 فيه ${n} ${n === 1 ? "طلب انضمام جديد" : "طلبات انضمام جديدة"} — دوس «المستخدمين»`); }
    if (document.getElementById("apprModal")) renderApprovals();
  }, e => console.warn("approvals", e));
}
function openApprovals() {
  document.getElementById("apprModal")?.remove();
  const m = document.createElement("div");
  m.id = "apprModal"; m.className = "appr-modal";
  m.innerHTML = `<div class="card appr-panel" role="dialog" aria-modal="true" aria-label="المستخدمين">
    <div class="appr-head"><h2>👥 المستخدمين وطلبات الانضمام</h2><button type="button" class="btn" id="apprClose" aria-label="قفل">✕</button></div>
    <p class="muted small">أي حد يسجّل من الرابط بيظهر هنا، ومش بيقدر يستخدم البرنامج غير لما توافق. بياناته الشخصية مش بتظهرلك — بتشوف اسمه وإيميله بس.</p>
    <div id="apprBody"></div></div>`;
  document.body.appendChild(m);
  m.addEventListener("click", async e => {
    if (e.target === m || e.target.closest("#apprClose")) { m.remove(); return; }
    const b = e.target.closest("[data-appr]"); if (!b) return;
    const a = apprList.find(x => x.uid === b.dataset.uid); if (!a) return;
    const to = b.dataset.appr, who = a.name || a.email;
    if (to === "rejected" && !confirm(a.status === "approved" ? `إيقاف حساب ${who}؟ مش هيقدر يستخدم البرنامج لحد ما توافق تاني.` : `رفض طلب ${who}؟`)) return;
    b.disabled = true;
    try {
      await apprRef(a.uid).update({ status: to, decidedOn: new Date().toISOString() });
      toast(to === "approved" ? `تمت الموافقة على ${who} ✓` : "تم ✓");
    } catch { b.disabled = false; alert("ما قدرناش نحفظ — اتأكد من النت"); }
  });
  renderApprovals();
}
function renderApprovals() {
  const body = document.getElementById("apprBody"); if (!body) return;
  const ST = { pending: ["⏳ مستني", "st-pending"], approved: ["✅ مفعّل", "st-ok"], rejected: ["⛔ مرفوض / موقوف", "st-off"] };
  const order = { pending: 0, approved: 1, rejected: 2 };
  const list = apprList.slice().sort((a, b) => ((order[a.status] ?? 3) - (order[b.status] ?? 3)) || (a.on < b.on ? 1 : -1));
  body.innerHTML = list.length ? list.map(a => `
    <div class="appr-row">
      <div class="appr-who"><strong>${escA(a.name) || "—"}</strong><span dir="ltr" class="muted">${escA(a.email)}</span>
        <small class="muted">سجّل ${a.on ? new Date(a.on).toLocaleDateString("ar-EG", { day: "numeric", month: "long", year: "numeric" }) : ""}</small></div>
      <span class="appr-st ${ST[a.status] ? ST[a.status][1] : ""}">${ST[a.status] ? ST[a.status][0] : escA(a.status)}</span>
      <div class="appr-btns">
        ${a.status !== "approved" ? `<button type="button" class="btn btn-primary" data-appr="approved" data-uid="${escA(a.uid)}">✓ موافقة</button>` : ""}
        ${a.status === "pending" ? `<button type="button" class="btn" data-appr="rejected" data-uid="${escA(a.uid)}">رفض</button>` : ""}
        ${a.status === "approved" ? `<button type="button" class="btn" data-appr="rejected" data-uid="${escA(a.uid)}">⏸ إيقاف</button>` : ""}
      </div>
    </div>`).join("") : `<p class="appr-empty">لسه محدش سجّل غيرك. ابعت الرابط لأي حد، ولما يسجّل هيظهر هنا.</p>`;
}
