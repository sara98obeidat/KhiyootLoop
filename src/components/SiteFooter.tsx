import Link from "next/link";
import { HideOnDiscover, OnlyOnDiscover } from "./DiscoverAware";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container">
        <div className="gold-rule" aria-hidden="true" />
        <p>KhiyootLoop — handmade crochet, made to order in Jordan.</p>
        <OnlyOnDiscover>
          <p className="small">
            Images marked as concept previews are AI-generated, not photographs of finished pieces. Estimated prices on
            this page are for a concept test only. <Link href="/founder">Founder login</Link>
          </p>
        </OnlyOnDiscover>
        <HideOnDiscover>
        <p className="small">
          Previews on this site are AI-generated concept images, not photographs of finished pieces. Handmade details and screen colours vary.{" "}
          <Link href="/info">Materials, care, production and ordering</Link> ·{" "}
          <Link href="/founder">Founder login</Link>
        </p>
        </HideOnDiscover>
      </div>
    </footer>
  );
}
