import React, { useState, useEffect } from "react";
import {
  LoginPage,
  SignupPage,
  OnboardingPage,
  LicenseAdminPage,
} from "./AuthPages";
import DashboardApp from "./DashboardLayout";
import ApplyPage from "./ApplyPage";

export default function App() {
  const [pathname, setPathname] = useState<string>(window.location.pathname);

  useEffect(() => {
    const handlePopState = () => {
      setPathname(window.location.pathname);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  // 1. بوابة مالك المنصة السرية لإصدار التراخيص (تعمل مباشرة دون اشتراط تسجيل دخول)
  if (pathname === "/license-admin" || pathname === "/license-admin/") {
    return <LicenseAdminPage />;
  }

  // 2. صفحة التقديم العامة للمرشحين
  if (pathname.startsWith("/apply")) {
    return <ApplyPage />;
  }

  // 3. التحقق من الجلسة الحالية للمستخدم
  const token = localStorage.getItem("farz_token");
  const companyId = localStorage.getItem("farz_company_id");

  // 4. صفحات المصادقة والتفعيل
  if (pathname === "/signup") {
    if (token && companyId) {
      window.history.replaceState({}, "", "/dashboard");
      return <DashboardApp />;
    }
    return <SignupPage />;
  }

  if (pathname === "/onboarding") {
    if (!token) {
      window.history.replaceState({}, "", "/login");
      return <LoginPage />;
    }
    if (companyId) {
      window.history.replaceState({}, "", "/dashboard");
      return <DashboardApp />;
    }
    return <OnboardingPage />;
  }

  if (pathname === "/login") {
    if (token && companyId) {
      window.history.replaceState({}, "", "/dashboard");
      return <DashboardApp />;
    }
    if (token && !companyId) {
      window.history.replaceState({}, "", "/onboarding");
      return <OnboardingPage />;
    }
    return <LoginPage />;
  }

  // 5. لوحة التحكم الرئيسية أو أي مسار آخر
  if (!token) {
    if (pathname !== "/login") {
      window.history.replaceState({}, "", "/login");
    }
    return <LoginPage />;
  }

  if (!companyId) {
    if (pathname !== "/onboarding") {
      window.history.replaceState({}, "", "/onboarding");
    }
    return <OnboardingPage />;
  }

  return <DashboardApp />;
}
