from backend.agent.planner import classify_issue, create_execution_plan


def test_issue_classification():
    assert classify_issue("Laptop connected to Wi-Fi but cannot load websites") == "Network"
    assert classify_issue("Printer stuck in spooling offline state") == "Hardware"
    assert classify_issue("MSI installer error 1603") == "Software"
    assert classify_issue("Password expired and MFA locked out") == "Account access"


def test_execution_plan_steps():
    plan = create_execution_plan("Network")
    assert len(plan) == 4
    assert "Network" in plan[0]
