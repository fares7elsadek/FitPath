import type { ApplicationStatus } from "@/api/types";

export interface StatusMeta {
  value: ApplicationStatus;
  label: string;
  badgeVariant: "default" | "secondary" | "outline" | "success" | "info" | "warning" | "danger" | "muted";
  isClosed?: boolean;
}

export const APPLICATION_STATUS_LIST: StatusMeta[] = [
  { value: "preparing", label: "Preparing", badgeVariant: "warning" },
  { value: "applied", label: "Applied", badgeVariant: "info" },
  { value: "screening", label: "Screening", badgeVariant: "info" },
  { value: "assessment", label: "Assessment", badgeVariant: "info" },
  { value: "interview", label: "Interview", badgeVariant: "default" },
  { value: "final_interview", label: "Final Round", badgeVariant: "default" },
  { value: "offer", label: "Offer", badgeVariant: "success" },
  { value: "hired", label: "Hired", badgeVariant: "success" },
  { value: "rejected", label: "Rejected", badgeVariant: "danger", isClosed: true },
  { value: "withdrawn", label: "Withdrawn", badgeVariant: "muted", isClosed: true },
  { value: "ghosted", label: "No Response", badgeVariant: "muted", isClosed: true },
  { value: "archived", label: "Archived", badgeVariant: "muted", isClosed: true },
];

export const ACTIVE_BOARD_COLUMNS: StatusMeta[] = APPLICATION_STATUS_LIST.filter((s) => !s.isClosed);
export const CLOSED_STATUSES: StatusMeta[] = APPLICATION_STATUS_LIST.filter((s) => s.isClosed);

export function getStatusMeta(status: string): StatusMeta {
  return (
    APPLICATION_STATUS_LIST.find((s) => s.value === status) ?? {
      value: "preparing",
      label: status.replace(/_/g, " "),
      badgeVariant: "muted",
    }
  );
}
