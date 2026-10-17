import { AVATAR_UPLOAD_MAX_BYTES, processAvatar, saveAvatar } from "@/lib/avatars";
import { getSession } from "@/lib/session";

/**
 * Envoi d'une photo de profil : fichier d'origine + zone de recadrage choisie dans le navigateur.
 * Réponse : `{ ok: true }` ou `{ ok: false, error: "UNAUTHORIZED" | "INVALID" | "TOO_BIG" }`.
 */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session?.user.username) return Response.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });

  const form = await request.formData().catch(() => null);
  const file = form?.get("avatar");
  if (!(file instanceof File) || file.size === 0) return Response.json({ ok: false, error: "INVALID" }, { status: 400 });
  if (file.size > AVATAR_UPLOAD_MAX_BYTES) return Response.json({ ok: false, error: "TOO_BIG" }, { status: 413 });

  const crop = {
    x: Number(form!.get("x")),
    y: Number(form!.get("y")),
    size: Number(form!.get("size")),
  };
  const result = await processAvatar(new Uint8Array(await file.arrayBuffer()), crop);
  if (!result.ok) return Response.json(result, { status: result.error === "TOO_BIG" ? 413 : 400 });
  await saveAvatar(session.user.id, result.data, result.mimeType);
  return Response.json({ ok: true });
}
