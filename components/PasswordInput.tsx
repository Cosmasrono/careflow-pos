"use client";

import { useState, type InputHTMLAttributes } from "react";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { cn } from "./ui";

/** A password box with an eye button to show what is being typed. */
export function PasswordInput({
  className,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOffIcon : EyeIcon;

  return (
    <span className="relative block">
      <input
        {...props}
        type={shown ? "text" : "password"}
        // Keep a shown password from being "corrected" by the keyboard.
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className={cn(className, "w-full pr-11")}
      />
      <button
        type="button"
        onClick={() => setShown((v) => !v)}
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-lg text-zinc-500 hover:text-teal-700"
      >
        <Icon aria-hidden="true" className="size-4" />
      </button>
    </span>
  );
}
