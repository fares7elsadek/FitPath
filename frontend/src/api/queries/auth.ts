import { api, unwrapOrThrow } from "@/api/client";
import type { CurrentUser, LoginRequest, LoginSuccessResponse } from "@/api/types";

export const authKeys = {
  me: ["auth", "me"] as const,
};

export async function loginApi(body: LoginRequest): Promise<LoginSuccessResponse> {
  const res = await api.POST("/api/v1/auth/login", { body });
  return unwrapOrThrow(res);
}

export async function fetchMeApi(): Promise<CurrentUser> {
  const res = await api.GET("/api/v1/auth/me");
  return unwrapOrThrow(res);
}

export async function logoutApi(allDevices = false): Promise<void> {
  const res = await api.POST("/api/v1/auth/logout", {
    body: { all_devices: allDevices },
  });
  unwrapOrThrow(res);
}
