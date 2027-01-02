import Link from "next/link";
import { GlassHero } from "@/components/GlassHero";

const samples = [
  { href: "/lab?sample=projectile", src: "/samples/projectile.mp4", label: "A tossed ball" },
  { href: "/lab?sample=ramp", src: "/samples/ramp.mp4", label: "A block on a ramp" },
  { href: "/lab?sample=pendulum", src: "/samples/pendulum.mp4", label: "A swinging pendulum" },
];

export default function HomePage() {
  return (
    <main>
      <header className="site-header">
        <Link className="wordmark" href="/">
          REWIND
        </Link>
        <Link className="header-link" href="/lab">
          Open the lab
        </Link>
      </header>

      <section className="hero">
        <div>
          <h1>
            See the
            <br />
            forces.
          </h1>
          <p>
            Film a ramp, a toss, or a pendulum on a phone. REWIND rebuilds the motion as a glass experiment you can
            rotate, scrub backward, and change.
          </p>
          <div className="hero-actions">
            <Link className="btn" href="/lab">
              Open the lab
            </Link>
            <a className="btn btn-ghost" href="#samples">
              Try a sample
            </a>
          </div>
        </div>
        <div className="stage" aria-hidden="true">
          <GlassHero />
        </div>
      </section>

      <section className="samples" id="samples">
        <h2>Start with a clip.</h2>
        <div className="sample-row">
          {samples.map((sample) => (
            <Link className="sample-card" href={sample.href} key={sample.href}>
              <video src={sample.src} muted playsInline loop autoPlay />
              <span>{sample.label}</span>
            </Link>
          ))}
        </div>
      </section>

      <p className="notice">
        REWIND sends the clip you choose to the Gemini API so the experiment can be read from the video. On the free
        tier, Google may use that content to improve its products. Do not upload faces, private rooms, or anything you
        would not want reviewed. The rebuilt experiment can be shared as a link that stores the numbers, not the video.
      </p>
    </main>
  );
}
