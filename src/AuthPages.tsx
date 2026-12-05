import React, { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { apiFetch, loginWithIdentity, loginWithStaffCode, logoutIdentity, signupWithIdentity } from "./api";

export function LoginPage({ onSuccess }: { onSuccess?: () => Promise<void> }) {
  const [searchParams] = useSearchParams();
  const initialCode = (searchParams.get("code") || "").toUpperCase();
  const isRevoked = searchParams.get("revoked") === "1";

  const [loginMode, setLoginMode] = useState<"staff" | "admin">("staff");
  const [staffName, setStaffName] = useState("");
  const [inviteCode, setInviteCode] = useState(initialCode);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(
    isRevoked ? "تم إنهاء جلستك أو تغيير رمز الدعوة من قبل مدير الموارد البشرية." : "",
  );
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (initialCode) {
      setLoginMode("staff");
      setInviteCode(initialCode);
    }
  }, [initialCode]);

  async function handleStaffSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await loginWithStaffCode(staffName.trim(), inviteCode.trim());
      if (typeof onSuccess === "function") {
        await onSuccess();
      }
      navigate("/dashboard");
    } catch (err: any) {
      setError(err.message || "رمز الدعوة غير صحيح");
    } finally {
      setLoading(false);
    }
  }

  async function handleAdminSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await loginWithIdentity(email.trim(), password);
      if (typeof onSuccess === "function") {
        await onSuccess();
      }
      navigate("/dashboard");
    } catch (err: any) {
      setError(err.message || "تعذر تسجيل الدخول");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
      <div className="card" style={{ maxWidth: 440, width: "100%", padding: 28 }}>
        <div style={{ textAlign: "center", marginBottom: 20 }}>
          <div className="brand-logo" style={{ width: 46, height: 46, fontSize: 22, margin: "0 auto 10px" }}>ف</div>
          <h1 style={{ margin: "0 0 4px", fontSize: 22 }}>تسجيل الدخول إلى فرز</h1>
          <p className="text-muted" style={{ margin: 0 }}>لوحة إدارة التوظيف وفرز السير الذاتية</p>
        </div>

        <div className="flex-gap" style={{ marginBottom: 20 }}>
          <button
            type="button"
            className={`btn btn-sm ${loginMode === "staff" ? "btn-primary" : "btn-outline"}`}
            style={{ flex: 1 }}
            onClick={() => { setLoginMode("staff"); setError(""); }}
          >
            أخصائي توظيف (رمز الدعوة)
          </button>
          <button
            type="button"
            className={`btn btn-sm ${loginMode === "admin" ? "btn-primary" : "btn-outline"}`}
            style={{ flex: 1 }}
            onClick={() => { setLoginMode("admin"); setError(""); }}
          >
            مدير الموارد البشرية
          </button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        {loginMode === "staff" ? (
          <form onSubmit={handleStaffSubmit}>
            <div className="field">
              <label className="label">اسم أخصائي التوظيف *</label>
              <input
                className="input"
                type="text"
                required
                minLength={2}
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                placeholder="مثال: سارة العتيبي"
              />
            </div>

            <div className="field">
              <label className="label">رمز الدعوة الخاص بالشركة *</label>
              <input
                className="input"
                type="text"
                required
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                placeholder="مثال: A1B2C3D4"
                dir="ltr"
              />
            </div>

            <button className="btn btn-primary" style={{ width: "100%", marginTop: 8 }} disabled={loading}>
              {loading ? "جاري التحقق..." : "دخول مباشرة برمز الدعوة"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleAdminSubmit}>
            <div className="field">
              <label className="label">البريد الإلكتروني</label>
              <input
                className="input"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                dir="ltr"
              />
            </div>

            <div className="field">
              <label className="label">كلمة المرور</label>
              <input
                className="input"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                dir="ltr"
              />
            </div>

            <button className="btn btn-primary" style={{ width: "100%", marginTop: 8 }} disabled={loading}>
              {loading ? "جاري الدخول..." : "تسجيل الدخول للإدارة"}
            </button>

            <p className="text-muted" style={{ textAlign: "center", marginTop: 18, marginBottom: 0, fontSize: 13 }}>
              هل اشتريت ترخيصاً جديداً لشركتك؟ <Link to="/signup">تفعيل حساب شركة مرخّصة</Link>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}

export function SignupPage({ onSuccess }: { onSuccess?: () => Promise<void> }) {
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
        if (typeof onSuccess === "function") {
          await onSuccess();
        }
        navigate("/onboarding");
      } catch {
        setInfo("تم إنشاء الحساب! يرجى تفعيل بريدك الإلكتروني عبر الرابط المرسل إليك ثم تسجيل الدخول لإدخال مفتاح الترخيص.");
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
          <h1 style={{ margin: "0 0 4px", fontSize: 22 }}>تفعيل حساب شركة مرخّصة</h1>
          <p className="text-muted" style={{ margin: 0 }}>يتطلب إتمام التفعيل إدخال مفتاح الترخيص المعتمد</p>
        </div>

        {error && <div className="alert alert-error">{error}</div>}
        {info && <div className="alert alert-success">{info}</div>}

        <div className="field">
          <label className="label">اسم مدير الموارد البشرية</label>
          <input className="input" type="text" required minLength={2} value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="الاسم الكامل" />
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
          {loading ? "جاري المتابعة..." : "التالي: إدخال بيانات الشركة والترخيص"}
        </button>

        <p className="text-muted" style={{ textAlign: "center", marginTop: 18, marginBottom: 0 }}>
          لديك حساب مفعّل بالفعل؟ <Link to="/login">تسجيل الدخول</Link>
        </p>
      </form>
    </div>
  );
}

export function OnboardingPage({ user, onComplete }: { user?: any; onComplete?: () => Promise<void> }) {
  const [companyName, setCompanyName] = useState("");
  const [licenseKey, setLicenseKey] = useState("");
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
        body: JSON.stringify({
          companyName: companyName.trim(),
          licenseKey: licenseKey.trim().toUpperCase(),
          name: name.trim(),
        }),
      });
      if (typeof onComplete === "function") {
        await onComplete();
      }
      navigate("/dashboard");
    } catch (err: any) {
      setError(err.message || "مفتاح الترخيص غير صحيح");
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
            <span>تفعيل ترخيص الشركة</span>
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={logoutIdentity}>خروج</button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label className="label">اسم مدير الحساب</label>
            <input className="input" type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="الاسم الكامل" />
          </div>

          <div className="field">
            <label className="label">اسم الشركة (كما هو مسجل في عقد الترخيص) *</label>
            <input className="input" type="text" required minLength={2} value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="مثال: شركة آفاق التقنية" />
          </div>

          <div className="field">
            <label className="label">مفتاح الترخيص (License Key) *</label>
            <input
              className="input"
              type="text"
              required
              value={licenseKey}
              onChange={(e) => setLicenseKey(e.target.value.toUpperCase())}
              placeholder="مثال: FARZ-A1B2C3D4E5"
              dir="ltr"
            />
          </div>

          <button className="btn btn-primary" style={{ width: "100%" }} disabled={loading}>
            {loading ? "جاري التحقق من الترخيص..." : "تفعيل النسخة وبدء العمل"}
          </button>
        </form>
      </div>
    </div>
  );
}

