"""Isolated browser acceptance of the real WalletAdminPanel, mocked HTTP."""
import json
from playwright.sync_api import sync_playwright, expect

BASE = "http://127.0.0.1:4173"
OWNER = "ab000000-0000-4000-8000-000000000001"
WALLET = "ab000000-0000-4000-8000-000000000003"
REV = "a" * 64

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    context = browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
    page = context.new_page()
    errors, external, prepares, cancels, submits = [], [], [], [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    state = {"mode": "disabled", "funding": None, "failure": None, "revision": REV, "submission": False}
    def route_request(route):
        req = route.request
        if not req.url.startswith(BASE + "/"):
            external.append(req.url)
            route.abort()
            return
        if req.url != BASE + "/api/admin":
            route.continue_()
            return
        body = req.post_data_json
        op = body["operation"]
        def send(data, status=200):
            route.fulfill(status=status, content_type="application/json", body=json.dumps(data))
        if op == "wallet_review":
            if state["mode"] != "review_only":
                send({"state": state["mode"]})
                return
            send({"state":"review_only","customer":body["target"],"wallet_id":WALLET,
                  "wallet_reference":"salary_wallet_"+body["target"],"review_revision":state["revision"],
                  "banks":[{"bank":"Fixture Bank","bank_code":"035","suffix":"0091"}],
                  "funding_enabled":False,"submission_enabled":state["submission"],"funding_cycle":"2026-12-01","funding_request":state["funding"],
                  "rules":[{"id":"fixture","name":"Savings","destination":"Emergency","kind":"percentage",
                            "destination_kind":"wallet","amount":2500,"priority":1}]})
        elif op == "wallet_prepare":
            q = body["payload"]
            prepares.append(q)
            assert body["target"] == OWNER
            if state["failure"] == "before":
                state["failure"] = None
                send({},503)
                return
            if state["failure"] == "mismatch":
                state["failure"] = None
                send({"state":"ready","id":"wrong"})
                return
            state["funding"] = {"id":q["id"],"amount":q["amount"],"state":"ready","posted":False,"can_cancel":True}
            if state["failure"] == "after":
                state["failure"] = None
                send({},503)
                return
            send({"state":"ready","id":q["id"],"replay":False})
        elif op == "wallet_submit":
            q = body["payload"]
            submits.append(q)
            assert body["target"] == OWNER and q["confirm"] is True
            assert q["id"] == state["funding"]["id"] and q["amount"] == state["funding"]["amount"]
            state["funding"]["state"] = "submitting"
            send({"state":"unconfirmed","id":q["id"]},202)
        elif op == "wallet_cancel":
            q = body["payload"]
            cancels.append(q)
            assert body["target"] == OWNER
            assert state["funding"]["id"] == q["id"] and state["funding"]["state"] == "ready"
            state["funding"] = None
            send({"state":"cancelled","id":q["id"],"replay":False})
        else:
            external.append("unexpected operation "+op)
            send({},400)
    context.route("**/*", route_request)
    page.goto(BASE + "/tests/browser/wallet-admin.html")
    review = page.get_by_role("button", name="Review wallet account")
    review.click()
    expect(page.get_by_text("Wallet administration is disabled.")).to_be_visible()
    refresh = page.get_by_role("button",name="Refresh wallet review")
    state["mode"] = "held"
    refresh.click()
    expect(page.get_by_text("Wallet review unavailable", exact=False)).to_be_visible()
    state["mode"] = "review_only"
    refresh.click()
    expect(page.get_by_text("Fixture Bank",exact=False)).to_be_visible()
    expect(page.get_by_text("•••• 0091",exact=False)).to_be_visible()
    amount = page.get_by_label("Salary amount (₦)")
    amount.fill("0")
    page.get_by_role("button",name="Review amount").click()
    expect(page.get_by_text("Enter a valid positive naira amount.")).to_be_visible()
    amount.fill("1000.25")
    page.get_by_role("button",name="Review amount").click()
    expect(page.get_by_text("Confirm preparation of ₦1,000.25",exact=False)).to_be_visible()
    page.get_by_role("button",name="Cancel review").click()
    expect(amount).to_be_visible()
    assert prepares == []
    amount.fill("1000.25")
    page.get_by_role("button",name="Review amount").click()
    confirm = page.get_by_role("button",name="Confirm preparation")
    state["failure"] = "before"
    confirm.click()
    expect(page.get_by_role("alert")).to_be_visible()
    expect(confirm).to_be_disabled()
    expect(page.get_by_role("button",name="Cancel review")).to_be_disabled()
    assert len(prepares) == 1
    original = prepares[0].copy()
    assert original["amount"] == 100025 and original["revision"] == REV and original["wallet"] == WALLET
    refresh.click()
    expect(confirm).to_be_enabled()
    state["failure"] = "mismatch"
    confirm.click()
    expect(confirm).to_be_disabled()
    expect(page.get_by_text("Preparation recorded. No payment was submitted.")).to_have_count(0)
    assert prepares[1] == original
    refresh.click()
    expect(confirm).to_be_enabled()
    state["failure"] = "after"
    confirm.click()
    expect(confirm).to_be_disabled()
    assert prepares[2] == original
    refresh.click()
    expect(page.get_by_text("Prepared only. No funds have moved.")).to_be_visible()
    expect(confirm).to_have_count(0)
    expect(amount).to_have_count(0)
    expect(page.get_by_role("button",name="Review sandbox submission")).to_have_count(0)
    state["submission"] = True
    state["funding"]["can_submit"] = True
    state["funding"]["cycle"] = "2026-12-01"
    refresh.click()
    page.get_by_role("button",name="Review sandbox submission").click()
    page.get_by_role("button",name="Keep prepared request").click()
    assert submits == []
    page.get_by_role("button",name="Review sandbox submission").click()
    page.get_by_role("button",name="Confirm sandbox submission").click()
    expect(page.get_by_text("Submission status refreshed.",exact=False)).to_be_visible()
    assert len(submits) == 1
    expect(page.get_by_role("button",name="Review sandbox submission")).to_have_count(0)
    expect(page.get_by_text("Submission unresolved; do not retry",exact=False)).to_be_visible()
    state["funding"]["state"] = "confirmed"
    refresh.click()
    expect(page.get_by_text("Provider receipt recorded; salary posting requires reconciliation.")).to_be_visible()
    state["funding"]["posted"] = True
    refresh.click()
    expect(page.get_by_text("Statement verified and salary posted.")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    expect(page.get_by_role("button",name="Cancel prepared request")).to_have_count(0)
    state["funding"] = {"id":original["id"],"amount":original["amount"],"state":"ready","posted":False,"can_cancel":False}
    refresh.click()
    expect(page.get_by_text("Prepared only. No funds have moved.")).to_be_visible()
    expect(page.get_by_role("button",name="Cancel prepared request")).to_have_count(0)
    state["funding"]["can_cancel"] = True
    refresh.click()
    cancel = page.get_by_role("button",name="Cancel prepared request")
    cancel.click()
    page.get_by_role("button",name="Keep request").click()
    assert cancels == []
    cancel.click()
    page.get_by_label("Cancellation reason").select_option("admin_withdrawal")
    page.get_by_role("button",name="Confirm cancellation").click()
    expect(page.get_by_text("Unclaimed request cancelled. No funds moved.")).to_be_visible()
    assert cancels == [{"id":original["id"],"reason":"admin_withdrawal"}]
    expect(amount).to_be_visible()
    page.get_by_role("button",name="Switch fixture customer").click()
    expect(page.get_by_role("button",name="Review wallet account")).to_be_visible()
    expect(page.get_by_text("Statement verified and salary posted.")).to_have_count(0)
    assert len(prepares) == 3
    assert not errors, errors
    assert not external, external
    browser.close()
print("Browser wallet review, amount validation, cancellation, ambiguous retry, status and customer isolation passed")
