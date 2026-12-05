from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.auth.application.helpers.hash_service import HashService
from app.modules.auth.domain.entities.refreshtoken_entity import RefreshToken
from app.modules.auth.domain.entities.user_entity import User
from app.modules.auth.infrastructure.models.user_model import UserModel
from app.modules.auth.infrastructure.repositories.sqlalchemy_refreshtoken_repository import (
    SqlAlchemyRefreshTokenRepository,
)
from app.modules.auth.infrastructure.repositories.sqlalchemy_user_repository import (
    SqlAlchemyUserRepository,
)

pytestmark = pytest.mark.integration


async def test_refresh_token_repository_lifecycle_and_family_revocation(
    db_session: AsyncSession,
    hash_service: HashService,
) -> None:
    user_repo = SqlAlchemyUserRepository(db_session)
    token_repo = SqlAlchemyRefreshTokenRepository(db_session)

    now = datetime(2026, 12, 5, 12, 0, 0, tzinfo=UTC)
    user = await user_repo.create(
        User(
            firstname="Fares",
            lastname="Elsadek",
            email="tokens@example.com",
            username="token_user",
            password_hash=hash_service.get_text_hash("StrongPassword123!"),
        )
    )

    fam_a = uuid4()
    fam_b = uuid4()

    t1 = await token_repo.create(
        RefreshToken(
            family_id=fam_a,
            user_id=user.id,
            token_hash=hash_service.hash_token("raw-token-1"),
            expires_at=now + timedelta(days=14),
            created_at=now,
        )
    )
    t2 = await token_repo.create(
        RefreshToken(
            family_id=fam_a,
            user_id=user.id,
            token_hash=hash_service.hash_token("raw-token-2"),
            expires_at=now + timedelta(days=14),
            created_at=now,
        )
    )
    t3 = await token_repo.create(
        RefreshToken(
            family_id=fam_b,
            user_id=user.id,
            token_hash=hash_service.hash_token("raw-token-3"),
            expires_at=now + timedelta(days=14),
            created_at=now,
        )
    )

    assert await token_repo.revoke_by_id(t1.id, replaced_by_id=t2.id, now=now) is True
    assert await token_repo.revoke_by_id(t1.id, now=now) is False

    fetched_t1 = await token_repo.get_by_user(user.id, t1.id)
    assert fetched_t1 is not None
    assert fetched_t1.revoked_at is not None
    assert fetched_t1.replaced_by_id == t2.id

    # Revoking family A revokes t2 without affecting family B (t3)
    revoked_count = await token_repo.revoke_family(fam_a, now=now)
    assert revoked_count == 1
    fetched_t3 = await token_repo.get_by_user(user.id, t3.id)
    assert fetched_t3 is not None and fetched_t3.revoked_at is None

    # Cascade delete on user removes tokens
    await db_session.execute(delete(UserModel).where(UserModel.id == user.id))
    await db_session.flush()
    assert await token_repo.get_by_user(user.id, t3.id) is None
