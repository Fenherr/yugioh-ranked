import "server-only";
import { Resend } from "resend";
import { SITE_NAME } from "./site";

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;

type Email = { to: string; subject: string; text: string; html: string };

// Sans clé Resend (dev), le mail est simplement affiché dans la console du serveur.
export async function sendEmail({ to, subject, text, html }: Email) {
  if (!resend) {
    console.info(`\n📧 [email non envoyé — RESEND_API_KEY absent]\nÀ : ${to}\nObjet : ${subject}\n${text}\n`);
    return;
  }
  const { error } = await resend.emails.send({
    from: process.env.EMAIL_FROM ?? `${SITE_NAME} <noreply@example.com>`,
    to,
    subject,
    text,
    html,
  });
  if (error) console.error("Échec d'envoi d'email", error);
}

export function linkEmail(title: string, intro: string, label: string, url: string) {
  return {
    text: `${intro}\n\n${url}`,
    html: `<div style="font-family:sans-serif;max-width:480px;margin:auto">
  <h2>${title}</h2><p>${intro}</p>
  <p><a href="${url}" style="display:inline-block;padding:10px 18px;background:#e8b84a;color:#1a1408;border-radius:8px;text-decoration:none;font-weight:600">${label}</a></p>
  <p style="color:#888;font-size:12px">Si vous n'êtes pas à l'origine de cette demande, ignorez cet email.</p>
</div>`,
  };
}
