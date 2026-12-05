async function resolveIdentityUser(req: Request) {
  const user = await getUser();
  if (user) return user;

  const auth = req.headers.get("authorization") || "";
  if (auth.startsWith("Bearer ")) {
    const token = auth.slice(7).trim();
    if (token) {
      const origin = new URL(req.url).origin;
      const res = await fetch(`${origin}/.netlify/identity/user`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        return {
          id: data.id,
          email: data.email,
          name: data.user_metadata?.full_name || data.email,
        };
      }
    }
  }
  return null;
}
