from uuid import UUID

from app.modules.auth.domain.repository.user_repository import UserRepository
from app.modules.auth.application.dtos.current_user_response_dto import CurrentUserResponse


class CurrentUserAction:

    def __init__(
        self,
        user_repo: UserRepository
    ):
        self.user_repo = user_repo


    async def execute(
        self,
        user_id: UUID
    ):
        user = await self.user_repo.get_user_by_id(user_id=user_id)
        return CurrentUserResponse.model_validate(user)



