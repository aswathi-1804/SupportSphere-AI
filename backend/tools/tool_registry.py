from backend.tools.dns_lookup import DnsLookupInput, run_dns_lookup
from backend.tools.knowledge_search import KnowledgeSearchInput, run_knowledge_search
from backend.tools.log_analyzer import LogAnalyzerInput, run_log_analyzer
from backend.tools.network_checker import NetworkCheckInput, run_network_check
from backend.tools.notification import NotificationInput, run_notification
from backend.tools.summarizer import SummarizerInput, run_summarizer
from backend.tools.system_info import SystemInfoInput, run_system_info
from backend.tools.ticket_manager import TicketActionInput, run_ticket_action

REGISTERED_TOOLS = {
    "network_connectivity_checker": {
        "schema": NetworkCheckInput,
        "runner": lambda args, **_kw: run_network_check(args),
        "permission": "read",
    },
    "dns_lookup": {
        "schema": DnsLookupInput,
        "runner": lambda args, **_kw: run_dns_lookup(args),
        "permission": "read",
    },
    "system_info": {
        "schema": SystemInfoInput,
        "runner": lambda args, **_kw: run_system_info(args),
        "permission": "read",
    },
    "error_log_analyzer": {
        "schema": LogAnalyzerInput,
        "runner": lambda args, **_kw: run_log_analyzer(args),
        "permission": "read",
    },
    "knowledge_search": {
        "schema": KnowledgeSearchInput,
        "runner": lambda args, **_kw: run_knowledge_search(args),
        "permission": "read",
    },
    "ticket_manager": {
        "schema": TicketActionInput,
        "runner": lambda args, **kw: run_ticket_action(args, kw["db"], kw["user_id"], kw["actor_name"], kw.get("approved", False)),
        "permission": "write",
    },
    "troubleshooting_summarizer": {
        "schema": SummarizerInput,
        "runner": lambda args, **_kw: run_summarizer(args),
        "permission": "read",
    },
    "notification_service": {
        "schema": NotificationInput,
        "runner": lambda args, **kw: run_notification(args, kw["db"], kw["user_id"]),
        "permission": "write",
    },
}
