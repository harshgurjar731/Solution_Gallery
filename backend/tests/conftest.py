import os
import tempfile

_tmp = tempfile.mkdtemp(prefix="sg-test-")
os.environ.update(
    ENVIRONMENT="test",
    DATABASE_URL=f"sqlite:///{_tmp}/test.db",
    AUTO_CREATE_TABLES="true",
    STORAGE_BACKEND="local",
    LOCAL_STORAGE_PATH=f"{_tmp}/blobs",
    ADMIN_EMAIL="admin@test.io",
    ADMIN_PASSWORD="Admin12345!",
    STATIC_DIR=f"{_tmp}/static",
)
