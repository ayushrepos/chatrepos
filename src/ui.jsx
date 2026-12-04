import { forwardRef } from "react";

/* eslint-disable react-refresh/only-export-components */

export function cn(...values) {
  return values.filter(Boolean).join(" ");
}

const BUTTON_VARIANTS = {
  default: "ui-button",
  primary: "ui-button ui-button--primary",
  secondary: "ui-button ui-button--secondary",
  ghost: "ui-button ui-button--ghost",
  danger: "ui-button ui-button--danger",
  soft: "ui-button ui-button--soft",
  icon: "ui-icon-button",
};

export const Button = forwardRef(function Button(
  {
    variant = "default",
    size = "md",
    className,
    isDisabled = false,
    disabled,
    onPress,
    onClick,
    type = "button",
    children,
    ...props
  },
  ref
) {
  return (
    <button
      {...props}
      ref={ref}
      type={type}
      className={cn(
        BUTTON_VARIANTS[variant] || BUTTON_VARIANTS.default,
        size === "sm" && "ui-button--sm",
        size === "lg" && "ui-button--lg",
        className
      )}
      disabled={Boolean(isDisabled || disabled)}
      onClick={onPress || onClick}
    >
      {children}
    </button>
  );
});

export const Input = forwardRef(function Input(
  { className, variant: _variant, ...props },
  ref
) {
  void _variant;
  return <input {...props} ref={ref} className={cn("ui-input", className)} />;
});

export const Textarea = forwardRef(function Textarea(
  { className, variant: _variant, ...props },
  ref
) {
  void _variant;
  return <textarea {...props} ref={ref} className={cn("ui-textarea", className)} />;
});

export function Badge({ className, tone = "default", children, ...props }) {
  return (
    <span
      {...props}
      className={cn("ui-badge", tone !== "default" && `ui-badge--${tone}`, className)}
    >
      {children}
    </span>
  );
}

export function Card({ className, children, ...props }) {
  return (
    <div {...props} className={cn("ui-card", className)}>
      {children}
    </div>
  );
}
