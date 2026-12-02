import Image from "next/image";
import Link from "next/link";
import { BrandLink, HideOnDiscover } from "./DiscoverAware";
import logo from "../../public/brand/khiyootloop-logo.png";

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="container">
        <BrandLink>
          {/* Original logo, scaled proportionally (never stretched). */}
          <Image src={logo} alt="KhiyootLoop" width={104} height={Math.round((104 * 163) / 281)} priority />
        </BrandLink>
        <HideOnDiscover>
        <nav className="nav" aria-label="Main">
          <Link href="/customize/bag">Design a bag</Link>
          <Link href="/customize/scarf">Design a scarf</Link>
          <Link href="/info">Materials &amp; ordering</Link>
        </nav>
        </HideOnDiscover>
      </div>
    </header>
  );
}
