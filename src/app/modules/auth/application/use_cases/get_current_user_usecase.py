from uuid import UUID

from app.modules.auth.application.dtos.current_user_response_dto import (
    CurrentUserResponse,
)
from app.modules.auth.domain.repository.user_repository import UserRepository
from app.shared.domain.exceptions import UnauthorizedException


class CurrentUserAction:
    def __init__(self, user_repo: UserRepository) -> None:
        self.user_repo = user_repo

    async def execute(self, user_id: UUID) -> CurrentUserResponse:
        user = await self.user_repo.get_user_by_id(user_id=user_id)
        if user is None or not user.is_active:
            raise UnauthorizedException()
        return CurrentUserResponse.model_validate(user)
