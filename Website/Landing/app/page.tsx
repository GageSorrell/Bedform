import { HeroMotion } from "./HeroMotion";
import { PairForm } from "./PairForm";

const Repository = "https://github.com/GageSorrell/Bedform";
const FrameworkDocs = `${Repository}/blob/Master/Package/Bedform/Documentation`;

/**
 * GitHub icon from HackerNoon's Pixel Icon Library (CC BY 4.0); see /terms for attribution.
 */
function GitHubIcon() {
  return (
    <svg className="landing-github-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <polygon points="23 9 23 15 22 15 22 17 21 17 21 19 20 19 20 20 19 20 19 21 18 21 18 22 16 22 16 23 15 23 15 18 14 18 14 17 15 17 15 16 17 16 17 15 18 15 18 14 19 14 19 9 18 9 18 6 16 6 16 7 15 7 15 8 14 8 14 7 10 7 10 8 9 8 9 7 8 7 8 6 6 6 6 9 5 9 5 14 6 14 6 15 7 15 7 16 9 16 9 18 7 18 7 17 6 17 6 16 4 16 4 17 5 17 5 19 6 19 6 20 9 20 9 23 8 23 8 22 6 22 6 21 5 21 5 20 4 20 4 19 3 19 3 17 2 17 2 15 1 15 1 9 2 9 2 7 3 7 3 5 4 5 4 4 5 4 5 3 7 3 7 2 9 2 9 1 15 1 15 2 17 2 17 3 19 3 19 4 20 4 20 5 21 5 21 7 22 7 22 9 23 9" />
    </svg>
  );
}

export default function HomePage() {
  return (
    <>
      <section className="landing-hero" aria-labelledby="hero-title">
        <HeroMotion />
        <div className="landing-shell landing-hero-content">
          <div className="landing-hero-copy">
            <h1 id="hero-title">Build more into<br className="landing-hero-break" /> Bedrock.</h1>
            <p className="landing-hero-description">
              Build add-ons in TypeScript, put React interfaces in the world, and give your models custom physics.
            </p>
            <div className="landing-actions">
              <a className="ore-button" data-color="primary" data-petal-surface="" href="https://docs.bedform.dev">
                Read the docs
              </a>
              <a className="ore-button" data-color="secondary" data-petal-surface="" href={Repository}>
                <GitHubIcon />
                View source
              </a>
            </div>
          </div>
        </div>
      </section>

      <section className="landing-shell landing-toolkit" id="toolkit" aria-labelledby="toolkit-title">
        <h2 id="toolkit-title">From source to world</h2>
        <div className="landing-feature-grid">
          <article className="landing-card">
            <div className="landing-card-example landing-command">
              <code>npx bedform build</code>
            </div>
            <h3>TypeScript add-on builds</h3>
            <p>Type-check and bundle your scripts, then package behavior and resource packs into an importable <code>.mcaddon</code>.</p>
            <a href={`${FrameworkDocs}/configuration.md#script-add-on-builds`}>Build configuration</a>
          </article>
          <article className="landing-card">
            <div className="landing-card-example landing-widget-example" aria-hidden="true">
              <span /><span /><span />
            </div>
            <h3>In-world React interfaces</h3>
            <p>Compose spatial widgets with JSX, and put interactive levers, sliders, and wheels directly in a world.</p>
            <div className="landing-card-links">
              <a href={`${Repository}/blob/Master/Addon/WidgetDemo/ReadMe.md`}>Widget demo</a>
              <a href={`${Repository}/blob/Master/Addon/DiageticDemo/ReadMe.md`}>Controls demo</a>
            </div>
          </article>
          <article className="landing-card">
            <div className="landing-card-example landing-geometry-example" aria-hidden="true">
              <span /><span /><span />
            </div>
            <h3>Custom physics and geometry</h3>
            <p>Compile Bedrock cuboid models into rigid-body assets and use collision shapes and ray queries in your scripts.</p>
            <a href={`${FrameworkDocs}/configuration.md#physics-compilation-and-migration`}>Physics configuration</a>
          </article>
        </div>
      </section>

      <section className="landing-shell landing-pair" id="pair" aria-labelledby="pair-title">
        <div className="landing-pair-copy">
          <h2 id="pair-title">Pair phone</h2>
          <p>
            When a Minecraft add-on asks for text or an image from your phone, enter the code it shows here.
          </p>
        </div>
        <PairForm />
      </section>
    </>
  );
}
