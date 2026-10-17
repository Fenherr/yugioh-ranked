import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal-page";
import { CONTACT_EMAIL, MIN_AGE } from "@/lib/legal";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: "Conditions générales d'utilisation" };

export default function CguPage() {
  return (
    <LegalPage title="Conditions générales d'utilisation">
      <p>
        Les présentes conditions encadrent l&apos;utilisation de {SITE_NAME}, plateforme gratuite permettant de disputer des
        duels classés de Yu-Gi-Oh! avec ses propres cartes physiques, à distance et par webcam. En créant un compte, vous
        les acceptez sans réserve.
      </p>

      <h2>1. Accès au service</h2>
      <ul>
        <li>L&apos;inscription est réservée aux personnes âgées d&apos;au moins {MIN_AGE} ans.</li>
        <li>Un seul compte par personne. Les informations fournies doivent être exactes.</li>
        <li>
          Vous êtes responsable de la confidentialité de votre mot de passe et de toute activité réalisée depuis votre
          compte.
        </li>
        <li>Le pseudo ne doit pas être injurieux, trompeur ni usurper l&apos;identité d&apos;autrui.</li>
      </ul>

      <h2>2. Comportement et webcam</h2>
      <p>
        La webcam sert <strong>uniquement à filmer votre terrain de jeu Yu-Gi-Oh!</strong>. Sont notamment interdits, à
        l&apos;image, au micro comme dans le chat : tout comportement inapproprié, injurieux, harcelant ou discriminatoire,
        la nudité, et l&apos;affichage de tout contenu illicite ou choquant.
      </p>
      <p>
        Il est interdit d&apos;enregistrer, de capturer ou de diffuser l&apos;image ou la voix d&apos;un autre participant sans son
        accord.
      </p>
      <p>
        Tout manquement entraîne la suspension du compte, pouvant aller jusqu&apos;au <strong>bannissement définitif, et ce
        immédiatement</strong>, sans préavis ni indemnité. En cas de contenu illicite, l&apos;éditeur se réserve le droit de le
        signaler aux autorités compétentes.
      </p>

      <h2>3. Fair-play et triche</h2>
      <p>Pour garantir un classement équitable, il est interdit notamment :</p>
      <ul>
        <li>de manipuler les points de vie ou le score des manches renseignés sur le site ;</li>
        <li>de déclarer un résultat faux, ou de contester abusivement un résultat exact ;</li>
        <li>
          de se déconnecter volontairement, de quitter un match ou de laisser expirer les délais pour éviter une défaite
          ou fausser le classement ;
        </li>
        <li>
          de jouer avec un deck non conforme, de tricher sur les cartes (cartes cachées, piochées hors de la vue de la
          caméra…) ou de se faire assister pendant un match ;
        </li>
        <li>de s&apos;entendre avec un autre joueur sur l&apos;issue d&apos;un match, ou d&apos;utiliser plusieurs comptes.</li>
      </ul>
      <p>
        Les judges peuvent intervenir pendant un match (temps additionnel, correction des points de vie, perte de manche,
        attribution du match). Les litiges sont tranchés par l&apos;administration à partir du journal du match. Ces décisions
        s&apos;imposent aux joueurs. Les mêmes sanctions qu&apos;à l&apos;article 2 s&apos;appliquent.
      </p>

      <h2>4. Spectateurs</h2>
      <p>
        Si vous l&apos;autorisez dans vos Réglages (option activée par défaut), les membres connectés peuvent regarder vos
        matchs en direct, image et son compris. Les spectateurs ne doivent en aucun cas aider l&apos;un des joueurs.
      </p>

      <h2>5. Responsabilité technique</h2>
      <p>
        Le service est fourni gratuitement, « en l&apos;état », sans garantie de disponibilité permanente. L&apos;éditeur ne peut
        être tenu responsable :
      </p>
      <ul>
        <li>des coupures ou de la lenteur de la connexion internet des joueurs ;</li>
        <li>
          de la qualité de la connexion vidéo directe entre joueurs (pair-à-pair), qui dépend de leurs réseaux (box,
          pare-feu, NAT, réseau mobile ou d&apos;entreprise) ;
        </li>
        <li>des problèmes de matériel (webcam, micro, ordinateur) ou de navigateur des utilisateurs ;</li>
        <li>des interruptions pour maintenance, des pertes de données ou d&apos;une perte de cote liées à un incident technique ;</li>
        <li>du comportement des utilisateurs entre eux.</li>
      </ul>
      <p>
        En cas d&apos;incident technique avéré pendant un match, un judge ou l&apos;administration peut annuler le match, sans
        effet sur le classement.
      </p>

      <h2>6. Propriété intellectuelle</h2>
      <p>
        Yu-Gi-Oh!, ses cartes, ses noms et ses visuels sont la propriété exclusive de Konami (Konami Digital Entertainment,
        Studio Dice, Kazuki Takahashi). {SITE_NAME} est un outil communautaire indépendant, sans aucun lien officiel avec
        Konami ni avec la marque Yu-Gi-Oh!, qui ne l&apos;approuvent ni ne le sponsorisent.
      </p>
      <p>
        Magic: The Gathering et Commander sont des marques de Wizards of the Coast LLC. {SITE_NAME} est un contenu de fans
        non officiel autorisé par la Politique sur le contenu de fans de Wizards of the Coast ; il n&apos;est ni approuvé ni
        soutenu par Wizards.
      </p>

      <h2>7. Données personnelles</h2>
      <p>
        Le traitement de vos données est décrit dans la <Link href="/confidentialite">politique de confidentialité</Link>.
        Vous pouvez supprimer votre compte à tout moment depuis les Réglages.
      </p>

      <h2>8. Modification et fin</h2>
      <p>
        Ces conditions peuvent évoluer ; la version en vigueur est celle publiée sur cette page, avec sa date de mise à
        jour. L&apos;éditeur peut faire évoluer, suspendre ou arrêter le service à tout moment.
      </p>

      <h2>9. Droit applicable et contact</h2>
      <p>
        Les présentes conditions sont soumises au droit français. Pour toute question ou réclamation :{" "}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. En cas de litige, une solution amiable sera recherchée
        avant toute action en justice.
      </p>
    </LegalPage>
  );
}
