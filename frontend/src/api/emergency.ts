import { API } from "@/config/api";
import { ApiError, apiFetch } from "./client";

export async function invitationResponse({
  invitationId,
  status,
}: {
  invitationId: string;
  status: "accepted" | "declined";
}) {
  return apiFetch(`${API.emergency}/followers/invite/response`, {
    auth: true,
    method: "PUT",
    body: { invitationId, status },
  });
}
