import type { Metadata } from "next";

import {
  ContentPolicyUpdated,
  ExternalPolicyUrl,
  PolicyAnchor,
} from "./PolicyCopy";

export const metadata: Metadata = {
  title: "Content Policy | Bedform",
  description: "Rules for images and text that players send to Minecraft servers through Bedform phone input.",
};

export default function ContentPolicyPage() {
  return (
    <article className="landing-shell landing-terms" aria-labelledby="content-policy-title">
      <h1 id="content-policy-title">Content Policy</h1>
      <p>Last updated {ContentPolicyUpdated}.</p>
      <p>
        Bedform phone input lets a Minecraft server ask you to type text or send an image from your phone. This
        policy covers everything you send that way. It applies in addition to the rules of the server you are
        playing on and to the Minecraft and Microsoft policies listed below.
      </p>

      <h2>Who can send images</h2>
      <p>
        You must be at least 13 years old to send images. Each time you open an image request, you must confirm
        your age and accept this policy by tapping Accept before you can choose a photo.
      </p>

      <h2 id={PolicyAnchor.Prohibited}>What you may not send</h2>
      <p>Do not send images or text that contain:</p>
      <ul>
        <li>sexual content or nudity, including sexually suggestive content;</li>
        <li>graphic violence or gore;</li>
        <li>hate, harassment, bullying or threats, including content that attacks people for who they are;</li>
        <li>anything that sexualizes, exploits or endangers minors;</li>
        <li>
          personal or identifying information about other people, such as names, faces, addresses, phone
          numbers, documents or locations, unless they have agreed to share it;
        </li>
        <li>content that infringes others' rights, including copyright, trademark and privacy; or</li>
        <li>anything else that is illegal or breaks the policies below.</li>
      </ul>
      <p>
        Protect yourself too. Do not type passwords or other sensitive information, and do not send images that
        reveal where you live or who you are.
      </p>

      <h2 id={PolicyAnchor.MojangPolicies}>Minecraft and Microsoft policies</h2>
      <p>Everything you send must also follow:</p>
      <ul>
        <li>
          the <a href={ExternalPolicyUrl.MinecraftUsageGuidelines}>Minecraft Usage Guidelines</a>;
        </li>
        <li>
          the <a href={ExternalPolicyUrl.MinecraftCommunityStandards}>Minecraft Community Standards</a>; and
        </li>
        <li>
          the Code of Conduct in the{" "}
          <a href={ExternalPolicyUrl.MicrosoftCodeOfConduct}>Microsoft Services Agreement</a>.
        </li>
      </ul>
      <p>Bedform is not affiliated with Mojang or Microsoft.</p>

      <h2 id={PolicyAnchor.Screening}>How images are screened</h2>
      <p>
        Before your phone sends an image, it re-encodes the image, which removes location and other metadata.
        It then checks the exact image it will send with an automated model that runs on your phone. Images
        that appear sexual are blocked, and an image is also blocked if the check cannot run.
      </p>
      <p>
        Screening is automated and imperfect. It can miss content that breaks this policy, and it can block
        acceptable images. It only looks for sexual content, so passing it does not mean an image is allowed.
        You remain responsible for what you send.
      </p>

      <h2>What Bedform keeps</h2>
      <p>
        Bedform does not store the images or text you send. They pass through Bedform's relay only on their way
        to the server, and they are not written to logs or databases. Bedform keeps limited session records,
        such as when a phone was paired and the server's network address, to run the service and enforce usage
        limits.
      </p>

      <h2>Servers and add-ons</h2>
      <p>
        Once your input reaches the server, the server operator and the add-on that asked for it control what
        happens to it. They decide whether other players see it, how it is shown and how long it is kept.
        Bedform cannot remove content from a server after delivery. Contact the server operator about content
        on their server.
      </p>

      <h2 id={PolicyAnchor.Reporting}>Reporting abuse</h2>
      <ul>
        <li>For content shown on a server, contact that server's operator.</li>
        <li>
          To report a player who breaks Minecraft's rules, follow the reporting instructions in the{" "}
          <a href={ExternalPolicyUrl.MinecraftCommunityStandards}>Minecraft Community Standards</a>. Do not
          attach or forward the abusive image.
        </li>
        <li>If anyone is in immediate danger, contact your local emergency services.</li>
        <li>
          Report the sexual exploitation of a child to the{" "}
          <a href={ExternalPolicyUrl.CyberTipline}>NCMEC CyberTipline</a> or your local authorities.
        </li>
      </ul>
      <p>
        Bedform may limit or block phone input for servers, add-ons or players that break this policy.
      </p>

      <h2>Changes</h2>
      <p>We may update this policy. The date at the top shows the latest revision.</p>
    </article>
  );
}
