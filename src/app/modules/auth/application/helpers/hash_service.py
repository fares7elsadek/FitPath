import hashlib
import hmac

from pwdlib import PasswordHash

_PASSWORD_HASHER = PasswordHash.recommended()
_DUMMY_HASH: str | None = None


def _get_dummy_hash() -> str:
    global _DUMMY_HASH
    if _DUMMY_HASH is None:
        _DUMMY_HASH = _PASSWORD_HASHER.hash("fitpath-constant-time-dummy-secret")
    return _DUMMY_HASH


class HashService:
    def __init__(self, password_hash: PasswordHash | None = None) -> None:
        self.password_hash = password_hash or _PASSWORD_HASHER

    def get_text_hash(self, text: str) -> str:
        return self.password_hash.hash(text)

    def verify_hashed_text(self, plain_text: str, hashed_text: str) -> bool:
        return self.password_hash.verify(plain_text, hashed_text)

    def verify_and_update(
        self,
        plain_text: str,
        hashed_text: str,
    ) -> tuple[bool, str | None]:
        return self.password_hash.verify_and_update(plain_text, hashed_text)

    def verify_dummy(self, plain_text: str) -> None:
        """Execute a dummy Argon2 verification to reduce timing differences."""
        self.password_hash.verify(plain_text, _get_dummy_hash())

    def hash_token(self, token: str) -> str:
        return hashlib.sha256(token.encode("utf-8")).hexdigest()

    def verify_token(self, token: str, token_hash: str) -> bool:
        return hmac.compare_digest(self.hash_token(token), token_hash)
