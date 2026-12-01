import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms | Bedform",
  description: "Terms and third-party attributions for the Bedform website.",
};

export default function TermsPage() {
  return (
    <article className="landing-shell landing-terms" aria-labelledby="terms-title">
      <h1 id="terms-title">Terms</h1>

      <h2>Attributions</h2>
      <p>
        The GitHub icon is from the{" "}
        <a href="https://github.com/hackernoon/pixel-icon-library">Pixel Icon Library</a> by{" "}
        <a href="https://hackernoon.com">HackerNoon</a>, licensed under{" "}
        <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. It is recolored to match the
        surrounding text.
      </p>
      <p>
        The Bedform Docs package menu uses block textures from{" "}
        <a href="https://github.com/Athemis/PixelPerfectionCE">Pixel Perfection</a> by XSSheep and
        contributors, licensed under{" "}
        <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.
      </p>
    </article>
  );
}
