/**
 * Shared copy for the Bedform content policy page and the phone input image
 * acknowledgement dialog. The phone input page (Bedform-q56.5) renders
 * `ImageAcknowledgement` verbatim; the project owner approved this wording on
 * December 1, 2026, so change it here only with their approval.
 */

export const ContentPolicyPath = "/content-policy" as const;

export const ContentPolicyUpdated = "December 1, 2026" as const;

export const PolicyAnchor = Object.freeze({
  Prohibited: "prohibited-content",
  MojangPolicies: "mojang-policies",
  Screening: "screening",
  Reporting: "reporting",
} as const);

export const ExternalPolicyUrl = Object.freeze({
  MinecraftUsageGuidelines: "https://www.minecraft.net/en-us/usage-guidelines",
  MinecraftCommunityStandards: "https://www.minecraft.net/en-us/community-standards",
  MicrosoftCodeOfConduct: "https://www.microsoft.com/en-us/servicesagreement#3_codeOfConduct",
  CyberTipline: "https://report.cybertip.org/",
} as const);

/** A run of text in a copy string, optionally linked. */
export interface CopySegment {
  text: string;
  href?: string;
}

/**
 * The image acknowledgement dialog. It has no checkboxes: tapping the single
 * Accept button affirms the confirmation paragraph.
 */
export const ImageAcknowledgement = Object.freeze({
  title: "Before you send an image",
  intro: "You are about to send an image to a Minecraft server. Please read this first.",
  responsibilities: [
    "Only send images you have the right to share.",
    "Other players on the server may see your image. The server operator and the add-on decide how it is shown and how long it is kept.",
    "Do not include personal information, documents, locations, or people who have not agreed to be shown.",
    "Your phone checks each image automatically before sending it. The check is imperfect, and you remain responsible for the image.",
  ],
  confirmation: [
    { text: "I am at least 13 years old. This image follows " },
    { text: "Mojang's content policies", href: `${ContentPolicyPath}#${PolicyAnchor.MojangPolicies}` },
    { text: " and " },
    { text: "Bedform's content policy", href: ContentPolicyPath },
    { text: ". I accept these responsibilities." },
  ] satisfies readonly CopySegment[],
  accept: "Accept",
} as const);
