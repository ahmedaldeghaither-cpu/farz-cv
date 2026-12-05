import React, { useCallback, useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { apiFetch } from "./api";
import ApplyPage from "./ApplyPage";
import {
  LicenseAdminPage,
  LoginPage,
  OnboardingPage,
  SignupPage,
} from "./AuthPages";
import DashboardLayout from "./DashboardLayout";

export interface SessionData {
  authenticated: boolean;
  user?: {
    id: string;
    email: string;
    name?: string;
  } | null;
  company?: {
    id: string;
    name: string;
    inviteCode?: string;
  } | null;
  member?: {
    userId?: string;
    role: "owner" | "member" | string;
    name?: string | null;
  } | null;
}

export default function App() {
  const [session, setSession] = useState<SessionData | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    try {
      const data = await apiFetch<{ user: any; member: any; company: any }>("/me");
      setSession({
        authenticated: Boolean(data?.user),
        user: data?.user ?? null,
        member: data?.member ?? null,
        company: data?.company ?? null,
      });
    } catch {
      setSession({ authenticated: false, user: null, company: null, member: null });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  return (
    <Routes>
      {/* 1. بوابة مالك المنصة السرية لإصدار التراخيص */}
      <Route path="/license-admin" element={<LicenseAdminPage />} />

      {/* 2. صفحة التقديم العامة للمرشحين */}
      <Route path="/apply/:jobId" element={<ApplyPage />} />

      {/* 3. تسجيل الدخول */}
      <Route
        path="/login"
        element={
          loading ? (
            <div style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
              <p className="text-muted">جاري التحميل...</p>
            </div>
          ) : session?.authenticated && session?.company ? (
            <Navigate to="/dashboard" replace />
          ) : session?.authenticated && !session?.company ? (
            <Navigate to="/onboarding" replace />
          ) : (
            <LoginPage onSuccess={refreshSession} />
          )
        }
      />

      {/* 4. تفعيل حساب شركة جديدة */}
      <Route
        path="/signup"
        element={
          loading ? (
            <div style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
              <p className="text-muted">جاري التحميل...</p>
            </div>
          ) : session?.authenticated && session?.company ? (
            <Navigate to="/dashboard" replace />
          ) : (
            <SignupPage onSuccess={refreshSession} />
          )
        }
      />

      {/* 5. إدخال مفتاح الترخيص وإعداد الشركة */}
      <Route
        path="/onboarding"
        element={
          loading ? (
            <div style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
              <p className="text-muted">جاري التحميل...</p>
            </div>
          ) : !session?.authenticated ? (
            <Navigate to="/login" replace />
          ) : session?.company ? (
            <Navigate to="/dashboard" replace />
          ) : (
            <OnboardingPage user={session.user} onComplete={refreshSession} />
          )
        }
      />

      {/* 6. لوحة التحكم الرئيسية */}
      <Route
        path="/dashboard/*"
        element={
          loading ? (
            <div style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
              <p className="text-muted">جاري تحميل لوحة التحكم...</p>
            </div>
          ) : !session?.authenticated ? (
            <Navigate to="/login" replace />
          ) : !session?.company ? (
            <Navigate to="/onboarding" replace />
          ) : (
            <DashboardLayout session={session} onRefreshSession={refreshSession} />
          )
        }
      />

      {/* أي مسار آخر يوجه إلى لوحة التحكم أو تسجيل الدخول */}
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
