const STAFF_TOKEN_KEY = "farz_staff_token";
const ADMIN_TOKEN_KEY = "farz_admin_token";

export function getStaffToken(): string | null {
  try {
    return localStorage.getItem(STAFF_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStaffToken(token: string | null) {
  try {
    if (token) localStorage.setItem(STAFF_TOKEN_KEY, token);
    else localStorage.removeItem(STAFF_TOKEN_KEY);
  } catch {
    // ignore
  }
}

export function getAdminToken(): string | null {
  try {
    return localStorage.getItem(ADMIN_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAdminToken(token: string | null) {
  try {
    if (token) localStorage.setItem(ADMIN_TOKEN_KEY, token);
    else localStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch {
    // ignore
  }
}

export async function apiFetch<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const staffToken = getStaffToken();
  const adminToken = getAdminToken();

  if (staffToken) {
    headers.set("x-staff-token", staffToken);
  } else if (adminToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${adminToken}`);
  }

  const res = await fetch(`/api${path}`, {
    ...init,
    headers,
    credentials: "include",
  });

  const isJson = res.headers.get("content-type")?.includes("application/json");
  const data = isJson ? await res.json() : null;

  if (!res.ok) {
    if (res.status === 401 && staffToken) {
      setStaffToken(null);
      if (window.location.pathname.startsWith("/dashboard")) {
        window.location.href = "/login?revoked=1";
      }
    }
    throw new Error(data?.error || `خطأ في الطلب (${res.status})`);
  }
  return data as T;
}

export async function loginWithStaffCode(name: string, inviteCode: string) {
  setAdminToken(null);
  const data = await apiFetch<{ staffToken: string; company: any; name: string }>("/staff-login", {
    method: "POST",
    body: JSON.stringify({ name, inviteCode }),
  });
  setStaffToken(data.staffToken);
  return data;
}

export async function loginWithIdentity(email: string, password: string) {
  setStaffToken(null);
  const form = new URLSearchParams();
  form.set("grant_type", "password");
  form.set("username", email);
  form.set("password", password);

  const res = await fetch("/.netlify/identity/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error_description || data?.msg || "بيانات الدخول غير صحيحة");
  }
  setAdminToken(data.access_token);
  document.cookie = `nf_jwt=${data.access_token}; path=/; max-age=${data.expires_in || 3600}; SameSite=Lax`;
  return data;
}

export async function signupWithIdentity(email: string, password: string, fullName: string) {
  setStaffToken(null);
  const res = await fetch("/.netlify/identity/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password,
      data: { full_name: fullName },
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.msg || data?.error_description || "تعذر إنشاء الحساب");
  }
  return data;
}

export function logoutIdentity() {
  setStaffToken(null);
  setAdminToken(null);
  document.cookie = "nf_jwt=; path=/; max-age=0";
  window.location.href = "/login";
}
