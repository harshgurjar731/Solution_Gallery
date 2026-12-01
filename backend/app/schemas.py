from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, HttpUrl, field_validator


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------------------------------------------------------------------------- Auth
class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=200)


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=200)


class RoleBrief(ORM):
    id: str
    name: str
    color: str


class UserOut(ORM):
    id: str
    email: str
    full_name: str
    is_admin: bool
    is_active: bool
    organization: str | None = None
    job_title: str | None = None
    must_change_password: bool = False
    credentials_managed: bool = False
    created_at: datetime
    last_login_at: datetime | None = None
    roles: list[RoleBrief] = []


class UserCreate(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=1, max_length=200)
    password: str | None = Field(default=None, max_length=200)
    is_admin: bool = False
    is_active: bool = True
    organization: str | None = None
    job_title: str | None = None
    role_ids: list[str] = []


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=1, max_length=200)
    is_admin: bool | None = None
    is_active: bool | None = None
    organization: str | None = None
    job_title: str | None = None
    role_ids: list[str] | None = None


class UserCreated(BaseModel):
    user: UserOut
    temporary_password: str | None = None


# ---------------------------------------------------------------------------- Roles
class RoleIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = None
    color: str = Field(default="#6366f1", pattern=r"^#[0-9a-fA-F]{6}$")


class RoleOut(ORM):
    id: str
    name: str
    description: str | None
    color: str
    created_at: datetime
    user_count: int = 0


# ---------------------------------------------------------------------------- Projects
class ProjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = None
    color: str = Field(default="#6366f1", pattern=r"^#[0-9a-fA-F]{6}$")


class ProjectOut(ORM):
    id: str
    name: str
    slug: str
    description: str | None
    color: str
    created_at: datetime
    updated_at: datetime
    solution_count: int = 0
    published_count: int = 0


class ProjectBrief(ORM):
    id: str
    name: str
    slug: str
    color: str


# ---------------------------------------------------------------------------- Assets
AssetKind = Literal["video", "presentation", "document", "image", "link", "other"]


class AssetOut(BaseModel):
    id: str
    kind: AssetKind
    title: str
    description: str | None = None
    file_name: str | None = None
    content_type: str | None = None
    size_bytes: int = 0
    duration_seconds: int | None = None
    is_featured: bool = False
    sort_order: int = 0
    url: str | None = None
    download_url: str | None = None
    thumbnail_url: str | None = None
    embed_url: str | None = None
    external_url: str | None = None
    blob_path: str | None = None
    created_at: datetime


class AssetUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    description: str | None = None
    kind: AssetKind | None = None
    is_featured: bool | None = None
    duration_seconds: int | None = None


class AssetLinkIn(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    url: HttpUrl
    kind: AssetKind = "link"
    description: str | None = None


class AssetOrderIn(BaseModel):
    asset_ids: list[str]


# ---------------------------------------------------------------------------- Solutions
class SolutionIn(BaseModel):
    project_id: str
    name: str = Field(min_length=1, max_length=200)
    tagline: str | None = Field(default=None, max_length=300)
    description_md: str = ""
    industry: str | None = Field(default=None, max_length=120)
    tags: list[str] = []
    try_url: str | None = None
    status: Literal["draft", "published"] = "draft"

    @field_validator("try_url")
    @classmethod
    def _url(cls, v: str | None) -> str | None:
        if v and not v.startswith(("http://", "https://")):
            raise ValueError("Try-out link must start with http:// or https://")
        return v or None


class SolutionUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    tagline: str | None = Field(default=None, max_length=300)
    description_md: str | None = None
    industry: str | None = Field(default=None, max_length=120)
    tags: list[str] | None = None
    try_url: str | None = None
    status: Literal["draft", "published"] | None = None

    @field_validator("try_url")
    @classmethod
    def _url(cls, v: str | None) -> str | None:
        if v and not v.startswith(("http://", "https://")):
            raise ValueError("Try-out link must start with http:// or https://")
        return v


class GrantIn(BaseModel):
    user_id: str | None = None
    role_id: str | None = None
    show_description: bool = True
    show_try_url: bool = True
    allow_download: bool = True
    asset_mode: Literal["all", "selected"] = "all"
    asset_ids: list[str] = []


class GrantOut(GrantIn):
    id: str
    principal_name: str
    principal_type: Literal["user", "role"]
    principal_color: str | None = None
    principal_email: str | None = None


class GrantsReplaceIn(BaseModel):
    grants: list[GrantIn]


class BulkAccessIn(BaseModel):
    """Gives one user or role access to several solutions, with all of each solution's assets."""

    solution_ids: list[str] = Field(min_length=1, max_length=500)
    user_id: str | None = None
    role_id: str | None = None
    show_description: bool = True
    show_try_url: bool = True
    allow_download: bool = True
    dry_run: bool = False  # report what would change, without saving it


class BulkAccessOut(BaseModel):
    added: list[str]  # solution ids
    unchanged: list[str]  # the audience already had its own access, which is never changed
    via_role: list[str]  # part of `added`: the user could already see these through a role, and may now see more


class SolutionCard(BaseModel):
    id: str
    name: str
    slug: str
    tagline: str | None
    industry: str | None
    tags: list[str]
    status: str
    project: ProjectBrief
    cover_url: str | None
    video_count: int
    asset_count: int
    has_try_url: bool
    updated_at: datetime


class SolutionAdminOut(BaseModel):
    id: str
    name: str
    slug: str
    tagline: str | None
    description_md: str
    industry: str | None
    tags: list[str]
    try_url: str | None
    status: str
    project: ProjectBrief
    cover_url: str | None
    storage_prefix: str
    assets: list[AssetOut]
    grants: list[GrantOut]
    created_at: datetime
    updated_at: datetime


class SolutionView(BaseModel):
    """What a specific viewer is allowed to see."""

    id: str
    name: str
    tagline: str | None
    description_md: str | None
    industry: str | None
    tags: list[str]
    try_url: str | None
    project: ProjectBrief
    cover_url: str | None
    allow_download: bool
    featured_video: AssetOut | None
    other_videos: list[AssetOut]
    assets: list[AssetOut]
    updated_at: datetime


class EventIn(BaseModel):
    action: Literal["view", "try_out", "asset_open", "download"]
    asset_id: str | None = None


# ---------------------------------------------------------------------------- AI
class AIGenerateIn(BaseModel):
    solution_name: str = Field(min_length=1, max_length=200)
    tagline: str | None = None
    problem: str | None = None
    audience: str | None = None
    features: str | None = None
    technology: str | None = None
    benefits: str | None = None
    notes: str | None = None
    tone: Literal["professional", "persuasive", "technical", "friendly"] = "professional"
    length: Literal["short", "medium", "detailed"] = "medium"
    mode: Literal["generate", "improve"] = "generate"
    existing_md: str | None = None


class AISuggestOut(BaseModel):
    tagline: str = ""
    industry: str = ""
    tags: list[str] = []
