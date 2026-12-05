from uuid import uuid4

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.shared.infrastructure.logging import request_id_ctx


class RequestIDMiddleware:
    """ASGI middleware that binds an X-Request-ID correlation ID per HTTP request."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        incoming_id: str | None = None
        for key, value in scope.get("headers", []):
            if key.lower() == b"x-request-id":
                incoming_id = value.decode("latin-1").strip()
                break

        req_id = incoming_id or str(uuid4())
        token = request_id_ctx.set(req_id)

        async def send_with_request_id(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["X-Request-ID"] = req_id
            await send(message)

        try:
            await self.app(scope, receive, send_with_request_id)
        finally:
            request_id_ctx.reset(token)
