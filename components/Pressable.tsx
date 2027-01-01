"use client";

import { useRef, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from "react";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode };

export function Pressable({ children, className, onClick, ...rest }: Props) {
  const ref = useRef<HTMLButtonElement>(null);

  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    const node = ref.current;
    if (node && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const rect = node.getBoundingClientRect();
      const ripple = document.createElement("span");
      ripple.className = "ripple";
      const size = Math.max(rect.width, rect.height);
      ripple.style.width = `${size}px`;
      ripple.style.height = `${size}px`;
      ripple.style.left = `${event.clientX - rect.left - size / 2}px`;
      ripple.style.top = `${event.clientY - rect.top - size / 2}px`;
      node.appendChild(ripple);
      window.setTimeout(() => ripple.remove(), 540);
    }
    onClick?.(event);
  }

  return (
    <button ref={ref} className={className} onClick={handleClick} {...rest}>
      {children}
    </button>
  );
}