// بوابة مالك المنصة السرية لتوليد مفاتيح الترخيص للشركات المشترية (/license-admin)
export function LicenseAdminPage() {
  const [masterPassword, setMasterPassword] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [generatedKey, setGeneratedKey] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setGeneratedKey("");
    setLoading(true);
    try {
      const res = await apiFetch<{ licenseKey: string }>("/license/generate", {
        method: "POST",
        body: JSON.stringify({
          masterPassword: masterPassword.trim(),
          companyName: companyName.trim(),
        }),
      });
      setGeneratedKey(res.licenseKey);
    } catch (err: any) {
      setError(err.message || "تعذر توليد المفتاح");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
      <div className="card" style={{ maxWidth: 460, width: "100%", padding: 28 }}>
        <div style={{ textAlign: "center", marginBottom: 20 }}>
          <div className="brand-logo" style={{ width: 46, height: 46, fontSize: 22, margin: "0 auto 10px" }}>ف</div>
          <h1 style={{ margin: "0 0 4px", fontSize: 20 }}>إصدار ترخيص لشركة جديدة</h1>
          <p className="text-muted" style={{ margin: 0, fontSize: 13 }}>بوابة مالك المنصة لإصدار مفاتيح التفعيل للعملاء المشتركين</p>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        <form onSubmit={handleGenerate}>
          <div className="field">
            <label className="label">كلمة مرور مالك المنصة *</label>
            <input
              className="input"
              type="password"
              required
              value={masterPassword}
              onChange={(e) => setMasterPassword(e.target.value)}
              placeholder="••••••••"
              dir="ltr"
            />
          </div>

          <div className="field">
            <label className="label">اسم الشركة المشترية *</label>
            <input
              className="input"
              type="text"
              required
              minLength={2}
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="مثال: شركة الرواد للتجارة"
            />
          </div>

          <button className="btn btn-primary" style={{ width: "100%" }} disabled={loading}>
            {loading ? "جاري الإصدار..." : "توليد مفتاح الترخيص"}
          </button>
        </form>

        {generatedKey && (
          <div style={{ marginTop: 20, padding: 14, borderRadius: 10, background: "#f0fdf4", border: "1px solid #86efac" }}>
            <div style={{ fontSize: 13, color: "#166534", marginBottom: 6 }}>
              ✓ تم إصدار مفتاح الترخيص لـ <strong>{companyName}</strong>:
            </div>
            <div className="flex-gap">
              <input className="input" readOnly value={generatedKey} style={{ fontWeight: "bold", letterSpacing: 1 }} dir="ltr" />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => navigator.clipboard.writeText(generatedKey)}
              >
                نسخ
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
