import type { ComponentProps } from "react";
import { cn } from "../lib/utils";

const controlClassName = "h-9 min-w-0 rounded-md border border-input bg-card text-sm text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground aria-invalid:border-destructive";

export function Input({ className, type, ...props }: ComponentProps<"input">) {
  const nativeControl = type && ["checkbox", "radio", "file", "range", "color", "hidden"].includes(type);
  return <input type={type} className={nativeControl ? className : cn("px-3 py-1.5", className, controlClassName)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return <select className={cn("px-3 py-1.5", className, controlClassName)} {...props} />;
}
