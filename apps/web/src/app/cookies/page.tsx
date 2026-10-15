import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal-page";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: "Cookies" };

export default function CookiesPage() {
  return (
    <LegalPage title="Cookies et stockage local">
      <p>
        {SITE_NAME} n&apos;utilise <strong>aucun cookie publicitaire, de mesure d&apos;audience ou de réseau social</strong>, et
        aucun traceur tiers. Les seuls éléments déposés sur votre appareil sont strictement nécessaires au
        fonctionnement du service : conformément à l&apos;article 82 de la loi Informatique et Libertés et aux
        recommandations de la CNIL, ils sont dispensés de consentement. C&apos;est pourquoi aucun bandeau de cookies ne vous
        est présenté.
      </p>

      <h2>Ce qui est déposé</h2>
      <table>
        <thead>
          <tr>
            <th>Nom</th>
            <th>Type</th>
            <th>Finalité</th>
            <th>Durée</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>better-auth.session_token (préfixé « __Secure- » en HTTPS)</td>
            <td>Cookie</td>
            <td>Maintenir votre connexion à votre compte.</td>
            <td>7 jours, prolongée lorsque vous utilisez le site</td>
          </tr>
          <tr>
            <td>Cookies techniques de connexion Discord / Google</td>
            <td>Cookie</td>
            <td>Sécuriser la connexion via un compte externe (uniquement si vous choisissez ce mode).</td>
            <td>Quelques minutes</td>
          </tr>
          <tr>
            <td>duel-arena:devices</td>
            <td>Stockage local du navigateur</td>
            <td>Retenir la caméra et le micro que vous avez choisis.</td>
            <td>Jusqu&apos;à ce que vous l&apos;effaciez</td>
          </tr>
        </tbody>
      </table>

      <h2>Comment les supprimer</h2>
      <p>
        Vous pouvez effacer cookies et stockage local depuis les réglages de votre navigateur. Vous serez alors
        déconnecté et devrez choisir à nouveau votre caméra et votre micro.
      </p>
      <p>
        Si des outils de mesure d&apos;audience étaient ajoutés un jour, votre consentement serait demandé au préalable et
        cette page mise à jour. Pour en savoir plus sur vos données, consultez la{" "}
        <Link href="/confidentialite">politique de confidentialité</Link>.
      </p>
    </LegalPage>
  );
}
