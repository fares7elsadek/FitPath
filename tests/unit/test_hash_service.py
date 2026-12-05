from app.modules.auth.application.helpers.hash_service import HashService


def test_password_hash_and_verify(hash_service: HashService) -> None:
    h1 = hash_service.get_text_hash("S3cur3P@ssword!")
    h2 = hash_service.get_text_hash("S3cur3P@ssword!")

    assert h1 != "S3cur3P@ssword!"
    assert h1 != h2  # Argon2 uses unique random salt
    assert hash_service.verify_hashed_text("S3cur3P@ssword!", h1) is True
    assert hash_service.verify_hashed_text("wrong-password", h1) is False


def test_verify_and_update(hash_service: HashService) -> None:
    hashed = hash_service.get_text_hash("my-secret-pass")
    verified, updated = hash_service.verify_and_update("my-secret-pass", hashed)
    assert verified is True
    assert updated is None

    bad_verified, bad_updated = hash_service.verify_and_update("nope", hashed)
    assert bad_verified is False
    assert bad_updated is None


def test_verify_dummy_does_not_raise(hash_service: HashService) -> None:
    hash_service.verify_dummy("any-password")


def test_token_sha256_hashing_and_verification(hash_service: HashService) -> None:
    token = "header.payload.signature"
    digest = hash_service.hash_token(token)

    assert len(digest) == 64
    assert digest == hash_service.hash_token(token)
    assert hash_service.verify_token(token, digest) is True
    assert hash_service.verify_token("other.token.val", digest) is False
