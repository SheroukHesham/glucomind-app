import { IUserInfo } from "@/interfaces";
import { ApiError, apiFetch } from "./client";
import { API } from "@/config/api";

export async function getUserInfo(): Promise<IUserInfo | null> {
  try {
    const user = await apiFetch<IUserInfo>(`${API.user}/user`, { auth: true });
    return user;
  } catch (error) {
    if (
      error instanceof ApiError &&
      (error.status === 404 || error.status === 500)
    )
      return null;
    throw error;
  }
}
