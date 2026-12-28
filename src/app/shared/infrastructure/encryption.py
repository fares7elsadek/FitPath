import base64
import binascii
import hashlib
from http import HTTPStatus

from cryptography.fernet import Fernet, InvalidToken
from pydantic import SecretStr

from app.shared.domain.exceptions import AppException


class SecretDecryptionError(AppException):
    """Raised when an encrypted secret cannot be decrypted with the configured ENCRYPTION_KEY."""

    def __init__(
        self,
        message: str = "Unable to decrypt stored API key. Verify ENCRYPTION_KEY configuration.",
    ) -> None:
        super().__init__(
            message=message,
            status_code=HTTPStatus.INTERNAL_SERVER_ERROR,
        )


def _derive_fernet_key(raw_secret: str) -> bytes:
    cleaned = raw_secret.strip()
    if len(cleaned) < 32:
        raise ValueError("ENCRYPTION_KEY must be at least 32 characters.")

    try:
        decoded = base64.urlsafe_b64decode(cleaned.encode("ascii"))
        if len(decoded) == 32:
            # Already a valid urlsafe base64-encoded 32-byte Fernet key.
            Fernet(cleaned.encode("ascii"))
            return cleaned.encode("ascii")
    except (ValueError, UnicodeEncodeError, binascii.Error):
        pass

    # Derive a deterministic 32-byte Fernet key from any >=32-char secret passphrase.
    digest = hashlib.sha256(cleaned.encode("utf-8")).digest()
    return base64.urlsafe_b64encode(digest)


def mask_api_key(plaintext: str) -> str:
    """Return a safe non-reversible display preview of an API key."""
    cleaned = plaintext.strip()
    if len(cleaned) <= 4:
        return "••••"
    if len(cleaned) <= 10:
        return f"••••{cleaned[-4:]}"
    return f"{cleaned[:4]}••••{cleaned[-4:]}"


class SecretEncryptionService:
    """Symmetric authenticated encryption (Fernet / AES-128-CBC + HMAC-SHA256) for stored secrets."""

    def __init__(self, key: SecretStr | str) -> None:
        raw = key.get_secret_value() if isinstance(key, SecretStr) else key
        self._fernet = Fernet(_derive_fernet_key(raw))

    def encrypt(self, plaintext: str) -> str:
        cleaned = plaintext.strip()
        if not cleaned:
            raise ValueError("Secret value to encrypt cannot be empty.")
        return self._fernet.encrypt(cleaned.encode("utf-8")).decode("ascii")

    def decrypt(self, ciphertext: str) -> str:
        cleaned = ciphertext.strip()
        if not cleaned:
            raise SecretDecryptionError("Stored encrypted API key is empty.")
        try:
            return self._fernet.decrypt(cleaned.encode("ascii")).decode("utf-8")
        except (InvalidToken, UnicodeEncodeError, UnicodeDecodeError) as exc:
            raise SecretDecryptionError() from exc

    def preview_encrypted(self, ciphertext: str) -> str:
        try:
            return mask_api_key(self.decrypt(ciphertext))
        except SecretDecryptionError:
            return "••••••••"
