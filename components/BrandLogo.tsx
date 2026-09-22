import { cn } from "./ui";

/** CarePharm mark: a white medical cross on a teal tile, with a mint accent
 *  for the pharmacy. Drawn as SVG so it is crisp at every size and has no
 *  image to load or crop. */
export function BrandLogo({
  className,
  size = "md",
}: {
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  const sizes = { sm: "h-8 w-8", md: "h-9 w-9", lg: "h-10 w-10" };

  return (
    <svg
      viewBox="0 0 40 40"
      className={cn("block shrink-0", sizes[size], className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="carepharm-tile" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0f766e" />
          <stop offset="1" stopColor="#134e4a" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill="url(#carepharm-tile)" />
      <path
        d="M16.5 9.5h7a1.5 1.5 0 0 1 1.5 1.5v5.5h5.5a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H25v5.5a1.5 1.5 0 0 1-1.5 1.5h-7a1.5 1.5 0 0 1-1.5-1.5V26.5H9.5A1.5 1.5 0 0 1 8 25v-7a1.5 1.5 0 0 1 1.5-1.5H15V11a1.5 1.5 0 0 1 1.5-1.5z"
        fill="#ffffff"
        transform="translate(0 -1.5)"
      />
      <circle cx="30.5" cy="30.5" r="4" fill="#5eead4" stroke="#134e4a" strokeWidth="1.5" />
    </svg>
  );
}
