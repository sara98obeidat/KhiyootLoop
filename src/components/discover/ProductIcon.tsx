/**
 * Simple line icons used with EQUAL treatment on every product card, so no
 * product gets a more attractive picture before the visitor chooses. They are
 * symbols, not pictures of KhiyootLoop products.
 */
export function ProductIcon({ id }: { id: string }) {
  const common = {
    viewBox: "0 0 64 64",
    width: 56,
    height: 56,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    focusable: false,
  };
  switch (id) {
    case "bag":
      return (
        <svg {...common}>
          <path d="M20 26c0-9 5-14 12-14s12 5 12 14" />
          <rect x="12" y="26" width="40" height="26" rx="5" />
          <path d="M12 36h40" />
          <circle cx="32" cy="36" r="2.5" />
        </svg>
      );
    case "scarf":
      return (
        <svg {...common}>
          <path d="M18 12c4 6 24 6 28 0" />
          <path d="M18 12c-2 10 2 16 14 18 12-2 16-8 14-18" />
          <path d="M26 29l-4 23h9l3-21" />
          <path d="M22 46h9M23 40h9" />
        </svg>
      );
    case "gloves":
      return (
        <svg {...common}>
          <path d="M22 52V30c0-3-6-6-6-11 0-3 3-4 5-2l5 6V14c0-3 6-3 6 0v-2c0-3 6-3 6 0v2c0-3 6-3 6 0v24c0 8-4 14-12 14h-10z" />
          <path d="M22 44h20" />
        </svg>
      );
    case "headband":
      return (
        <svg {...common}>
          <path d="M10 40c0-14 10-24 22-24s22 10 22 24" />
          <path d="M16 42c0-11 7-19 16-19s16 8 16 19" />
          <path d="M27 18l-2 6M37 18l2 6M32 16v7" />
        </svg>
      );
    case "keychain":
      return (
        <svg {...common}>
          <circle cx="22" cy="18" r="8" />
          <path d="M27 24l6 7" />
          <circle cx="40" cy="42" r="12" />
          <path d="M35 42c2-4 8-4 10 0M35 46c2 3 8 3 10 0" />
        </svg>
      );
    case "doll":
      return (
        <svg {...common}>
          <circle cx="32" cy="18" r="9" />
          <path d="M23 52l3-20h12l3 20z" />
          <path d="M26 34l-8 8M38 34l8 8" />
          <circle cx="29" cy="17" r="1" fill="currentColor" />
          <circle cx="35" cy="17" r="1" fill="currentColor" />
        </svg>
      );
    case "other":
      return (
        <svg {...common}>
          <circle cx="32" cy="32" r="20" />
          <path d="M32 22v20M22 32h20" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="32" cy="32" r="20" />
          <path d="M18 46L46 18" />
        </svg>
      );
  }
}
