"""Browser acceptance using the real simulation panels and isolated mock HTTP."""
import json
from playwright.sync_api import sync_playwright, expect

BASE = "http://127.0.0.1:4173"
OWNER = "e5100000-0000-4000-8000-000000000002"
REV = "a" * 32
lines = [
    {"destination_id":"s1","destination_name":"Savings","destination_kind":"wallet","requested_kobo":5000000,"amount_kobo":5000000,"status":"planned"},
    {"destination_id":"b1","destination_name":"Family","destination_kind":"beneficiary","requested_kobo":5000000,"amount_kobo":5000000,"status":"planned"}
]
state = {"credit": None, "run": False}
errors = []
requests = []
def report():
    c = state["credit"]
    executed = state["run"]
    return {"state":"ready","mode":"simulation","received_kobo":str(c["amount_kobo"] if c else 0),
        "available_kobo":str(15000000 if executed else c["amount_kobo"] if c else 0),
        "savings_kobo":str(5000000 if executed else 0),"beneficiary_kobo":str(5000000 if executed else 0),
        "truncated":False,"destinations":[], "credits":[c] if c else []}
with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    context = browser.new_context(viewport={"width":390,"height":844},accept_downloads=True)
    page = context.new_page()
    page.on("pageerror",lambda error: errors.append(str(error)))
    def handle(route):
        req = route.request
        if not req.url.startswith(BASE + "/"):
            errors.append("External call: "+req.url); route.abort(); return
        if req.url not in [BASE+"/api/admin",BASE+"/api/payments"]:
            route.continue_(); return
        body=req.post_data_json
        op=body.get("operation",body.get("action"))
        requests.append(op)
        def send(v,status=200):
            route.fulfill(status=status,content_type="application/json",body=json.dumps(v))
        if op in ["simulation_summary","simulation-summary"]:
            send(report()); return
        if op=="simulation_credit":
            q=body["payload"]
            assert body["target"]==OWNER and q["confirm"] is True and q["amount"]==25000000
            assert not state["credit"]
            state["credit"]={"id":q["id"],"amount_kobo":q["amount"],"credited_at":"2026-12-15T10:00:00Z","cycle":"2026-12","run":None,"allocations":[]}
            send({"state":"credited","id":q["id"]}); return
        if op=="simulation-review":
            assert body["credit"]==state["credit"]["id"]
            send({"state":"ready","credit_id":body["credit"],"revision":REV,"amount_kobo":25000000,"remaining_kobo":15000000,"due_date":"2026-12-25","lines":lines}); return
        if op=="simulation-run":
            assert not state["run"] and body["credit"]==state["credit"]["id"] and body["revision"]==REV and body["confirm"] is True
            state["run"]=True
            state["credit"]["run"]={"trigger_kind":"manual","executed_at":"2026-12-15T10:01:00Z","remaining_kobo":15000000}
            state["credit"]["allocations"]=lines
            send({"state":"executed"}); return
        errors.append("Unexpected operation "+str(op));send({},400)
    context.route("**/*",handle)
    page.goto(BASE+"/tests/browser/simulation.html")
    admin=page.get_by_role("region",name="Simulated salary funding")
    customer=page.get_by_role("region",name="Simulation account")
    expect(admin).to_be_visible()
    expect(customer).to_be_visible()
    admin.get_by_label("Simulated salary amount (₦)").fill("250000")
    admin.get_by_role("button",name="Review simulated credit").click()
    admin.get_by_role("button",name="Confirm simulated credit").click()
    expect(admin.get_by_text("Simulated salary credited.")).to_be_visible()
    customer.get_by_role("button",name="Refresh simulated balances").click()
    expect(customer.get_by_role("heading",name="₦250,000.00").first).to_be_visible()
    customer.locator("summary").click()
    customer.get_by_role("button",name="Run Split Now · review").click()
    expect(customer.get_by_role("heading",name="Review immediate simulated split")).to_be_visible()
    customer.get_by_role("button",name="Confirm simulated split").click()
    expect(customer.get_by_role("heading",name="₦150,000.00")).to_be_visible()
    expect(customer.get_by_text("External beneficiary (no bank credit)",exact=False)).to_be_visible()
    expect(customer.get_by_role("button",name="Run Split Now · review")).to_have_count(0)
    with page.expect_download() as d:
        customer.get_by_role("button",name="Download simulated CSV statement").click()
    assert "SIMULATION" in d.value.path().read_text()
    with page.expect_download() as d:
        customer.get_by_role("button",name="Download simulated PDF statement").click()
    assert d.value.path().read_bytes().startswith(b"%PDF")
    assert requests.count("simulation_credit")==1 and requests.count("simulation-run")==1
    assert not errors, errors
    browser.close()
