import { AudienceTabs } from "./AudienceTabs";
import { DefaultInstaller } from "./_launcher/Downloads";
import { HeroActions } from "./HeroActions";
import { HeroMotion } from "./HeroMotion";

export default function HomePage() {
  return (
    <>
      <section className="landing-hero" aria-labelledby="hero-title">
        <HeroMotion />
        <div className="landing-shell landing-hero-content">
          <div className="landing-hero-copy">
            <h1 id="hero-title">Build more into<br className="landing-hero-break" /> Bedrock.</h1>
            <p className="landing-hero-description" data-petal-focus="">
              Build add-ons in TypeScript, put React interfaces in the world, and give your models custom physics.
            </p>
            <HeroActions installers={DefaultInstaller} />
          </div>
        </div>
      </section>

      <AudienceTabs />
    </>
  );
}
