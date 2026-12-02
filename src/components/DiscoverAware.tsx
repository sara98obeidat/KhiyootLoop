"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** True on the /discover experiment, which must not show links to pages with other prices. */
export function useOnDiscover() {
  return (usePathname() ?? "").startsWith("/discover");
}

/** Renders its children everywhere EXCEPT on /discover. */
export function HideOnDiscover({ children }: { children: React.ReactNode }) {
  return useOnDiscover() ? null : <>{children}</>;
}

/** Renders its children ONLY on /discover. */
export function OnlyOnDiscover({ children }: { children: React.ReactNode }) {
  return useOnDiscover() ? <>{children}</> : null;
}

/** Logo link: stays inside the experiment on /discover (so no other prices are shown). */
export function BrandLink({ children }: { children: React.ReactNode }) {
  const on = useOnDiscover();
  return (
    <Link href={on ? "/discover" : "/"} className="brand" aria-label={on ? "KhiyootLoop collection" : "KhiyootLoop home"}>
      {children}
    </Link>
  );
}
