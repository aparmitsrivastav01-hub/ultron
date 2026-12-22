"use client";

import Link from "next/link";
import type { ReactNode } from "react";

type Props = {
  children?: ReactNode;
  variant?: "primary" | "quiet";
  className?: string;
  href?: string;
};

const base =
  "inline-flex min-h-11 items-center justify-center rounded-[4px] px-5 text-[15px] font-medium tracking-[-0.01em] transition-colors duration-200";

const variants = {
  primary: "bg-ink text-white hover:bg-charcoal",
  quiet:
    "border border-hair bg-paper text-ink hover:border-ink/30 hover:bg-wash",
} as const;

export default function GetStartedButton({
  children = "Get Started",
  variant = "primary",
  className,
  href = "/assistant",
}: Props) {
  return (
    <Link href={href} className={`${base} ${variants[variant]} ${className ?? ""}`}>
      {children}
    </Link>
  );
}
