export function download(filename: string, text: string, mime: string) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function slug(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "turni";
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export async function shareOrCopy(title: string, url: string): Promise<"shared" | "copied" | "none"> {
  if (navigator.share) {
    try { await navigator.share({ title, url }); return "shared"; } catch { /* annullato */ }
  }
  return (await copyText(url)) ? "copied" : "none";
}

export function appUrl(hashPath: string): string {
  return `${location.origin}${location.pathname}#${hashPath}`;
}
