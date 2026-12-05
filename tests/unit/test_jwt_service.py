from uuid import uuid4

import jwt
import pytest

from app.config import Settings
from app.modules.auth.application.helpers.jwt_service import JwtService
from app.shared.domain.exceptions import UnauthorizedException
from tests.conftest import FakeClock, make_test_settings


def test_access_token_roundtrip(jwt_service: JwtService) -> None:
    uid = uuid4()
    issued = jwt_service.create_access_token(
        user_id=uid,
        username="fares_dev",
        email="fares@example.com",
    )
    claims = jwt_service.verify_access_token(issued.token)

    assert claims.user_id == uid
    assert claims.username == "fares_dev"
    assert claims.email == "fares@example.com"


def test_access_token_expires_deterministically(
    jwt_service: JwtService,
    fake_clock: FakeClock,
) -> None:
    issued = jwt_service.create_access_token(
        user_id=uuid4(),
        username="fares_dev",
        email="fares@example.com",
    )
    fake_clock.advance(minutes=14)
    assert jwt_service.verify_access_token(issued.token).username == "fares_dev"

    fake_clock.advance(minutes=1)
    with pytest.raises(UnauthorizedException):
        jwt_service.verify_access_token(issued.token)


def test_refresh_token_roundtrip(jwt_service: JwtService) -> None:
    uid = uuid4()
    tid = uuid4()
    fid = uuid4()
    issued = jwt_service.create_refresh_token(token_id=tid, family_id=fid, user_id=uid)
    claims = jwt_service.verify_refresh_token(issued.token)

    assert claims.user_id == uid
    assert claims.token_id == tid
    assert claims.family_id == fid


def test_access_and_refresh_types_are_not_interchangeable(jwt_service: JwtService) -> None:
    uid = uuid4()
    access = jwt_service.create_access_token(uid, "fares_dev", "fares@example.com")
    refresh = jwt_service.create_refresh_token(uuid4(), uuid4(), uid)

    with pytest.raises(UnauthorizedException):
        jwt_service.verify_refresh_token(access.token)

    with pytest.raises(UnauthorizedException):
        jwt_service.verify_access_token(refresh.token)


def test_rejects_wrong_secret_and_malformed_tokens(
    test_settings: Settings,
    fake_clock: FakeClock,
) -> None:
    svc_a = JwtService(settings=test_settings, clock=fake_clock)
    svc_b = JwtService(
        settings=make_test_settings(jwt_secret="z" * 32),
        clock=fake_clock,
    )
    issued = svc_a.create_access_token(uuid4(), "fares_dev", "fares@example.com")

    with pytest.raises(UnauthorizedException):
        svc_b.verify_access_token(issued.token)

    with pytest.raises(UnauthorizedException):
        svc_a.verify_access_token("not.a.jwt")


def test_rejects_invalid_uuid_in_sub(test_settings: Settings, fake_clock: FakeClock) -> None:
    svc = JwtService(settings=test_settings, clock=fake_clock)
    bad = jwt.encode(
        {
            "sub": "not-a-uuid",
            "username": "fares",
            "email": "fares@example.com",
            "type": "access",
            "exp": int(fake_clock.now().timestamp()) + 300,
        },
        test_settings.jwt_secret.get_secret_value(),
        algorithm=test_settings.jwt_algorithm,
    )
    with pytest.raises(UnauthorizedException):
        svc.verify_access_token(bad)
