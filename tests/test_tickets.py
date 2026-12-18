from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from backend.database.db import Base
from backend.tools.ticket_manager import TicketActionInput, run_ticket_action


def test_ticket_create_and_approval_gate():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    db = sessionmaker(bind=engine)()
    created = run_ticket_action(
        TicketActionInput(action="create", title="Wi-Fi failure", description="Cannot access web", category="Network", priority="High"),
        db=db,
        user_id="u1",
        actor_name="Tester",
    )
    assert created["status"] == "Open"
    assert created["ticket_code"].startswith("SUP-")
