import React, { useCallback, useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { apiFetch } from "./api";
import { LicenseGeneratorPage, LoginPage, OnboardingPage, SignupPage } from "./AuthPages";
import DashboardLayout from "./DashboardLayout";
import ApplyPage from "./ApplyPage";

export interface SessionData {
  user: { id: string; email: string; name?: string };
  member: { userId: string; companyId: string; role: string; name?: string } | null;
  company: { id: string; name: string; inviteCode: string } | null;
}

export default function App() {
  const [session, setSession] = useState<SessionData | null | undefined>(undefined);

  const loadSession = useCallback(async () => {
    try {
      const data = await apiFetch<SessionData>("/me");
      setSession(data);
    } catch {
      setSession(null);
    }
  }, []);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  if (session === undefined) {
    return (
      <div style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
        <p className="text-muted">جاري تحميل النظام...</p>
      </div>
    );
  }

  return (
    <Routes>
      {/* بوابة التقديم العامة للمرشحين */}
      <Route path="/apply/:jobId" element={<ApplyPage />} />

      {/* بوابة مالك المنصة لإصدار مفاتيح الترخيص للشركات المشترية */}
      <Route path="/license-admin" element={<LicenseGeneratorPage />} />

      {/* صفحات المصادقة */}
      <Route
        path="/login"
        element={session ? <Navigate to="/dashboard" replace /> : <LoginPage onSuccess={loadSession} />}
      />
      <Route
        path="/signup"
        element={session ? <Navigate to="/dashboard" replace /> : <SignupPage onSuccess={loadSession} />}
      />
      <Route
        path="/onboarding"
        element={
          !session ? (
            <Navigate to="/login" replace />
          ) : session.company ? (
            <Navigate to="/dashboard" replace />
          ) : (
            <OnboardingPage user={session.user} onComplete={loadSession} />
          )
        }
      />

      {/* لوحة تحكم الشركة */}
      <Route
        path="/dashboard/*"
        element={
          !session ? (
            <Navigate to="/login" replace />
          ) : !session.company ? (
            <Navigate to="/onboarding" replace />
          ) : (
            <DashboardLayout session={session} onRefreshSession={loadSession} />
          )
        }
      />

      {/* التوجيه الافتراضي */}
      <Route path="*" element={<Navigate to={session ? "/dashboard" : "/login"} replace />} />
    </Routes>
  );
}
