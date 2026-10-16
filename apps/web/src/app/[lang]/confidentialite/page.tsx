import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal-page";
import { CONTACT_EMAIL, HOST, MIN_AGE } from "@/lib/legal";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: "Politique de confidentialité" };

export default function ConfidentialitePage() {
  return (
    <LegalPage title="Politique de confidentialité">
      <p>
        Cette page explique quelles données personnelles {SITE_NAME} traite, pourquoi, combien de temps, et comment
        exercer vos droits, conformément au Règlement général sur la protection des données (RGPD) et à la loi
        Informatique et Libertés.
      </p>

      <h2>Responsable du traitement</h2>
      <p>
        L&apos;éditeur du site (voir les <Link href="/mentions-legales">mentions légales</Link>), joignable à{" "}
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>

      <h2>Données traitées et finalités</h2>
      <table>
        <thead>
          <tr>
            <th>Données</th>
            <th>Pourquoi</th>
            <th>Base légale</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Email, pseudo, mot de passe (stocké chiffré, jamais en clair), photo de profil si vous en envoyez une, avatar et identifiant si vous vous connectez avec Discord ou Google</td>
            <td>Créer et sécuriser votre compte, vous envoyer les emails de confirmation et de réinitialisation du mot de passe</td>
            <td>Exécution du service (contrat)</td>
          </tr>
          <tr>
            <td>Cote, statistiques, historique des matchs, résultats déclarés, lancers de dé</td>
            <td>Matchmaking, classement public et profil public (statistiques et historique réservés à vos amis si vous rendez votre profil privé)</td>
            <td>Exécution du service</td>
          </tr>
          <tr>
            <td>Journal des matchs (PV, manches, déclarations), messages du chat, interventions des judges</td>
            <td>Arbitrage des litiges et lutte contre la triche</td>
            <td>Intérêt légitime (équité des compétitions)</td>
          </tr>
          <tr>
            <td>Adresse IP, navigateur utilisé, dates de connexion</td>
            <td>Sécurité des comptes (sessions, limitation des tentatives de connexion), prévention des abus</td>
            <td>Intérêt légitime (sécurité)</td>
          </tr>
          <tr>
            <td>Préférence « autoriser les spectateurs »</td>
            <td>Permettre ou non aux autres membres de regarder vos matchs</td>
            <td>Votre choix, modifiable à tout moment dans les Réglages</td>
          </tr>
          <tr>
            <td>Liste d&apos;amis, demandes d&apos;ami et messages privés échangés avec vos amis</td>
            <td>Retrouver vos amis, voir s&apos;ils sont connectés ou en match, discuter et les défier</td>
            <td>Exécution du service</td>
          </tr>
        </tbody>
      </table>

      <h2>Webcam et micro</h2>
      <p>
        Pendant un match, l&apos;image de votre caméra et le son de votre micro sont transmis <strong>directement</strong> de
        votre navigateur à celui de votre adversaire (technologie WebRTC, chiffrée de bout en bout). Ils sont aussi
        transmis au judge si un appel est en cours, et aux spectateurs (5 au plus) si les deux joueurs l&apos;ont accepté.
        Lorsqu&apos;une connexion directe est impossible, le flux peut transiter, toujours chiffré, par notre serveur relais.
      </p>
      <p>
        <strong>Aucune image ni aucun son n&apos;est enregistré ni conservé</strong> par {SITE_NAME}. Il est interdit aux
        participants d&apos;enregistrer les autres sans leur accord (voir les <Link href="/cgu">conditions d&apos;utilisation</Link>).
        Pensez à ne filmer que votre terrain.
      </p>

      <h2>Ce qui est public</h2>
      <p>
        Votre pseudo, votre avatar, votre cote, votre rang, vos statistiques et l&apos;historique de vos matchs (adversaires et
        résultats) sont visibles par les visiteurs du classement et de votre profil. Votre email n&apos;est jamais affiché.
      </p>

      <h2>Destinataires et sous-traitants</h2>
      <ul>
        <li>
          <strong>{HOST.name}</strong> (Chypre, Union européenne) : hébergement du site et de la base de données.
        </li>
        <li>
          <strong>Resend</strong> (États-Unis) : envoi des emails de compte. Le transfert hors de l&apos;UE est encadré par
          les garanties prévues par le RGPD (clauses contractuelles types de la Commission européenne).
        </li>
        <li>
          <strong>Google</strong> : serveur technique (« STUN ») qui aide les navigateurs à établir la connexion vidéo ; il
          voit votre adresse IP, pas le contenu des échanges. Et, si vous l&apos;utilisez, la connexion avec un compte Google.
        </li>
        <li>
          <strong>Discord</strong> : uniquement si vous choisissez de vous connecter avec votre compte Discord.
        </li>
        <li>Les autres participants d&apos;un match (adversaire, judge, spectateurs autorisés) pour la vidéo et le son.</li>
      </ul>
      <p>Vos données ne sont ni vendues, ni louées, ni utilisées à des fins publicitaires.</p>

      <h2>Durées de conservation</h2>
      <ul>
        <li>Compte : tant qu&apos;il existe. Vous pouvez le supprimer à tout moment depuis les Réglages.</li>
        <li>Sessions de connexion (avec adresse IP et navigateur) : 7 jours après votre dernière activité.</li>
        <li>
          Historique des matchs et journal d&apos;arbitrage : conservés pour l&apos;intégrité du classement ; anonymisés si vous
          supprimez votre compte.
        </li>
        <li>Messages du chat : supprimés avec votre compte.</li>
        <li>
          Chat des spectateurs : 24 heures au plus (100 derniers messages par match), visible des seuls spectateurs, judges et
          administrateurs présents.
        </li>
        <li>Photo de profil : supprimée dès que vous la retirez (ou qu&apos;un administrateur la retire) et avec votre compte.</li>
        <li>
          Liste d&apos;amis et messages privés : conservés tant que votre compte existe ; supprimés avec lui (y compris
          les messages que vos amis vous ont envoyés).
        </li>
        <li>Sauvegardes de la base : 14 jours.</li>
      </ul>

      <h2>Suppression du compte</h2>
      <p>
        Le bouton « Supprimer mon compte » (Réglages) efface immédiatement votre email, votre pseudo, votre avatar, vos
        identifiants de connexion et vos messages de chat, votre liste d&apos;amis et vos messages privés. Vos matchs passés restent dans l&apos;historique de vos adversaires,
        sous la mention « Joueur supprimé », sans aucun lien avec votre identité.
      </p>

      <h2>Vos droits</h2>
      <p>
        Vous disposez d&apos;un droit d&apos;accès, de rectification, d&apos;effacement, de limitation, d&apos;opposition et de
        portabilité de vos données, ainsi que du droit de définir des directives sur leur sort après votre décès. Pour
        les exercer, écrivez à <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> ; une réponse vous sera apportée
        dans un délai d&apos;un mois. Si vous estimez que vos droits ne sont pas respectés, vous pouvez adresser une
        réclamation à la <a href="https://www.cnil.fr/fr/plaintes">CNIL</a>.
      </p>

      <h2>Mineurs</h2>
      <p>
        L&apos;inscription est réservée aux personnes âgées d&apos;au moins {MIN_AGE} ans, âge à partir duquel un mineur peut
        consentir seul au traitement de ses données en France. Si vous apprenez qu&apos;un enfant plus jeune a créé un
        compte, contactez-nous pour qu&apos;il soit supprimé.
      </p>

      <h2>Sécurité</h2>
      <p>
        Connexions chiffrées (HTTPS), mots de passe chiffrés, accès à la base de données réservé au serveur, limitation
        des tentatives de connexion, sessions révocables. Aucun système n&apos;étant infaillible, nous vous informerions en cas
        de violation de données vous concernant, comme l&apos;exige le RGPD.
      </p>

      <h2>Cookies</h2>
      <p>
        Seuls des cookies strictement nécessaires sont utilisés : voir la page <Link href="/cookies">Cookies</Link>.
      </p>
    </LegalPage>
  );
}
