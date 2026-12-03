import type { Metadata } from "next";

import { PairForm } from "./PairForm";

export const metadata: Metadata = {
  title: "Pair phone | Bedform",
  description: "Enter the code that a Minecraft add-on shows to send it text or an image from this phone.",
};

/** `https://bedform.dev/pair`: manual entry of the pairing code that Minecraft shows. */
export default function PairPage() {
  return (
    <section className="landing-shell landing-pair" aria-labelledby="pair-title">
      <div className="landing-pair-copy">
        <h1 id="pair-title">Pair phone</h1>
        <p>
          When a Minecraft add-on asks for text or an image from your phone, enter the code it shows here.
        </p>
      </div>
      <PairForm />
    </section>
  );
}
