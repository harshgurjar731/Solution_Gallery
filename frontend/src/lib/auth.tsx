import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, api } from "./api";
import type { User } from "./types";
import { hasUnsavedChanges } from "./unsaved";

interface AuthCtx {
  user: User | null;
  loading: boolean;
  /** The session ended while `user` had unsaved edits: keep their page mounted, but hidden, until they sign in again. */
  sessionExpired: boolean;
  login: (email: string, password: string) => Promise<User>;
  /** Signs the current user back in without resetting the page they were on. */
  reauthenticate: (password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<unknown>;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [expired, setExpired] = useState(false);

  // The server no longer accepts the session. Returns who should stay as the current user: nobody (which
  // leads to the sign-in page), unless they have unsaved edits that closing their page would lose.
  const endSession = useCallback(() => {
    const current = qc.getQueryData<User | null>(["me"]) ?? null;
    const keep = current !== null && hasUnsavedChanges();
    setExpired(keep);
    return keep ? current : null;
  }, [qc]);

  // Everything except who is signed in belongs to the previous user
  const dropUserData = useCallback(() => qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" }), [qc]);

  const me = useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        const user = await api.get<User>("/api/auth/me");
        const previous = qc.getQueryData<User | null>(["me"]);
        if (previous && previous.id !== user.id) dropUserData();
        setExpired(false); // e.g. the same user signed in again from another tab
        return user;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return endSession();
        throw e;
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });

  useEffect(() => {
    const handler = () => qc.setQueryData(["me"], endSession());
    window.addEventListener("sg:unauthorized", handler);
    return () => window.removeEventListener("sg:unauthorized", handler);
  }, [qc, endSession]);

  // Tabs share one session cookie, so signing in or out here changes the user in every tab. Tell the others
  // to check who is signed in; otherwise they'd keep showing (and saving) the previous user's work.
  const { refetch } = me;
  const otherTabs = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    const channel = new BroadcastChannel("sg:session");
    channel.onmessage = () => void refetch();
    otherTabs.current = channel;
    return () => {
      channel.close();
      otherTabs.current = null;
    };
  }, [refetch]);
  const notifyOtherTabs = useCallback(() => otherTabs.current?.postMessage("changed"), []);

  // Swap the session user and drop every other cached query (it belonged to the
  // previous session). Never `qc.clear()` here: that also removes the ["me"]
  // query the observer above is bound to, so the new user would be written to a
  // fresh, unobserved cache entry and the UI wouldn't update until a reload.
  const switchSession = useCallback(
    (user: User | null) => {
      setExpired(false);
      qc.setQueryData(["me"], user);
      dropUserData();
      notifyOtherTabs();
    },
    [qc, dropUserData, notifyOtherTabs],
  );

  const login = useCallback(
    async (email: string, password: string) => {
      const user = await api.post<User>("/api/auth/login", { email, password });
      switchSession(user);
      return user;
    },
    [switchSession],
  );

  const reauthenticate = useCallback(
    async (password: string) => {
      const current = qc.getQueryData<User | null>(["me"]);
      if (!current) return;
      const user = await api.post<User>("/api/auth/login", { email: current.email, password });
      // The email can belong to a different account by now; that account must not get this user's page
      if (user.id !== current.id) return switchSession(user);
      // Not switchSession: removing the page's cached data would unmount it. Refresh that data instead.
      await qc.cancelQueries({ queryKey: ["me"] });
      qc.setQueryData(["me"], user);
      setExpired(false);
      notifyOtherTabs();
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "me" });
    },
    [qc, switchSession, notifyOtherTabs],
  );

  const logout = useCallback(async () => {
    await api.post("/api/auth/logout").catch(() => undefined);
    switchSession(null);
  }, [switchSession]);

  const user = me.data ?? null;
  return (
    <Ctx.Provider value={{ user, loading: me.isLoading, sessionExpired: expired && user !== null, login, reauthenticate, logout, refresh: me.refetch }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside AuthProvider");
  return v;
}
