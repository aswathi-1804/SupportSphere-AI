from backend.tools.log_analyzer import LogAnalyzerInput, run_log_analyzer
from backend.tools.system_info import SystemInfoInput, run_system_info


def test_log_analyzer_extracts_errors():
    res = run_log_analyzer(LogAnalyzerInput(log_content="INFO startup\nERROR ETIMEDOUT outlook.office365.com\n"))
    assert res["error_count"] == 1
    assert res["injection_flags"] == 0


def test_system_info_returns_non_sensitive_server_metadata():
    res = run_system_info(SystemInfoInput())
    assert "server_environment" in res
    assert "python_version" in res["server_environment"]
