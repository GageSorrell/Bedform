import { HeroMotion } from "./HeroMotion";

const Repository = "https://github.com/GageSorrell/Bedform";
const FrameworkDocs = `${Repository}/blob/Master/Package/Bedform/Documentation`;

export default function HomePage() {
  return (
    <>
      <section className="landing-hero" aria-labelledby="hero-title">
        <HeroMotion />
        <div className="landing-shell landing-hero-content">
          <p className="landing-eyebrow">The Minecraft Bedrock add-on toolkit</p>
          <h1 id="hero-title">Build more into<br className="landing-hero-break" /> Bedrock.</h1>
          <p className="landing-hero-description">
            Build add-ons in TypeScript, put React interfaces in the world, and give your models custom physics.
          </p>
          <div className="landing-actions">
            <a className="ore-button" data-color="primary" href="https://docs.bedform.dev">
              Read the docs
            </a>
            <a className="ore-button" data-color="secondary" href={Repository}>
              <span className="landing-github-icon" aria-hidden="true">&#xF09B;</span>
              View source
            </a>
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
    </>
  );
}
