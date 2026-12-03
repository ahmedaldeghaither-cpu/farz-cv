import React, { useCallback, useEffect, useState } from "react";
import {
  ALL_NATIONALITIES,
  CANDIDATE_STATUSES,
  DEFAULT_WEIGHTS,
  NATIONALITIES,
  nationalityLabel,
  statusLabel,
  WEIGHT_LABELS,
  type Weights,
} from "../shared/constants";
import { apiFetch, logoutIdentity } from "./api";
import type { SessionData } from "./App";

function formatSaudiWhatsAppPhone(rawPhone: string): string {
  const digits = (rawPhone || "").replace(/\D/g, "");
  if (digits.startsWith("00966")) return digits.slice(2);
  if (digits.startsWith("966")) return digits;
  if (digits.startsWith("05") && digits.length === 10) return "966" + digits.slice(1);
  if (digits.startsWith("5") && digits.length === 9) return "966" + digits;
  return digits;
}

export default function DashboardLayout({
  session,
  onRefreshSession,
}: {
  session: SessionData;
  onRefreshSession: () => Promise<void>;
}) {
  const [tab, setTab] = useState<"jobs" | "create" | "company">("jobs");
  const [jobs, setJobs] = useState<any[]>([]);
  const [selectedJob, setSelectedJob] = useState<any>(null);
  const [candidates, setCandidates] = useState<any[]>([]);
  const [selectedCandidate, setSelectedCandidate] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState("");

  const loadJobs = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ jobs: any[] }>("/jobs");
      setJobs(data.jobs);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  const openJob = useCallback(async (job: any) => {
    setSelectedJob(job);
    setSelectedCandidate(null);
    const data = await apiFetch<{ candidates: any[] }>(`/jobs/${job.id}/candidates`);
    setCandidates(data.candidates);
  }, []);

  useEffect(() => {
    if (!selectedJob) return;
    const hasPending = candidates.some((c) => c.analysisStatus === "pending" || c.analysisStatus === "processing");
    if (!hasPending) return;
    const timer = setInterval(async () => {
      const data = await apiFetch<{ candidates: any[] }>(`/jobs/${selectedJob.id}/candidates`);
      setCandidates(data.candidates);
      if (selectedCandidate) {
        const updated = data.candidates.find((c) => c.id === selectedCandidate.id);
        if (updated) setSelectedCandidate(updated);
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [selectedJob, candidates, selectedCandidate]);

  function copyApplyLink(jobId: string) {
    const url = `${window.location.origin}/apply/${jobId}`;
    navigator.clipboard.writeText(url);
    setCopiedId(jobId);
    setTimeout(() => setCopiedId(""), 2500);
  }

  return (
    <div>
      <header className="navbar">
        <div className="brand">
          <div className="brand-logo">ف</div>
          <div>
            <div>فرز — {session.company?.name}</div>
            <div className="text-muted" style={{ fontSize: 12 }}>{session.user.email}</div>
          </div>
        </div>
        <div className="flex-gap">
          <button
            className={`btn btn-sm ${tab === "jobs" ? "btn-primary" : "btn-outline"}`}
            onClick={() => { setTab("jobs"); setSelectedJob(null); loadJobs(); }}
          >
            الوظائف ({jobs.length})
          </button>
          <button
            className={`btn btn-sm ${tab === "create" ? "btn-primary" : "btn-outline"}`}
            onClick={() => { setTab("create"); setSelectedJob(null); }}
          >
            + وظيفة جديدة
          </button>
          <button
            className={`btn btn-sm ${tab === "company" ? "btn-primary" : "btn-outline"}`}
            onClick={() => { setTab("company"); setSelectedJob(null); }}
          >
            إعدادات الشركة
          </button>
          <button className="btn btn-outline btn-sm" onClick={logoutIdentity}>خروج</button>
        </div>
      </header>

      <main className="container">
        {tab === "create" && (
          <CreateJobForm
            onCreated={() => {
              setTab("jobs");
              loadJobs();
            }}
          />
        )}

        {tab === "company" && (
          <CompanySettings onRefresh={onRefreshSession} />
        )}

        {tab === "jobs" && !selectedJob && (
          <div>
            <div className="flex-between" style={{ marginBottom: 16 }}>
              <h2 style={{ margin: 0 }}>الوظائف المطروحة</h2>
              <button className="btn btn-primary" onClick={() => setTab("create")}>+ طرح وظيفة جديدة</button>
            </div>

            {loading ? (
              <p className="text-muted">جاري تحميل الوظائف...</p>
            ) : jobs.length === 0 ? (
              <div className="card" style={{ textAlign: "center", padding: 40 }}>
                <h3 style={{ marginTop: 0 }}>لا توجد وظائف بعد</h3>
                <p className="text-muted">أنشئ أول وظيفة وشارك رابط التقديم مع المرشحين لفرزهم تلقائياً بالذكاء الاصطناعي.</p>
                <button className="btn btn-primary" onClick={() => setTab("create")}>إنشاء أول وظيفة</button>
              </div>
            ) : (
              <div className="grid-2">
                {jobs.map((job) => (
                  <div key={job.id} className="card">
                    <div className="flex-between" style={{ marginBottom: 8 }}>
                      <span className={`badge ${job.isOpen ? "badge-success" : "badge-neutral"}`}>
                        {job.isOpen ? "مفتوحة للتقديم" : "مغلقة"}
                      </span>
                      <span className="text-muted" style={{ fontSize: 13 }}>
                        المتقدمون: <strong>{job.stats?.total ?? 0}</strong>
                        {job.stats?.topScore != null && ` · أعلى تطابق: ${job.stats.topScore}%`}
                      </span>
                    </div>
                    <h3 style={{ margin: "0 0 8px" }}>{job.title}</h3>
                    <div className="flex-gap" style={{ marginBottom: 16 }}>
                      {(job.skills || []).slice(0, 5).map((s: string) => (
                        <span key={s} className="badge badge-primary">{s}</span>
                      ))}
                    </div>
                    <div className="flex-between" style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
                      <button className="btn btn-primary btn-sm" onClick={() => openJob(job)}>
                        عرض المتقدمين ({job.stats?.total ?? 0})
                      </button>
                      <button className="btn btn-outline btn-sm" onClick={() => copyApplyLink(job.id)}>
                        {copiedId === job.id ? "✓ تم نسخ الرابط" : "نسخ رابط التقديم"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "jobs" && selectedJob && (
          <JobCandidatesView
            job={selectedJob}
            companyName={session.company?.name || ""}
            candidates={candidates}
            selectedCandidate={selectedCandidate}
            onSelectCandidate={setSelectedCandidate}
            onBack={() => { setSelectedJob(null); loadJobs(); }}
            onRefreshCandidates={() => openJob(selectedJob)}
            onCopyLink={() => copyApplyLink(selectedJob.id)}
            copied={copiedId === selectedJob.id}
            onToggleOpen={async () => {
              const updated = await apiFetch<{ job: any }>(`/jobs/${selectedJob.id}`, {
                method: "PATCH",
                body: JSON.stringify({ isOpen: !selectedJob.isOpen }),
              });
              setSelectedJob(updated.job);
            }}
          />
        )}
      </main>
    </div>
  );
}

function CreateJobForm({ onCreated }: { onCreated: () => void }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [skillsText, setSkillsText] = useState("");
  const [minExperience, setMinExperience] = useState(2);
  const [education, setEducation] = useState("بكالوريوس");
  const [nationality, setNationality] = useState<string>(ALL_NATIONALITIES);
  const [nationalityMode, setNationalityMode] = useState<"preferred" | "strict">("preferred");
  const [weights, setWeights] = useState<Weights>({ ...DEFAULT_WEIGHTS });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const totalWeight = weights.skills + weights.experience + weights.education + weights.nationality;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const skills = skillsText.split(/[،,\n]/).map((s) => s.trim()).filter(Boolean);
    if (skills.length === 0) {
      setError("أضف مهارة واحدة على الأقل مفصولة بفاصلة");
      return;
    }
    if (totalWeight !== 100) {
      setError(`مجموع الأوزان النسبية يجب أن يساوي 100% (المجموع الحالي: ${totalWeight}%)`);
      return;
    }

    setSaving(true);
    try {
      await apiFetch("/jobs", {
        method: "POST",
        body: JSON.stringify({
          title,
          description,
          skills,
          minExperience,
          education,
          nationalities: [nationality],
          nationalityMode,
          weights,
        }),
      });
      onCreated();
    } catch (err: any) {
      setError(err.message || "تعذر حفظ الوظيفة");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="card" style={{ maxWidth: 740, margin: "0 auto" }} onSubmit={handleSubmit}>
      <h2 style={{ marginTop: 0 }}>طرح وظيفة جديدة</h2>
      {error && <div className="alert alert-error">{error}</div>}

      <div className="field">
        <label className="label">المسمى الوظيفي *</label>
        <input className="input" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="مثال: محاسب مالي أول / مطور برمجيات" />
      </div>

      <div className="field">
        <label className="label">الوصف الوظيفي والمسؤوليات * (20 حرفاً على الأقل)</label>
        <textarea className="textarea" rows={4} required minLength={20} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="اكتب مهام الوظيفة والمتطلبات الأساسية..." />
      </div>

      <div className="field">
        <label className="label">المهارات المطلوبة (افصل بينها بفاصلة) *</label>
        <input className="input" required value={skillsText} onChange={(e) => setSkillsText(e.target.value)} placeholder="مثال: Excel, التحليل المالي, إعداد الميزانيات, ERP" />
      </div>

      <div className="grid-2">
        <div className="field">
          <label className="label">الحد الأدنى لسنوات الخبرة</label>
          <input className="input" type="number" min={0} max={40} value={minExperience} onChange={(e) => setMinExperience(Number(e.target.value))} />
        </div>
        <div className="field">
          <label className="label">المؤهل العلمي المطلوب</label>
          <input className="input" value={education} onChange={(e) => setEducation(e.target.value)} placeholder="مثال: بكالوريوس محاسبة أو مالية" />
        </div>
      </div>

      <div className="grid-2">
        <div className="field">
          <label className="label">الجنسية المطلوبة</label>
          <select className="select" value={nationality} onChange={(e) => setNationality(e.target.value)}>
            <option value={ALL_NATIONALITIES}>جميع الجنسيات</option>
            {NATIONALITIES.map((n) => (
              <option key={n.code} value={n.code}>{n.label}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="label">طريقة التعامل مع شرط الجنسية</label>
          <select className="select" value={nationalityMode} onChange={(e) => setNationalityMode(e.target.value as any)}>
            <option value="preferred">تفضيل في النقاط فقط</option>
            <option value="strict">شرط إقصائي (استبعاد تلقائي لغير المطابق)</option>
          </select>
        </div>
      </div>

      <div className="field" style={{ background: "var(--bg)", padding: 14, borderRadius: 10 }}>
        <div className="flex-between" style={{ marginBottom: 10 }}>
          <span className="label" style={{ margin: 0 }}>توزيع أوزان التقييم (المجموع: {totalWeight}%)</span>
          {totalWeight !== 100 && <span className="badge badge-danger">يجب أن يكون المجموع 100%</span>}
        </div>
        <div className="grid-2">
          {(Object.keys(WEIGHT_LABELS) as (keyof Weights)[]).map((k) => (
            <div key={k} className="flex-between">
              <span style={{ fontSize: 14 }}>{WEIGHT_LABELS[k]} (%)</span>
              <input
                className="input"
                type="number"
                min={0}
                max={100}
                style={{ width: 90 }}
                value={weights[k]}
                onChange={(e) => setWeights({ ...weights, [k]: Number(e.target.value) })}
              />
            </div>
          ))}
        </div>
      </div>

      <button className="btn btn-primary" disabled={saving}>
        {saving ? "جاري الحفظ..." : "نشر الوظيفة"}
      </button>
    </form>
  );
}

function JobCandidatesView({
  job,
  companyName,
  candidates,
  selectedCandidate,
  onSelectCandidate,
  onBack,
  onRefreshCandidates,
  onCopyLink,
  copied,
  onToggleOpen,
}: any) {
  const [notes, setNotes] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);

  // حالة نافذة دعوة المقابلة عبر واتساب
  const [showInviteBox, setShowInviteBox] = useState(false);
  const [interviewDate, setInterviewDate] = useState("");
  const [interviewTime, setInterviewTime] = useState("");
  const [companyLocation, setCompanyLocation] = useState("");
  const [officeFloor, setOfficeFloor] = useState("");

  useEffect(() => {
    setNotes(selectedCandidate?.notes || "");
    setShowInviteBox(false);
  }, [selectedCandidate]);

  async function updateStatus(candidateId: string, status: string) {
    const res = await apiFetch<{ candidate: any }>(`/candidates/${candidateId}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
    onSelectCandidate(res.candidate);
    onRefreshCandidates();
  }

  async function saveNotes() {
    if (!selectedCandidate) return;
    setSavingNotes(true);
    try {
      const res = await apiFetch<{ candidate: any }>(`/candidates/${selectedCandidate.id}`, {
        method: "PATCH",
        body: JSON.stringify({ notes }),
      });
      onSelectCandidate(res.candidate);
      onRefreshCandidates();
    } finally {
      setSavingNotes(false);
    }
  }

  async function handleSendWhatsAppInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCandidate) return;

    const waPhone = formatSaudiWhatsAppPhone(selectedCandidate.phone);
    const orgTitle = companyName ? `شركة ${companyName}` : "الشركة";

    const messageLines = [
      `السلام عليكم ورحمة الله وبركاته الأستاذ/ة *${selectedCandidate.fullName}*،`,
      `تحية طيبة من فريق التوظيف في *${orgTitle}*.`,
      ``,
      `يسعدنا دعوتكم لحضور المقابلة الشخصية لوظيفة *(${job.title})* وفق التفاصيل التالية:`,
      `• *التاريخ:* ${interviewDate}`,
      `• *الوقت:* الساعة ${interviewTime}`,
      `• *مقر الشركة:* ${companyLocation}`,
      officeFloor.trim() ? `• *الدور / القاعة:* ${officeFloor.trim()}` : "",
      ``,
      `نرجو تأكيد الحضور بالرد على هذه الرسالة، مع تمنياتنا لكم بالتوفيق.`,
    ].filter(Boolean);

    const text = encodeURIComponent(messageLines.join("\n"));
    const waUrl = `https://wa.me/${waPhone}?text=${text}`;

    // فتح محادثة واتساب فوراً
    window.open(waUrl, "_blank", "noopener,noreferrer");

    // تحديث حالة المرشح إلى "مقابلة" وحفظ تفاصيل الموعد في الملاحظات تلقائياً
    const logEntry = `📅 تم إرسال دعوة مقابلة (واتساب): التاريخ ${interviewDate} | الساعة ${interviewTime} | المقر: ${companyLocation}${officeFloor.trim() ? ` | الدور: ${officeFloor.trim()}` : ""}`;
    const updatedNotes = notes ? `${notes}\n${logEntry}` : logEntry;

    try {
      const res = await apiFetch<{ candidate: any }>(`/candidates/${selectedCandidate.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "interview", notes: updatedNotes }),
      });
      setNotes(updatedNotes);
      onSelectCandidate(res.candidate);
      onRefreshCandidates();
      setShowInviteBox(false);
    } catch {
      // في حال فشل التحديث التلقائي يبقى رابط واتساب مفتوحاً بنجاح
    }
  }

  return (
    <div>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="flex-between">
          <div>
            <button className="btn btn-outline btn-sm" onClick={onBack} style={{ marginBottom: 8 }}>
              → العودة للوظائف
            </button>
            <h2 style={{ margin: 0 }}>{job.title}</h2>
          </div>
          <div className="flex-gap">
            <button className="btn btn-outline btn-sm" onClick={onCopyLink}>
              {copied ? "✓ تم نسخ رابط التقديم" : "نسخ رابط التقديم للمرشحين"}
            </button>
            <button className="btn btn-outline btn-sm" onClick={onToggleOpen}>
              {job.isOpen ? "إغلاق التقديم" : "إعادة فتح التقديم"}
            </button>
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: selectedCandidate ? "1fr 1.4fr" : "1fr", gap: 16 }}>
        <div className="card">
          <div className="flex-between" style={{ marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>المتقدمون ({candidates.length})</h3>
            <button className="btn btn-outline btn-sm" onClick={onRefreshCandidates}>تحديث</button>
          </div>

          {candidates.length === 0 ? (
            <p className="text-muted">لا يوجد متقدمون بعد. انسخ رابط التقديم وشاركه لاستقبال السير الذاتية.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {candidates.map((c: any) => (
                <div
                  key={c.id}
                  onClick={() => onSelectCandidate(c)}
                  style={{
                    padding: 14,
                    borderRadius: 10,
                    border: `1px solid ${selectedCandidate?.id === c.id ? "var(--primary)" : "var(--border)"}`,
                    background: selectedCandidate?.id === c.id ? "var(--primary-light)" : "#fff",
                    cursor: "pointer",
                  }}
                >
                  <div className="flex-between">
                    <strong>{c.fullName}</strong>
                    {c.analysisStatus === "done" ? (
                      <span className={`badge ${(c.matchScore ?? 0) >= 75 ? "badge-success" : (c.matchScore ?? 0) >= 50 ? "badge-warning" : "badge-danger"}`}>
                        التطابق: {c.matchScore}%
                      </span>
                    ) : c.analysisStatus === "failed" ? (
                      <span className="badge badge-danger">فشل التحليل</span>
                    ) : (
                      <span className="badge badge-warning">جاري الفرز بالذكاء الاصطناعي...</span>
                    )}
                  </div>
                  <div className="flex-between" style={{ marginTop: 6 }}>
                    <span className="text-muted" style={{ fontSize: 13 }}>
                      {nationalityLabel(c.nationality)} · {c.yearsExperience != null ? `${c.yearsExperience} سنوات خبرة` : c.currentTitle || "—"}
                    </span>
                    <span className="badge badge-neutral">{statusLabel(c.status)}</span>
                  </div>
                  {!c.meetsKnockout && (
                    <div style={{ marginTop: 6 }}>
                      <span className="badge badge-danger">غير مطابق للشرط الإقصائي</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {selectedCandidate && (
          <div className="card">
            <div className="flex-between" style={{ marginBottom: 12 }}>
              <div>
                <h2 style={{ margin: 0 }}>{selectedCandidate.fullName}</h2>
                <div className="text-muted" style={{ fontSize: 13 }}>
                  {selectedCandidate.email} · {selectedCandidate.phone} · {nationalityLabel(selectedCandidate.nationality)}
                </div>
              </div>
              <a className="btn btn-outline btn-sm" href={`/api/candidates/${selectedCandidate.id}/cv`} target="_blank" rel="noreferrer">
                تحميل السيرة الذاتية (PDF)
              </a>
            </div>

            <div className="flex-gap" style={{ marginBottom: 16, flexWrap: "wrap" }}>
              {CANDIDATE_STATUSES.map((st) => (
                <button
                  key={st.value}
                  className={`btn btn-sm ${selectedCandidate.status === st.value ? "btn-primary" : "btn-outline"}`}
                  onClick={() => updateStatus(selectedCandidate.id, st.value)}
                >
                  {st.label}
                </button>
              ))}
              <button
                className="btn btn-sm"
                style={{ background: "#16a34a", color: "#fff", border: "none" }}
                onClick={() => setShowInviteBox((prev) => !prev)}
              >
                📅 دعوة للمقابلة (واتساب)
              </button>
              <button
                className="btn btn-outline btn-sm"
                onClick={async () => {
                  await apiFetch(`/candidates/${selectedCandidate.id}/reanalyze`, { method: "POST" });
                  onRefreshCandidates();
                }}
              >
                إعادة التحليل
              </button>
            </div>

            {showInviteBox && (
              <form
                onSubmit={handleSendWhatsAppInvite}
                style={{
                  background: "#f0fdf4",
                  border: "1px solid #86efac",
                  padding: 16,
                  borderRadius: 10,
                  marginBottom: 16,
                }}
              >
                <div className="flex-between" style={{ marginBottom: 10 }}>
                  <strong style={{ color: "#15803d" }}>
                    إرسال رسالة دعوة مقابلة إلى جوال المرشح ({selectedCandidate.phone})
                  </strong>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => setShowInviteBox(false)}
                  >
                    إغلاق
                  </button>
                </div>

                <div className="grid-2">
                  <div className="field">
                    <label className="label">تاريخ المقابلة *</label>
                    <input
                      className="input"
                      type="date"
                      required
                      value={interviewDate}
                      onChange={(e) => setInterviewDate(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="label">الساعة / الوقت *</label>
                    <input
                      className="input"
                      required
                      placeholder="مثال: 10:30 صباحاً"
                      value={interviewTime}
                      onChange={(e) => setInterviewTime(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid-2">
                  <div className="field">
                    <label className="label">مقر الشركة / العنوان *</label>
                    <input
                      className="input"
                      required
                      placeholder="مثال: الرياض - حي العليا - طريق الملك فهد"
                      value={companyLocation}
                      onChange={(e) => setCompanyLocation(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="label">الدور / الطابق *</label>
                    <input
                      className="input"
                      required
                      placeholder="مثال: الدور الثالث - إدارة الموارد البشرية"
                      value={officeFloor}
                      onChange={(e) => setOfficeFloor(e.target.value)}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="btn btn-sm"
                  style={{ background: "#16a34a", color: "#fff", border: "none", marginTop: 4 }}
                >
                  ✓ فتح واتساب وإرسال الدعوة الآن
                </button>
              </form>
            )}

            {selectedCandidate.analysisStatus === "done" && (
              <div>
                <div style={{ background: "var(--bg)", padding: 14, borderRadius: 10, marginBottom: 16 }}>
                  <div className="flex-between" style={{ marginBottom: 8 }}>
                    <strong>نسبة التطابق الإجمالية: {selectedCandidate.matchScore}%</strong>
                    <span>{selectedCandidate.educationSummary}</span>
                  </div>
                  <p style={{ margin: 0, fontSize: 14 }}>{selectedCandidate.summary}</p>
                </div>

                {selectedCandidate.strengths?.length > 0 && (
                  <div style={{ marginBottom: 14 }}>
                    <strong>نقاط القوة:</strong>
                    <ul style={{ margin: "6px 0", paddingRight: 20 }}>
                      {selectedCandidate.strengths.map((s: string, i: number) => <li key={i}>{s}</li>)}
                    </ul>
                  </div>
                )}

                {selectedCandidate.redFlags?.length > 0 && (
                  <div style={{ marginBottom: 14 }}>
                    <strong style={{ color: "var(--danger)" }}>ملاحظات وتنبيهات:</strong>
                    <ul style={{ margin: "6px 0", paddingRight: 20, color: "var(--danger)" }}>
                      {selectedCandidate.redFlags.map((r: string, i: number) => <li key={i}>{r}</li>)}
                    </ul>
                  </div>
                )}

                {selectedCandidate.matchedSkills?.length > 0 && (
                  <div style={{ marginBottom: 12 }}>
                    <div className="text-muted" style={{ marginBottom: 4 }}>مهارات متوفرة:</div>
                    <div className="flex-gap">
                      {selectedCandidate.matchedSkills.map((s: string) => <span key={s} className="badge badge-success">{s}</span>)}
                    </div>
                  </div>
                )}

                {selectedCandidate.missingSkills?.length > 0 && (
                  <div style={{ marginBottom: 16 }}>
                    <div className="text-muted" style={{ marginBottom: 4 }}>مهارات مفقودة:</div>
                    <div className="flex-gap">
                      {selectedCandidate.missingSkills.map((s: string) => <span key={s} className="badge badge-danger">{s}</span>)}
                    </div>
                  </div>
                )}

                {selectedCandidate.interviewQuestions?.length > 0 && (
                  <div style={{ marginBottom: 16 }}>
                    <strong>أسئلة مقابلة مقترحة من الذكاء الاصطناعي:</strong>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
                      {selectedCandidate.interviewQuestions.map((q: any, i: number) => (
                        <div key={i} style={{ padding: 10, border: "1px solid var(--border)", borderRadius: 8 }}>
                          <div style={{ fontWeight: 600 }}>{q.question}</div>
                          <div className="text-muted" style={{ fontSize: 12 }}>الهدف: {q.purpose}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="field" style={{ borderTop: "1px solid var(--border)", paddingTop: 14 }}>
              <label className="label">ملاحظات فريق التوظيف</label>
              <textarea className="textarea" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="أضف ملاحظاتك حول المرشح..." />
              <button className="btn btn-primary btn-sm" style={{ marginTop: 8 }} onClick={saveNotes} disabled={savingNotes}>
                {savingNotes ? "جاري الحفظ..." : "حفظ الملاحظات"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function CompanySettings({ onRefresh }: { onRefresh: () => Promise<void> }) {
  const [data, setData] = useState<any>(null);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    apiFetch("/company").then((res) => {
      setData(res);
      setName(res.company?.name || "");
    });
  }, []);

  if (!data) return <p className="text-muted">جاري التحميل...</p>;

  return (
    <div className="card" style={{ maxWidth: 640, margin: "0 auto" }}>
      <h2 style={{ marginTop: 0 }}>إعدادات الشركة والفريق</h2>
      {msg && <div className="alert alert-success">{msg}</div>}

      <div className="field">
        <label className="label">اسم الشركة</label>
        <div className="flex-gap">
          <input className="input" style={{ flex: 1 }} value={name} onChange={(e) => setName(e.target.value)} disabled={data.role !== "owner"} />
          {data.role === "owner" && (
            <button
              className="btn btn-primary"
              onClick={async () => {
                await apiFetch("/company", { method: "PATCH", body: JSON.stringify({ name }) });
                await onRefresh();
                setMsg("تم تحديث اسم الشركة");
              }}
            >
              حفظ
            </button>
          )}
        </div>
      </div>

      <div className="field">
        <label className="label">رمز دعوة أعضاء الفريق</label>
        <div className="flex-gap">
          <input className="input" style={{ flex: 1 }} readOnly value={data.company?.inviteCode || ""} dir="ltr" />
          <button
            className="btn btn-outline"
            onClick={() => {
              navigator.clipboard.writeText(data.company?.inviteCode || "");
              setMsg("تم نسخ رمز الدعوة");
            }}
          >
            نسخ الرمز
          </button>
        </div>
      </div>

      <h3 style={{ marginTop: 24 }}>أعضاء الفريق ({data.members?.length || 0})</h3>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {(data.members || []).map((m: any) => (
          <div key={m.email} className="flex-between" style={{ padding: 10, border: "1px solid var(--border)", borderRadius: 8 }}>
            <div>
              <strong>{m.name || m.email}</strong>
              <div className="text-muted" style={{ fontSize: 12 }}>{m.email}</div>
            </div>
            <span className="badge badge-primary">{m.role === "owner" ? "مالك الحساب" : "عضو"}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
