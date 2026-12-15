"""Wallet split review UI, local mocked API; no real money or provider calls."""
import json
from playwright.sync_api import sync_playwright, expect
BASE="http://127.0.0.1:4173"
PAYMENT="af000000-0000-4000-8000-000000000009"
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True)
    context=browser.new_context(viewport={"width":390,"height":844},service_workers="block")
    page=context.new_page()
    errors,external,submissions=[],[],[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    state={"review":"disabled","revision":"a"*64,"fail":False,"history":[]}
    def intercept(route):
        req=route.request
        if not req.url.startswith(BASE+"/"):
            external.append(req.url);route.abort();return
        if req.url!=BASE+"/api/payments":
            route.continue_();return
        body=req.post_data_json
        def send(data,status=200):
            route.fulfill(status=status,content_type="application/json",body=json.dumps(data))
        if body["action"]=="wallet-split-history":
            send({"rows":state["history"]})
        elif body["action"]=="wallet-split-review":
            if state["review"]!="ready":
                send({"state":state["review"]});return
            send({"state":"ready","revision":state["revision"],"payment":PAYMENT,"gross":100000,"net":100000,"remaining":75000,"canExecute":True,"lines":[{"destination":"Emergency","priority":1,"requested":25000,"available":100000,"state":"wallet","reason":None}]})
        elif body["action"]=="wallet-split-run":
            assert body["payment"]==PAYMENT and body["confirm"] is True
            submissions.append(body)
            if body["revision"]!=state["revision"] or state["fail"]:
                send({"state":"held"},409);return
            state["history"]=[{"payment":PAYMENT,"cycle":"2026-12-01","intent":"manual","createdAt":"2026-12-14T22:00:00Z","source":"admin","gross":100000,"net":100000,"plannedRemainder":75000,"lines":[{"destination":"Emergency","priority":1,"requested":25000,"available":100000,"state":"saved","reason":None}]}]
            state["review"]="no_credit"
            send({"state":"executed"})
        else:
            send({},400)
    context.route("**/*",intercept)
    page.goto(BASE+"/tests/browser/wallet-split.html")
    expect(page.get_by_text("No completed split instructions yet.")).to_be_visible()
    review=page.get_by_role("button",name="Run Now · review")
    confirm=page.get_by_role("button",name="Confirm Run Now")
    for mode,message in [("disabled","not enabled"),("beneficiary_held","verified transfer fees"),("no_credit","No unallocated confirmed salary"),("no_rules","Activate a split rule")]:
        state["review"]=mode
        review.click()
        expect(page.get_by_role("status")).to_contain_text(message)
        expect(confirm).to_have_count(0)
    state["review"]="ready"
    review.click()
    expect(page.get_by_role("heading",name="Confirm salary allocation")).to_be_visible()
    expect(page.get_by_text("₦750.00",exact=True)).to_be_visible()
    page.get_by_role("button",name="Cancel review").click()
    expect(confirm).to_have_count(0)
    assert not submissions
    review.click()
    expect(confirm).to_be_visible()
    state["revision"]="b"*64
    confirm.click()
    expect(page.get_by_role("alert")).to_contain_text("Request held")
    expect(confirm).to_have_count(0)
    assert len(submissions)==1
    review.click()
    expect(confirm).to_be_visible()
    confirm.click()
    expect(page.get_by_text("Savings allocation recorded.",exact=True)).to_be_visible()
    expect(page.get_by_text("Balance refreshes: 1")).to_be_visible()
    page.locator("details summary").click()
    expect(page.get_by_text("Emergency · ₦250.00 · saved",exact=False)).to_be_visible()
    expect(page.get_by_text("Available before rule: ₦1,000.00",exact=False)).to_be_visible()
    review.click()
    expect(page.get_by_text("No unallocated confirmed salary this month.")).to_be_visible()
    expect(confirm).to_have_count(0)
    assert len(submissions)==2 and submissions[1]["revision"]=="b"*64
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert not errors,errors
    assert not external,external
    context.close();browser.close()
print("Wallet split browser acceptance passed (mock transport)")
