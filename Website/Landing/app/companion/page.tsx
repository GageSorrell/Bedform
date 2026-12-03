import type { Metadata } from "next";

import { Features, Setups } from "./Features";

export const metadata: Metadata = {
  title: "Bedform Launcher and app | Bedform",
  description: "What the Bedform Launcher and phone app add to Minecraft Bedrock.",
};

const Recommended: number = Setups.length - 1;

/**
 * `https://bedform.dev/companion`: a placeholder for the article about the Bedform app, led by the
 * matrix of what each way of playing supports.
 */
export default function CompanionPage() {
  return (
    <article className="landing-shell landing-document landing-companion" aria-labelledby="companion-title">
      <h1 id="companion-title">Bedform Launcher and app</h1>
      <div className="landing-table-scroll">
        <table className="landing-table">
          <caption>Features by how you play Bedrock</caption>
          <thead>
            <tr>
              <th scope="col">Feature</th>
              {Setups.map((Setup, Index) => (
                <th key={Setup} scope="col" data-recommended={Index === Recommended ? "" : undefined}>{Setup}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Features.map((Item) => (
              <tr key={Item.name}>
                <th scope="row">{Item.name}</th>
                {Item.support.map((Supported, Index) => (
                  <td key={Setups[Index]} data-recommended={Index === Recommended ? "" : undefined} data-supported={Supported}>
                    {Supported ? "Yes" : "No"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>More about what the Bedform app does is coming soon.</p>
    </article>
  );
}
