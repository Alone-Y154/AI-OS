import type { HTMLAttributes, ReactNode } from "react";
import {
  AlertTriangle,
  Check,
  LoaderCircle,
  Radio,
  WifiOff,
  X,
} from "lucide-react";
import { canonicalState } from "../state/desktop";

export function StatePill({ state, label }: { state: string; label?: string }) {
  const normalized = canonicalState(state);
  return (
    <span className={`state-pill state-${normalized}`}>
      <span className="state-pip" aria-hidden="true" />
      {label ?? humanize(normalized)}
    </span>
  );
}

export function StreamPill({ status }: { status: string }) {
  const Icon =
    status === "live" ? Radio : status === "offline" ? WifiOff : LoaderCircle;
  return (
    <span
      className={`stream-pill stream-${status}`}
      title={`Event stream: ${status}`}
    >
      <Icon size={13} aria-hidden="true" />
      {humanize(status)}
    </span>
  );
}

export function Panel({
  children,
  className = "",
  ...props
}: HTMLAttributes<HTMLElement>) {
  return (
    <section className={`panel ${className}`} {...props}>
      {children}
    </section>
  );
}

export function PanelHeading({
  eyebrow,
  title,
  action,
}: {
  eyebrow?: string;
  title: string;
  action?: ReactNode;
}) {
  return (
    <header className="panel-heading">
      <div>
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h2>{title}</h2>
      </div>
      {action}
    </header>
  );
}

export function EmptyState({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon" aria-hidden="true">
        {icon}
      </span>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}

export function LoadingBlock({
  label = "Resolving system state",
}: {
  label?: string;
}) {
  return (
    <div className="loading-block" role="status">
      <span className="loading-orbit" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function Notice({
  tone = "warning",
  title,
  children,
}: {
  tone?: "warning" | "error" | "success";
  title: string;
  children: ReactNode;
}) {
  const Icon =
    tone === "success" ? Check : tone === "error" ? X : AlertTriangle;
  return (
    <div
      className={`notice notice-${tone}`}
      role={tone === "error" ? "alert" : "status"}
    >
      <Icon size={16} aria-hidden="true" />
      <div>
        <strong>{title}</strong>
        <p>{children}</p>
      </div>
    </div>
  );
}

export function humanize(value: string): string {
  return value
    .replaceAll(".", " · ")
    .replaceAll("_", " ")
    .replaceAll("-", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function shortId(value: string | null | undefined): string {
  if (!value) return "—";
  return value.length > 12 ? `${value.slice(0, 6)}…${value.slice(-4)}` : value;
}

export function formatTime(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

export function formatDate(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
