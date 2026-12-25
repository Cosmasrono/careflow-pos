import Image from "next/image";
import { cn } from "./ui";

/** CarePharm Clinic badge (public/images/carepharm-logo.svg).
 *  Decorative: every place it appears already shows the clinic name. */
export function BrandLogo({
  className,
  size = "md",
}: {
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  const sizes = { sm: "h-8 w-8", md: "h-9 w-9", lg: "h-10 w-10" };

  return (
    <Image
      src="/images/carepharm-logo.svg"
      alt=""
      aria-hidden="true"
      width={376}
      height={376}
      priority
      className={cn("block shrink-0 object-contain", sizes[size], className)}
    />
  );
}
