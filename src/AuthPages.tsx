import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiFetch, loginWithIdentity, logoutIdentity, signupWithIdentity } from "./api";

export function LoginPage({ onSuccess }: { onSuccess: () => Promise<void> }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await loginWithIdentity(email.trim(), password);
      await onSuccess();
      navigate("/dashboard");
    } catch (err: any) {
      setError(err.message || "تعذر تسجيل الدخول");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
      <form className="card" style={{ maxWidth: 420, width: "100%", padding: 28 }} onSubmit={handleSubmit}>
        <div style={{ textAlign: "center", marginBottom: 20 }}>
          <div className="brand-logo" style={{ width: 46, height: 46, fontSize: 22, margin: "0 auto 10px" }}>ف</div>
          <h1 style={{ margin: "0 0 4px", fontSize: 22 }}>تسجيل الدخول إلى فرز</h1>
          <p className="text-muted" style={{ margin: 0 }}>لوحة إدارة التوظيف وفرز السير الذاتية</p>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        <div className="field">
          <label className="label">البريد الإلكتروني</label>
          <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" dir="ltr" />
        </div>

        <div className="field">
          <label className="label">كلمة المرور</label>
          <input className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" dir="ltr" />
        </div>

        <button className="btn btn-primary" style={{ width: "100%", marginTop: 8 }} disabled={loading}>
          {loading ? "جاري الدخول..." : "تسجيل الدخول"}
        </button>

        <p className="text-muted" style={{ textAlign: "center", marginTop: 18, marginBottom: 0 }}>
          ليس لديك حساب؟ <Link to="/signup">إنشاء حساب شركة جديد</Link>
        </p>
      </form>
    </div>
  );
}

export function SignupPage({ onSuccess }: { onSuccess: () => Promise<void> }) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);
    try {
      await signupWithIdentity(email.trim(), password, fullName.trim());
      try {
        await loginWithIdentity(email.trim(), password);
        await onSuccess();
        navigate("/onboarding");
      } catch {
        setInfo("تم إنشاء الحساب! يرجى تفعيل بريدك الإلكتروني عبر الرابط المرسل إليك ثم تسجيل الدخول.");
      }
    } catch (err: any) {
      setError(err.message || "تعذر إنشاء الحساب");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
      <form className="card" style={{ maxWidth: 420, width: "100%", padding: 28 }} onSubmit={handleSubmit}>
        <div style={{ textAlign: "center", marginBottom: 20 }}>
          <div className="brand-logo" style={{ width: 46, height: 46, fontSize: 22, margin: "0 auto 10px" }}>ف</div>
          <h1 style={{ margin: "0 0 4px", fontSize: 22 }}>إنشاء حساب جديد</h1>
          <p className="text-muted" style={{ margin: 0 }}>ابدأ بفرز السير الذاتية بالذكاء الاصطناعي</p>
        </div>

        {error && <div className="alert alert-error">{error}</div>}
        {info && <div className="alert alert-success">{info}</div>}

        <div className="field">
          <label className="label">الاسم الكامل</label>
          <input className="input" type="text" required minLength={2} value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="أحمد الدغيثر" />
        </div>

        <div className="field">
          <label className="label">البريد الإلكتروني للعمل</label>
          <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" dir="ltr" />
        </div>

        <div className="field">
          <label className="label">كلمة المرور</label>
          <input className="input" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="6 أحرف على الأقل" dir="ltr" />
        </div>

        <button className="btn btn-primary" style={{ width: "100%", marginTop: 8 }} disabled={loading}>
          {loading ? "جاري الإنشاء..." : "متابعة"}
        </button>

        <p className="text-muted" style={{ textAlign: "center", marginTop: 18, marginBottom: 0 }}>
          لديك حساب بالفعل؟ <Link to="/login">تسجيل الدخول</Link>
        </p>
      </form>
    </div>
  );
}

export function OnboardingPage({ user, onComplete }: { user: any; onComplete: () => Promise<void> }) {
  const [mode, setMode] = useState<"create" | "join">("create");
  const [companyName, setCompanyName] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [name, setName] = useState(user?.name || "");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await apiFetch("/onboarding", {
        method: "POST",
        body: JSON.stringify(
          mode === "create"
            ? { companyName: companyName.trim(), name: name.trim() }
            : { inviteCode: inviteCode.trim(), name: name.trim() }
        ),
      });
      await onComplete();
      navigate("/dashboard");
    } catch (err: any) {
      setError(err.message || "حدث خطأ أثناء الإعداد");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
      <div className="card" style={{ maxWidth: 460, width: "100%", padding: 28 }}>
        <div className="flex-between" style={{ marginBottom: 16 }}>
          <div className="brand">
            <div className="brand-logo">ف</div>
            <span>إعداد مساحة العمل</span>
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={logoutIdentity}>خروج</button>
        </div>

        <div className="flex-gap" style={{ marginBottom: 20 }}>
          <button
            type="button"
            className={`btn ${mode === "create" ? "btn-primary" : "btn-outline"}`}
            style={{ flex: 1 }}
            onClick={() => setMode("create")}
          >
            تأسيس شركة جديدة
          </button>
          <button
            type="button"
            className={`btn ${mode === "join" ? "btn-primary" : "btn-outline"}`}
            style={{ flex: 1 }}
            onClick={() => setMode("join")}
          >
            الانضمام برمز دعوة
          </button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label className="label">اسمك في الفريق</label>
            <input className="input" type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="الاسم الكامل" />
          </div>

          {mode === "create" ? (
            <div className="field">
              <label className="label">اسم الشركة أو المنشأة</label>
              <input className="input" type="text" required minLength={2} value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="مثال: شركة آفاق التقنية" />
            </div>
          ) : (
            <div className="field">
              <label className="label">رمز الدعوة (Invite Code)</label>
              <input className="input" type="text" required value={inviteCode} onChange={(e) => setInviteCode(e.target.value.toUpperCase())} placeholder="مثال: A1B2C3D4E5" dir="ltr" />
            </div>
          )}

          <button className="btn btn-primary" style={{ width: "100%" }} disabled={loading}>
            {loading ? "جاري الحفظ..." : mode === "create" ? "إنشاء الشركة والبدء" : "انضمام للشركة"}
          </button>
        </form>
      </div>
    </div>
  );
}