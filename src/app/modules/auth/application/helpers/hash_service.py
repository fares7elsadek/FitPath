import hashlib
import hmac
from pwdlib import PasswordHash


class HashService:

    def __init__(self):
        self.password_hash = PasswordHash.recommended()

    def get_text_hash(self, text: str) -> str:
        return self.password_hash.hash(text)

    def verify_hashed_text(self, plain_text: str, hashed_text: str) -> bool:
        return self.password_hash.verify(plain_text, hashed_text)

    def hash_token(self, token: str) -> str:
        return hashlib.sha256(token.encode("utf-8")).hexdigest()

    def verify_token(self, token: str, token_hash: str) -> bool:
        return hmac.compare_digest(self.hash_token(token), token_hash)
    