// Preserve only a valid, internal conversation destination through admin login.
export function conversationReturnTo(value) {
  if (typeof value !== "string" || !value.startsWith("/admin/mensajes?")) return null;
  const url = new URL(value, "https://internal.invalid");
  if (url.origin !== "https://internal.invalid" || url.pathname !== "/admin/mensajes" || url.hash) return null;
  const channel = url.searchParams.get("channel");
  const contact = url.searchParams.get("contact");
  if (!["whatsapp", "instagram", "facebook"].includes(channel) || !contact || contact.length > 100 || /[\u0000-\u001f\u007f]/.test(contact)) return null;
  return "/admin/mensajes?" + new URLSearchParams({channel, contact}).toString();
}
export function adminLoginPath(pathname, search = "") {
  const destination = conversationReturnTo(pathname + search);
  return destination ? "/admin/login?" + new URLSearchParams({returnTo:destination}).toString() : "/admin/login";
}
