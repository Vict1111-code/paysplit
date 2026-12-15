"""Actual wallet history view, mock local API, synthetic journal records."""
import json
import os
from pathlib import Path
OUT=Path(os.environ.get('PAYSPLIT_VISUAL_EVIDENCE','/tmp/paysplit-visual-evidence'))
OUT.mkdir(parents=True,exist_ok=True)
from playwright.sync_api import sync_playwright, expect
from contrast import assert_contrast
BASE="http://127.0.0.1:4173"
def uid(n):return "af000000-0000-4000-8000-"+str(n).zfill(12)
rows=[{"reference":"deposit:"+uid(i),"kind":"salary","direction":"credit","amountKobo":"100000","postedAt":"2026-12-14T12:00:00Z"} for i in range(1,12)]
rows.append({"reference":"saving:"+uid(1)+":"+uid(99),"kind":"saving","direction":"debit","amountKobo":"25000","postedAt":"2026-12-14T13:00:00Z"})
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True)
    context=browser.new_context(viewport={"width":390,"height":844},service_workers="block",accept_downloads=True)
    page=context.new_page()
    errors,external,recovery=[],[],[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    def guard(route):
        req=route.request
        if not req.url.startswith(BASE+"/"):
            external.append(req.url);route.abort();return
        if req.url!=BASE+"/api/payments":
            route.continue_();return
        body=req.post_data_json
        if body["action"]=="wallet-history":data={"rows":rows,"truncated":False}
        elif body["action"]=="wallet-recover":
            assert body=={"action":"wallet-recover","kind":"bank","reference":"fixture-credit"}
            recovery.append(body)
            data={"state":"reconciliation_required"} if len(recovery)==1 else {"state":"posted"}
        else:raise AssertionError(body)
        route.fulfill(status=200,content_type="application/json",body=json.dumps(data))
    context.route("**/*",guard)
    page.goto(BASE+"/tests/browser/wallet-transactions.html")
    expect(page.get_by_text("Page 1 of 2")).to_be_visible()
    assert_contrast(page.get_by_role("heading",name="Transactions",exact=True))
    assert_contrast(page.locator(".transaction-breadcrumb"))
    assert_contrast(page.get_by_label("Provider transaction reference").locator(".."))
    page.set_viewport_size({"width":1440,"height":900})
    page.screenshot(path=str(OUT/"transactions-all-desktop.png"),full_page=True,animations="disabled")
    page.set_viewport_size({"width":390,"height":844})
    page.get_by_role("button",name="Next",exact=True).click()
    expect(page.get_by_text("Page 2 of 2")).to_be_visible()
    page.get_by_role("button",name="Wallet",exact=True).click()
    expect(page.get_by_text("1 matching of 12 loaded entries")).to_be_visible()
    for width in [320,390,768,1440]:
        page.set_viewport_size({"width":width,"height":900})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), width
        for selector in [".transaction-amount",".transaction-status-cell"]:
            field=page.locator(selector).first
            expect(field).to_be_visible()
            b=field.bounding_box()
            assert b and b["x"]>=0 and b["x"]+b["width"]<=width+1,(width,selector,b)
    page.screenshot(path=str(OUT/"transactions-desktop.png"),full_page=True,animations="disabled")
    page.set_viewport_size({"width":390,"height":844})
    page.screenshot(path=str(OUT/"transactions-mobile.png"),full_page=True,animations="disabled")
    page.get_by_role("button",name="View details").click()
    expect(page.get_by_role("heading",name="Transaction details")).to_be_visible()
    expect(page.get_by_text("Journal receipt only;",exact=False)).to_be_visible()
    page.screenshot(path=str(OUT/"transaction-receipt-mobile.png"),animations="disabled")
    with page.expect_download() as event:page.get_by_role("button",name="Download PDF receipt").click()
    download=event.value
    assert download.suggested_filename.endswith(".pdf")
    with open(download.path(),"rb") as f:assert f.read(5)==b"%PDF-"
    page.get_by_role("button",name="Close details").click()
    page.get_by_label("Search transactions").fill("not-present")
    expect(page.get_by_text("No matching posted entries.")).to_be_visible()
    page.get_by_role("button",name="Clear filters").click()
    page.get_by_label("Provider transaction reference").fill("fixture-credit")
    page.get_by_role("button",name="Check existing credit").click()
    expect(page.get_by_text("Reconciliation remains required",exact=False)).to_be_visible()
    page.get_by_role("button",name="Check existing credit").click()
    expect(page.get_by_text("Credit reconciled and posted.",exact=False)).to_be_visible()
    assert len(recovery)==2
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    assert not errors,errors
    assert not external,external
    context.close();browser.close()
print("Wallet transaction directory and PDF receipt acceptance passed")
