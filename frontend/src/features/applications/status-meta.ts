import type { ApplicationStatus } from "@/api/types";

export interface StatusMeta {
  value: ApplicationStatus;
  label: string;
  badgeVariant:
    | "default"
    | "secondary"
    | "outline"
    | "success"
    | "info"
    | "warning"
    | "danger"
    | "muted";
  dotClass: string;
  isClosed?: boolean;
}

export const APPLICATION_STATUS_LIST: StatusMeta[] = [
  {
    value: "preparing",
    label: "Preparing",
    badgeVariant: "warning",
    dotClass: "bg-status-warning",
  },
  {
    value: "applied",
    label: "Applied",
    badgeVariant: "info",
    dotClass: "bg-status-info",
  },
  {
    value: "screening",
    label: "Screening",
    badgeVariant: "info",
    dotClass: "bg-status-info",
  },
  {
    value: "assessment",
    label: "Assessment",
    badgeVariant: "info",
    dotClass: "bg-status-info",
  },
  {
    value: "interview",
    label: "Interview",
    badgeVariant: "default",
    dotClass: "bg-primary",
  },
  {
    value: "final_interview",
    label: "Final Round",
    badgeVariant: "default",
    dotClass: "bg-primary",
  },
  {
    value: "offer",
    label: "Offer",
    badgeVariant: "success",
    dotClass: "bg-status-success",
  },
  {
    value: "hired",
    label: "Hired",
    badgeVariant: "success",
    dotClass: "bg-status-success",
  },
  {
    value: "rejected",
    label: "Rejected",
    badgeVariant: "danger",
    dotClass: "bg-status-danger",
    isClosed: true,
  },
  {
    value: "withdrawn",
    label: "Withdrawn",
    badgeVariant: "muted",
    dotClass: "bg-muted-foreground",
    isClosed: true,
  },
  {
    value: "ghosted",
    label: "No Response",
    badgeVariant: "muted",
    dotClass: "bg-muted-foreground",
    isClosed: true,
  },
  {
    value: "archived",
    label: "Archived",
    badgeVariant: "muted",
    dotClass: "bg-muted-foreground",
    isClosed: true,
  },
];

export const ACTIVE_BOARD_COLUMNS: StatusMeta[] = APPLICATION_STATUS_LIST.filter((s) => !s.isClosed);
export const CLOSED_STATUSES: StatusMeta[] = APPLICATION_STATUS_LIST.filter((s) => s.isClosed);

export function getStatusMeta(status: string): StatusMeta {
  return (
    APPLICATION_STATUS_LIST.find((s) => s.value === status) ?? {
      value: "preparing",
      label: status.replace(/_/g, " "),
      badgeVariant: "muted",
      dotClass: "bg-muted-foreground",
    }
  );
}
