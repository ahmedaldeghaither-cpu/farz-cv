import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { MAX_CV_BYTES, NATIONALITIES } from "../shared/constants";
import { apiFetch } from "./api";

export default function ApplyPage() {
  const { jobId } = useParams();
  const [job, setJob] = useState<any>(null);
  const [loadError, setLoadError] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [nationality, setNationality] = useState("SA");
  const [file, setFile] = useState<File | null>(null);
  const [website, setWebsite] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!jobId) return;
    apiFetch<{ job: any }>(`/public/jobs/${jobId}`)
      .then((res) => setJob(res.job))
      .catch((err) => setLoadError(err.message || "الوظيفة غير موجودة"));
  }, [jobId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError("");
    if (!file) {
      setSubmitError("يرجى إرفاق السيرة الذاتية بصيغة PDF");
      return;
    }
    if (file.size > MAX_CV_BYTES) {
      setSubmitError("حجم الملف يتجاوز 4 ميجابايت");
      return;
    }

    const form = new FormData();
    form.set("fullName", fullName.trim());
    form.set("email", email.trim());
    form.set("phone", phone.trim());
    form.set("nationality", nationality);
    form.set("cv", file);
    if (website) form.set("website", website);

    setSubmitting(true);
    try {
      await apiFetch(`/public/jobs/${jobId}/apply`, { method: "POST", body: form });
      setDone(true);
    } catch (err: any) {
      setSubmitError(err.message || "تعذر إرسال الطلب");
    } finally {
      setSubmitting(false);
    }
  }

  if (loadError) {
    return (
      <div className="container" style={{ maxWidth: 640, paddingTop: 60 }}>
        <div className="card" style={{ textAlign: "center", padding: 36 }}>
          <h2 style={{ marginTop: 0 }}>{loadError}</h2>
          <p className="text-muted">تأكد من صحة رابط التقديم أو تواصل مع جهة التوظيف.</p>
        </div>
      </div>
    );
  }

  if (!job) {
    return (
      <div className="container" style={{ maxWidth: 640, paddingTop: 60, textAlign: "center" }}>
        <p className="text-muted">جاري تحميل تفاصيل الوظيفة...</p>
      </div>
    );
  }

  return (
    <div className="container" style={{ maxWidth: 720, paddingTop: 32, paddingBottom: 48 }}>
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="flex-between" style={{ marginBottom: 10 }}>
          <span className="badge badge-primary">{job.companyName}</span>
          <span className={`badge ${job.isOpen ? "badge-success" : "badge-danger"}`}>
            {job.isOpen ? "متاح للتقديم" : "التقديم مغلق"}
          </span>
        </div>
        <h1 style={{ margin: "0 0 12px", fontSize: 26 }}>{job.title}</h1>
        <p style={{ whiteSpace: "pre-line", marginTop: 0 }}>{job.description}</p>

        <div className="flex-gap" style={{ marginTop: 14 }}>
          {job.minExperience > 0 && (
            <span className="badge badge-neutral">الخبرة المطلوبة: {job.minExperience} سنوات+</span>
          )}
          {job.education && <span className="badge badge-neutral">المؤهل: {job.education}</span>}
        </div>

        {Array.isArray(job.skills) && job.skills.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <div className="text-muted" style={{ marginBottom: 6 }}>المهارات المطلوبة:</div>
            <div className="flex-gap">
              {job.skills.map((s: string) => (
                <span key={s} className="badge badge-primary">{s}</span>
              ))}
            </div>
          </div>
        )}
      </div>

      {!job.isOpen ? (
        <div className="alert alert-error">عذراً، تم إغلاق التقديم على هذه الوظيفة من قِبل الشركة.</div>
      ) : done ? (
        <div className="card" style={{ textAlign: "center", padding: 36 }}>
          <div className="brand-logo" style={{ width: 52, height: 52, fontSize: 24, margin: "0 auto 12px" }}>✓</div>
          <h2 style={{ margin: "0 0 8px" }}>تم استلام طلبك بنجاح!</h2>
          <p className="text-muted" style={{ margin: 0 }}>
            شكراً لتقديمك على وظيفة <strong>{job.title}</strong> لدى <strong>{job.companyName}</strong>. يتم الآن تحليل سيرتك الذاتية ومراجعتها من قِبل فريق التوظيف.
          </p>
        </div>
      ) : (
        <form className="card" onSubmit={handleSubmit}>
          <h2 style={{ marginTop: 0, fontSize: 20 }}>نموذج التقديم على الوظيفة</h2>
          {submitError && <div className="alert alert-error">{submitError}</div>}

          <div style={{ display: "none" }}>
            <input value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" />
          </div>

          <div className="grid-2">
            <div className="field">
              <label className="label">الاسم الكامل *</label>
              <input className="input" required minLength={3} value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="الاسم الثلاثي" />
            </div>
            <div className="field">
              <label className="label">الجنسية *</label>
              <select className="select" value={nationality} onChange={(e) => setNationality(e.target.value)}>
                {NATIONALITIES.map((n) => (
                  <option key={n.code} value={n.code}>{n.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid-2">
            <div className="field">
              <label className="label">البريد الإلكتروني *</label>
              <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" dir="ltr" />
            </div>
            <div className="field">
              <label className="label">رقم الجوال *</label>
              <input className="input" type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="05XXXXXXXX" dir="ltr" />
            </div>
          </div>

          <div className="field">
            <label className="label">السيرة الذاتية (PDF فقط — بحد أقصى 4 ميجابايت) *</label>
            <input
              className="input"
              type="file"
              accept="application/pdf,.pdf"
              required
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
          </div>

          <button className="btn btn-primary" style={{ width: "100%" }} disabled={submitting}>
            {submitting ? "جاري رفع السيرة الذاتية وإرسال الطلب..." : "إرسال طلب التوظيف"}
          </button>
        </form>
      )}
    </div>
  );
}