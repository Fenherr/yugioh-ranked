import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal-page";
import { CONTACT_EMAIL, HOST, SITE_URL } from "@/lib/legal";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: "Mentions légales" };

export default function MentionsLegalesPage() {
  return (
    <LegalPage title="Mentions légales">
      <h2>Éditeur du site</h2>
      <p>
        Le site <strong>{SITE_NAME}</strong> ({SITE_URL}) est un site personnel et non commercial, édité par un
        particulier. Conformément à l&apos;article 6, III, 2 de la loi n° 2004-575 du 21 juin 2004 pour la confiance dans
        l&apos;économie numérique (LCEN), l&apos;éditeur a choisi de ne pas rendre publiques ses coordonnées personnelles :
        celles-ci ont été communiquées à l&apos;hébergeur, qui les tient à la disposition des autorités judiciaires.
      </p>
      <p>
        Contact : <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        <br />
        Directeur de la publication : l&apos;éditeur du site, joignable à la même adresse.
      </p>

      <h2>Hébergeur</h2>
      <p>
        <strong>{HOST.name}</strong>
        <br />
        {HOST.address}
        <br />
        Site : <a href={HOST.website}>{HOST.website.replace("https://", "")}</a>
      </p>

      <h2>Propriété intellectuelle</h2>
      <p>
        {SITE_NAME} est un site de fans indépendant. Il n&apos;est ni affilié, ni approuvé, ni sponsorisé par Konami. Yu-Gi-Oh!
        et les noms, marques et visuels associés sont la propriété de leurs détenteurs respectifs (Konami Digital
        Entertainment, Studio Dice, Kazuki Takahashi). Le site n&apos;héberge aucune image de carte : les joueurs utilisent
        leurs propres cartes physiques, filmées par leur webcam.
      </p>
      <p>
        {SITE_NAME} est un contenu de fans non officiel autorisé par la Politique sur le contenu de fans de Wizards of the
        Coast. Il n&apos;est ni approuvé ni soutenu par Wizards. Certaines parties des matériaux utilisés sont la propriété de
        Wizards of the Coast. ©Wizards of the Coast LLC. Magic: The Gathering et Commander sont des marques de Wizards of the
        Coast LLC.
      </p>
      <p>
        La structure du site, ses textes et son code sont la propriété de l&apos;éditeur. Toute reproduction sans
        autorisation est interdite.
      </p>

      <h2>Données personnelles et cookies</h2>
      <p>
        Le traitement de vos données est décrit dans la <Link href="/confidentialite">politique de confidentialité</Link>,
        et l&apos;usage des cookies dans la page <Link href="/cookies">Cookies</Link>. L&apos;utilisation du site est régie par
        les <Link href="/cgu">conditions générales d&apos;utilisation</Link>.
      </p>
    </LegalPage>
  );
}
