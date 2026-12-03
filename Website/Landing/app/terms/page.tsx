import type { Metadata } from "next";

import { ContentPolicyPath } from "../content-policy/PolicyCopy";

export const metadata: Metadata = {
  title: "Terms | Bedform",
  description: "Terms and third-party attributions for the Bedform website.",
};

export default function TermsPage() {
  return (
    <article className="landing-shell landing-terms" aria-labelledby="terms-title">
      <h1 id="terms-title">Terms</h1>

      <h2>Content policy</h2>
      <p>
        Images and text that you send to Minecraft servers through Bedform phone input must follow the{" "}
        <a href={ContentPolicyPath}>Bedform Content Policy</a>.
      </p>

      <h2>Attributions</h2>
      <p>
        The GitHub, download, Apple, Android and question-mark icons are from the{" "}
        <a href="https://github.com/hackernoon/pixel-icon-library">Pixel Icon Library</a> by{" "}
        <a href="https://hackernoon.com">HackerNoon</a>, licensed under{" "}
        <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. They are recolored to match the
        surrounding text.
      </p>
      <p>
        The Bedform Docs package menu uses block textures from{" "}
        <a href="https://github.com/Athemis/PixelPerfectionCE">Pixel Perfection</a> by XSSheep and
        contributors, licensed under{" "}
        <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.
      </p>
      <p>
        The phone input page&apos;s background tiles the dirt texture from{" "}
        <a href="https://github.com/Athemis/PixelPerfectionCE">Pixel Perfection Community Edition</a>, based on
        Pixel Perfection by XSSheep, by the Pixel Perfection CE contributors, licensed under{" "}
        <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>. The texture is unmodified
        and is darkened on the page by an overlay.
      </p>
      <p>
        The phone input page checks images on your device with{" "}
        <a href="https://github.com/infinitered/nsfwjs">NSFWJS</a> by{" "}
        <a href="https://infinite.red">Infinite Red</a> and its MobileNetV2Mid model, both licensed under the{" "}
        <a href="https://github.com/infinitered/nsfwjs/blob/master/LICENSE">MIT License</a>, running on{" "}
        <a href="https://github.com/tensorflow/tfjs">TensorFlow.js</a>, licensed under the{" "}
        <a href="https://www.apache.org/licenses/LICENSE-2.0">Apache License 2.0</a>. The model files are
        served by bedform.dev, and images and their results never leave your device unless you send an image
        that passes the check.
      </p>
    </article>
  );
}
