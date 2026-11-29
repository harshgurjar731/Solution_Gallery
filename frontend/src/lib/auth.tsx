import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, type ReactNode } from "react";
import { ApiError, api } from "./api";
import type { User } from "./types";

interface AuthCtx {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  refresh: () => Promise<unknown>;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const me = useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return await api.get<User>("/api/auth/me");
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });

  useEffect(() => {
    const handler = () => qc.setQueryData(["me"], null);
    window.addEventListener("sg:unauthorized", handler);
    return () => window.removeEventListener("sg:unauthorized", handler);
  }, [qc]);

  // Swap the session user and drop every other cached query (it belonged to the
  // previous session). Never `qc.clear()` here: that also removes the ["me"]
  // query the observer above is bound to, so the new user would be written to a
  // fresh, unobserved cache entry and the UI wouldn't update until a reload.
  const switchSession = useCallback(
    (user: User | null) => {
      qc.setQueryData(["me"], user);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
    },
    [qc],
  );

  const login = useCallback(
    async (email: string, password: string) => {
      const user = await api.post<User>("/api/auth/login", { email, password });
      switchSession(user);
      return user;
    },
    [switchSession],
  );

  const logout = useCallback(async () => {
    await api.post("/api/auth/logout").catch(() => undefined);
    switchSession(null);
  }, [switchSession]);

  return (
    <Ctx.Provider value={{ user: me.data ?? null, loading: me.isLoading, login, logout, refresh: me.refetch }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside AuthProvider");
  return v;
}
