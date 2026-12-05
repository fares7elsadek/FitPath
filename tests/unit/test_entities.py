from datetime import UTC, datetime, timedelta
from uuid import uuid4

from pydantic import ValidationError
import pytest

from app.modules.auth.domain.entities.refreshtoken_entity import RefreshToken
from app.modules.auth.domain.entities.user_entity import User


def test_user_entity_normalizes_email_and_strips_whitespace() -> None:
    user = User(
        firstname="  Fares ",
        lastname=" Elsadek ",
        email="  Fares@Example.COM ",
        username="fares_dev",
        password_hash="x" * 32,
    )
    assert user.firstname == "Fares"
    assert user.lastname == "Elsadek"
    assert user.email == "fares@example.com"


def test_user_entity_rejects_invalid_username_and_extra_fields() -> None:
    with pytest.raises(ValidationError):
        User(
            firstname="Fares",
            lastname="Elsadek",
            email="fares@example.com",
            username="bad user!",
            password_hash="x" * 32,
        )

    with pytest.raises(ValidationError):
        User(
            firstname="Fares",
            lastname="Elsadek",
            email="fares@example.com",
            username="fares_dev",
            password_hash="x" * 32,
            unexpected="boom",  # type: ignore[call-arg]
        )


def test_refresh_token_entity_requires_64_char_sha256_hash() -> None:
    with pytest.raises(ValidationError):
        RefreshToken(
            user_id=uuid4(),
            token_hash="too-short",
            expires_at=datetime.now(UTC) + timedelta(days=1),
        )
