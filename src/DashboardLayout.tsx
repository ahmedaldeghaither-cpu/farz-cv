function CompanySettings({ onRefresh }: { onRefresh: () => Promise<void> }) {
  const [data, setData] = useState<any>(null);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const loadCompany = useCallback(() => {
    apiFetch("/company").then((res) => {
      setData(res);
      setName(res.company?.name || "");
    });
  }, []);

  useEffect(() => {
    loadCompany();
  }, [loadCompany]);

  if (!data) return <p className="text-muted">جاري التحميل...</p>;

  const isOwner = data.role === "owner";
  const inviteCode = data.company?.inviteCode || "";
  const directStaffLink = `${window.location.origin}/login?code=${inviteCode}`;

  async function handleRegenerateInvite() {
    if (!window.confirm("سيتم تغيير رمز الدعوة وإيقاف الرمز القديم فوراً. هل تريد المتابعة؟")) return;
    setBusy(true);
    setError("");
    try {
      const res = await apiFetch<{ company: any }>("/company", {
        method: "PATCH",
        body: JSON.stringify({ regenerateInvite: true }),
      });
      setData((prev: any) => ({ ...prev, company: res.company }));
      await onRefresh();
      setMsg("✓ تم تغيير رمز الدعوة وإبطال الرمز السابق بنجاح");
    } catch (err: any) {
      setError(err.message || "تعذر تغيير رمز الدعوة");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveMember(targetUserId: string, memberName: string) {
    if (!window.confirm(`هل أنت متأكد من حذف (${memberName}) وسحب صلاحية دخوله فوراً؟`)) return;
    setBusy(true);
    setError("");
    try {
      await apiFetch(`/company/members/${encodeURIComponent(targetUserId)}`, {
        method: "DELETE",
      });
      loadCompany();
      setMsg(`✓ تم حذف (${memberName}) وإلغاء صلاحيته`);
    } catch (err: any) {
      setError(err.message || "تعذر حذف الموظف");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ maxWidth: 680, margin: "0 auto" }}>
      <h2 style={{ marginTop: 0 }}>إعدادات الشركة وفريق التوظيف</h2>
      {msg && <div className="alert alert-success">{msg}</div>}
      {error && <div className="alert alert-error">{error}</div>}

      <div className="field">
        <label className="label">اسم الشركة</label>
        <div className="flex-gap">
          <input className="input" style={{ flex: 1 }} value={name} onChange={(e) => setName(e.target.value)} disabled={!isOwner} />
          {isOwner && (
            <button
              className="btn btn-primary"
              disabled={busy}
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

      {isOwner && (
        <div className="field" style={{ background: "var(--bg)", padding: 14, borderRadius: 10 }}>
          <label className="label">رمز دعوة أخصائيي التوظيف (بدون الحاجة لإيميل أو كلمة مرور)</label>
          <div className="flex-gap" style={{ flexWrap: "wrap" }}>
            <input className="input" style={{ flex: 1, minWidth: 160, fontWeight: "bold" }} readOnly value={inviteCode} dir="ltr" />
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                navigator.clipboard.writeText(inviteCode);
                setMsg("✓ تم نسخ رمز الدعوة");
              }}
            >
              نسخ الرمز
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                navigator.clipboard.writeText(directStaffLink);
                setMsg("✓ تم نسخ رابط الدخول المباشر للموظف");
              }}
            >
              نسخ رابط الدخول للموظف
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{ color: "var(--danger)", borderColor: "var(--danger)" }}
              disabled={busy}
              onClick={handleRegenerateInvite}
            >
              🔄 تغيير رمز الدعوة
            </button>
          </div>
          <div className="text-muted" style={{ fontSize: 12, marginTop: 8 }}>
            أرسل رابط الدخول أو الرمز لأخصائي التوظيف ليدخل باسمه فقط، وعند مغادرته اضغط «تغيير رمز الدعوة» أو احذف اسمه أدناه لإلغاء دخوله فوراً.
          </div>
        </div>
      )}

      <h3 style={{ marginTop: 24 }}>أعضاء فريق التوظيف ({data.members?.length || 0})</h3>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {(data.members || []).map((m: any) => (
          <div key={m.userId || m.email} className="flex-between" style={{ padding: 12, border: "1px solid var(--border)", borderRadius: 8 }}>
            <div>
              <strong>{m.name || m.email}</strong>
              <div className="text-muted" style={{ fontSize: 12 }}>{m.email}</div>
            </div>
            <div className="flex-gap">
              <span className="badge badge-primary">{m.role === "owner" ? "مدير الموارد البشرية (المالك)" : "أخصائي توظيف"}</span>
              {isOwner && m.role !== "owner" && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  style={{ color: "var(--danger)", borderColor: "var(--danger)" }}
                  disabled={busy}
                  onClick={() => handleRemoveMember(m.userId, m.name || m.email)}
                >
                  حذف الموظف
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
