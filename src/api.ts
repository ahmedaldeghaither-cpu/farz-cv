export async function apiFetch<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`/api${path}`, {
    ...init,
    headers,
    credentials: "include",
  });

  const isJson = res.headers.get("content-type")?.includes("application/json");
  const data = isJson ? await res.json() : null;

  if (!res.ok) {
    throw new Error(data?.error || `خطأ في الطلب (${res.status})`);
  }
  return data as T;
}

export async function loginWithIdentity(email: string, password: string) {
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
  document.cookie = `nf_jwt=${data.access_token}; path=/; max-age=${data.expires_in || 3600}; SameSite=Lax`;
  return data;
}

export async function signupWithIdentity(email: string, password: string, fullName: string) {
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
  document.cookie = "nf_jwt=; path=/; max-age=0";
  window.location.href = "/login";
}