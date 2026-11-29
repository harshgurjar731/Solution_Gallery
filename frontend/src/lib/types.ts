export type AssetKind = "video" | "presentation" | "document" | "image" | "link" | "other";

export interface RoleBrief {
  id: string;
  name: string;
  color: string;
}

export interface User {
  id: string;
  email: string;
  full_name: string;
  is_admin: boolean;
  is_active: boolean;
  organization: string | null;
  job_title: string | null;
  must_change_password: boolean;
  /** Email & password come from ADMIN_EMAIL / ADMIN_PASSWORD on the server */
  credentials_managed: boolean;
  created_at: string;
  last_login_at: string | null;
  roles: RoleBrief[];
}

export interface Role {
  id: string;
  name: string;
  description: string | null;
  color: string;
  created_at: string;
  user_count: number;
}

export interface ProjectBrief {
  id: string;
  name: string;
  slug: string;
  color: string;
}

export interface Project extends ProjectBrief {
  description: string | null;
  created_at: string;
  updated_at: string;
  solution_count: number;
  published_count: number;
}

export interface Asset {
  id: string;
  kind: AssetKind;
  title: string;
  description: string | null;
  file_name: string | null;
  content_type: string | null;
  size_bytes: number;
  duration_seconds: number | null;
  is_featured: boolean;
  sort_order: number;
  url: string | null;
  download_url: string | null;
  thumbnail_url: string | null;
  embed_url: string | null;
  external_url: string | null;
  blob_path: string | null;
  created_at: string;
}

export interface Grant {
  id?: string;
  user_id: string | null;
  role_id: string | null;
  show_description: boolean;
  show_try_url: boolean;
  allow_download: boolean;
  asset_mode: "all" | "selected";
  asset_ids: string[];
  principal_type?: "user" | "role";
  principal_name?: string;
  principal_color?: string | null;
  principal_email?: string | null;
}

export interface SolutionCard {
  id: string;
  name: string;
  slug: string;
  tagline: string | null;
  industry: string | null;
  tags: string[];
  status: "draft" | "published";
  project: ProjectBrief;
  cover_url: string | null;
  video_count: number;
  asset_count: number;
  has_try_url: boolean;
  updated_at: string;
}

export interface SolutionAdmin {
  id: string;
  name: string;
  slug: string;
  tagline: string | null;
  description_md: string;
  industry: string | null;
  tags: string[];
  try_url: string | null;
  status: "draft" | "published";
  project: ProjectBrief;
  cover_url: string | null;
  storage_prefix: string;
  assets: Asset[];
  grants: Grant[];
  created_at: string;
  updated_at: string;
}

export interface SolutionView {
  id: string;
  name: string;
  tagline: string | null;
  description_md: string | null;
  industry: string | null;
  tags: string[];
  try_url: string | null;
  project: ProjectBrief;
  cover_url: string | null;
  allow_download: boolean;
  featured_video: Asset | null;
  other_videos: Asset[];
  assets: Asset[];
  updated_at: string;
}

export interface Stats {
  users: number;
  active_users: number;
  roles: number;
  projects: number;
  solutions: number;
  published: number;
  assets: number;
  storage_bytes: number;
  asset_kinds: Record<string, number>;
  views_30d: number;
  tryouts_30d: number;
  top_solutions: { id: string; name: string; views: number }[];
  recent_activity: { id: string; user: string; action: string; target: string | null; created_at: string }[];
}
