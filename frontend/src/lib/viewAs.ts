import { useSearchParams } from "react-router-dom";
import { useAuth } from "./auth";

export const VIEW_AS = "view_as";

/**
 * Lets admins see the gallery as a role or a user: `?view_as=role:<id>` or `?view_as=user:<id>`.
 *
 * It's in the address, so refreshing or opening a solution in a new tab can't switch back to the admin's own view
 * unnoticed. Use `link()` for links between gallery pages. It's ignored for everyone else, who only have one view.
 */
export function useViewAs() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const value = user?.is_admin ? params.get(VIEW_AS) : null;
  if (value === null) return { value, query: "", link: (path: string) => path, queryOptions: {} };

  // An invalid value is sent too: the server rejects it, whereas dropping it would show the admin's own view
  const kind = value.startsWith("user:") ? "view_as_user" : "view_as_role";
  const id = value.slice(value.indexOf(":") + 1);
  return {
    value,
    query: `?${kind}=${encodeURIComponent(id)}`,
    link: (path: string) => `${path}?${VIEW_AS}=${encodeURIComponent(value)}`,
    // Never show access that has since changed
    queryOptions: { staleTime: 0, gcTime: 0 },
  };
}
