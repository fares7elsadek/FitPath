from uuid import uuid4

import pytest

from app.modules.auth.application.use_cases.get_current_user_usecase import (
    CurrentUserAction,
)
from app.modules.auth.domain.entities.user_entity import User
from app.shared.domain.exceptions import UnauthorizedException
from tests.conftest import FakeUserRepository


async def test_get_current_user_returns_active_user(sample_user: User) -> None:
    repo = FakeUserRepository([sample_user])
    uc = CurrentUserAction(user_repo=repo)

    res = await uc.execute(user_id=sample_user.id)
    assert res.id == sample_user.id
    assert res.email == sample_user.email
    assert res.username == sample_user.username


async def test_get_current_user_raises_401_when_missing(sample_user: User) -> None:
    repo = FakeUserRepository([])
    uc = CurrentUserAction(user_repo=repo)

    with pytest.raises(UnauthorizedException):
        await uc.execute(user_id=uuid4())


async def test_get_current_user_raises_401_when_inactive(sample_user: User) -> None:
    sample_user.is_active = False
    repo = FakeUserRepository([sample_user])
    uc = CurrentUserAction(user_repo=repo)

    with pytest.raises(UnauthorizedException):
        await uc.execute(user_id=sample_user.id)
