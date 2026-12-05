from fastapi import Request
from sqlalchemy.orm import DeclarativeBase

class Base(DeclarativeBase):
    pass

async def get_db(request: Request):
    """Return the DB database instance attached during lifespan."""
    async with request.app.sessiondb_local() as db:
        try:
            yield db
            await db.commit()
        except Exception:
            await db.rollback()
            raise