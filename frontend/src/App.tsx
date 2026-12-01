import { Fragment, lazy, Suspense, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AdminLayout } from "./components/layout/AdminLayout";
import { AppShell } from "./components/layout/AppShell";
import { SessionExpiredDialog } from "./components/SessionExpiredDialog";
import { PageLoader } from "./components/ui/Misc";
import { useAuth } from "./lib/auth";
import AccountPage, { ForcePasswordChange } from "./pages/AccountPage";
import { LoginPage } from "./pages/LoginPage";

const GalleryPage = lazy(() => import("./pages/user/GalleryPage"));
const SolutionPage = lazy(() => import("./pages/user/SolutionPage"));
const Dashboard = lazy(() => import("./pages/admin/Dashboard"));
const ProjectsPage = lazy(() => import("./pages/admin/ProjectsPage"));
const SolutionsPage = lazy(() => import("./pages/admin/SolutionsPage"));
const SolutionEditor = lazy(() => import("./pages/admin/SolutionEditor"));
const UsersPage = lazy(() => import("./pages/admin/UsersPage"));
const RolesPage = lazy(() => import("./pages/admin/RolesPage"));
const SettingsPage = lazy(() => import("./pages/admin/SettingsPage"));

function RequireAuth({ children, admin }: { children: ReactNode; admin?: boolean }) {
  const { user, loading, sessionExpired } = useAuth();
  const loc = useLocation();
  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  if (admin && !user.is_admin) return <Navigate to="/" replace />;
  return (
    // Keyed by user, so if the user changes, the page starts fresh and can't show the previous user's unsaved edits
    <Fragment key={user.id}>
      {children}
      {user.must_change_password && <ForcePasswordChange />}
      {sessionExpired && <SessionExpiredDialog />}
    </Fragment>
  );
}

export function App() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          element={
            <RequireAuth>
              <AppShell />
            </RequireAuth>
          }
        >
          <Route index element={<GalleryPage />} />
          <Route path="solutions/:id" element={<SolutionPage />} />
          <Route path="account" element={<AccountPage />} />
        </Route>
        <Route
          path="admin"
          element={
            <RequireAuth admin>
              <AdminLayout />
            </RequireAuth>
          }
        >
          <Route index element={<Dashboard />} />
          <Route path="projects" element={<ProjectsPage />} />
          <Route path="solutions" element={<SolutionsPage />} />
          <Route path="solutions/new" element={<SolutionEditor />} />
          <Route path="solutions/:id" element={<SolutionEditor />} />
          <Route path="users" element={<UsersPage />} />
          <Route path="roles" element={<RolesPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
